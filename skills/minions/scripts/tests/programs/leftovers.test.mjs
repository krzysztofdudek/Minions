import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, git, commitFile, wtOf, stubDocker, until, track, script, SCRIPT, askTheRealDocker } from '../board.mjs';
import { killTree } from '../../lib/runs.mjs';
import { containerLeftovers } from '../../lib/leftovers.mjs';
import { pidAlive } from '../../lib/util.mjs';

askTheRealDocker();

const LINUX = process.platform === 'linux';
const DOCKER = process.platform !== 'win32';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// the engine puts the time before each line it writes
const AT = '^(?:\\d\\d:\\d\\d:\\d\\d )?';

const opened = (e, no) => e.json(['show', `B${no}`]);
const branchesOf = (e) => git(e.dir, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean).sort();

function leftBehind(e, no, at) {
  const b = opened(e, no);
  git(e.dir, 'worktree', 'add', '-q', '-b', b.branch, b.worktree, at);
  return b;
}

function oldFolder(dir, age = 2 * DAY) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'left.txt');
  fs.writeFileSync(file, 'x\n');
  const then = new Date(Date.now() - age);
  fs.utimesSync(file, then, then);
  fs.utimesSync(dir, then, then);
  return dir;
}

function idle(env, cwd) {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', env: { ...process.env, ...env }, cwd });
}

