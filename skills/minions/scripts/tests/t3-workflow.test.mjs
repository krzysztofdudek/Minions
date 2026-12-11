import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, git, PATIENCE, TOOL, SCRIPT, track, until, explainFailure } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { S, setup, of, settle } from './engine-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';
import { buildArgv, promptInput } from '../lib/runners.mjs';
import { WORKFLOW_SOURCE } from '../lib/t3flow.mjs';
import { readMessages } from '../lib/agentlog.mjs';
import { createHash } from 'node:crypto';

const OFF = 'Workflows are off on this server. Turn them on in its Settings → Labs → Workflows, or without a desktop, set "workflowsEnabled": true in userdata/settings.json in its T3 home (~/.t3 by default).';

// a stand-in for T3's command line: its workflow subcommands and thread show answer as T3 0.1.13 does, and an agent step does the work of a Minions agent in a worktree of its own
const FAKE = (state) => `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const state = ${JSON.stringify(state)};
const args = process.argv.slice(2);
const flag = (k) => args[args.indexOf(k) + 1];
fs.appendFileSync(path.join(state, 'calls.jsonl'), JSON.stringify(args) + '\\n');
const said = (text) => { process.stderr.write(text + '\\n'); process.exit(1); };
if (fs.existsSync(path.join(state, 'off'))) said(${JSON.stringify(OFF)});
const modes = fs.existsSync(path.join(state, 'mode')) ? fs.readFileSync(path.join(state, 'mode'), 'utf8').trim().split(' ') : ['work'];
const file = (id) => path.join(state, id + '.json');
const thread = (id) => path.join(state, 'thread-' + id + '.json');
// the folder T3 names a thread's checkout, t3-<8 hex>-<16 hex>
const tname = (id) => { const h = createHash('sha256').update(id).digest('hex'); return 't3-' + h.slice(0, 8) + '-' + h.slice(8, 24); };
const m = (dir, ...a) => spawnSync(process.execPath, [${S}, ...a], { cwd: dir, encoding: 'utf8' });
const work = (label, dir) => {
  if (label.startsWith('B')) {
    fs.writeFileSync(path.join(dir, 'work-' + label + '.txt'), 'x\\n');
    spawnSync('git', ['-C', dir, 'add', '-A']);
    spawnSync('git', ['-C', dir, 'commit', '-q', '-m', 'work ' + label]);
    m(dir, 'report', label, '--done', 'all', '--note', 'see the file');
  } else if (label.startsWith('V')) {
    fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
    m(dir, 'verdict', label);
  } else m(dir, 'lead', label, '--note', 'nothing to decide');
  return 'reported ' + label;
};
const run = (id, more) => ({ runId: id, workflow: 'minions-agent', version: 1, status: 'running', detail: null, result: null, startedAt: new Date().toISOString(), ...more });
const [, sub] = args;
// a test that writes gone-<run id> makes T3 lose that run's thread
const gone = (id) => fs.existsSync(path.join(state, 'gone-' + id));
if (args[0] === 'thread' && sub === 'send') {
  // a message to a thread: one that waits for it does its work then, and with --wait the answer is the turn's end
  const id = args[2].replace(/^workflow:/, '');
  if (!fs.existsSync(file(id)) || gone(id)) said('Thread ' + args[2] + ' was not found.');
  fs.appendFileSync(path.join(state, 'sent.jsonl'), JSON.stringify({ thread: args[2], message: fs.readFileSync(0, 'utf8') }) + '\\n');
  const t = fs.existsSync(thread(id)) ? JSON.parse(fs.readFileSync(thread(id), 'utf8')) : {};
  const reply = t.label && !t.text ? work(t.label, t.dir) : 'nothing left to do';
  fs.writeFileSync(thread(id), JSON.stringify({ ...t, text: reply }));
  process.stdout.write(JSON.stringify({ threadId: args[2], runId: 'run:thread:' + encodeURIComponent(args[2]) + ':ordinal:2', status: 'completed', reply, error: null }) + '\\n');
} else if (args[0] === 'thread' && sub === 'show') {
  const id = args[2].replace(/^workflow:/, '');
  const r = fs.existsSync(file(id)) ? JSON.parse(fs.readFileSync(file(id), 'utf8')) : null;
  if (!r || gone(id)) said('Thread ' + args[2] + ' was not found.');
  let t = fs.existsSync(thread(id)) ? JSON.parse(fs.readFileSync(thread(id), 'utf8')) : { text: r.result?.reply };
  if (t.label && !t.text && fs.existsSync(path.join(state, 'release'))) {
    t = { ...t, text: work(t.label, t.dir) };
    fs.writeFileSync(thread(id), JSON.stringify(t));
  }
  if (t.hold && !t.text && fs.existsSync(path.join(state, 'release'))) {
    t = { ...t, text: 'released' };
    fs.writeFileSync(thread(id), JSON.stringify(t));
  }
  const lingers = (!!t.label || !!t.hold) && !t.text;
  const dir = path.join(state, 'worktrees', tname(id));
  // a lead's answer sent to the thread starts its next run: a test writes that run to continue-<run id>.json, as T3 would start it
  const next = path.join(state, 'continue-' + id + '.json');
  const cont = fs.existsSync(next) ? JSON.parse(fs.readFileSync(next, 'utf8')) : null;
  const thisRun = (n) => 'run:thread:' + encodeURIComponent(args[2]) + ':ordinal:' + n;
  const runId = thisRun(cont ? 2 : 1);
  const stamp = path.join(state, 'at-' + id);
  const updatedAt = cont ? cont.at : fs.existsSync(stamp) ? fs.readFileSync(stamp, 'utf8').trim() : new Date().toISOString();
  const working = !!cont && cont.active;
  const status = working ? 'running' : lingers ? 'waiting' : 'completed';
  const messages = [{ role: 'assistant', runId: thisRun(1), text: lingers ? r.result?.reply ?? null : t.text }];
  if (cont) messages.push({ role: 'assistant', runId, text: cont.text });
  process.stdout.write(JSON.stringify({ thread: { threadId: args[2], status, activeRunId: working ? runId : null, latestRunId: runId, updatedAt, blockedOnThreadWait: false, pendingBackgroundTasks: lingers || working ? [{ id: 'checks' }] : [], worktreePath: fs.existsSync(dir) ? dir : null, branch: 't3/' + id }, messages, error: null }) + '\\n');
} else if (args[0] === 'workflow' && sub === 'list') {
  const runs = fs.readdirSync(state).filter((f) => /^run-.*\\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(state, f), 'utf8')));
  process.stdout.write(JSON.stringify(runs) + '\\n');
} else if (args[0] === 'thread' && sub === 'list') {
  // each workflow thread as its own thread show gives it: the same answers, the same changes when a thread is released or continued
  const threads = fs.readdirSync(state).filter((f) => /^run-.*\\.json$/.test(f)).map((f) => JSON.parse(spawnSync(process.execPath, [process.argv[1], 'thread', 'show', 'workflow:' + f.slice(0, -5), '--json', '--messages', '10'], { encoding: 'utf8' }).stdout).thread);
  process.stdout.write(JSON.stringify(threads) + '\\n');
} else if (sub === 'start') {
  if (!fs.existsSync(path.join(process.env.T3CODE_WORKFLOWS, args[2] + '.ts'))) said('No workflow named ' + args[2] + ' is registered.');
  const id = 'run-' + flag('--key');
  const n = fs.readdirSync(state).filter((f) => f.startsWith('run-')).length;
  const mode = modes[Math.min(n, modes.length - 1)];
  const p = JSON.parse(flag('--input'));
  let end = { status: 'running' };
  if (mode === 'work' || mode === 'linger') {
    const label = p.prompt.match(/brief ([BVL]\\d+)/)[1];
    const dir = path.join(state, 'worktrees', tname(id));
    spawnSync('git', ['-C', p.project, 'worktree', 'add', '-q', '-b', 't3/' + id, dir, p.ref]);
    m(dir, 'brief', label);
    if (mode === 'linger') {
      fs.writeFileSync(thread(id), JSON.stringify({ label, dir }));
      end = { status: 'completed', result: { reply: 'I wait for the checks I started and finish then', threadId: 'workflow:' + id } };
    } else end = { status: 'completed', result: { reply: work(label, dir), threadId: 'workflow:' + id } };
  }
  // a step that leaves its checkout behind, as a thread that did no batch work does: it holds nothing, or something T3 must not lose
  if (mode === 'idle' || mode === 'dirty' || mode === 'committed' || mode === 'hold') {
    const dir = path.join(state, 'worktrees', tname(id));
    spawnSync('git', ['-C', p.project, 'worktree', 'add', '-q', '-b', 't3/' + id, dir, p.ref]);
    if (mode === 'dirty') fs.writeFileSync(path.join(dir, 'notes.txt'), 'half a thought\\n');
    if (mode === 'committed') {
      fs.writeFileSync(path.join(dir, 'made.txt'), 'x\\n');
      spawnSync('git', ['-C', dir, 'add', '-A']);
      spawnSync('git', ['-C', dir, 'commit', '-q', '-m', 'a commit only this checkout holds']);
    }
    if (mode === 'hold') fs.writeFileSync(thread(id), JSON.stringify({ hold: true, dir }));
    end = { status: 'completed', result: { reply: mode === 'hold' ? 'I wait until the owner releases the thread' : 'nothing to do', threadId: 'workflow:' + id } };
  }
  // a step whose thread took its brief and works until it is told to finish, as a thread does that a restart of the machine cut off
  if (mode === 'restart') {
    const label = p.prompt.match(/brief ([BVL]\\d+)/)[1];
    const dir = path.join(state, 'worktrees', tname(id));
    spawnSync('git', ['-C', p.project, 'worktree', 'add', '-q', '-b', 't3/' + id, dir, p.ref]);
    m(dir, 'brief', label);
    fs.writeFileSync(thread(id), JSON.stringify({ label, dir }));
  }
  // a step at work in its checkout until it is stopped: its run names its thread only in its step
  if (mode === 'stuck') {
    const dir = path.join(state, 'worktrees', tname(id));
    spawnSync('git', ['-C', p.project, 'worktree', 'add', '-q', '-b', 't3/' + id, dir, p.ref]);
  }
  if (mode === 'fail-then-off') fs.writeFileSync(path.join(state, 'off'), '');
  if (mode === 'fail' || mode === 'fail-then-off') end = { status: 'paused', detail: 'work: the provider refused the model' };
  if (mode === 'cancelled') end = { status: 'cancelled', detail: 'the owner cancelled it' };
  if (mode === 'limit') end = { status: 'paused', detail: 'work: Claude API rate limit reached. Try again later.' };
  fs.writeFileSync(file(id), JSON.stringify(run(id, end)));
  process.stdout.write(JSON.stringify({ run: run(id), steps: [] }) + '\\n');
} else if (sub === 'show') {
  if (!fs.existsSync(file(args[2]))) said('Workflow run ' + args[2] + ' was not found.');
  process.stdout.write(JSON.stringify({ run: JSON.parse(fs.readFileSync(file(args[2]), 'utf8')), steps: [{ name: 'work', kind: 'agent', threadId: 'workflow:' + args[2] }] }) + '\\n');
} else if (sub === 'cancel') {
  const r = JSON.parse(fs.readFileSync(file(args[2]), 'utf8'));
  fs.writeFileSync(file(args[2]), JSON.stringify({ ...r, status: 'cancelled', detail: flag('--reason') }));
  process.stdout.write(JSON.stringify({ run: r, steps: [] }) + '\\n');
} else said('the stand-in does not know ' + args.join(' '));
`;

