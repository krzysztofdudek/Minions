import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, PATIENCE, until } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { HEAD, setup, of, settle } from './engine-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';
import { FORMER_T3_CMD } from '../lib/presets.mjs';
import { fakeT3, drive, agentLog, presetTests, writerOf, addWork, sent } from './t3-workflow-kit.mjs';

// the t3 preset as a board takes it, looking at T3 every second so a test does not wait the half minute a board waits
const presetThreads = (e) => {
  e.ok(['runner', 'preset', 't3', '--words', 'T3 runs the agents as threads']);
  for (const role of ['worker', 'reviewer', 'lead']) e.ok(['set', `runner.${role}.cmd`, `${PRESETS.t3.cmd} --every 1`, '--words', 'a test watches T3 every second']);
};

test('t3: an agent of the t3 preset names its thread in its log as soon as the thread starts, and one whose wrapper a restart ended is resumed in that thread', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetThreads(e);
  t.mode('restart work');
  addWork(e);
  e.ok(['_engine', '--once']);
  const log = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  await until('the worker\'s thread started', () => fs.existsSync(log) && /"threadId":"plain-1"/.test(agentLog(e, 1)));
  assert.match(agentLog(e, 1), /^\{"threadId":"plain-1","runId":"run:thread:plain-1:ordinal:1","status":"running"\}$/m, 'the thread is in the log while it still works');
  const [start] = t.calls().filter((c) => c[0] === 'thread' && c[1] === 'start');
  assert.ok(!start.includes('--wait'), 'T3 is not asked to wait, so it prints the thread at once');
  const started = of(e, 'agent.start')[0];
  process.kill(started.pid, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(started.pid));
  assert.deepEqual(of(e, 'agent.end'), [], 'SETUP: nothing recorded the end');
  e.ok(['_engine', '--once']);
  const resumed = of(e, 'agent.resume');
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0].thread, 'plain-1');
  assert.equal(resumed[0].agent, started.id);
  const end = () => of(e, 'agent.end').find((x) => x.agent === started.id);
  await drive(e, () => e.json(['show', '1']).column === 'done' && end(), 'the landing');
  assert.deepEqual(sent(t).filter((x) => x.thread === 'plain-1').map((x) => x.wait), [true], 'the same thread is sent a message and waited on');
  assert.match(sent(t)[0].message, /^Minions here\. The machine restarted while you worked/);
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no new worker');
  assert.equal(end().state, 'done');
  assert.equal(t.calls().filter((c) => c[0] === 'thread' && c[1] === 'start' && c.includes('B1 - worker w1')).length, 1, 'T3 started one thread for B1');
}));

test('t3: a board that took the t3 preset when it waited in T3 runs the waiter that names the thread at once', withEnv({}, (e) => {
  fakeT3(e);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', FORMER_T3_CMD, '--words', 'the preset as it was']);
  assert.equal(e.json(['runner']).runners.worker.cmd, PRESETS.t3.cmd);
}));

