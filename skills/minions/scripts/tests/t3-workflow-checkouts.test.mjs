import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadavg } from 'node:os';
import { withEnv, git, script, PATIENCE, PROCESSES, until, explainFailure } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { setup, of, settle } from './engine-kit.mjs';
import { createHash } from 'node:crypto';
import { NEWS_WAIT } from '../lib/news.mjs';
import { fakeT3, drive, agentLog, presetTests, writerOf, addWork, sent, asked, workers } from './t3-workflow-kit.mjs';
import { logPath } from '../lib/logs.mjs';
import { testClock } from '../lib/clock.mjs';

test('t3-workflow: with workflows off the preset says which setting to turn on and sets nothing', withEnv({}, (e) => {
  const t = fakeT3(e);
  t.off();
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const r = e.run(['runner', 'preset', 't3-workflow', '--words', 'T3 runs the agents as workflow steps']);
  assert.equal(r.code, 1);
  assert.match(r.err, /^minions: the t3-workflow runner starts agents as T3 workflows, and they are off on the T3 server: nothing is set: T3 says "Workflows are off on this server\./m);
  assert.match(r.err, /^do: turn on Settings → Labs → Workflows in T3, or without a desktop set "workflowsEnabled": true in userdata\/settings\.json of its T3 home/m);
  assert.ok(!e.json(['config'])['runner.worker.cmd']);
  assert.ok(!fs.existsSync(path.join(t.workflows, 'minions-agent.ts')));
}));

test('t3-workflow: with workflows off a dispatch says which setting to turn on, and neither it nor the engine starts anything', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  t.off();
  const r = e.run(['dispatch', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /^minions: the worker runner starts agents as T3 workflows, and they are off: card 1 stays in Ready: T3 says "Workflows are off/m);
  assert.match(r.err, /"workflowsEnabled": true/);
  assert.deepEqual(of(e, 'batch.open'), []);
  assert.equal(e.json(['show', '1']).column, 'ready');
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.ok(['_engine', '--once']), /could not dispatch 1: the worker runner starts agents as T3 workflows, and they are off/);
  assert.deepEqual(of(e, 'batch.open'), []);
  assert.match(e.run(['runner', 'test', 'worker']).err, /^minions: the worker runner starts agents as T3 workflows, and they are off: T3 says/m);
  assert.ok(!t.calls().some((c) => c[1] === 'start'));
}));

test('t3-workflow: a batch whose workflows went off after its first attempt gets no new agent; the worker runner waits with the reason T3 gave', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['set', 'attempts', '3', '--words', 'w']);
  t.mode('fail-then-off');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => of(e, 'agent.end').length >= 1, 'the first end');
  e.ok(['_engine', '--once']);
  e.ok(['_engine', '--once']);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(t.starts().length, 1);
  assert.equal(of(e, 'question').length, 0, 'the owner is not asked');
  assert.deepEqual(of(e, 'runner.fail').map((x) => x.role), ['worker']);
  assert.match(of(e, 'runner.fail')[0].said, /the worker runner starts agents as T3 workflows, and they are off: T3 says "Workflows are off/);
  assert.match(e.ok(['next']), /^the worker runner could not start on B1 at .+ \("the worker runner starts agents as T3 workflows, and they are off: T3 says "Workflows are off/m);
}));

// stands in for docker: each checkout folder of a T3 thread has a dev container, listed by the folder's label; every call is logged
function fakeDocker(e) {
  const bin = path.join(e.base, 'docker-bin');
  const log = path.join(e.base, 'docker.log');
  fs.mkdirSync(bin, { recursive: true });
  const main = path.join(bin, 'docker.mjs');
  fs.writeFileSync(main, `import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
if (args[0] === 'ps') for (const a of args) {
  const folder = /^label=devcontainer\\.local_folder=(.*)$/.exec(a)?.[1];
  if (folder && /[\\\\/]t3-/.test(folder)) process.stdout.write('cid-' + path.basename(folder) + '\\n');
}
`);
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\nexec "${process.execPath}" "${main}" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'docker.cmd'), `@"${process.execPath}" "${main}" %*\n`);
  e.fixed = { ...e.fixed, PATH: [bin, e.fixed.PATH].join(path.delimiter) };
  return { log: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '') };
}

