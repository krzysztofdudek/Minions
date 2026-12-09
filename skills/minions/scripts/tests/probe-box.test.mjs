import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { probeBox, containerCommand, probeCommand, substitute } from '../lib/runs.mjs';
import { git, SH, withPath } from './helpers.mjs';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const PROBE = 'import fs from "node:fs";\nconsole.log(JSON.stringify({ probes: process.env.MINIONS_PROBES, dir: process.env.MINIONS_DIR, root: process.env.MINIONS_ROOT, file: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\nprocess.exit(Number(process.env.EXIT ?? 0));\n';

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

// a stand-in for the devcontainer command, so the tests need no Docker
function shimPath() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-bin-'));
  made.push(bin);
  const file = path.join(bin, 'devcontainer');
  fs.writeFileSync(file, '#!/bin/sh\ncase "$1" in\n  up) [ -n "$UP_FAILS" ] && exit 1; exit 0 ;;\n  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n');
  fs.chmodSync(file, 0o755);
  // the container has timeout(1), which a Mac does not: the shim stands in for it in the container's own command
  const limit = path.join(bin, 'timeout');
  fs.writeFileSync(limit, '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n');
  fs.chmodSync(limit, 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}

test('a probe of a checkout with a dev container runs in that container: the checkout is its folder there, the board is at its own path, and its verdict is kept', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  assert.ok(box, 'a probe of such a checkout gets a box');
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60);
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, EXIT: '3' }, shimPath()) });
  assert.equal(run.status, 3, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.dir, fs.realpathSync.native(dir));
  assert.equal(out.probes, fs.realpathSync.native(probes));
  assert.equal(out.root, fs.realpathSync.native(root));
  assert.equal(out.file, true);
});

test('a quote in a probe command reaches the container unchanged', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, `node -e "console.log(\\"it's fine\\")" {probes}/B1/a.mjs`, {}, 60);
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, EXIT: '0' }, shimPath()) });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^it's fine$/m);
});

test('a path with backslashes, as a Windows board has, reaches the shell whole: its backslashes are not read as escapes', () => {
  const windows = 'C:\\Users\\runner\\probes';
  const run = spawnSync(SH, ['-c', substitute('printf %s {probes}/B1/a.mjs', { probes: windows })], { encoding: 'utf8' });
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

test('a path inside the checkout is the checkout\'s folder in the container: a board that is the checkout names the same probes there', () => {
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-own-'));
  made.push(board);
  git(board, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(board, '.devcontainer'));
  fs.writeFileSync(path.join(board, '.devcontainer', 'devcontainer.json'), '{ "name": "probe box" }\n');
  const probes = path.join(board, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), PROBE);
  const box = probeBox(board, board, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60);
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, EXIT: '0' }, shimPath()) });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.probes, fs.realpathSync.native(probes));
  assert.equal(out.root, fs.realpathSync.native(board));
  assert.equal(out.file, true);
});

test('the settings of the run reach the probe in its container, but not the folders of this machine nor the code of a review', () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'settings.mjs'), 'console.log(JSON.stringify({ by: process.env.MINIONS_BY ?? null, root: process.env.MINIONS_ROOT ?? null, home: process.env.MINIONS_HOME ?? null, code: process.env.MINIONS_REVIEW_CODE ?? null }));\n');
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/settings.mjs', { MINIONS_BY: 'A1409', MINIONS_HOME: '/this/machine/home', MINIONS_REVIEW_CODE: 'not for the project' }, 60);
  const plain = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MINIONS_')));
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath(plain, shimPath()) });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { by: 'A1409', root: fs.realpathSync.native(root), home: null, code: null });
});

test('a container that cannot be brought up ends the run with 125, which no probe\'s own exit can match: the probe does not run', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs', {}, 60);
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, UP_FAILS: '1', EXIT: '0' }, shimPath()) });
  assert.equal(run.status, 125, run.stderr);
  assert.equal(run.stdout, '', 'the probe did not run');
});

