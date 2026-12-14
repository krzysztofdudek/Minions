import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, PATIENCE, TOOL } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';
import { buildArgv, promptInput } from '../lib/runners.mjs';
import { WORKFLOW_SOURCE } from '../lib/t3flow.mjs';
import { readMessages } from '../lib/agentlog.mjs';
import { fakeT3, drive, agentLog, presetTests } from './t3-workflow-kit.mjs';

test('t3-workflow: the preset writes the waiter, the workflow file and the templates; the waiter gets the prompt on standard input', withEnv({}, (e) => {
  const t = fakeT3(e);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const out = e.ok(['runner', 'preset', 't3-workflow', '--words', 'T3 runs the agents as workflow steps']);
  assert.match(out, /^the workflow .*minions-agent\.ts starts each agent as a step, so its thread stays off T3's thread list/m);
  assert.match(out, /runner t3-workflow set for worker, reviewer, lead: .* · usage none · output t3-json · session remote · dispatch\.bring on · not yet verified on the platform$/m);
  assert.equal(fs.readFileSync(path.join(t.workflows, 'minions-agent.ts'), 'utf8'), WORKFLOW_SOURCE);
  assert.match(WORKFLOW_SOURCE, /yield\* agent\("work", \{/);
  const config = e.json(['config']);
  for (const r of ['worker', 'reviewer', 'lead']) {
    assert.equal(config[`runner.${r}.cmd`], PRESETS['t3-workflow'].cmd);
    assert.equal(config[`runner.${r}.stop`], 't3 workflow cancel {run} --reason "stopped by Minions"');
  }
  assert.equal(config['dispatch.bring'], true);
  assert.equal(PRESETS.t3.cmd, 'minions _t3-thread {repo} --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title}', 'the t3 preset stays as it is');
  const argv = buildArgv(PRESETS['t3-workflow'].cmd, { repo: '/r', ref: 'main', title: 'B3 - worker w3', model: 'claude-haiku-5-5', provider: 'claudeAgent', options: ['effort=low'], agent: 'abcd1234-A7' });
  assert.deepEqual(argv, ['minions', '_t3-workflow', '/r', '--provider', 'claudeAgent', '--model', 'claude-haiku-5-5', '--option', 'effort=low', '--ref', 'main', '--title', 'B3 - worker w3', '--key', 'minions-abcd1234-A7']);
  assert.equal(promptInput(PRESETS['t3-workflow'].cmd, 'You are a Minions worker.'), 'You are a Minions worker.');
  e.ok(['runner', 'preset', 't3', '--words', 'back to the thread runner']);
  assert.ok(!e.json(['config'])['runner.worker.stop'], 'a preset that stops nothing clears the stop command');
}));

test('t3-workflow: the engine raises a worker as a workflow step, gets its reply, and lands its work', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const [start] = t.starts();
  assert.equal(start.key, `minions-${writer}-A1`);
  assert.equal(start.payload.project, e.dir);
  assert.equal(start.payload.ref, 'main');
  assert.equal(start.payload.title, 'B1 - worker w1');
  assert.equal(start.payload.provider, 'claudeAgent');
  assert.match(start.payload.model, /^claude-/);
  assert.deepEqual(start.payload.options.map((o) => o.id), ['effort']);
  assert.match(start.payload.prompt, /^You are a Minions worker\. In your own checkout of .*, run: node \S+ brief B1\./);
  assert.ok(start.payload.prompt.includes(`run: ${TOOL} brief B1.`), start.payload.prompt);
  assert.ok(!t.calls().some((c) => c[0] === 'thread' && c[1] !== 'show' && c[1] !== 'list'), 'no thread is started outside a workflow');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends');
  assert.equal(end.length, 1);
  assert.equal(end[0].text, 'reported B1');
  assert.match(end[0].title, /^completed · thread workflow:run-minions-/);
  const [ad] = of(e, 'batch.adopt');
  assert.equal(ad.branch, 'make-it');
  assert.ok(!fs.existsSync(ad.worktree), 'the adopted worktree goes with the landing');
  assert.equal(git(e.dir, 'branch', '--list', ad.branch), '');
  const watch = path.join(e.dir, '.minions', 'local', 't3-watch');
  assert.deepEqual(fs.existsSync(watch) ? fs.readdirSync(watch) : [], [], 'the copy of T3 lists goes with the waiter');
}));

test('t3-workflow: a worker whose run T3 ended while its thread still waits or works gets no second worker; its attempt ends with the thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2 && !of(e, 'agent.end').length) {
    if (Date.now() > deadline) throw new Error('the run never ended');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  for (let i = 0; i < 3; i++) e.ok(['_engine', '--once']);
  assert.equal(of(e, 'agent.start').length, 1, 'no second worker while the first one\'s thread waits');
  assert.deepEqual(of(e, 'agent.end'), []);
  assert.equal(t.starts().length, 1);
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1]);
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends');
  assert.equal(end.length, 1);
  assert.equal(end[0].text, 'reported B1', 'the attempt ends with the thread\'s last word, not the turn the run ended on');
}));

test('t3-workflow: a worker whose time limit is up while its thread still works stays at work, its run is not cancelled and no second worker starts; it ends at the limit once the thread does', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  // the limit must outlast a slow workflow start: the run is logged only once the start has printed it, and a shorter limit ends the worker before then
  e.ok(['set', 'runner.worker.timeout', '20', '--words', 'a limit that outlasts a slow start']);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const log = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  const over = () => fs.existsSync(log) && /^minions: the time limit is up, but its thread in T3 still works/m.test(agentLog(e, 1));
  const deadline = Date.now() + PATIENCE;
  while (!over()) {
    if (Date.now() > deadline) throw new Error(`the time limit never ran out: ${fs.existsSync(log) ? agentLog(e, 1) : 'no log'}`);
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.match(agentLog(e, 1), /^minions: stopped after 20 s \(timeout\)$/m);
  for (let i = 0; i < 3; i++) e.ok(['_engine', '--once']);
  assert.deepEqual(of(e, 'agent.end'), [], 'the worker stays at work while its thread does');
  assert.equal(of(e, 'agent.start').length, 1, 'no second worker in the checkout the thread still works in');
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'the run that ended is not cancelled, so its log does not hide the thread');
  assert.match(e.run(['stop', 'A1', '--words', 'stop it']).err, /^minions: A1 is not stopped: its run in T3 has ended, but its thread still works/m);
  assert.equal(agentLog(e, 1).match(/the time limit is up/g).length, 1, 'the log says it once');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.equal(of(e, 'agent.end')[0].state, 'timeout');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no second worker');
}));