// two workers at work in their T3 threads, each until it is told to finish, as threads are that a stop finds at work
async function twoAtWork(e, t) {
  setup(e);
  presetTests(e);
  e.ok(['set', 'wip', '2', '--words', 'two at once']);
  t.mode('restart');
  e.ok(['add', '--tag', 'feature:work', 'make one', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make two', '--c', 'it works', '--area', 'b', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await until('both workers\' runs started', () => [1, 2].every((n) => fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${n}.log`)) && /"runId"/.test(agentLog(e, n))));
  const agents = of(e, 'agent.start');
  assert.equal(agents.length, 2, 'SETUP: two workers');
  return agents.map((a) => ({ ...a, thread: `workflow:run-minions-${writerOf(e)}-A${a.no}` }));
}

const engineWhy = (e) => e.json(['board']).board.engine.why;
const byThread = (xs) => [...xs].sort((x, y) => String(x[0]).localeCompare(String(y[0])));

test('stop: a soft stop asks each agent in its T3 thread to stop, starts nothing new, and the board reads stopping until both have ended, then stopped', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const agents = await twoAtWork(e, t);
  assert.notEqual(e.run(['stop']).code, 0, 'a stop is the owner\'s');
  const out = e.ok(['stop', '--words', 'stop']);
  assert.match(out, /^board stopping: asked A1 \(worker on B1, in .+\), A2 \(worker on B2, in .+\) to stop at its next safe point, commit what it has and end; nothing new starts until .* start$/m);
  assert.deepEqual(byThread(sent(t).map((x) => [x.thread, x.wait])), byThread(agents.map((a) => [a.thread, false])), 'each thread is sent the request, and nothing waits on it');
  for (const x of sent(t)) assert.match(x.message, /^Minions here\. The owner is stopping the board's agents\./);
  assert.equal(of(e, 'pause').at(-1).soft, true);
  await drive(e, () => of(e, 'agent.end').length === 2, 'both agents end');
  assert.deepEqual(of(e, 'agent.end').map((x) => x.state), ['paused', 'paused'], 'their ends use up no attempt');
  for (let i = 0; i < 2; i++) e.ok(['_engine', '--once']);
  assert.equal(of(e, 'agent.start').length, 2, 'nothing new started');
  assert.match(engineWhy(e), /^the board is stopped: nothing starts until .* start lets its agents go on$/);
  assert.equal(e.json(['board']).board.engine.stop, 'stopped');
  assert.match(e.ok(['next']), /^the board is stopped: /m);
}));

test('stop: the board reads stopping while an agent asked to stop still works, and the agent hears it from the tool', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}await new Promise((r) => setTimeout(r, 600000));\n` });
  e.ok(['add', '--tag', 'feature:work', 'long work', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  const a1 = of(e, 'agent.start')[0];
  const out = e.ok(['stop', '--soft', '--words', 'stop']);
  assert.match(out, /^A1 on B1 has no T3 thread to ask: the tool tells it when it next calls minions$/m);
  assert.match(out, /^board stopping: /m);
  assert.match(engineWhy(e), /^the board is stopping: A1 ends at its next safe point and nothing new starts; .* start lets its agents go on$/);
  assert.equal(e.json(['board']).board.engine.stop, 'stopping');
  const wt = e.json(['show', 'B1']).worktree;
  assert.match(e.run(['runs'], { cwd: wt }).err, /^minions: The owner is stopping the board's agents\. Stop at your next safe point/m, 'an agent hears it from the tool on its next call');
  assert.doesNotMatch(e.run(['runs']).err, /stopping the board's agents/, 'the owner does not');
  e.ok(['stop', '--hard', '--words', 'now']);
  await until('the agent is stopped', () => !pidAlive(a1.pid), 20000);
}));

test('stop: a hard stop stops every agent at once, cancels their T3 runs, keeps their checkouts and uses up no attempt', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const agents = await twoAtWork(e, t);
  const out = e.ok(['stop', '--hard', '--words', 'stop now']);
  assert.match(out, /^board stopped: stopped A1 \(worker on B1, in .+\), A2 \(worker on B2, in .+\); nothing starts until .* start$/m);
  assert.match(out, /^their checkouts and work stay as they are, and the stop uses up no attempt$/m);
  for (const a of agents) await until(`A${a.no} is stopped`, () => !pidAlive(a.pid), 20000);
  e.ok(['_engine', '--once']);
  assert.deepEqual(of(e, 'agent.end').map((x) => x.state), ['paused', 'paused'], 'no attempt is used up');
  const cancelled = t.calls().filter((c) => c[0] === 'workflow' && c[1] === 'cancel').map((c) => `workflow:${c[2]}`).sort();
  assert.deepEqual(cancelled, agents.map((a) => a.thread).sort(), 'each T3 run is cancelled');
  for (const ref of ['B1', 'B2']) assert.ok(fs.existsSync(e.json(['show', ref]).worktree), `${ref} keeps its checkout`);
  assert.deepEqual(sent(t), [], 'a cancelled run needs no message');
  assert.match(engineWhy(e), /^the board is stopped: /);
}));

test('start: after a soft stop each stopped agent goes on in its own thread, told to continue, with no new agent and no attempt used', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const agents = await twoAtWork(e, t);
  e.ok(['stop', '--words', 'stop']);
  await drive(e, () => of(e, 'agent.end').length === 2, 'both agents end');
  const out = e.ok(['start', '--words', 'go on']);
  assert.match(out, /^board started: A1 goes on in its T3 thread workflow:run-minions-\S+-A1, A2 goes on in its T3 thread workflow:run-minions-\S+-A2$/m);
  assert.deepEqual(byThread(of(e, 'agent.resume').map((r) => [r.thread, r.agent, r.again])), byThread(agents.map((a) => [a.thread, a.id, true])));
  const ended = () => agents.every((a) => of(e, 'agent.end').filter((x) => x.agent === a.id).length === 2);
  await tickUntil(e, () => ['1', '2'].every((c) => e.json(['show', c]).column === 'done') && ended(), 'both landings');
  const continued = sent(t).filter((x) => x.wait);
  assert.deepEqual(continued.map((x) => x.thread).sort(), agents.map((a) => a.thread).sort(), 'each agent is resumed in its own thread');
  for (const x of continued) assert.match(x.message, /^Minions here\. The owner stopped the board while you worked, and now starts it again\./);
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1, 1], 'no new agent, no attempt used');
  assert.deepEqual(agents.map((a) => of(e, 'agent.end').filter((x) => x.agent === a.id).at(-1).state), ['done', 'done']);
  await stopAll(e);
}));