// a board with what ended work leaves: a landed batch's checkout and branch, two cancelled ones holding work, an open one still at work
function board(e) {
  e.board('g');
  const [c1, c2, c3, c4] = [['one', 'a'], ['two', 'b'], ['three', 'c'], ['four', 'd']].map(([title, area]) => String(e.card(title, '[see] ok', ['--area', area, '--words', 'w'])));
  const wt1 = wtOf(e.ok(['dispatch', c1]));
  commitFile(wt1, 'one.txt', '1\n', `${c1}: one`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const b1 = leftBehind(e, 1, git(e.dir, 'rev-parse', 'main'));
  const wt2 = wtOf(e.ok(['dispatch', c2]));
  const made = commitFile(wt2, 'two.txt', '2\n', `${c2}: two`);
  e.ok(['cancel', 'B2', '--why', 'not now']);
  const b2 = leftBehind(e, 2, made);
  wtOf(e.ok(['dispatch', c3]));
  e.ok(['cancel', 'B3', '--why', 'not now']);
  const b3 = leftBehind(e, 3, git(e.dir, 'rev-parse', 'main'));
  fs.writeFileSync(path.join(b3.worktree, 'scratch.txt'), 'so far\n');
  const wt4 = wtOf(e.ok(['dispatch', c4]));
  return { b1, b2, b3, wt4 };
}

test('leftovers: one pass of the engine removes what ended work left, keeps work still running and copies holding work, and says it in one line', withEnv({}, async (e) => {
  const { b1, b2, b3, wt4 } = board(e);
  const tmp = path.join(e.base, 'tmp');
  const gone = oldFolder(path.join(tmp, 'minions-test-old'), LINUX ? 2 * HOUR : 2 * DAY);
  const fresh = path.join(tmp, 'minions-test-fresh');
  fs.mkdirSync(fresh, { recursive: true });
  const held = oldFolder(path.join(tmp, 'minions-probe-held'), 2 * HOUR);
  const other = oldFolder(path.join(tmp, 'someone-else-old'));
  const real = fs.realpathSync(e.wt);
  const docker = DOCKER ? stubDocker(e, { c1: path.join(real, 'a-checkout-that-is-gone'), c2: wt4, c3: path.join(e.base, 'elsewhere', 'gone') }) : null;
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const orphan = LINUX ? idle({ MINIONS_STARTER: `${dead}@${e.dir}` }) : null;
  const owned = LINUX ? idle({ MINIONS_STARTER: `${process.pid}@${e.dir}` }) : null;
  const holder = idle({}, held);
  try {
    const env = { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...(docker ? { PATH: docker.PATH } : {}) };
    const before = e.run(['tidy', '--check'], { env });
    assert.equal(before.code, 1, before.all);
    assert.match(before.out, /^B1 landed: would remove the worktree and the branch /m);
    assert.match(before.out, /^would remove the test folder .*minions-test-old$/m);

    const out = e.ok(['_engine', '--once'], { env });
    const counts = ['1 checkout', '1 branch', ...(DOCKER ? ['1 container'] : []), '1 test folder', ...(LINUX ? ['1 process'] : [])].join(', ');
    assert.match(out, new RegExp(`${AT}leftovers of ended work: removed ${counts} · kept 2 checkouts with work in it$`, 'm'), `the pass printed:\n${out}\nthe dry run before it listed:\n${before.out}`);
    assert.equal(out.split('\n').filter((l) => l.includes('leftovers of ended work')).length, 1);
    assert.ok(!fs.existsSync(b1.worktree), 'the landed batch\'s checkout is removed');
    assert.ok(!branchesOf(e).includes(b1.branch), 'and its branch');

    assert.match(out, new RegExp(`${AT}B2 cancelled: kept the worktree and the branch ${b2.branch}: 1 commit is found in no other branch$`, 'm'));
    assert.ok(fs.existsSync(path.join(b2.worktree, 'two.txt')));
    assert.match(out, new RegExp(`${AT}B3 cancelled: its checkout .* stays: it holds uncommitted changes in scratch\\.txt$`, 'm'));
    assert.ok(fs.existsSync(path.join(b3.worktree, 'scratch.txt')));
    assert.ok(fs.existsSync(wt4), 'the checkout of work still running is not touched');
    assert.doesNotMatch(out, /(?<![\w-])B4(?!\w)/);

    assert.ok(!fs.existsSync(gone), 'the old test folder is removed');
    assert.ok(fs.existsSync(fresh), 'a folder touched within the hour stays');
    assert.ok(fs.existsSync(other), 'a folder the tool did not make stays');
    assert.ok(fs.existsSync(held), 'a folder a process works in stays');
    if (docker) assert.deepEqual(Object.keys(docker.left()).sort(), ['c2', 'c3'], 'only the container of a gone checkout of this board goes');
    if (LINUX) {
      await until('the process whose starter is gone is stopped', () => orphan.exitCode !== null || orphan.signalCode !== null, 20000);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(owned.exitCode, null, 'a process whose starter runs is not stopped');
      assert.ok(pidAlive(owned.pid));
    }

    const after = e.run(['tidy', '--check'], { env });
    assert.equal(after.code, 0, after.all);
    assert.match(after.out, /^leftovers of ended work: found none · kept 2 checkouts with work in it$/m);
    assert.match(after.out, /^B2 cancelled: kept /m);

    const again = e.ok(['_engine', '--once'], { env });
    assert.doesNotMatch(again, /removed \d/);
    assert.doesNotMatch(again, /leftovers of ended work|B2 cancelled: kept|B3 cancelled: its checkout/, 'a restarted engine says the kept checkouts only when the set changes');
    assert.ok(fs.existsSync(b2.worktree) && fs.existsSync(b3.worktree));
    const third = e.ok(['_engine', '--once'], { env });
    assert.doesNotMatch(third, /leftovers of ended work|B2 cancelled: kept|B3 cancelled: its checkout/, 'and a second restart says nothing about them either');
  } finally {
    for (const child of [orphan, owned, holder]) if (child && child.exitCode === null && child.signalCode === null) killTree(child.pid);
  }
}));

test('leftovers: a cancelled batch whose card landed in another batch goes on the next pass, its commit kept under a reference of the record and its dev container with it', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const card = String(e.card('one', '[see] works', ['--area', 'a', '--words', 'w']));
  const w1 = wtOf(e.ok(['dispatch', card]));
  const made = commitFile(w1, 'one.txt', '1\n', `${card}: one`);
  e.ok(['cancel', 'B1', '--why', 'not now']);
  const b1 = leftBehind(e, 1, made);
  const w2 = wtOf(e.ok(['dispatch', card]));
  commitFile(w2, 'one.txt', '1 again\n', `${card}: one again`);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['land', 'B2']);
  e.ok(['see', card, '--note', 'looked', '--by', 'tester']);
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = DOCKER ? stubDocker(e, { c1: fs.realpathSync(b1.worktree) }) : null;
  const env = { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...(docker ? { PATH: docker.PATH } : {}) };
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, new RegExp(`${AT}leftovers of ended work: removed 1 checkout, 1 branch`, 'm'), out);
  assert.doesNotMatch(out, / stays|· kept /, 'nothing of it stays');
  assert.match(out, /kept under refs\/keep\/[0-9a-f]{16}/, 'and the pass names where its commit is');
  assert.ok(!fs.existsSync(b1.worktree), 'the checkout is removed');
  assert.ok(!branchesOf(e).includes(b1.branch), 'and its branch');
  assert.ok(git(e.dir, 'for-each-ref', '--format=%(objectname)', 'refs/keep/').split('\n').includes(made), 'its commit stays under a reference of the record');
  if (docker) assert.deepEqual(docker.left(), {}, 'and the dev container of the checkout');
}));

