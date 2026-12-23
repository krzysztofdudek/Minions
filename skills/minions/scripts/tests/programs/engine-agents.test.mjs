import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, until, midday } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { HEAD, GO, SLOW, go, tick, settle, openQuestions } from '../engine-kit.mjs';
import { setup, card, agents, batches, questions } from '../engine-tree-kit.mjs';
import { logPath } from '../../lib/logs.mjs';

const budgetOfOne = (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
};
// an agent's parent is its wrapper, so the agent writes both pids
const PIDS = (file) => `fs.appendFileSync(${JSON.stringify(file)}, process.pid + ' ' + process.ppid + '\\n');\n`;
// an empty or half written line has no second number
const agentAndWrapper = (file) => until(`an agent wrote its pid and its wrapper into ${file}`, () => {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const pids = text.split('\n')[0].split(' ').map(Number);
  return text.includes('\n') && pids.every(Boolean) ? pids : null;
});
const lastEnd = (e) => agents(e).filter((a) => a.state !== 'running').pop().state;

test('engine: with nothing ready it starts nothing and records nothing; a restart in the middle picks up from the record', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.ok(['add', '--tag', 'feature:work', '--plain', 'The owner would lose time.', 'an idea', '--kind', 'idea', '--result', 'record']);
  assert.equal(e.wrote(() => assert.equal(tick(e), '')), false);
  const st = e.state();
  assert.equal(st.board.engine.on, true);
  card(e, 'slow one', '[run] works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  assert.equal(tick(e), '');
  assert.equal(e.state().columns.doing[0].alive, true);
  assert.equal(e.state().next.length, 0);
  go(e, 'B1');
  await settle(e);
  assert.match(tick(e), /A1 ended: done/);
  assert.equal(agents(e).length, 1);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: an agent that runs past its timeout is stopped and recorded as timeout', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}${GO}` });
  e.ok(['set', 'runner.worker.timeout', '1', '--words', 'short']);
  card(e, 'slow', '[run] works', ['--area', 'a']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A1 ended: timeout/);
  assert.match(fs.readFileSync(logPath(e.dir, 'A1.log'), 'utf8'), /stopped after 1 s \(timeout\)/);
  e.ok(['engine', 'off', '--why', 'by hand']);
  await settle(e);
}));

test('engine off: engine on is refused without a worker runner, and nothing is started', withEnv({}, (e) => {
  e.board('g');
  const r = e.run(['engine', 'on', '--words', 'go']);
  assert.equal(r.code, 1);
  assert.match(r.err, /try: minions runner preset t3-workflow/);
  assert.match(r.err, /the engine needs a worker runner/);
  card(e, 'a', '[run] works', ['--area', 'a']);
  assert.equal(tick(e), '');
  assert.equal(batches(e).length, 0);
}));

test('engine: when the wrapper around an agent dies, what is left of the agent is stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}${PIDS(pids)}setInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('its wrapper recorded it', () => fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid')));
  const [first, wrapper] = await agentAndWrapper(pids);
  assert.ok(pidAlive(first));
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
  assert.equal(lastEnd(e), 'lost');
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map((l) => Number(l.split(' ')[0]))) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

test('engine: an agent the tool stopped ends lost, even when its wrapper handed in an exit before the stop reached it', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  setup(e, { worker: `${HEAD}${PIDS(pids)}${GO}` });
  card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const [, wrapper] = await agentAndWrapper(pids);
  const local = path.join(e.dir, '.minions', 'local', 'agents');
  // the stop is on the agent's log before its processes are killed; a process killed on Windows can hand in exit 1 first
  fs.appendFileSync(logPath(e.dir, 'A1.log'), `${JSON.stringify({ minions: 'stop', agent: 'A1', part: 'wrapper', pid: 1, why: 'B1 was cancelled: not now', under: 'test', at: new Date().toISOString() })}\n`);
  fs.writeFileSync(path.join(local, 'A1.result.json'), `${JSON.stringify({ exit: 1, signal: null, timedOut: false, secs: 0.5 })}\n`);
  e.ok(['engine', 'off', '--why', 'by hand']);
  assert.match(tick(e), /A1 ended: lost/);
  assert.equal(lastEnd(e), 'lost');
  go(e, 'B1');
  await until('the worker is gone', () => !pidAlive(wrapper));
}));

test('engine: an agent whose wrapper dies before it records the agent is still stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}${PIDS(pids)}setInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  card(e, 'make it', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const [first, wrapper] = await agentAndWrapper(pids);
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
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map((l) => Number(l.split(' ')[0]))) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

test('engine: a reached daily budget asks the owner nothing, whether or not something is left to start: next and the watch name it as a wait', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  card(e, 'one', '[run] works', ['--area', 'a']);
  const two = card(e, 'two', '[run] works', ['--area', 'b']);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual([openQuestions(e), questions(e).length], [[], 0], 'nobody is asked');
  assert.match(e.ok(['next']), /^the daily budget of agents is used \(1 of 1 today\): the engine starts no agent until tomorrow, or until budget\.agents\.day is raised$/m);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck').map((x) => x.line), ['the engine waits: the daily budget of agents is used (1 of 1 today): the engine starts no agent until tomorrow, or until budget.agents.day is raised']);
  e.ok(['mark', String(two), 'dropped', '--why', 'not needed', '--words', 'drop it']);
  tick(e);
  card(e, 'three', '[run] works', ['--area', 'c']);
  tick(e);
  assert.equal(questions(e).length, 0, 'still nobody is asked');
}));

test('engine: a used budget on a board with nothing to start asks nothing', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  card(e, 'one', '[run] works', ['--area', 'a']);
  tick(e);
  await settle(e);
  tick(e);
  tick(e);
  assert.deepEqual(openQuestions(e), []);
}));

test('engine: the wait for a reached daily budget ends when a new day begins', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  card(e, 'one', '[run] works', ['--area', 'a']);
  const two = card(e, 'two', '[run] works', ['--area', 'b']);
  tick(e);
  await settle(e);
  tick(e);
  assert.match(e.ok(['next']), /^the daily budget of agents is used/m);
  e.clock.shift(2 * 86400000);
  assert.doesNotMatch(e.ok(['next']), /daily budget/);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck'), []);
  assert.equal(questions(e).length, 0);
}));

test('engine: the wait for a reached daily budget ends as soon as its limit is no longer reached', withEnv({ env: midday() }, async (e) => {
  budgetOfOne(e);
  card(e, 'one', '[run] works', ['--area', 'a']);
  const two = card(e, 'two', '[run] works', ['--area', 'b']);
  tick(e);
  await settle(e);
  tick(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'the same']);
  assert.match(e.ok(['next']), /^the daily budget of agents is used/m);
  e.ok(['set', 'budget.agents.day', '5', '--words', 'five a day']);
  assert.doesNotMatch(e.ok(['next']), /daily budget/);
  assert.match(tick(e), /worker \S+ started on B2/);
  assert.equal(questions(e).length, 0);
}));
