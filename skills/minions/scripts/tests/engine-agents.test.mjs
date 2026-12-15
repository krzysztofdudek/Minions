import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, until, midday, explainFailure, firstPid, stubDocker, imageOf } from './helpers.mjs';
import { whatRunsUnder, stopsFile } from '../lib/runners.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { NEXT } from '../lib/store.mjs';
import { pidAlive } from '../lib/util.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { HEAD, GO, SLOW, go, DIES, APPROVE, PROMPT_SEEN, runner, setup, tick, of, settle, budgetOfOne, openQuestions, coming, started } from './engine-kit.mjs';
import { world, onMachine } from './sync-kit.mjs';

test('engine: with nothing ready it starts nothing and records nothing; a restart in the middle picks up from the record', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.ok(['add', '--tag', 'feature:work', '--plain', 'The owner would lose time.', 'an idea', '--kind', 'idea']);
  const before = e.events().length;
  assert.equal(tick(e), '');
  assert.equal(e.events().length, before);
  const st = e.json(['board']);
  assert.equal(st.board.engine.on, true);
  assert.equal(st.board.engine.idle, true);
  e.ok(['add', '--tag', 'feature:work', 'slow one', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  assert.equal(tick(e), '');
  assert.equal(e.json(['board']).columns.doing[0].alive, true);
  assert.equal(e.json(['board']).next.length, 0);
  go(e, 'B1');
  await settle(e);
  assert.match(tick(e), /A1 ended: done/);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const live = e.json(['board']);
  assert.equal(live.finished[0].outcome, 'landed');
  assert.equal(live.landings[0].batch, 'B1');
}));

test('engine: an agent that runs past its timeout is stopped and recorded as timeout', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}${GO}` });
  e.ok(['set', 'runner.worker.timeout', '1', '--words', 'short']);
  e.ok(['add', '--tag', 'feature:work', 'slow', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A1 ended: timeout/);
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log'), 'utf8'), /stopped after 1 s \(timeout\)/);
  e.ok(['engine', 'off']);
  await settle(e);
}));

test('engine off: serve --drive needs the owner and a worker runner; engine on is refused without one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const r = e.run(['engine', 'on', '--words', 'go']);
  assert.equal(r.code, 1);
  assert.match(r.err, /try: minions runner preset <t3\|t3-workflow>/);
  const d = e.run(['serve', '--drive', '--words', 'go', '--port', '0']);
  assert.equal(d.code, 1);
  assert.match(d.err, /the engine needs a worker runner/);
  assert.equal(e.run(['serve', '--drive']).code, 1);
  e.ok(['add', '--tag', 'feature:work', 'a', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.equal(tick(e), '');
  assert.equal(of(e, 'batch.open').length, 0);
}));

test('engine: when the wrapper around an agent dies, what is left of the agent is stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('its wrapper recorded it', () => fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid')));
  const first = await firstPid(pids, 'the first agent wrote its pid');
  assert.ok(pidAlive(first));
  const wrapper = of(e, 'agent.start')[0].pid;
  process.kill(wrapper, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(wrapper));
  const t = tick(e);
  assert.match(t, /A1 ended: lost/);
  assert.match(t, /A2 worker w1 started on B1/);
  await until('the first agent is gone', () => !pidAlive(first));
  const r = e.run(['stop', 'A2', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /stopping A2 is the console's: this call comes from agentA/);
  assert.match(e.ok(['stop', 'A2']), /A2 stopped: B1 goes to its next attempt/);
  assert.equal(of(e, 'agent.end').pop().state, 'lost');
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number)) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

test('engine: an agent the tool stopped ends lost, even when its wrapper handed in an exit before the stop reached it', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}${GO}` });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  // the stop is on the agent's log before its processes are killed; a process killed on Windows can hand in exit 1 first
  fs.appendFileSync(path.join(agents, 'A1.log'), `${JSON.stringify({ minions: 'stop', agent: 'A1', part: 'wrapper', pid: 1, why: 'B1 was cancelled: not now', under: 'test', at: new Date().toISOString() })}\n`);
  fs.writeFileSync(path.join(agents, 'A1.result.json'), `${JSON.stringify({ exit: 1, signal: null, timedOut: false, secs: 0.5 })}\n`);
  e.ok(['engine', 'off']);
  assert.match(tick(e), /A1 ended: lost/);
  assert.equal(of(e, 'agent.end').pop().state, 'lost');
  const wrapper = of(e, 'agent.start')[0].pid;
  go(e, 'B1');
  await until('the worker is gone', () => !pidAlive(wrapper));
}));