function fakeT3(e) {
  const state = path.join(e.base, 't3');
  const bin = path.join(e.base, 't3bin');
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const main = path.join(bin, 't3.mjs');
  fs.writeFileSync(main, FAKE(state));
  fs.writeFileSync(path.join(bin, 't3'), `#!/bin/sh\nexec "${process.execPath}" "${main}" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 't3.cmd'), `@"${process.execPath}" "${main}" %*\n`);
  const workflows = path.join(e.base, 'workflows');
  e.fixed = { ...e.fixed, PATH: [e.env().PATH.split(path.delimiter)[0], bin, process.env.PATH].join(path.delimiter), T3CODE_WORKFLOWS: workflows };
  const t = {
    state, workflows,
    off: (on = true) => (on ? fs.writeFileSync(path.join(state, 'off'), '') : fs.rmSync(path.join(state, 'off'), { force: true })),
    mode: (m) => fs.writeFileSync(path.join(state, 'mode'), m),
    calls: () => (fs.existsSync(path.join(state, 'calls.jsonl')) ? fs.readFileSync(path.join(state, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
  };
  t.starts = () => t.calls().filter((c) => c[1] === 'start').map((c) => ({ key: c[c.indexOf('--key') + 1], payload: JSON.parse(c[c.indexOf('--input') + 1]) }));
  return t;
}

async function drive(e, until, what) {
  const deadline = Date.now() + PATIENCE;
  while (!until()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen: ${e.ok(['next'])}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
}

const agentLog = (e, no) => fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', `A${no}.log`), 'utf8');
const waits = (e) => e.json(['health', 'waits']).items;

// a board's watch looks at T3 every 30 seconds; the tests look every five, the interval the watch had before its copies, so the suite asks T3 as often as before
const presetTests = (e) => {
  e.ok(['runner', 'preset', 't3-workflow', '--words', 'T3 runs the agents as workflow steps']);
  for (const role of ['worker', 'reviewer', 'lead']) e.ok(['set', `runner.${role}.cmd`, `${PRESETS['t3-workflow'].cmd} --every 5`, '--words', 'a test watches T3 every five seconds']);
};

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
  assert.equal(PRESETS.t3.cmd, 't3 thread start {repo} - --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title} --wait --json', 'the t3 preset stays as it is');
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
  assert.match(ad.branch, /^t3\/run-minions-/);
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
    await new Promise((r) => setTimeout(r, 200));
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
  e.ok(['set', 'runner.worker.timeout', '2', '--words', 'a short limit']);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const log = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  const over = () => fs.existsSync(log) && /^minions: the time limit is up, but its thread in T3 still works/m.test(agentLog(e, 1));
  const deadline = Date.now() + PATIENCE;
  while (!over()) {
    if (Date.now() > deadline) throw new Error(`the time limit never ran out: ${fs.existsSync(log) ? agentLog(e, 1) : 'no log'}`);
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.match(agentLog(e, 1), /^minions: stopped after 2 s \(timeout\)$/m);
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

test('t3-workflow: an engine killed with SIGKILL while a worker\'s thread still works leaves the worker to the next engine, which takes it up and lands its work with no second worker', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const first = track(spawn(process.execPath, [SCRIPT, '_engine'], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the engine looks at the worker\'s waiting thread', () => shows() >= 1);
  const exited = new Promise((resolve) => first.once('exit', resolve));
  first.kill('SIGKILL');
  await exited;
  assert.deepEqual(of(e, 'agent.end'), [], 'the worker did not end with the engine');
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'the worker\'s run is not cancelled');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no second worker');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 1, 'B1\'s worker is started in T3 once');
}));

test('t3-workflow: stopping a worker whose run has ended while its thread still works is refused, and the worker ends with its thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  const r = e.run(['stop', 'A1', '--words', 'stop it']);
  assert.equal(r.code, 1, 'the stop is refused, not reported as done');
  assert.match(r.err, /^minions: A1 is not stopped: its run in T3 has ended, but its thread still works/m);
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'a run that has ended is not cancelled');
  assert.deepEqual(of(e, 'agent.end'), [], 'the worker goes on');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no second worker');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends');
  assert.equal(end.length, 1);
  assert.equal(end[0].text, 'reported B1');
}));

test('t3-workflow: cancelling a batch whose worker\'s run has ended while its thread still works says so, and keeps the worker running and its checkout until the thread ends', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  e.ok(['engine', 'off', '--words', 'by hand']);
  const [ad] = of(e, 'batch.adopt');
  const stays = () => {
    assert.ok(fs.existsSync(ad.worktree), 'the checkout the thread works in stays');
    assert.notEqual(git(e.dir, 'branch', '--list', ad.branch), '', 'its branch stays');
  };
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.match(out, /^B1 cancelled: cards 1 back in Ready$/m);
  assert.doesNotMatch(out, /^A1 stopped/m);
  assert.match(out, /^A1 is not stopped: .* its thread still works, .* stop its thread in T3; A1 ends when the thread does$/m);
  assert.match(out, /^the worktree .* and the branch t3\/run-minions-.* stay: B1 still has A1 at work; /m);
  assert.equal(of(e, 'batch.cancel').length, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'a run that has ended is not cancelled');
  stays();
  assert.match(e.ok(['tidy']), /^B1 cancelled: kept the worktree and the branch .*: A1 is still at work$/m);
  stays();
  e.ok(['next']);
  assert.deepEqual(of(e, 'agent.end'), []);
  assert.equal(e.json(['show', 'A1']).state, 'running');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  const ended = Date.now() + PATIENCE;
  while (!of(e, 'agent.end').length) {
    if (Date.now() > ended) throw new Error('the worker never ended after its thread');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.match(e.ok(['tidy']), /^B1 cancelled: removed the worktree and the branch /m);
  assert.ok(!fs.existsSync(ad.worktree));
}));

test('t3-workflow: cancelling a batch whose worker\'s run has not ended stops the worker and cancels its run', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hang');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  const deadline = Date.now() + PATIENCE;
  while (!/"runId"/.test(fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log')) ? agentLog(e, 1) : '')) {
    if (Date.now() > deadline) throw new Error('the run never started');
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^A1 stopped: it worked on B1, which is cancelled$/m);
  assert.deepEqual(t.calls().filter((c) => c[1] === 'cancel').map((c) => c[2]), [`run-${t.starts()[0].key}`]);
  assert.equal(of(e, 'agent.end')[0].state, 'lost');
  await settle(e);
}));

test('t3-workflow: a failed or cancelled run is a failed attempt with T3\'s reason; a paused one is cancelled so T3 does not run it again', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  t.mode('fail cancelled');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => of(e, 'agent.end').length >= 2, 'the second end');
  assert.deepEqual(of(e, 'agent.end').slice(0, 2).map((x) => x.state), ['failed', 'failed']);
  const [first, second] = [1, 2].map((no) => readMessages('t3-json', agentLog(e, no)).items.filter((m) => m.kind === 'ends').pop());
  assert.equal(first.text, 'work: the provider refused the model');
  assert.match(first.title, /^paused/);
  assert.equal(second.text, 'the owner cancelled it');
  const cancels = t.calls().filter((c) => c[1] === 'cancel');
  assert.equal(cancels.length, 1, 'only the paused run is cancelled');
  assert.equal(cancels[0][2], `run-${t.starts()[0].key}`);
  assert.equal(new Set(t.starts().slice(0, 2).map((s) => s.key)).size, 2, 'each attempt is a run of its own');
  assert.deepEqual(of(e, 'agent.start').slice(0, 2).map((a) => a.attempt), [1, 2]);
}));

test('t3-workflow: a usage limit in T3\'s reason is no attempt', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('limit');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => of(e, 'agent.end').length >= 1, 'the end');
  const [end] = of(e, 'agent.end');
  assert.equal(end.state, 'limit');
  assert.match(end.limit, /^Claude API rate limit reached/);
}));

test('t3-workflow: stopping an agent cancels its run in T3', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hang cancelled');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  const deadline = Date.now() + PATIENCE;
  while (!/"runId"/.test(fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log')) ? agentLog(e, 1) : '')) {
    if (Date.now() > deadline) throw new Error('the run never started');
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['stop', 'A1', '--words', 'stop it']);
  const cancels = t.calls().filter((c) => c[1] === 'cancel');
  assert.deepEqual(cancels.map((c) => c.slice(0, 5)), [['workflow', 'cancel', `run-${t.starts()[0].key}`, '--reason', 'stopped by Minions']]);
  assert.equal(of(e, 'agent.end')[0].state, 'lost');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends').pop();
  assert.match(end.title, /^cancelled/);
  e.ok(['_engine', '--once']);
  assert.equal(t.calls().filter((c) => c[1] === 'cancel').length, 1, 'a run is cancelled once');
  await settle(e);
}));

test('t3-workflow: a worker whose thread changed in the last ten minutes is never reported silent, however small agent.silent is; a thread quiet for longer is', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hold');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  const stamp = path.join(t.state, 'at-run-' + t.starts()[0].key);
  fs.writeFileSync(stamp, new Date(Date.now() - 5 * 60000).toISOString());
  assert.deepEqual(waits(e), [], 'a thread that changed five minutes ago is not silent');
  fs.writeFileSync(stamp, new Date(Date.now() - 30 * 60000).toISOString());
  // health waits runs inside this test's own process, which keeps T3's answer about a thread for one watch interval; the runner sets that interval to five seconds
  await new Promise((r) => setTimeout(r, 5100));
  const [w] = waits(e);
  assert.equal(w.kind, 'silent');
  assert.match(w.text, /^A1 \(worker on B1\) silent for /);
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => of(e, 'agent.end').length === 1, 'the thread ended');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
}));

test('t3-workflow: a lead\'s answer that continues a worker\'s thread in a new run is followed: the log shows that run, the thread\'s last change is the agent\'s silence, and a stop is refused while it works', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hold');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  const key = t.starts()[0].key;
  fs.writeFileSync(path.join(t.state, 'at-run-' + key), new Date(Date.now() - 30 * 60000).toISOString());
  const continued = path.join(t.state, 'continue-run-' + key + '.json');
  fs.writeFileSync(continued, JSON.stringify({ at: new Date().toISOString(), active: true, text: 'Two checks still fail' }));
  const last = e.json(['log', 'A1']).items.at(-1);
  assert.deepEqual([last.kind, last.title, last.text], ['says', 'run 2 · running', 'Two checks still fail']);
  assert.deepEqual(waits(e), [], 'the second run changed the thread just now, so the agent is not silent');
  const r = e.run(['stop', 'A1', '--words', 'stop it']);
  assert.equal(r.code, 1, 'the stop is refused while the second run works');
  assert.match(r.err, /^minions: A1 is not stopped: its run in T3 has ended, but its thread still works/m);
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'the run that ended is not cancelled');
  fs.writeFileSync(continued, JSON.stringify({ at: new Date().toISOString(), active: false, text: 'Both pass now' }));
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => of(e, 'agent.end').length === 1, 'the thread ended');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends').pop();
  assert.equal(end.text, 'Both pass now', 'the attempt ends with the last words of the second run');
}));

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

test('t3-workflow: a batch whose workflows went off after its first attempt gets no new agent; the owner is asked once', withEnv({}, async (e) => {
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
  const asked = of(e, 'question');
  assert.equal(asked.length, 1);
  assert.match(asked[0].detail, /the worker runner starts agents as T3 workflows, and they are off: T3 says "Workflows are off/);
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
const writerOf = (e) => fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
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

const addWork = (e) => e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);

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
    await new Promise((r) => setTimeout(r, 200));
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
  while (!/"runId"/.test(fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log')) ? agentLog(e, 1) : '')) {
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
  assert.equal(e.json(['show', 'B1']).branch, `t3/run-${key}`, 'SETUP: the open batch carries the branch of the checkout');
  e.ok(['engine', 'on', '--words', 'go on']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.ok(fs.existsSync(wt), 'the checkout of the open batch stays');
  assert.deepEqual(finalOf(e, 1), [], 'nothing about the checkout is written off while the batch is open');
  fs.rmSync(path.join(t.state, `run-${key}.json`));
  e.ok(['cancel', 'B1', '--why', 'not now']);
  e.ok(['engine', 'on', '--words', 'go on again']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  assert.equal(fs.existsSync(wt), false, 'the checkout goes once the batch has ended');
  assert.equal(git(e.dir, 'branch', '--list', `t3/run-${key}`), '', 'its branch goes with it');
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
  const log = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  await until('the worker\'s run started', () => fs.existsSync(log) && /"runId"/.test(agentLog(e, 1)));
  const started = of(e, 'agent.start')[0];
  process.kill(started.pid, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(started.pid));
  assert.deepEqual(of(e, 'agent.end'), [], 'SETUP: nothing recorded the end');
  return { thread: `workflow:run-minions-${writerOf(e)}-A1` };
}

const sent = (t) => (fs.existsSync(path.join(t.state, 'sent.jsonl')) ? fs.readFileSync(path.join(t.state, 'sent.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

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
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.ok(t.calls().some((c) => c.join(' ') === `thread send ${thread} - --wait --json`), 'the same thread is sent a message and waited on');
  assert.deepEqual(sent(t).map((x) => x.thread), [thread]);
  assert.match(sent(t)[0].message, /^Minions here\. The machine restarted while you worked/);
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'the same agent, its first attempt');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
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
