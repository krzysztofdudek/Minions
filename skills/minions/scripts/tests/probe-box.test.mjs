import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { probeBox, containerCommand, commandInContainer, probeCommand, probeRun, probeFolderOf, execMain, substitute, windowsRefusal, WINDOWS_REFUSAL, CONTAINER_DOWN, CONTAINER_FAILED, runLine } from '../lib/runs.mjs';
import { git, markRunnable, POSIX_SHELL, shellPath } from './helpers.mjs';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

// the run that starts a probe removes the folder the probe makes in its dev container; a test that runs the printed command itself keeps that folder to the end of the file
function newTag() {
  const tag = randomBytes(6).toString('hex');
  made.push(probeFolderOf(tag));
  return tag;
}

function printedCommand(run) {
  if (run.folder) made.push(probeFolderOf(run.folder.tag));
  return run.cmd;
}

const PROBE = 'import fs from "node:fs";\nconsole.log(JSON.stringify({ probes: process.env.MINIONS_PROBES, dir: process.env.MINIONS_DIR, root: process.env.MINIONS_ROOT, file: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\nprocess.exit(Number(process.env.EXIT ?? 0));\n';

const CONTAINER_PROBES = process.platform === 'win32' && 'dev-container probes are not supported on Windows';

function setup({ devcontainer = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-checkout-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-board-'));
  made.push(dir, root);
  git(dir, 'init', '-q', '-b', 'main');
  if (devcontainer) {
    fs.mkdirSync(path.join(dir, '.devcontainer'));
    fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), '{ "name": "probe box" }\n');
  }
  const probes = path.join(root, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), PROBE);
  return { dir, root, probes };
}

// Windows names the variable Path: a copy of the environment must set PATH under the name it has, or the copy holds two
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';

// a stand-in for the devcontainer command, so the tests need no Docker
function shimPath() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-bin-'));
  made.push(bin);
  const file = path.join(bin, 'devcontainer');
  fs.writeFileSync(file, '#!/bin/sh\ncase "$1" in\n  up) [ -n "$UP_FAILS" ] && exit 1; exit 0 ;;\n  exec) [ -n "$EXEC_FAILS" ] && exit 1; shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n');
  markRunnable(file);
  // the container's timeout(1) bounds a probe there; a macOS host has none, so this stand-in only runs the command
  const limit = path.join(bin, 'timeout');
  fs.writeFileSync(limit, '#!/bin/sh\n[ "$1" = -k ] && shift 2\nshift\nexec "$@"\n');
  markRunnable(limit);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}

test('a probe of a checkout with a dev container runs in that container: the checkout is its folder there, the board is at its own path, and its verdict is kept', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  assert.ok(box, 'a probe of such a checkout gets a box');
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60, newTag());
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), EXIT: '3' } });
  assert.equal(run.status, 3, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.dir, shellPath(fs.realpathSync.native(dir)));
  assert.equal(out.probes, shellPath(fs.realpathSync.native(probes)));
  assert.equal(out.root, shellPath(fs.realpathSync.native(root)));
  assert.equal(out.file, true);
});

test('the line a worker reads for a dev-container probe names the checkout by the shell folder and the board at its own path, with no call to the container', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  assert.equal(commandInContainer(box, 'node {probes}/B1/a.mjs {dir}/x.mjs {root}'), `export MINIONS_WS="$PWD"; node ${shellPath(fs.realpathSync.native(probes))}/B1/a.mjs $MINIONS_WS/x.mjs ${shellPath(fs.realpathSync.native(root))}`);
});

test('the line a worker reads for a dev-container probe still names the checkout when the line moves to another folder before it does', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  assert.ok(box, 'a probe of such a checkout gets a box');
  fs.writeFileSync(path.join(dir, 'marker'), 'x\n');
  const env = { ...process.env };
  delete env.MINIONS_WS;
  const run = spawnSync(POSIX_SHELL, ['-c', commandInContainer(box, 'cd / && test -f {dir}/marker')], { cwd: dir, encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr);
});

test('a quote in a probe command reaches the container unchanged', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, `node -e "console.log(\\"it's fine\\")" {probes}/B1/a.mjs`, {}, 60, newTag());
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), EXIT: '0' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^it's fine$/m);
});