// the folder T3 names the checkout of a run, as the fake names it
const folderOf = (key) => { const h = createHash('sha256').update('run-' + key).digest('hex'); return 't3-' + h.slice(0, 8) + '-' + h.slice(8, 24); };
const checkoutOf = (e, key) => path.join(fs.realpathSync(e.base), 't3', 'worktrees', folderOf(key));

// drives the engine until its first agent has ended; returns what the engine printed on the way
async function untilFirstEnd(e) {
  let printed = '';
  const deadline = Date.now() + PATIENCE;
  while (!of(e, 'agent.end').length) {
    if (Date.now() > deadline) throw new Error(`the first agent never ended: ${e.ok(['next'])}`);
    printed += e.ok(['_engine', '--once']);
    await settle(e);
  }
  return printed;
}

test('t3-workflow: the checkout T3 made for a finished agent goes with its branch and its dev container, and a line names it', withEnv({}, explainFailure(async (e) => {
  const t = fakeT3(e);
  const docker = fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const printed = await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  const wt = checkoutOf(e, key);
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.equal(fs.existsSync(wt), false, 'the checkout goes when its thread has ended');
  assert.equal(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch goes with it');
  assert.ok(printed.includes(`the T3 checkout ${wt} of A1 is removed with its branch t3/run-${key} and its dev container`), printed);
  assert.ok(docker.log().includes(`rm -f -v cid-${folderOf(key)}`), docker.log());
})));

test('t3-workflow: a T3 checkout with uncommitted changes stays when its agent ends; starting the board here removes it once it is clean, and says how many', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('dirty idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  const printed = await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(printed.includes(`the T3 checkout ${wt} of A1 stays: it holds uncommitted changes in 1 file`), printed);
  assert.ok(fs.existsSync(path.join(wt, 'notes.txt')));
  fs.rmSync(path.join(wt, 'notes.txt'));
  const started = e.ok(['engine', 'on', '--words', 'go on']);
  assert.match(started, /^removed 1 T3 checkout that finished agents left on this machine$/m);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch goes too');
}));

test('t3-workflow: a T3 checkout whose branch holds a commit that exists nowhere else stays, with the commit named', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('committed idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  const printed = await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(printed.includes(`the T3 checkout ${wt} of A1 stays: it holds 1 commit that exists nowhere else`), printed);
  assert.ok(fs.existsSync(wt));
  assert.notEqual(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch stays with the commit');
}));

test('t3-workflow: the checkout of an agent still running is never touched, also when the board starts here; it goes when the agent ends', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('hold idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.equal(e.json(['show', 'A1']).state, 'running');
  e.ok(['engine', 'on', '--words', 'go on']);
  assert.ok(fs.existsSync(wt), 'the checkout of the running agent stays');
  assert.equal(of(e, 'agent.end').length, 0);
  e.ok(['engine', 'off', '--words', 'by hand']);
  fs.writeFileSync(path.join(t.state, 'release'), '');
  const printed = await untilFirstEnd(e);
  assert.ok(printed.includes(`the T3 checkout ${wt} of A1 is removed`), printed);
  assert.equal(fs.existsSync(wt), false);
}));

test('t3-workflow: a board started again while its engine is still on here removes the checkouts that finished agents left, and says how many', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('dirty idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  const printed = await untilFirstEnd(e);
  assert.ok(printed.includes(`the T3 checkout ${wt} of A1 stays: it holds uncommitted changes in 1 file`), printed);
  fs.rmSync(path.join(wt, 'notes.txt'));
  const started = e.ok(['engine', 'on', '--words', 'go on']);
  assert.match(started, /^removed 1 T3 checkout that finished agents left on this machine$/m);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch goes too');
}));

const finalOf = (e, no) => agentLog(e, no).split('\n').filter((l) => /"minions":"checkout"/.test(l) && /"state":"(removed|none)"/.test(l));

