import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withEnv, until, explainFailure, firstPid, stubDocker, imageOf, codeOf } from '../board.mjs';
import { whatRunsUnder, stopsFile } from '../../lib/runners.mjs';
import { engineCtx, Tick } from '../../lib/engine.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { HEAD, GO, SLOW, go, DIES, APPROVE, PROMPT_SEEN, runner, tick, settle, coming } from '../engine-kit.mjs';
import { setup, card, agents, roles, leadCalls } from '../engine-tree-kit.mjs';
import { world, onMachine, letPush } from '../sync-kit.mjs';
import { logPath } from '../../lib/logs.mjs';

const ends = (e) => agents(e).filter((a) => a.state !== 'running');
const starts = (e) => e.state().record.filter((x) => x.do === 'agent.start');

test('engine: what is coming next leaves out a review opened by hand, which the engine does not start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  e.ok(['review', 'B1']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(roles(e), ['worker']);
}));

test('engine: a debt review opened by hand is coming next, and the engine raises its reviewer', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  card(e, 'page', '[see] reads well', ['--area', 'ui']);
  tick(e);
  await settle(e);
  e.ok(['review', '--debt']);
  assert.deepEqual(coming(e).map((x) => x.slice(0, 2)), [['reviewer', 'V1']]);
  tick(e);
  await settle(e);
  assert.deepEqual(roles(e), ['worker', 'reviewer']);
}));

test('engine: a debt review a lead takes over again is left to that lead, so the engine starts no reviewer for it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  card(e, 'page', '[see] reads well', ['--area', 'ui']);
  tick(e);
  await settle(e);
  e.ok(['review', '--debt']);
  e.ok(['review', '--debt']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(roles(e), ['worker']);
}));

test('engine: what is coming next names the engine\'s own review again only while it has attempts left', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.deepEqual(coming(e), [['reviewer', 'V1', null]]);
  tick(e);
  await settle(e);
  const [[kind, label, waits], ...rest] = coming(e);
  assert.deepEqual([kind, label, rest], ['reviewer', 'V1', []]);
  assert.match(waits, /^the lead's decision: its reviewer ended 2 times without a verdict/);
  tick(e);
  assert.deepEqual(roles(e), ['worker', 'reviewer', 'reviewer']);
}));

test("engine: a batch out of review rounds is coming as its worker waiting for the lead's decision, not as its worker again", withEnv({}, async (e) => {
  setup(e);
  const no = card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  const CHANGES = APPROVE.replace('findings: []', `findings: [{ done: ['[see] it is settled'], breaks: { card: ${no}, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: ${no} }]`);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'changes.mjs', CHANGES), '--words', 'use the script']);
  e.ok(['set', 'rounds', '1', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['worker', 'B1', "the lead's decision: it has used its 1 review round"]]);
  assert.doesNotMatch(tick(e), /escalated|started/);
  assert.deepEqual(roles(e), ['worker', 'reviewer']);
  assert.equal(leadCalls(e).length, 0);
}));

test('engine: a worker over the limit of workers is coming only when a slot is free', withEnv({}, explainFailure(async (e) => {
  setup(e, { worker: DIES });
  card(e, 'one', '[run] works', ['--area', 'a']);
  card(e, 'two', '[run] works', ['--area', 'b']);
  tick(e);
  await settle(e);
  // Windows gives a dead worker's process number to the next process soon, and the board reads a running agent by that number until a round records its end
  e.ok(['engine', 'off', '--words', 'w']);
  await until('both ends are recorded', () => {
    tick(e);
    return ends(e).length === 2;
  }, 5000);
  e.ok(['engine', 'on', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'w']);
  assert.deepEqual(coming(e), [['worker', 'B1', null], ['worker', 'B2', 'a free slot']]);
})));

test('Waiting on Work names a ready card that waits for a free slot by that reason', withEnv({}, explainFailure(async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'wip', '1', '--words', 'w']);
  card(e, 'one', '[run] works', ['--area', 'a']);
  const second = card(e, 'two', '[run] works', ['--area', 'b']);
  tick(e);
  await settle(e);
  assert.match(e.ok(['next']), new RegExp(`card ${second} stays in Ready: 1 batch is open \\(B1\\) and wip is 1: nothing new starts until it lands`));
})));