test('engine: an agent whose wrapper dies before it records the agent is still stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the first agent wrote its pid');
  const wrapper = of(e, 'agent.start')[0].pid;
  process.kill(wrapper, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(wrapper));
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid'), { force: true });
  // on Windows Node puts a child it starts in a job that ends with the process that started it, so there the agent ends with its wrapper
  if (process.platform !== 'win32') assert.ok(pidAlive(first), 'the first agent ended with its wrapper');
  const t = tick(e);
  assert.match(t, /A1 ended: lost/);
  assert.match(t, /A2 worker w1 started on B1/);
  await until('the first agent is gone', () => !pidAlive(first));
  e.ok(['stop', 'A2', '--words', 'stop it']);
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number)) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

test('engine: a reached daily budget asks the owner nothing, whether or not something is left to start: next and the watch name it as a wait', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual([openQuestions(e), of(e, 'question').length], [[], 0], 'nobody is asked');
  assert.match(e.ok(['next']), /^the daily budget of agents is used \(1 of 1 today\): the engine starts no agent until tomorrow, or until budget\.agents\.day is raised$/m);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck').map((x) => x.line), ['the engine waits: the daily budget of agents is used (1 of 1 today): the engine starts no agent until tomorrow, or until budget.agents.day is raised']);
  e.ok(['mark', '2', 'dropped', '--why', 'not needed', '--words', 'drop it']);
  tick(e);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', 'works', '--area', 'c', '--words', 'w']);
  tick(e);
  assert.equal(of(e, 'question').length, 0, 'still nobody is asked');
}));

test('engine: a used budget on a board with nothing to start asks nothing', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  tick(e);
  assert.deepEqual(openQuestions(e), []);
}));

test('engine: the wait for a reached daily budget ends when a new day begins', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  assert.match(e.ok(['next']), /^the daily budget of agents is used/m);
  const dir = path.join(e.dir, '.minions', 'events');
  const old = new Date(Date.now() - 2 * 86400000).toISOString();
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"at":"[^"]*"/g, `"at":"${old}"`));
  }
  assert.doesNotMatch(e.ok(['next']), /daily budget/);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck'), []);
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: the wait for a reached daily budget ends as soon as its limit is no longer reached', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'the same']);
  assert.match(e.ok(['next']), /^the daily budget of agents is used/m);
  e.ok(['set', 'budget.agents.day', '5', '--words', 'five a day']);
  assert.doesNotMatch(e.ok(['next']), /daily budget/);
  assert.match(tick(e), /worker \S+ started on B2/);
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: what is coming next leaves out a review opened by hand, which the engine does not start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['review', 'B1']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
}));

test('engine: a debt review opened by hand is coming next, and the engine raises its reviewer', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['review', '--debt']);
  assert.deepEqual(coming(e).map((x) => x.slice(0, 2)), [['reviewer', 'V1']]);
  tick(e);
  await settle(e);
  assert.deepEqual(started(e), ['worker', 'reviewer']);
}));

test('engine: a debt review a lead takes over again is left to that lead, so the engine starts no reviewer for it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['review', '--debt']);
  e.ok(['review', '--debt']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
}));

test('engine: what is coming next names the engine\'s own review again only while it has attempts left', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.deepEqual(coming(e), [['reviewer', 'V1', null]]);
  tick(e);
  await settle(e);
  assert.deepEqual(coming(e), [['lead', 'V1', 'whoever leads the board']]);
  tick(e);
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
}));

test('engine: a batch out of review rounds is coming as a lead call, not as its worker again', withEnv({}, async (e) => {
  setup(e);
  const CHANGES = APPROVE.replace('findings: []', "findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1 }]");
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'changes.mjs', CHANGES), '--words', 'use the script']);
  e.ok(['set', 'rounds', '1', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['lead', 'B1', 'whoever leads the board']]);
  assert.match(tick(e), /L1 escalated on B1/);
  assert.deepEqual(started(e), ['worker', 'reviewer']);
}));

test('engine: a worker over the limit of workers is coming only when a slot is free', withEnv({}, explainFailure(async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  // Windows gives a dead worker's process number to the next process soon, and the board reads a running agent by that number until a round records its end
  e.ok(['engine', 'off', '--words', 'w']);
  await until('both ends are recorded', () => {
    tick(e);
    return of(e, 'agent.end').length === 2;
  }, 5000);
  e.ok(['engine', 'on', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'w']);
  assert.deepEqual(coming(e), [['worker', 'B1', null], ['worker', 'B2', 'a free slot']]);
})));

test('Waiting on Work names a ready card that waits for a free slot by that reason', withEnv({}, explainFailure(async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'wip', '1', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  const cards = e.json(['board']).tree.cards;
  assert.match(cards[2].text, /^next · waits for a free slot/);
  assert.equal(cards[2].wait, 'slot');
  assert.equal(cards[1].wait, undefined);
})));