test('t3-workflow: the T3 checkout of an agent stopped before its run ended goes with its branch and its dev container once the sweep runs, though its log names no thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  const docker = fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('stuck');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  e.ok(['_engine', '--once']);
  const deadline = Date.now() + PATIENCE;
  while (!/"runId"/.test(fs.existsSync(logPath(e.dir, 'A1.log')) ? agentLog(e, 1) : '')) {
    if (Date.now() > deadline) throw new Error('the run never started');
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(fs.existsSync(wt), 'SETUP: the step works in its checkout');
  e.ok(['cancel', 'B1', '--why', 'not now']);
  await settle(e);
  assert.ok(!/"threadId"/.test(agentLog(e, 1)), 'SETUP: the log of a stopped agent names no thread');
  e.ok(['engine', 'on', '--words', 'go on']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.equal(fs.existsSync(wt), false, 'the checkout goes');
  assert.equal(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch goes with it');
  assert.ok(docker.log().includes(`rm -f -v cid-${folderOf(key)}`), docker.log());
  assert.match(finalOf(e, 1).join('\n'), /"state":"removed"/);
}));

test('t3-workflow: the T3 checkout of an ended agent stays while an open batch carries its branch, and goes with its branch once that batch has ended, also when T3 no longer has its thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('dirty idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(fs.existsSync(wt), 'SETUP: the dirty checkout stays when its agent ends');
  fs.rmSync(path.join(wt, 'notes.txt'));
  e.ok(['brief', 'B1'], { cwd: wt });
  const name = e.json(['show', 'B1']).branch;
  assert.equal(name, 'make-it', 'SETUP: the open batch carries the branch of the checkout, under the name of its work');
  e.ok(['engine', 'on', '--words', 'go on']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(fs.existsSync(wt), 'the checkout of the open batch stays');
  assert.deepEqual(finalOf(e, 1), [], 'nothing about the checkout is written off while the batch is open');
  fs.rmSync(path.join(t.state, `run-${key}.json`));
  e.ok(['cancel', 'B1', '--why', 'not now']);
  e.ok(['engine', 'on', '--words', 'go on again']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.equal(fs.existsSync(wt), false, 'the checkout goes once the batch has ended');
  assert.equal(git(e.dir, 'branch', '--list', name), '', 'its branch goes with it');
}));

test('t3-workflow: a T3 checkout holding a commit that exists nowhere else stays through every sweep, also when T3 no longer has its thread, and health names it', withEnv({}, async (e) => {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('committed idle');
  addWork(e);
  const key = `minions-${writerOf(e)}-A1`;
  const wt = checkoutOf(e, key);
  await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  fs.rmSync(path.join(t.state, `run-${key}.json`));
  e.ok(['engine', 'on', '--words', 'go on']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(fs.existsSync(wt), 'the checkout stays');
  assert.notEqual(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch stays with the commit');
  const items = e.json(['health', 'checkouts']).items;
  const it = items.find((x) => x.label === wt);
  assert.ok(it, JSON.stringify(items));
  assert.match(it.text, /holds changes that exist nowhere else: 1 commit/);
}));

// starts the first worker in the stand-in's restart mode and kills its wrapper alone, as a restart of the machine ends it while T3 keeps the thread
async function restartCut(e, t) {
  setup(e);
  presetTests(e);
  t.mode('restart work');
  addWork(e);
  e.ok(['_engine', '--once']);
  const log = logPath(e.dir, 'A1.log');
  await until('the worker\'s run started', () => fs.existsSync(log) && /"runId"/.test(agentLog(e, 1)));
  const started = of(e, 'agent.start')[0];
  process.kill(started.pid, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(started.pid));
  assert.deepEqual(of(e, 'agent.end'), [], 'SETUP: nothing recorded the end');
  return { thread: `workflow:run-minions-${writerOf(e)}-A1` };
}

function restartTrail(e, t) {
  const started = of(e, 'agent.start')[0];
  const events = e.events().slice(-60).map((x) => JSON.stringify(x).slice(0, 240));
  return [
    `the trail when the landing did not come, at ${new Date().toISOString()}; load ${loadavg().map((x) => x.toFixed(2)).join(' ')}`,
    started ? `the worker's wrapper, pid ${started.pid}: ${pidAlive(started.pid) ? 'alive' : 'gone'}` : 'no worker started',
    ...events,
    `sent to threads: ${JSON.stringify(sent(t).map((x) => ({ thread: x.thread, wait: x.wait })))}`,
    `T3 calls, last 20: ${JSON.stringify(t.calls().slice(-20))}`,
    `the worker's log, its last 1200 characters: ${agentLog(e, 1).slice(-1200)}`,
  ].join('\n');
}

test('t3-workflow: a worker whose wrapper a restart ended while T3 still has its thread is resumed in that thread: the thread is told to finish its brief and waited on, with no new agent and no lost end', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const { thread } = await restartCut(e, t);
  e.ok(['_engine', '--once']);
  const resumed = of(e, 'agent.resume');
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0].thread, thread);
  assert.equal(resumed[0].agent, of(e, 'agent.start')[0].id);
  assert.equal(of(e, 'agent.start').length, 1, 'no new agent');
  assert.ok(!of(e, 'agent.end').some((x) => x.state === 'lost'), 'no lost end');
  const worker = of(e, 'agent.start')[0].id;
  const end = () => of(e, 'agent.end').find((x) => x.agent === worker);
  await drive(e, () => e.json(['show', '1']).column === 'done' && end(), 'the landing').catch((err) => {
    throw new Error(`${err.message}\n\n${restartTrail(e, t)}`);
  });
  assert.ok(t.calls().some((c) => c.join(' ') === `thread send ${thread} - --wait --json`), 'the same thread is sent a message and waited on');
  assert.deepEqual(sent(t).map((x) => x.thread), [thread]);
  assert.match(sent(t)[0].message, /^Minions here\. The machine restarted while you worked/);
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'the same agent, its first attempt');
  assert.equal(end().state, 'done');
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 1, 'T3 started one thread for B1');
  assert.match(agentLog(e, 1), /^\{"minions":"resume","agent":"A1","thread":"workflow:run-minions-/m);
}));