test('leftovers: a landed batch whose checkout holds a commit made after its report goes on the next pass, the commit kept under a reference of the record and its dev container with it', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const card = String(e.card('one', '[see] works', ['--area', 'a', '--words', 'w']));
  const w1 = wtOf(e.ok(['dispatch', card]));
  const reported = commitFile(w1, 'one.txt', '1\n', `${card}: one`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 });
  e.ok(['land', 'B1']);
  const b1 = leftBehind(e, 1, reported);
  const late = commitFile(b1.worktree, 'late.txt', 'late\n', `${card}: late`);
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = DOCKER ? stubDocker(e, { c1: fs.realpathSync(b1.worktree) }) : null;
  const env = { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...(docker ? { PATH: docker.PATH } : {}) };
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, new RegExp(`${AT}leftovers of ended work: removed 1 checkout, 1 branch`, 'm'), out);
  assert.doesNotMatch(out, / stays|· kept /, 'nothing of it stays');
  assert.match(out, /kept under refs\/keep\/[0-9a-f]{16}/, 'and the pass names where its commit is');
  assert.ok(!fs.existsSync(b1.worktree), 'the checkout is removed');
  assert.ok(!branchesOf(e).includes(b1.branch), 'and its branch');
  assert.ok(git(e.dir, 'for-each-ref', '--format=%(objectname)', 'refs/keep/').split('\n').includes(late), 'its commit stays under a reference of the record');
  if (docker) assert.deepEqual(docker.left(), {}, 'and the dev container of the checkout');
}));

test('leftovers: the standing check fails while a leftover stays on the machine, and names it', withEnv({}, (e) => {
  e.board('g');
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const env = { TMPDIR: tmp, TMP: tmp, TEMP: tmp };
  assert.equal(e.run(['tidy', '--check'], { env }).code, 0);
  const dir = oldFolder(path.join(tmp, 'minions-suite-1-2'));
  const r = e.run(['tidy', '--check'], { env });
  assert.equal(r.code, 1, r.all);
  assert.match(r.out, /^would remove the test folder .*minions-suite-1-2$/m);
  assert.match(r.out, /^leftovers of ended work: found 1 test folder$/m);
  assert.ok(fs.existsSync(dir), 'the check removes nothing');
  e.ok(['_engine', '--once'], { env });
  assert.equal(e.run(['tidy', '--check'], { env }).code, 0);
}));

// what the cleanup sees where no list of processes can be read, as on a Mac or on Windows
const NO_PROC = `data:text/javascript,${encodeURIComponent(`import fs from 'node:fs';
for (const k of ['readdirSync', 'readlinkSync', 'readFileSync']) {
  const f = fs[k];
  fs[k] = (p, ...a) => (String(p).startsWith('/proc') ? (() => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); })() : f(p, ...a));
}`)}`;