// stand-ins for docker and devcontainer that log every call: the container docker lists lacks the folder the box mounts
function containerShims() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-docker-'));
  made.push(bin);
  const log = path.join(bin, 'calls.log');
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\necho "docker $*" >> ${JSON.stringify(log)}\ncase "$1" in\n  ps) echo running-container ;;\n  inspect) echo /elsewhere ;;\nesac\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'devcontainer'), `#!/bin/sh\necho "devcontainer $*" >> ${JSON.stringify(log)}\n`, { mode: 0o755 });
  // on Windows Node starts a command only as a .cmd or .exe file: the same stand-ins, for the calls the run makes itself
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(bin, 'docker.cmd'), `@echo off\r\necho docker %* >> "${log}"\r\nif "%~1"=="ps" echo running-container\r\nif "%~1"=="inspect" echo /elsewhere\r\n`);
    fs.writeFileSync(path.join(bin, 'devcontainer.cmd'), `@echo off\r\necho devcontainer %* >> "${log}"\r\n`);
  }
  return { path: `${bin}${path.delimiter}${process.env.PATH}`, log };
}

test('a probe whose running dev container lacks a folder it needs stops nothing: the container is neither removed nor made again, and the probe does not run', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, dir, probes, { inside: false });
  const shims = containerShims();
  const saved = process.env.PATH;
  process.env.PATH = shims.path;
  try {
    const cmd = probeCommand(box, 'node {probes}/B1/a.mjs', {}, 60);
    const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } });
    assert.equal(run.status, 125, run.stderr);
    assert.equal(run.stdout, '', 'the probe did not run');
  } finally {
    process.env.PATH = saved;
  }
  const calls = fs.readFileSync(shims.log, 'utf8').trim().split('\n');
  assert.equal(calls.filter((c) => /^docker rm\b/.test(c)).length, 0, 'the container was not removed');
  assert.equal(calls.filter((c) => /^devcontainer up\b/.test(c)).length, 1, 'the container was made once, not again');
});

// a process of a probe in its own group, so that a signal to the run's group does not reach it: only the run's end can
const LEAVE = "import fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', detached: true });\nc.unref();\nfs.writeFileSync(process.env.PID_FILE, String(c.pid));\n";
const STAY = `${LEAVE}setTimeout(() => {}, 60000);\n`;

// a process that is alive: a zombie has ended, and reads as ended; a Mac has no /proc, and ps reads the state there
function alive(pid) {
  if (process.platform === 'win32') {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
  if (process.platform !== 'linux') {
    const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
    return state !== '' && !state.startsWith('Z');
  }
  try {
    return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
}

async function waitFor(test, ms = 20000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((done) => setTimeout(done, 50));
  }
}

test('a process a probe leaves running in its container is ended when the run ends', () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'leave.mjs'), LEAVE);
  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-pid-')), 'pid');
  made.push(path.dirname(pidFile));
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/leave.mjs', {}, 60);
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, PID_FILE: pidFile }, shimPath()) });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(alive(Number(fs.readFileSync(pidFile, 'utf8'))), false, 'the process it left is ended');
});

test('a run that is stopped ends the processes its probe left running in its container too', async () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'stay.mjs'), STAY);
  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-pid-')), 'pid');
  made.push(path.dirname(pidFile));
  const box = probeBox(root, dir, probes, { inside: false });
  const cmd = containerCommand(box, 'node {probes}/B1/stay.mjs', {}, 120);
  const child = spawn(SH, ['-c', cmd], { env: withPath({ ...process.env, PID_FILE: pidFile }, shimPath()), detached: true, stdio: 'ignore' });
  await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').trim() !== '');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.equal(alive(pid), true, 'the process it left runs while the run goes on');
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else process.kill(-child.pid, 'SIGTERM');
  await once(child, 'exit');
  assert.equal(alive(pid), false, 'the process it left is ended with the run');
});