test('engine: cancelling a batch ends the worker running on it, and what the worker had not committed stays in its copy', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const DRAFTER = `${HEAD}fs.writeFileSync('draft.txt', 'half done\\n');\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: DRAFTER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  assert.ok(pidAlive(first));
  const copy = e.json(['show', 'B1']).worktree;
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /B1 cancelled: cards 1 back in Ready\nA1 stopped: it worked on B1, which is cancelled/);
    assert.equal(e.json(['show', 'B1']).state, 'cancelled');
    await until('the worker is gone', () => !pidAlive(first), 5000);
    // a round writes the end once the stopped wrapper is gone; on macOS a killed process stays listed until it is reaped
    // the engine stays off, so that round does not start the card again
    e.ok(['engine', 'off']);
    await until('the end of the worker is recorded', () => { tick(e); return of(e, 'agent.end').length; }, 5000);
    assert.equal(of(e, 'agent.end').pop().state, 'lost');
    assert.equal(fs.readFileSync(path.join(copy, 'draft.txt'), 'utf8'), 'half done\n');
  } finally {
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
  }
}));

test('engine: each stop of an agent is written into its log, with the agent, the reason and what runs under its process number then', withEnv({}, explainFailure(async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const DRAFTER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: DRAFTER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const pidFile = path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid');
  const agentLog = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  const child = await until('the agent recorded its process number', () => {
    try {
      return Number(fs.readFileSync(pidFile, 'utf8').trim()) || null;
    } catch {
      return null;
    }
  });
  const first = await firstPid(pids, 'the worker wrote its pid');
  const wrapper = of(e, 'agent.start')[0].pid;
  try {
    e.ok(['cancel', 'B1', '--why', 'not now']);
    await until('the worker is gone', () => !pidAlive(first), 5000);
    const stops = fs.readFileSync(agentLog, 'utf8').split('\n').filter((l) => l.startsWith('{"minions":"stop"')).map((l) => JSON.parse(l));
    for (const s of stops) {
      assert.equal(s.agent, 'A1');
      assert.ok(!Number.isNaN(Date.parse(s.at)));
    }
    const stopped = stops.find((s) => s.why === 'B1 was cancelled: not now');
    assert.equal(stopped?.part, 'wrapper');
    assert.equal(stopped.pid, wrapper);
    assert.match(stopped.under, /node/);
    const shared = fs.readFileSync(stopsFile(), 'utf8').split('\n').filter((l) => l.startsWith('{"minions":"stop"')).map((l) => JSON.parse(l));
    assert.ok(shared.some((s) => s.why === 'B1 was cancelled: not now' && s.pid === wrapper), 'the stop is in the shared file of the run');
  } finally {
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
    if (pidAlive(child)) process.kill(child, 'SIGKILL');
  }
})));

test('a process number names what runs under it, and says so when nothing runs under it', () => {
  assert.match(whatRunsUnder(process.pid), /node/);
  assert.equal(whatRunsUnder(2147483646), 'nothing runs under this number');
});

test('a pid file read between its creation and its line gives no pid yet, so the wait goes on', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'minions-pid-')), 'pids.txt');
  try {
    fs.writeFileSync(file, '');
    const read = firstPid(file);
    await new Promise((r) => setTimeout(r, 200));
    fs.appendFileSync(file, `${process.pid}\n`);
    assert.equal(await read, process.pid);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test('engine: a worker running on a batch that is cancelled gives up the dev container and the images of its copy once its run is over', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  const copy = e.json(['show', 'B1']).worktree;
  const docker = stubDocker(e, { id1: copy }, { [imageOf(copy)]: true });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /B1 cancelled/);
    await until('the worker is gone', () => !pidAlive(first), 5000);
    e.ok(['engine', 'off']);
    await until('the end of the worker is recorded', () => { tick(e); return of(e, 'agent.end').length; }, 5000);
    assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
    assert.deepEqual(docker.left(), {});
    assert.deepEqual(docker.calls('rmi'), [`rmi ${imageOf(copy)}`]);
    assert.deepEqual(docker.imagesLeft(), {});
  } finally {
    process.env.PATH = was;
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
  }
}));

test('engine: a worker that cancels its own batch is not stopped by its own cancel', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  const writer = of(e, 'agent.start')[0].id.split('.')[0];
  try {
    const out = e.ok(['cancel', 'B1', '--why', 'not now'], { env: { MINIONS_AGENT: `${writer}-A1` } });
    assert.match(out, /B1 cancelled: cards 1 back in Ready/);
    assert.doesNotMatch(out, /stopped/);
    assert.equal(e.json(['show', 'B1']).state, 'cancelled');
    assert.ok(pidAlive(first));
  } finally {
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
  }
}));

test('engine: cancelling a batch leaves a worker that another machine started running, and says where it still runs', withEnv({ git: false }, async (e) => {
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  let ended = null;
  const gone = new Promise((r) => bystander.once('exit', (code, signal) => r((ended = signal ?? String(code)))));
  try {
    const w = world(e);
    const mac = onMachine(e, w.one.m, 'Mac');
    const gaia = onMachine(e, w.two.m, 'Gaia');
    mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
    mac.ok(['add', '--tag', 'feature:work', 'the card', '--c', 'it shows', '--area', 'a', '--words', 'w']);
    mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
    mac.ok(['sync']);
    gaia.ok(['sync']);
    const ctx = new Ctx({ args: parseArgs([]), cwd: gaia.dir, env: e.env(), stdin: () => '', command: 'test' });
    ctx.root = gaia.dir;
    const batch = [...ctx.board().batches.values()][0];
    ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch.id, runner: 'x', pid: bystander.pid, attempt: 1 }]);
    gaia.ok(['sync']);
    mac.ok(['sync']);
    assert.match(mac.ok(['cancel', 'B1', '--why', 'not now']), /is not stopped here: it worked on B1, which is cancelled, and still runs on Gaia/);
    await Promise.race([gone, new Promise((r) => setTimeout(r, 2000))]);
    assert.equal(ended, null, `cancelling a batch stopped a process of this machine (${ended}) that a worker of another machine had recorded`);
  } finally {
    if (ended == null) bystander.kill('SIGKILL');
  }
}));

// the engine reads the board, its agent hands in and ends, and only then the round asks whether that agent still runs
async function endsDuringRound(e, label) {
  const round = new Tick(engineCtx(e.dir, e.env()));
  const visits = round.visits.bind(round);
  round.visits = function* () {
    yield 'read';
    yield* visits();
  };
  const steps = round.run();
  for (let s = steps.next(); s.value !== 'read'; s = steps.next()) assert.equal(s.done, false, 'the round ended before its visits');
  go(e, label);
  await settle(e);
  while (!steps.next().done);
  return round.done.join('\n');
}

for (const attempts of ['3', '1']) {
  test(`engine: a worker that reports and ends while a round runs is not started again by that round and its batch does not escalate, with attempts ${attempts}`, withEnv({}, async (e) => {
    setup(e, { worker: SLOW });
    e.ok(['set', 'attempts', attempts, '--words', 'w']);
    e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
    tick(e);
    assert.equal(await endsDuringRound(e, 'B1'), '');
    assert.deepEqual(started(e), ['worker']);
    assert.deepEqual(of(e, 'lead.open'), []);
    assert.match(tick(e), /A1 ended: done/);
    assert.equal(e.json(['show', 'B1']).state, 'landed');
    assert.deepEqual(started(e), ['worker']);
  }));

  test(`engine: a reviewer that gives its verdict and ends while a round runs is not started again by that round and its review is not stalled, with attempts ${attempts}`, withEnv({}, async (e) => {
    setup(e);
    e.ok(['set', 'attempts', attempts, '--words', 'w']);
    e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', `${HEAD}${GO}${APPROVE.slice(HEAD.length)}`), '--words', 'use the script']);
    e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', DIES), '--words', 'use the script']);
    e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
    tick(e);
    await settle(e);
    assert.match(tick(e), /A2 reviewer r1 started on V1/);
    assert.equal(await endsDuringRound(e, 'V1'), '');
    assert.deepEqual(started(e), ['worker', 'reviewer']);
    assert.deepEqual(of(e, 'lead.open'), []);
    assert.match(tick(e), /A2 ended: done/);
    assert.equal(e.json(['show', 'B1']).state, 'landed');
    assert.deepEqual(started(e), ['worker', 'reviewer']);
  }));
}

test('engine: a lead that closes its call and ends while a round runs is not started again by that round', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}${GO}m('ask', 'Is it still wanted?', '--context', 'Two workers ended without a result.', '--option', 'yes => another worker tries', '--option', 'no => it is dropped', '--recommend', '1', '--because', 'it is small', '--blocks', '1');
m('lead', label, '--note', 'asked the owner', '--made', 'Q1');\n`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  for (let i = 0; i < 2; i++) {
    tick(e);
    await settle(e);
  }
  assert.match(tick(e), /L1 escalated on B1\n.*A3 lead lead started on L1/);
  assert.equal(await endsDuringRound(e, 'L1'), '');
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(started(e), ['worker', 'worker', 'lead']);
}));

test('engine: the prompt of a worker the engine starts names the agent number of that run, and says a question goes into a stuck report', withEnv({}, async (e) => {
  setup(e, { worker: PROMPT_SEEN });
  e.ok(['add', '--tag', 'feature:work', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const prompt = fs.readFileSync(path.join(e.base, 'prompt-B1.txt'), 'utf8');
  assert.match(prompt, /^You are a Minions worker\. Run: node .* brief B1\. Do what it prints\. Your agent number is A1\. A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck\. End with the one line the tool gives you\.$/);
}));