test('a path with backslashes, as a Windows board has, reaches the shell whole: its backslashes are not read as escapes', () => {
  const windows = 'C:\\Users\\runner\\probes';
  const run = spawnSync(POSIX_SHELL, ['-c', substitute('printf %s {probes}/B1/a.mjs', { probes: windows })], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, `${windows}/B1/a.mjs`);
});

test('every probe of a checkout with a dev container gets a box, whatever its command names; inside a container, with no checkout, or with no dev container there is none', () => {
  const { dir, root, probes } = setup();
  assert.ok(probeBox(root, dir, probes, { inside: false }), 'a probe that names the board folder, Docker or the board root');
  assert.equal(probeBox(root, dir, probes, { inside: true }), null, 'inside a container');
  assert.equal(probeBox(root, null, probes, { inside: false }), null, 'no checkout');
  const bare = setup({ devcontainer: false });
  assert.equal(probeBox(bare.root, bare.dir, bare.probes, { inside: false }), null, 'a checkout with no dev container');
});

test('a probe run its dev container kept from running reads not run, with the plain reason, and never red', () => {
  const line = runLine({ label: () => 'P1' }, { no: 3, check: 'probe', probe: 'probe-1', exit: CONTAINER_DOWN, secs: 0, state: 'done' });
  assert.match(line, /^R3 P1 probe not run: the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe · /);
  assert.doesNotMatch(line, /RED/);
});

test('a board that turns its probes\' dev container off gets no box for a checkout that has one: its probes run on the machine', () => {
  const { dir, root, probes } = setup();
  assert.equal(probeBox(root, dir, probes, { inside: false, container: false }), null);
  assert.ok(probeBox(root, dir, probes, { inside: false, container: true }), 'the same checkout keeps its box while the setting is on');
});

test('the refusal given to a dev-container probe on Windows is one line that says so and ends the run with 125', () => {
  const run = spawnSync(windowsRefusal(), { encoding: 'utf8', shell: true });
  assert.equal(run.status, 125, run.stderr);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr.trim(), WINDOWS_REFUSAL);
});

test('a dev-container probe on Windows gets that refusal and does not run', { skip: process.platform !== 'win32' && 'the refusal is what Windows gets' }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const run = spawnSync(probeCommand(box, 'node {probes}/B1/a.mjs', {}, 60), { encoding: 'utf8', shell: true });
  assert.equal(run.status, 125, run.stderr);
  assert.equal(run.stdout, '', 'the probe did not run');
  assert.equal(run.stderr.trim(), WINDOWS_REFUSAL);
});

test('the board is mounted at its own path when it lies outside the checkout, and a board that is the checkout needs no mount', () => {
  const { dir, root, probes } = setup();
  assert.deepEqual(probeBox(root, dir, probes, { inside: false }).mounts, [fs.realpathSync.native(root)]);
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-own-'));
  made.push(board);
  git(board, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(board, '.devcontainer'));
  fs.writeFileSync(path.join(board, '.devcontainer', 'devcontainer.json'), '{ "name": "probe box" }\n');
  assert.deepEqual(probeBox(board, board, path.join(board, '.minions', 'probes'), { inside: false }).mounts, []);
});

test('a folder not made yet is read through the links above it: a checkout reached through a link keeps its probes inside it, with no mount for them', () => {
  const real = fs.realpathSync.native(setup().dir);
  const alias = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-alias-')), 'checkout');
  made.push(path.dirname(alias));
  fs.symlinkSync(real, alias);
  const box = probeBox(alias, alias, path.join(alias, '.minions', 'probes'), { inside: false });
  assert.ok(box, 'a probe of such a checkout gets a box');
  assert.equal(box.probes, path.join(fs.realpathSync.native(real), '.minions', 'probes'));
  assert.deepEqual(box.mounts, []);
});

test('a path inside the checkout is the checkout\'s folder in the container: a board that is the checkout names the same probes there', { skip: CONTAINER_PROBES }, () => {
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-own-'));
  made.push(board);
  git(board, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(board, '.devcontainer'));
  fs.writeFileSync(path.join(board, '.devcontainer', 'devcontainer.json'), '{ "name": "probe box" }\n');
  const probes = path.join(board, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), PROBE);
  const box = probeBox(board, board, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60, newTag());
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), EXIT: '0' } });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.probes, shellPath(fs.realpathSync.native(probes)));
  assert.equal(out.root, shellPath(fs.realpathSync.native(board)));
  assert.equal(out.file, true);
});

