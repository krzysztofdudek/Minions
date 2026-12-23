import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, Env, script, git, SCRIPT, PATIENCE, until, pidsWhenWhole } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { reconcileRuns } from '../lib/runs.mjs';

const S = JSON.stringify(SCRIPT);

const WORKER = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];
const base = path.join(process.env.MINIONS_ROOT, '..');
const flag = (name) => fs.existsSync(path.join(base, name));
const cut = () => {
  if (flag('cut-the-remote') && fs.existsSync(path.join(base, 'origin.git'))) fs.renameSync(path.join(base, 'origin.git'), path.join(base, 'origin.away'));
};
if (flag('die')) {
  cut();
  process.exit(1);
}
const git = (...a) => spawnSync('git', a, { stdio: 'ignore' });
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
cut();
const r = spawnSync(process.execPath, [${S}, 'report', label, '--done', 'all', '--note', 'done'], { encoding: 'utf8' });
fs.writeFileSync(path.join(base, 'report-' + label + '.txt'), r.stdout + r.stderr);
`;

const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);
const roundFile = (e) => path.join(e.dir, '.minions', 'local', 'engine.round.json');
const hourAgo = () => new Date(Date.now() - 3600 * 1000).toISOString();

function sleptForAnHour(e) {
  fs.writeFileSync(roundFile(e), JSON.stringify({ at: hourAgo(), busy: null, gap: null }));
}

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => a.pid && !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error('agents still running');
    await new Promise((r) => setTimeout(r, 100));
  }
}

function setup(e, check = 'process.exit(0)\n') {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', check)}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

const add = (e, title, area) => e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', area, '--words', 'w']);
const flag = (e, name, on = true) => (on ? fs.writeFileSync(path.join(e.base, name), '') : fs.rmSync(path.join(e.base, name), { force: true }));

test('gap: an agent that ended across a gap in the rounds is no attempt, the engine starts it again and says so', withEnv({}, async (e) => {
  setup(e);
  add(e, 'make it', 'a');
  flag(e, 'die');
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  sleptForAnHour(e);
  const t = tick(e);
  assert.match(t, /A1 ended: gap/);
  assert.match(t, /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 1);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'question').length, 0);
  const line = /^the engine made no round from .* to .*: A1 on B1 ended across that gap and counts as no attempt; (the engine starts it again|A2 runs now)$/m;
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), line);
  const [hold] = e.json(['board']).board.holds;
  assert.deepEqual([hold.kind, hold.stops], ['gap', false]);
  assert.match(hold.unzonedShort, /^no round from \{since\} to \{to\}$/);
  await settle(e);
}));

test('gap: without a gap the same end is an attempt, and work reported across a gap stays one', withEnv({}, async (e) => {
  setup(e);
  add(e, 'make it', 'a');
  flag(e, 'die');
  tick(e);
  await settle(e);
  const t = tick(e);
  assert.match(t, /A1 ended: failed/);
  assert.doesNotMatch(t, /A2 worker/);
  flag(e, 'die', false);
  add(e, 'other', 'b');
  tick(e);
  await settle(e);
  sleptForAnHour(e);
  assert.match(tick(e), /A\d ended: done/);
  assert.deepEqual(e.json(['board']).board.holds, []);
}));

function prSetup(e) {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  setup(e);
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  const away = path.join(e.base, 'origin.away');
  return { back: () => fs.renameSync(away, origin), cut: () => fs.renameSync(origin, away) };
}

test('remote: a report while the remote is unreachable holds that repository, and the engine checks the batch when it answers', withEnv({}, async (e) => {
  const remote = prSetup(e);
  add(e, 'make it', 'a');
  flag(e, 'cut-the-remote');
  tick(e);
  await settle(e);
  assert.match(fs.readFileSync(path.join(e.base, 'report-B1.txt'), 'utf8'), /^B1 reported, not landed: git could not fetch main from origin: .*\ndo: nothing more: the engine tries origin again and lands B1 when it answers$/m);
  add(e, 'other', 'b');
  const held = tick(e);
  assert.doesNotMatch(held, /started|dispatched/);
  const line = /^origin cannot be reached since .* \(".*"\); B1 waits to be checked; the next try is due at /m;
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), line);
  const board = e.json(['board']).board;
  assert.deepEqual([board.holds[0].kind, board.holds[0].stops], ['remote', true]);
  assert.match(board.engine.why, /^origin cannot be reached|no hub runs the engine: minions hub/);
  e.ok(['set', 'remote.pause', '0', '--words', 'try at once']);
  tick(e);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.match(e.ok(['next']), /; a try is due now$/m);
  flag(e, 'cut-the-remote', false);
  remote.back();
  const t = tick(e);
  assert.match(t, /origin answers again/);
  assert.match(t, /B1 green on origin\/main/);
  assert.match(t, /B2 dispatched/);
  assert.doesNotMatch(e.ok(['next']), /cannot be reached/);
  await settle(e);
}));

test('remote: an agent that ends while the remote is unreachable is no attempt and starts again when it answers', withEnv({}, async (e) => {
  const remote = prSetup(e);
  add(e, 'make it', 'a');
  flag(e, 'die');
  flag(e, 'cut-the-remote');
  tick(e);
  await settle(e);
  const t = tick(e);
  assert.match(t, /A1 ended: remote/);
  assert.doesNotMatch(t, /started|L\d|Q\d/);
  flag(e, 'die', false);
  flag(e, 'cut-the-remote', false);
  remote.back();
  e.ok(['set', 'remote.pause', '0', '--words', 'try at once']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 1);
  await settle(e);
}));

test('remote: a remote that answers but lacks the branch is no hold', withEnv({}, (e) => {
  prSetup(e);
  e.ok(['set', 'target', 'nosuch', '--words', 'w']);
  add(e, 'make it', 'a');
  assert.notEqual(e.run(['dispatch', '1']).code, 0);
  assert.equal(of(e, 'remote.down').length, 0);
}));

test('remote: a remote that hangs counts as unreachable after remote.timeout, and nothing git started for it is left running', async () => {
  // a busy machine may not start git's ssh within remote.timeout: the timeout grows until ssh runs when it strikes
  for (let secs = 1; ; secs *= 2) {
    const e = new Env();
    try {
      setup(e);
      const pids = path.join(e.base, 'ssh-pids');
      const ssh = script(e, 'ssh.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`);
      git(e.dir, 'remote', 'add', 'origin', 'ssh://nowhere.invalid/repo.git');
      git(e.dir, 'config', 'core.sshCommand', ssh);
      e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
      e.ok(['set', 'remote.timeout', String(secs), '--words', 'a few seconds']);
      add(e, 'make it', 'a');
      const said = tick(e);
      if (!fs.existsSync(pids) && secs * 1000 < PATIENCE) continue;
      assert.match(said, new RegExp(`no answer within ${secs} s`));
      const down = of(e, 'remote.down');
      assert.equal(down.length, 1);
      assert.equal(down[0].said, `no answer within ${secs} s`);
      assert.match(e.ok(['next']), new RegExp(`^origin cannot be reached since .* \\("no answer within ${secs} s"\\); the next try is due at `, 'm'));
      const started = await pidsWhenWhole(pids);
      assert.ok(started.length >= 1);
      assert.deepEqual(started.filter((pid) => pidAlive(pid)), []);
      assert.equal(of(e, 'agent.start').length, 0);
      return;
    } finally {
      await e.cleanup();
    }
  }
});