test('t3-workflow: a worker whose wrapper a restart ended and whose thread T3 no longer has is lost, and a new agent is raised, as before', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const { thread } = await restartCut(e, t);
  fs.writeFileSync(path.join(t.state, `gone-${thread.replace(/^workflow:/, '')}`), '');
  await drive(e, () => of(e, 'agent.start').length >= 2, 'a new agent');
  assert.deepEqual(of(e, 'agent.resume'), []);
  assert.deepEqual(sent(t), [], 'no thread was sent a message');
  assert.equal(of(e, 'agent.end')[0].state, 'lost');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1, 2], 'a new agent');
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 2);
}));

test('t3-workflow: a worker that stopped on a question is told the answer in its own thread and goes on there: the plan holds no new worker, none starts, and its work lands', withEnv({}, async (e) => {
  const t = fakeT3(e);
  const first = await asked(e, t, 'ask');
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.deepEqual(e.json(['board']).next.filter((x) => x.label === 'B1').map((x) => [x.text, x.waits]), [['worker w1 goes on with B1 in its own thread', null]]);
  await drive(e, () => e.json(['show', '1']).column === 'done', 'the landing');
  assert.deepEqual(workers(e).map((a) => a.id), [first.id], 'no new worker');
  const [resumed] = of(e, 'agent.resume');
  assert.deepEqual([resumed.agent, resumed.again, resumed.answered], [first.id, true, [of(e, 'question')[0].id]]);
  assert.deepEqual(sent(t).map((x) => x.wait), [true]);
  assert.match(sent(t)[0].message, /^Minions here\. The question you stopped on is answered: Q1 ".*" is answered: "use sqlite"\. Your checkout and your commits are as you left them\./);
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 1, 'T3 started one thread for B1');
}));