test('the settings of the run reach the probe in its container, but not the folders of this machine nor the code of a review', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'settings.mjs'), 'console.log(JSON.stringify({ by: process.env.MINIONS_BY ?? null, root: process.env.MINIONS_ROOT ?? null, home: process.env.MINIONS_HOME ?? null, code: process.env.MINIONS_REVIEW_CODE ?? null }));\n');
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/settings.mjs', { MINIONS_BY: 'A1409', MINIONS_HOME: '/this/machine/home', MINIONS_REVIEW_CODE: 'not for the project' }, 60, newTag());
  const plain = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MINIONS_')));
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...plain, [PATH_KEY]: shimPath() } });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { by: 'A1409', root: shellPath(fs.realpathSync.native(root)), home: null, code: null });
});

test('a container that cannot be brought up ends the run with the environment code, and says in plain words that it is no fault of the probe: the probe does not run', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60);
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), UP_FAILS: '1', EXIT: '0' } });
  assert.equal(run.status, CONTAINER_DOWN, run.stderr);
  assert.equal(run.stdout, '', 'the probe did not run');
  assert.ok(run.stderr.split('\n').includes(CONTAINER_FAILED), run.stderr);
});

test('a container that takes no command ends the run with the environment code, though its client exits 1 as a probe that shows its fault does; what a probe exits with in the container comes back as it is', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const ends = (command, more = {}) => spawnSync(POSIX_SHELL, ['-c', containerCommand(box, command, {}, 60, newTag())], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), ...more } });
  const none = ends('node -e "process.exit(1)"', { EXEC_FAILS: '1' });
  assert.equal(none.status, CONTAINER_DOWN, none.stderr);
  assert.ok(none.stderr.split('\n').includes(CONTAINER_FAILED), none.stderr);
  for (const code of [0, 1, 2, 3, 127]) assert.equal(ends(`node -e "process.exit(${code})"`).status, code);
  assert.notEqual(ends('node -e "process.exit(171)"').status, 1, 'only a 1 of its own shows a fault');
});

// stand-ins for docker and devcontainer, so the tests need no Docker. docker lists one container for the checkout, made at SHIM_CREATED; it
// has the board's folder once SHIM_MOUNTED is set or it has been made again. SHIM_BUSY adds a process of the dev container's user to its list
function containerShims({ created, folder, mounted = false, busy = false }) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-docker-'));
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-state-'));
  made.push(bin, state);
  const log = path.join(bin, 'calls.log');
  // the container command runs timeout(1), which a Mac does not have: the shim stands in for it
  fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh
echo "docker $*" >> "$SHIM_LOG"
case "$1" in
  ps) echo running-container ;;
  inspect) case "$*" in
      *Created*) echo "$SHIM_CREATED" ;;
      *Mounts*) { [ -e "$SHIM_STATE/made" ] || [ -n "$SHIM_MOUNTED" ]; } && echo "$SHIM_FOLDER" ;;
    esac ;;
  top) echo 'UID PID PPID C STIME TTY TIME CMD'; echo 'root 1 0 0 10:00 ? 00:00:00 sleep 1'; [ -n "$SHIM_BUSY" ] && echo 'me 42 1 0 10:01 ? 00:00:00 node --test' ;;
  rm) touch "$SHIM_STATE/made" ;;
