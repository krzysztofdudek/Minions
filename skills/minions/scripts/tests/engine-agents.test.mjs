import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, until, midday, firstPid } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { pidAlive } from '../lib/util.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { HEAD, GO, SLOW, go, setup, tick, of, settle, budgetOfOne, openQuestions } from './engine-kit.mjs';
import { logPath } from '../lib/logs.mjs';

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
  assert.match(fs.readFileSync(logPath(e.dir, 'A1.log'), 'utf8'), /stopped after 1 s \(timeout\)/);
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
  fs.appendFileSync(logPath(e.dir, 'A1.log'), `${JSON.stringify({ minions: 'stop', agent: 'A1', part: 'wrapper', pid: 1, why: 'B1 was cancelled: not now', under: 'test', at: new Date().toISOString() })}\n`);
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