test('leftovers: where the processes cannot be seen, a test folder goes only once nothing in it was touched for a day', withEnv({}, async (e) => {
  e.board('g');
  const tmp = path.join(e.base, 'tmp');
  const gone = oldFolder(path.join(tmp, 'minions-test-gone'));
  const held = oldFolder(path.join(tmp, 'minions-probe-held'), 2 * HOUR);
  const busy = oldFolder(path.join(tmp, 'minions-suite-busy'));
  fs.mkdirSync(path.join(busy, 'deep', 'er'), { recursive: true });
  fs.writeFileSync(path.join(busy, 'deep', 'er', 'now.txt'), 'x\n');
  const then = new Date(Date.now() - 2 * DAY);
  for (const d of [path.join(busy, 'deep', 'er'), path.join(busy, 'deep'), busy]) fs.utimesSync(d, then, then);
  const holder = idle({}, held);
  try {
    const env = e.env({ TMPDIR: tmp, TMP: tmp, TEMP: tmp });
    const r = spawnSync(process.execPath, ['--import', NO_PROC, SCRIPT, 'tidy', '--check'], { cwd: e.dir, env, encoding: 'utf8' });
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 1, out);
    assert.match(out, /^would remove the test folder .*minions-test-gone$/m);
    assert.doesNotMatch(out, /minions-probe-held/, 'a folder a process sits in, quiet for two hours, stays');
    assert.doesNotMatch(out, /minions-suite-busy/, 'a folder whose own time is old but where a file deep inside was just written stays');
    assert.match(out, /^leftovers of ended work: found 1 test folder$/m);
  } finally {
    killTree(holder.pid);
  }
}));

test('leftovers: a check whose wrapper and starter were both killed outright leaves a command, and the next pass of the engine stops it', { skip: !LINUX }, withEnv({}, async (e) => {
  e.board('g');
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const pids = path.join(e.base, 'pids');
  const run = track(spawn(process.execPath, [SCRIPT, 'run', 'guard', '--cmd', `echo $$ >> "${pids}"; exec sleep 60`], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the command has started', () => fs.existsSync(pids) && fs.readFileSync(pids, 'utf8').trim().length > 0);
  const pid = Number(fs.readFileSync(pids, 'utf8').trim());
  try {
    const wrapper = Number(fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')[1]);
    process.kill(wrapper, 'SIGKILL');
    const exited = new Promise((resolve) => run.once('exit', resolve));
    run.kill('SIGKILL');
    await exited;
    await new Promise((r) => setTimeout(r, 1500));
    assert.ok(pidAlive(pid), 'with its wrapper killed first, nothing is left to stop the command');
    const out = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp } });
    assert.match(out, new RegExp(`${AT}leftovers of ended work: removed 1 process$`, 'm'));
    await until('the command is stopped', () => !pidAlive(pid), 10000);
  } finally {
    if (pidAlive(pid)) killTree(pid);
  }
}));

test('leftovers: a container that mounts a checkout of this board goes once the checkout is gone or ended or no run works in it, and one that mounts a folder elsewhere stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const { b1, b2, wt4 } = board(e);
  const docker = stubDocker(e, {
    p1: { binds: [b1.worktree] },
    p2: { binds: [path.join(wt4, 'sub')] },
    p3: { binds: [wt4] },
    p4: { binds: [path.join(e.base, 'elsewhere', 'gone')] },
    p5: { binds: [b2.worktree] },
  });
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const out = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.match(out, new RegExp(`${AT}leftovers of ended work: removed .*\\bcontainers\\b`, 'm'), out);
  assert.deepEqual(Object.keys(docker.left()), ['p4'], `the containers of the gone, ended and idle checkouts go, and the one that mounts a folder elsewhere stays:\n${out}`);
  assert.ok(fs.existsSync(wt4), 'the checkout of the batch still open is not touched');
}));

test('leftovers: a container that mounts the checkout of a batch an agent still runs in, or of a folder two open batches share, stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const [one, two, shared] = ['B1', 'B2', 'B3'].map((name) => {
    const dir = path.join(e.base, name);
    fs.mkdirSync(dir);
    return dir;
  });
  const docker = stubDocker(e, { p1: { binds: [one] }, p2: { binds: [two] }, p3: { binds: [shared] }, p4: { binds: [path.join(shared, 'sub')] } });
  const open = (id, worktree) => ({ id, no: Number(id.slice(1)), repo: null, state: 'open', worktree, here: false });
  const batches = [open('b1', one), open('b2', two), open('b3', shared), open('b4', shared)];
  const board = {
    batches: new Map(batches.map((x) => [x.id, x])),
    reviews: new Map(),
    agents: new Map([['w1', { id: 'w1', ref: 'b1', state: 'running' }]]),
    openBatches: () => batches,
  };
  const ctx = { board: () => board, repoDir: () => e.dir };
  const PATH = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.deepEqual(containerLeftovers(ctx).map((x) => x.id), ['p2'], 'only the container of the batch no run works in goes');
  } finally {
    process.env.PATH = PATH;
  }
}));