const sleepingCheck = (e) => `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const flag = ${JSON.stringify(path.join(e.base, 'sleep-once'))};
if (!fs.existsSync(flag)) process.exit(0);
fs.rmSync(flag);
fs.writeFileSync(${JSON.stringify(roundFile(e))}, JSON.stringify({ at: new Date(Date.now() - 3600000).toISOString() }));
spawnSync(process.execPath, [${S}, '_engine', '--once']);
process.exit(1);
`;

test('gap: a check that ended red across a gap runs again and is neither red nor flaky', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', sleepingCheck(e))}`]);
  flag(e, 'sleep-once');
  const out = e.ok(['run', 'fast']);
  assert.match(out, /R1 fast green/);
  assert.doesNotMatch(out, /flaky/);
  assert.equal(of(e, 'run').length, 1);
}));

test('gap: a detached check cut off by a gap is started again by the engine', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(1)\n')}`]);
  e.ok(['run', 'fast', '--detach']);
  const result = path.join(e.dir, '.minions', 'local', 'runs', 'R1.result.json');
  await until('R1 ended', () => fs.existsSync(result));
  fs.writeFileSync(roundFile(e), JSON.stringify({ at: new Date().toISOString(), busy: null, gap: { from: hourAgo(), to: new Date().toISOString() } }));
  tick(e);
  assert.equal(of(e, 'run.end')[0].state, 'gap');
  assert.equal(of(e, 'run').length, 2);
  const second = path.join(e.dir, '.minions', 'local', 'runs', 'R2.result.json');
  await until('R2 ended', () => fs.existsSync(second) || of(e, 'run.end').length === 2);
  assert.doesNotMatch(e.ok(['next']), /R1 fast ended RED/);
  assert.equal(of(e, 'run').length, 2);
  assert.deepEqual(of(e, 'run.end').map((x) => x.state), ['gap', 'done']);
}));

test('gap: two commands that reconcile a detached check cut off by a gap at once start it again once', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(1)\n')}`]);
  e.ok(['run', 'fast', '--detach']);
  const result = path.join(e.dir, '.minions', 'local', 'runs', 'R1.result.json');
  await until('R1 ended', () => fs.existsSync(result));
  fs.writeFileSync(roundFile(e), JSON.stringify({ at: new Date().toISOString(), busy: null, gap: { from: hourAgo(), to: new Date().toISOString() } }));
  const pid = of(e, 'run')[0].pid;
  await until('R1 is gone', () => !pidAlive(pid));
  const ctxA = engineCtx(e.dir, e.env());
  const ctxB = engineCtx(e.dir, e.env());
  ctxA.board();
  ctxB.board();
  reconcileRuns(ctxA);
  reconcileRuns(ctxB);
  assert.equal(of(e, 'run.end').length, 1);
  assert.equal(of(e, 'run').length, 2);
  const second = path.join(e.dir, '.minions', 'local', 'runs', 'R2.result.json');
  await until('R2 ended', () => fs.existsSync(second) || of(e, 'run.end').length === 2);
}));