test('t3-workflow: a worker whose thread T3 no longer has when its question is answered is written down as gone, and a new worker takes the batch', withEnv({}, async (e) => {
  const t = fakeT3(e);
  await asked(e, t, 'ask work');
  fs.writeFileSync(path.join(t.state, `gone-run-${t.starts()[0].key}`), '');
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.match(e.ok(['_engine', '--once']), /A1 worker w1: T3 no longer has its thread\n.*A\d+ worker w1 started on B1/);
  assert.deepEqual(of(e, 'agent.gone').map((x) => x.agent), [workers(e)[0].id]);
  assert.deepEqual(of(e, 'agent.resume'), []);
  assert.deepEqual(sent(t), [], 'no thread was sent a message');
  assert.equal(workers(e).length, 2, 'a new worker, on an attempt a question does not use up');
  await settle(e);
}));

test('t3-workflow: a batch that comes back on a red check goes on in the own thread of its worker; once that worker ended its turn without a change, the plan holds no start for it', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['set', 'checks.fast.cmd', script(e, 'red.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work-B1.txt') ? 1 : 0);\n"), '--words', 'w']);
  addWork(e);
  await drive(e, () => of(e, 'agent.resume').length === 1 && of(e, 'agent.end').length === 2, 'the told turn');
  const [resumed] = of(e, 'agent.resume');
  assert.deepEqual([resumed.agent, resumed.back], [workers(e)[0].id, 'red']);
  assert.match(sent(t)[0].message, /^Minions here\. B1 came back to you: landing check fast RED \(R\d+\)\. Your checkout/);
  for (let i = 0; i < 2; i++) e.ok(['_engine', '--once']);
  assert.equal(workers(e).length, 1, 'no new worker');
  assert.equal(of(e, 'agent.resume').length, 1, 'the return is told once');
  assert.deepEqual(e.json(['board']).next.filter((x) => x.label === 'B1').map((x) => x.waits), [NEWS_WAIT]);
}));

const DAY = 24 * 60 * 60 * 1000;

test('t3-workflow: a question answered after log.days reaches the worker in its own thread though the log of its day is gone, and no other worker starts', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  const first = await asked(e, t, 'ask');
  testClock.shift(15 * DAY);
  assert.match(e.ok(['show', 'A1']), /^its log went after 14 days$/m);
  e.ok(['answer', 'Q1', 'use sqlite']);
  await drive(e, () => e.json(['show', '1']).column === 'done', 'the landing');
  assert.deepEqual(workers(e).map((a) => a.id), [first.id], 'no new worker');
  assert.equal(sent(t).length, 1);
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 1, 'T3 started one thread for B1');
}));

async function removedOnceClean(e, before = () => {}) {
  const t = fakeT3(e);
  fakeDocker(e);
  setup(e);
  presetTests(e);
  t.mode('dirty idle');
  addWork(e);
  const wt = checkoutOf(e, `minions-${writerOf(e)}-A1`);
  await untilFirstEnd(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  before();
  testClock.shift(15 * DAY);
  assert.match(e.ok(['show', 'A1']), /^its log went after 14 days$/m);
  fs.rmSync(path.join(wt, 'notes.txt'));
  e.ok(['engine', 'on', '--words', 'go on']);
  assert.equal(fs.existsSync(wt), false);
}

test('t3-workflow: a T3 checkout that stayed for uncommitted changes is removed once it is clean, also after the log of its agent went', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => removedOnceClean(e)));

test('t3-workflow: a checkout in the product of a board at the top of its repository is removed once it is clean after the log of its agent went, also where the folder of the product was never recorded', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => removedOnceClean(e, () => {
  e.ok(['cancel', 'B1', '--why', 'another way']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'repos.json'));
})));

test('t3-workflow: the log of an agent still at work stays past log.days, with the run it works in', { skip: (PROCESSES && 'the clock lives in the memory of the test process') || process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('restart work');
  addWork(e);
  e.ok(['_engine', '--once']);
  await until('the worker\'s run started', () => fs.existsSync(logPath(e.dir, 'A1.log')) && /"runId"/.test(agentLog(e, 1)));
  testClock.shift(15 * DAY);
  assert.match(e.ok(['show', 'A1']), /^log:$/m);
  e.ok(['cancel', 'B1', '--why', 'done with the test']);
}));