test('engine: cancelling a batch ends the worker running on it, and what the worker had not committed stays in its copy', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const DRAFTER = `${HEAD}fs.writeFileSync('draft.txt', 'half done\\n');\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: DRAFTER });
  const made = card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  assert.ok(pidAlive(first));
  const copy = e.json(['show', 'B1']).worktree;
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), new RegExp(`B1 cancelled: cards ${made} back in Ready\\nA1 stopped: it worked on B1, which is cancelled`));
    assert.equal(e.json(['show', 'B1']).state, 'cancelled');
    await until('the worker is gone', () => !pidAlive(first), 5000);
    // a round writes the end once the stopped wrapper is gone; on macOS a killed process stays listed until it is reaped
    // the engine stays off, so that round does not start the card again
    e.ok(['engine', 'off', '--why', 'by hand']);
    await until('the end of the worker is recorded', () => { tick(e); return ends(e).length; }, 5000);
    assert.equal(ends(e).pop().state, 'lost');
    assert.equal(fs.readFileSync(path.join(copy, 'draft.txt'), 'utf8'), 'half done\n');
  } finally {
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
  }
}));

test('engine: each stop of an agent is written into its log, with the agent, the reason and what runs under its process number then', withEnv({}, explainFailure(async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const DRAFTER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: DRAFTER });
  card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const pidFile = path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid');
  const agentLog = logPath(e.dir, 'A1.log');
  const child = await until('the agent recorded its process number', () => {
    try {
      return Number(fs.readFileSync(pidFile, 'utf8').trim()) || null;
    } catch {
      return null;
    }
  });
  const first = await firstPid(pids, 'the worker wrote its pid');
  const wrapper = starts(e)[0].pid;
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
  card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  const copy = e.json(['show', 'B1']).worktree;
  const docker = stubDocker(e, { id1: copy }, { [imageOf(copy)]: true });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /B1 cancelled/);
    await until('the worker is gone', () => !pidAlive(first), 5000);
    e.ok(['engine', 'off', '--why', 'by hand']);
    await until('the end of the worker is recorded', () => { tick(e); return ends(e).length; }, 5000);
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
  const made = card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const first = await firstPid(pids, 'the worker wrote its pid');
  const writer = starts(e)[0].id.split('.')[0];
  try {
    const out = e.ok(['cancel', 'B1', '--why', 'not now'], { env: { MINIONS_AGENT: `${writer}-A1` } });
    assert.match(out, new RegExp(`B1 cancelled: cards ${made} back in Ready`));
    assert.doesNotMatch(out, /stopped/);
    assert.equal(e.json(['show', 'B1']).state, 'cancelled');
    assert.ok(pidAlive(first));
  } finally {
    if (pidAlive(first)) process.kill(first, 'SIGKILL');
  }
}));

test('engine: cancelling a batch leaves a worker that another machine started running, and says where it still runs', withEnv({ git: false }, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  letPush(mac);
  mac.ok(['set', 'runner.worker.cmd', runner(e, 'sleeper.mjs', SLEEPER), '--words', 'use the script']);
  mac.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  mac.ok(['add', 'the card', '--result', 'record', '--tag', 'feature:work', '--c', 'it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['engine', 'on', '--words', 'drive']);
  gaia.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const batch = gaia.ok(['_engine', '--once']).match(/(B\S+) dispatched: 1 card/)[1];
  const worker = await firstPid(pids, 'the worker wrote its pid');
  try {
    gaia.ok(['engine', 'off', '--why', 'by hand']);
    gaia.ok(['sync']);
    mac.ok(['sync']);
    assert.match(mac.ok(['cancel', batch, '--why', 'not now']), new RegExp(`is not stopped here: it worked on ${batch}, which is cancelled, and still runs on Gaia`));
    await new Promise((r) => setTimeout(r, 2000));
    assert.ok(pidAlive(worker), 'cancelling a batch stopped a process of this machine that a worker of another machine had recorded');
  } finally {
    if (pidAlive(worker)) process.kill(worker, 'SIGKILL');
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
    card(e, 'make it', '[run] it works', ['--area', 'a']);
    tick(e);
    assert.equal(await endsDuringRound(e, 'B1'), '');
    assert.deepEqual(roles(e), ['worker']);
    assert.deepEqual(leadCalls(e), []);
    assert.match(tick(e), /A1 ended: done/);
    assert.equal(e.json(['show', 'B1']).state, 'landed');
    assert.deepEqual(roles(e), ['worker']);
  }));

  test(`engine: a reviewer that gives its verdict and ends while a round runs is not started again by that round and its review is not stalled, with attempts ${attempts}`, withEnv({}, async (e) => {
    setup(e);
    e.ok(['set', 'attempts', attempts, '--words', 'w']);
    e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', `${HEAD}${GO}${APPROVE.slice(HEAD.length)}`), '--words', 'use the script']);
    card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
    tick(e);
    await settle(e);
    assert.match(tick(e), /A2 reviewer r1 started on V1/);
    assert.equal(await endsDuringRound(e, 'V1'), '');
    assert.deepEqual(roles(e), ['worker', 'reviewer']);
    assert.deepEqual(leadCalls(e), []);
    assert.match(tick(e), /A2 ended: done/);
    assert.equal(e.json(['show', 'B1']).state, 'landed');
    assert.deepEqual(roles(e), ['worker', 'reviewer']);
  }));
}

test('engine: the prompt of a worker the engine starts names the agent number of that run, and says a question goes into a stuck report', withEnv({}, async (e) => {
  setup(e, { worker: PROMPT_SEEN });
  card(e, 'x', '[run] y', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const prompt = fs.readFileSync(path.join(e.base, 'prompt-B1.txt'), 'utf8');
  assert.match(prompt, /^You are a Minions worker\. Run: node .* brief B1\. Do what it prints\. Your agent number is A1\. A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck\. End with the one line the tool gives you\.$/);
}));

test('engine: a debt review opened by hand with the engine off keeps the code its opener was given once the engine is turned on', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  card(e, 'page', '[see] reads well', ['--area', 'ui']);
  tick(e);
  await settle(e);
  e.ok(['engine', 'off', '--words', 'by hand now']);
  const code = codeOf(e.ok(['review', '--debt']));
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(roles(e), ['worker']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 findings: 1 batch leaves the debt$/m);
}));