test('start: after a hard stop an agent whose thread T3 still has goes on in it, and one whose thread is gone is replaced by a new agent in its checkout', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const agents = await twoAtWork(e, t);
  e.ok(['stop', '--hard', '--words', 'stop now']);
  for (const a of agents) await until(`A${a.no} is stopped`, () => !pidAlive(a.pid), 20000);
  e.ok(['_engine', '--once']);
  assert.equal(of(e, 'agent.end').length, 2, 'SETUP: both stopped');
  fs.writeFileSync(path.join(t.state, `gone-${agents[1].thread.replace(/^workflow:/, '')}`), '');
  const out = e.ok(['start', '--words', 'go on']);
  assert.match(out, /^board started: A1 goes on in its T3 thread \S+; B2 goes on where its agent stopped, with a new agent$/m);
  assert.deepEqual(of(e, 'agent.resume').map((r) => [r.agent, r.again]), [[agents[0].id, true]]);
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A2.json')), 'the start file of the agent that is replaced goes');
  const workers = () => of(e, 'agent.start').filter((a) => a.role === 'worker');
  await tickUntil(e, () => e.json(['show', '1']).column === 'done' && workers().length === 3, 'the landing of B1 and a new agent for B2');
  const continued = sent(t).filter((x) => x.wait);
  assert.deepEqual(continued.map((x) => x.thread), [agents[0].thread]);
  assert.match(continued[0].message, /^Minions here\. The owner stopped the board while you worked/);
  assert.deepEqual(workers().map((a) => [a.ref, a.attempt]), [[agents[0].ref, 1], [agents[1].ref, 1], [agents[1].ref, 1]], 'one new agent, for the batch whose thread is gone, with no attempt used');
  await stopAll(e);
}));

// drives the engine without waiting for its agents to end between rounds: what it raises after the landing works on in the stand-in
async function tickUntil(e, done, what) {
  const deadline = Date.now() + PATIENCE;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen: ${e.ok(['next'])}`);
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
}

// what the engine raised after the checks works on in the stand-in until it is stopped
async function stopAll(e) {
  e.ok(['stop', '--hard', '--words', 'that is all']);
  await settle(e);
}
