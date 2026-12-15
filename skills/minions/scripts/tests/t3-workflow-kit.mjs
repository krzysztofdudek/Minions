import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, PATIENCE, until } from './helpers.mjs';
import { S, setup, of, settle } from './engine-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';

export const OFF = 'Workflows are off on this server. Turn them on in its Settings → Labs → Workflows, or without a desktop, set "workflowsEnabled": true in userdata/settings.json in its T3 home (~/.t3 by default).';

// a stand-in for T3's command line: its workflow subcommands and thread show answer as T3 0.1.13 does, and an agent step does the work of a Minions agent in a worktree of its own
export const FAKE = (state) => `import fs from 'node:fs';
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
  const message = fs.readFileSync(0, 'utf8');
  fs.appendFileSync(path.join(state, 'sent.jsonl'), JSON.stringify({ thread: args[2], message, wait: args.includes('--wait') }) + '\\n');
  const t = fs.existsSync(thread(id)) ? JSON.parse(fs.readFileSync(thread(id), 'utf8')) : {};
  // asked to stop, a thread at work commits what it has and ends its turn without a report: its run ends with it
  if (/^Minions here\\. The board's agents are being stopped/.test(message) && t.label && !t.text && !t.stopped) {
    if (t.label.startsWith('B')) {
      fs.writeFileSync(path.join(t.dir, 'half-' + t.label + '.txt'), 'half done\\n');
      spawnSync('git', ['-C', t.dir, 'add', '-A']);
      spawnSync('git', ['-C', t.dir, 'commit', '-q', '-m', 'work in progress: stopped by the owner']);
    }
    fs.writeFileSync(thread(id), JSON.stringify({ ...t, stopped: true }));
    const r = JSON.parse(fs.readFileSync(file(id), 'utf8'));
    fs.writeFileSync(file(id), JSON.stringify({ ...r, status: r.status === 'running' ? 'completed' : r.status, result: { reply: 'stopped as asked', threadId: args[2] } }));
    process.stdout.write(JSON.stringify({ threadId: args[2], runId: 'run:thread:' + encodeURIComponent(args[2]) + ':ordinal:2', delivery: 'queued' }) + '\\n');
    process.exit(0);
  }
  if (t.stopped) fs.writeFileSync(thread(id), JSON.stringify({ ...t, stopped: false }));
  const reply = t.label && (!t.text || t.ask) ? work(t.label, t.dir) : 'nothing left to do';
  fs.writeFileSync(thread(id), JSON.stringify({ ...t, text: reply, ask: false }));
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
  const lingers = (!!t.label || !!t.hold) && !t.text && !t.stopped;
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
  const messages = [{ role: 'assistant', runId: thisRun(1), text: lingers ? r.result?.reply ?? null : t.text ?? (t.stopped ? 'stopped as asked' : null) }];
  if (cont) messages.push({ role: 'assistant', runId, text: cont.text });
  process.stdout.write(JSON.stringify({ thread: { threadId: args[2], status, activeRunId: working ? runId : null, latestRunId: runId, updatedAt, blockedOnThreadWait: false, pendingBackgroundTasks: lingers || working ? [{ id: 'checks' }] : [], worktreePath: fs.existsSync(dir) ? dir : null, branch: 't3/' + id }, messages, error: null }) + '\\n');
} else if (args[0] === 'workflow' && sub === 'list') {
  const runs = fs.readdirSync(state).filter((f) => /^run-.*\\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(state, f), 'utf8')));
  process.stdout.write(JSON.stringify(runs) + '\\n');
} else if (args[0] === 'thread' && sub === 'list') {
  // each workflow thread as its own thread show gives it: the same answers, the same changes when a thread is released or continued
  const threads = fs.readdirSync(state).filter((f) => /^run-.*\\.json$/.test(f)).map((f) => JSON.parse(spawnSync(process.execPath, [process.argv[1], 'thread', 'show', 'workflow:' + f.slice(0, -5), '--json', '--messages', '10'], { encoding: 'utf8' }).stdout).thread);
  process.stdout.write(JSON.stringify(threads) + '\\n');
} else if (args[0] === 'thread' && sub === 'start') {
  // a thread started without --wait: T3 prints its id at once, and its agent works on in its own worktree; in restart mode it works until it is told to finish
  const n = fs.readdirSync(state).filter((f) => /^plain-\\d+\\.json$/.test(f)).length;
  const id = 'plain-' + (n + 1);
  const mode = modes[Math.min(n, modes.length - 1)];
  const prompt = fs.readFileSync(0, 'utf8');
  const label = prompt.match(/brief ([BVL]\\d+)/)[1];
  const dir = path.join(state, 'worktrees', tname(id));
  spawnSync('git', ['-C', args[2], 'worktree', 'add', '-q', '-b', 't3/' + id, dir, flag('--worktree')]);
  m(dir, 'brief', label);
  fs.writeFileSync(file(id), JSON.stringify(run(id, { status: 'completed', result: { reply: null, threadId: id } })));
  fs.writeFileSync(thread(id), JSON.stringify(mode === 'restart' ? { label, dir } : { label, dir, text: work(label, dir) }));
  process.stdout.write(JSON.stringify({ threadId: id, runId: 'run:thread:' + id + ':ordinal:1' }) + '\\n');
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
  // a step whose worker stops on a question and ends its turn: told the answer in its thread, it does the work then
  if (mode === 'ask') {
    const label = p.prompt.match(/brief ([BVL]\\d+)/)[1];
    const dir = path.join(state, 'worktrees', tname(id));
    spawnSync('git', ['-C', p.project, 'worktree', 'add', '-q', '-b', 't3/' + id, dir, p.ref]);
    m(dir, 'brief', label);
    fs.writeFileSync(path.join(dir, 'asked-' + label + '.txt'), 'x\\n');
    spawnSync('git', ['-C', dir, 'add', '-A']);
    spawnSync('git', ['-C', dir, 'commit', '-q', '-m', 'a start on ' + label]);
    fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
    m(dir, 'report', label);
    fs.writeFileSync(thread(id), JSON.stringify({ label, dir, text: 'I asked which database to use', ask: true }));
    end = { status: 'completed', result: { reply: 'I asked which database to use', threadId: 'workflow:' + id } };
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

export function fakeT3(e) {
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

export async function drive(e, until, what) {
  const deadline = Date.now() + PATIENCE;
  while (!until()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen: ${e.ok(['next'])}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
}

export const agentLog = (e, no) => fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', `A${no}.log`), 'utf8');
export const waits = (e) => e.json(['health', 'waits']).items;

// a board's watch looks at T3 every 30 seconds; the tests look every half second, so a test does not wait out the watch's period
export const presetTests = (e) => {
  e.ok(['runner', 'preset', 't3-workflow', '--words', 'T3 runs the agents as workflow steps']);
  for (const role of ['worker', 'reviewer', 'lead']) e.ok(['set', `runner.${role}.cmd`, `${PRESETS['t3-workflow'].cmd} --every 0.5`, '--words', 'a test watches T3 every half second']);
};

export const writerOf = (e) => fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
export const addWork = (e) => e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);

export const sent = (t) => (fs.existsSync(path.join(t.state, 'sent.jsonl')) ? fs.readFileSync(path.join(t.state, 'sent.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// a board whose worker asks: T3 runs the worker, and a lead that decides nothing leaves the answer to whoever leads the board
export async function asked(e, t, modes) {
  setup(e);
  presetTests(e);
  e.ok(['set', 'runner.lead.cmd', `${script(e, 'lead.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  t.mode(modes);
  addWork(e);
  assert.deepEqual(e.json(['list', 'decisions']).decisions, [], 'a fresh board, with no decision of its own');
  const worker = () => of(e, 'agent.start').find((a) => a.role === 'worker');
  await drive(e, () => of(e, 'batch.fail').some((x) => x.kind === 'question') && of(e, 'agent.end').some((x) => x.agent === worker()?.id), 'the question');
  assert.equal(e.json(['show', 'Q1']).to, 'lead');
  return worker();
}
export const workers = (e) => of(e, 'agent.start').filter((a) => a.role === 'worker');