esac
exit 0
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'devcontainer'), `#!/bin/sh
echo "devcontainer $*" >> "$SHIM_LOG"
case "$1" in
  up) exit 0 ;;
  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  for (const name of ['docker', 'devcontainer', 'timeout']) markRunnable(path.join(bin, name));
  // the tool starts docker itself, and Windows finds it only by an extension: the stub runs through bash beside a .cmd
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'docker.cmd'), '@bash "%~dp0docker" %*\r\n');
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, SHIM_LOG: log, SHIM_STATE: state, SHIM_FOLDER: folder, SHIM_CREATED: created, SHIM_MOUNTED: mounted ? '1' : '', SHIM_BUSY: busy ? '1' : '' };
  return { env, log };
}

function withContainer(env, fn) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function readCalls(log) {
  return fs.readFileSync(log, 'utf8').trim().split('\n');
}

test('a probe whose dev container lacks a folder it needs, while a process of its user runs in it, stops nothing: the container is neither removed nor made again, and the probe does not run', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const shims = containerShims({ created: '2099-01-01T00:00:00Z', folder: fs.realpathSync(root), busy: true });
  const cmd = withContainer(shims.env, () => probeCommand(box, 'node {probes}/B1/a.mjs', {}, 60));
  const run = withContainer(shims.env, () => spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } }));
  assert.equal(run.status, CONTAINER_DOWN, run.stderr);
  assert.equal(run.stdout, '', 'the probe did not run');
  const calls = readCalls(shims.log);
  assert.equal(calls.filter((c) => /^docker rm\b/.test(c)).length, 0, 'the container was not removed');
  assert.equal(calls.filter((c) => /^devcontainer up\b/.test(c)).length, 1, `the container was made once, not again; calls ${calls.join(' | ')}; errors ${run.stderr}`);
});

test('a probe whose dev container lacks a folder it needs, with no process of its user in it, gets the container made again with the folder, and the probe runs', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const shims = containerShims({ created: '2099-01-01T00:00:00Z', folder: fs.realpathSync(root) });
  const cmd = withContainer(shims.env, () => printedCommand(probeRun(box, 'node {probes}/B1/a.mjs', {}, 60)));
  const run = withContainer(shims.env, () => spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).file, true, 'the probe found its board');
  assert.equal(readCalls(shims.log).filter((c) => /^docker rm\b/.test(c)).length, 1, 'the container was removed once, and made again');
});

test('a probe whose dev container was made before the files that set it changed gets the container made again, and the probe runs', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const shims = containerShims({ created: '2000-01-01T00:00:00Z', folder: fs.realpathSync(root), mounted: true });
  const cmd = withContainer(shims.env, () => printedCommand(probeRun(box, 'node {probes}/B1/a.mjs', {}, 60)));
  const run = withContainer(shims.env, () => spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).file, true, 'the probe found its board');
  assert.equal(readCalls(shims.log).filter((c) => /^docker rm\b/.test(c)).length, 1, 'the container was removed once, and made again');
});

test('a probe whose dev container holds its folder and was made after the files that set it keeps the container: none is removed', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const shims = containerShims({ created: '2099-01-01T00:00:00Z', folder: fs.realpathSync(root), mounted: true });
  const cmd = withContainer(shims.env, () => printedCommand(probeRun(box, 'node {probes}/B1/a.mjs', {}, 60)));
  const run = withContainer(shims.env, () => spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(readCalls(shims.log).filter((c) => /^docker rm\b/.test(c)).length, 0, 'the container was kept');
});

// a process of a probe in its own group, so that a signal to the run's group does not reach it: only the run's end can
const LEAVE = "import fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', detached: true });\nc.unref();\nfs.writeFileSync(process.env.PID_FILE, String(c.pid));\n";
const STAY = `${LEAVE}setTimeout(() => {}, 60000);\n`;

// a process that is alive: a zombie has ended, and reads as ended; a macOS host has no /proc, so there ps reads the state; Windows has neither, so a signal of 0 asks whether it exists
function alive(pid) {
  if (process.platform === 'win32') {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return e.code === 'EPERM';
    }
  }
  if (process.platform === 'linux') {
    try {
      return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
    } catch {
      return false;
    }
  }
  const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  const state = r.status === 0 ? r.stdout.trim() : '';
  return state !== '' && !state.startsWith('Z');
}

async function waitFor(test, ms = 20000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((done) => setTimeout(done, 50));
  }
}

test('a process a probe leaves running in its container is ended when the run ends', { skip: CONTAINER_PROBES }, () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'leave.mjs'), LEAVE);
  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-pid-')), 'pid');
  made.push(path.dirname(pidFile));
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/leave.mjs', {}, 60, newTag());
  const run = spawnSync(POSIX_SHELL, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, [PATH_KEY]: shimPath(), PID_FILE: pidFile } });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(alive(Number(fs.readFileSync(pidFile, 'utf8'))), false, 'the process it left is ended');
});

test('a run that is stopped ends the processes its probe left running in its container too', { skip: CONTAINER_PROBES }, async () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'stay.mjs'), STAY);
  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-pid-')), 'pid');
  made.push(path.dirname(pidFile));
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/stay.mjs', {}, 120, newTag());
  const child = spawn(POSIX_SHELL, ['-c', cmd], { env: { ...process.env, [PATH_KEY]: shimPath(), PID_FILE: pidFile }, detached: true, stdio: 'ignore' });
  await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').trim() !== '');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.equal(alive(pid), true, 'the process it left runs while the run goes on');
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else process.kill(-child.pid, 'SIGTERM');
  await once(child, 'exit');
  assert.equal(alive(pid), false, 'the process it left is ended with the run');
});

test('a probe in a dev container keeps its temporary folder of its own, and the run that started it removes that folder when the probe ends', { skip: CONTAINER_PROBES }, async () => {
  const { dir, root, probes } = setup();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-temp-'));
  made.push(scratch);
  const seen = path.join(scratch, 'seen');
  fs.writeFileSync(path.join(probes, 'B1', 'temp.mjs'), `import fs from "node:fs";\nimport os from "node:os";\nimport path from "node:path";\nconst folder = os.tmpdir();\nfs.writeFileSync(path.join(folder, "board"), "left");\nfs.writeFileSync(${JSON.stringify(seen)}, folder);\n`);
  const box = probeBox(root, dir, probes, { inside: false });
  const tag = randomBytes(6).toString('hex');
  const cmd = containerCommand(box, 'node {probes}/B1/temp.mjs', {}, 60, tag);
  // a removal typed into the command a probe prints is refused by a session's removal guard, so the command has none
  assert.doesNotMatch(cmd, /\brm\b/);
  const spec = path.join(scratch, 'spec.json');
  fs.writeFileSync(spec, JSON.stringify({ cmd, cwd: dir, set: {}, log: path.join(scratch, 'log'), result: path.join(scratch, 'result.json'), timeout: 60, check: 'probe', probeFolder: { top: box.top, tag } }));
  made.push(probeFolderOf(tag));
  const saved = process.env[PATH_KEY];
  process.env[PATH_KEY] = shimPath();
  try {
    assert.equal(await execMain(spec), 0);
  } finally {
    process.env[PATH_KEY] = saved;
  }
  assert.equal(fs.readFileSync(seen, 'utf8'), probeFolderOf(tag));
  assert.equal(fs.existsSync(probeFolderOf(tag)), false, 'the run removed the folder when the probe ended');
  assert.equal(JSON.parse(fs.readFileSync(path.join(scratch, 'result.json'), 'utf8')).exit, 0);
});

test('a run whose starter is gone while its probe works stops the probe, and removes the probe\'s folder too', { skip: CONTAINER_PROBES }, async () => {
  const { dir, root, probes } = setup();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-stop-'));
  made.push(scratch);
  const seen = path.join(scratch, 'seen');
  const done = path.join(scratch, 'done');
  fs.writeFileSync(path.join(probes, 'B1', 'stay.mjs'), `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(seen)}, process.env.TMPDIR);\nsetInterval(() => {}, 1000);\n`);
  const box = probeBox(root, dir, probes, { inside: false });
  const tag = randomBytes(6).toString('hex');
  const cmd = containerCommand(box, 'node {probes}/B1/stay.mjs', {}, 120, tag);
  const spec = path.join(scratch, 'spec.json');
  fs.writeFileSync(spec, JSON.stringify({ cmd, cwd: dir, set: {}, log: path.join(scratch, 'log'), result: path.join(scratch, 'result.json'), timeout: 120, check: 'probe', probeFolder: { top: box.top, tag } }));
  made.push(probeFolderOf(tag));
  // the run is started by a shell that is killed while the probe works: the run's parent is that shell, so its being gone stops the probe
  const runner = path.join(scratch, 'runner.mjs');
  const runs = new URL('../lib/runs.mjs', import.meta.url).href;
  fs.writeFileSync(runner, `import fs from "node:fs";\nconst { execMain } = await import(${JSON.stringify(runs)});\nconst spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));\nspec.parent = process.ppid;\nfs.writeFileSync(process.argv[2], JSON.stringify(spec));\nconst code = await execMain(process.argv[2]);\nfs.writeFileSync(process.argv[3], String(code));\n`);
  const saved = process.env[PATH_KEY];
  process.env[PATH_KEY] = shimPath();
  let starter;
  try {
    starter = spawn('sh', ['-c', `"${process.execPath}" "${runner}" "${spec}" "${done}"; :`], { stdio: 'ignore' });
  } finally {
    process.env[PATH_KEY] = saved;
  }
  await waitFor(() => fs.existsSync(seen) && fs.readFileSync(seen, 'utf8') !== '');
  starter.kill('SIGKILL');
  await waitFor(() => fs.existsSync(done));
  assert.equal(fs.existsSync(probeFolderOf(tag)), false, 'the stopped run removed the folder of its probe');
});
