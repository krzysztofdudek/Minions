import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, makeRepo, SCRIPT, until, stopByCommand, track } from './helpers.mjs';
import { installedCopy, newerInstalled, newerVersion, restartWaits } from '../lib/hub.mjs';
import { driverText, engineDriver, engineLockDir } from '../lib/engine.mjs';
import { commonDir } from '../lib/git.mjs';

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');

// a copy of this plugin, in the folder the plugin cache keeps one version of it in
function copyOf(cache, version) {
  const dir = path.join(cache, 'minions', version);
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(path.join(ROOT, 'skills'), path.join(dir, 'skills'), { recursive: true, filter: (src) => !src.split(path.sep).includes('tests') });
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ ...manifest, version }));
  return { dir, script: path.join(dir, 'skills', 'minions', 'scripts', 'minions.mjs'), version };
}

// the record Claude Code keeps of the plugin it has installed, and the copy it runs
function installed(claude, copy) {
  fs.mkdirSync(path.join(claude, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'minions@minions-marketplace': [{ scope: 'user', installPath: copy.dir, version: copy.version }] } }));
}

function commandOf(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ');
  } catch {
    return null;
  }
}

test('hub: the installed copy of the plugin counts only when it is newer and lies beside the copy the hub runs from', withEnv({ git: false }, (e) => {
  const cache = path.join(e.base, 'cache');
  const old = copyOf(cache, '0.2.0');
  const next = copyOf(cache, '0.2.1');
  const claude = path.join(e.base, 'claude');
  const env = { CLAUDE_CONFIG_DIR: claude };
  installed(claude, next);
  assert.deepEqual(newerInstalled(env, old.dir), { dir: next.dir, script: next.script, version: '0.2.1' });
  assert.equal(newerInstalled(env, next.dir), null, 'a copy is never newer than itself');
  installed(claude, old);
  assert.equal(newerInstalled(env, old.dir), null, 'an installed copy that is not newer is no update');
  installed(claude, next);
  assert.equal(installedCopy(env, ROOT), null, 'a checkout keeps its own code');
  assert.equal(newerInstalled(env, ROOT), null);
  assert.equal(newerInstalled({ CLAUDE_CONFIG_DIR: path.join(e.base, 'none') }, old.dir), null, 'no record, no update');
  for (const [a, b, want] of [['0.2.1', '0.2.0', true], ['0.2.0', '0.2.0', false], ['0.1.0', '0.1.0-alpha.7', true], ['0.1.0-alpha.7', '0.1.0', false], ['0.1.0-alpha.7', '0.1.0-alpha.6', true], ['x', '0.2.0', false]]) {
    assert.equal(newerVersion(a, b), want, `${a} against ${b}`);
  }
}));

test('hub: a restart waits for an engine round and for a landing that run, and goes on when they end', withEnv({}, (e) => {
  const board = path.join(e.base, 'board');
  makeRepo(board);
  const round = path.join(board, '.minions', 'local', 'engine.round.json');
  fs.mkdirSync(path.dirname(round), { recursive: true });
  // the code folder is the test board: a landing in the repository the tests run from must not count here
  assert.equal(restartWaits([board], board), null);
  fs.writeFileSync(round, JSON.stringify({ at: new Date().toISOString(), busy: process.pid, gap: null }));
  assert.equal(restartWaits([board], board), null, 'a busy process that holds no engine lock runs no round');
  const engine = engineLockDir(board);
  const heldBy = (parent) => fs.writeFileSync(path.join(engine, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: null, parent }));
  fs.mkdirSync(engine);
  fs.writeFileSync(path.join(engine, 'owner'), `${process.pid}\n`);
  heldBy(process.ppid);
  assert.match(restartWaits([board], board), /^a round runs on board$/);
  heldBy(spawnSync(process.execPath, ['-e', '']).pid);
  assert.equal(restartWaits([board], board), null, 'the engine of a stopped hub runs no round to wait for');
  assert.equal(driverText(engineDriver(board)), `the engine of a stopped hub (pid ${process.pid})`);
  heldBy(process.ppid);
  fs.writeFileSync(round, JSON.stringify({ at: new Date().toISOString(), busy: null, gap: null }));
  assert.equal(restartWaits([board], board), null);
  const lock = path.join(commonDir(board), 'minions-land.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n`);
  assert.match(restartWaits([board], board), /^a landing runs in board$/);
  fs.rmSync(lock, { recursive: true, force: true });
  assert.equal(restartWaits([board], board), null);
}));

test('hub: a hub started from an installed plugin restarts on the newer copy when the plugin updates, on the same address', withEnv({ git: false }, async (e) => {
  const cache = path.join(e.base, 'cache');
  const old = copyOf(cache, '0.2.0');
  const next = copyOf(cache, '0.2.1');
  const claude = path.join(e.base, 'claude');
  installed(claude, old);
  const env = e.env({ CLAUDE_CONFIG_DIR: claude });
  const record = path.join(e.base, 'home', 'hub.json');
  const pidOf = () => {
    try {
      return JSON.parse(fs.readFileSync(record, 'utf8')).pid;
    } catch {
      return null;
    }
  };
  let said = '';
  const hub = track(spawn(process.execPath, [old.script, 'hub', '--port', '0'], { cwd: e.base, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  hub.stdout.on('data', (d) => (said += d));
  hub.stderr.on('data', (d) => (said += d));
  const urls = () => [...said.matchAll(/^(http:\/\/\S+)$/gm)].map((m) => m[1]);
  try {
    const url = await until('the hub prints its address', () => urls()[0]);
    const before = await until('the hub records itself', pidOf);
    installed(claude, next);
    const after = await until('the hub restarts', () => {
      const pid = pidOf();
      return pid && pid !== before ? pid : null;
    });
    await until('the new hub prints its address', () => urls()[1]);
    assert.equal(urls()[1], url, 'the new hub listens on the same address');
    assert.match(said, /the plugin is now 0\.2\.1: the hub restarts on it/);
    assert.equal((await fetch(new URL('/state', url))).status, 200);
    const cmd = commandOf(after);
    if (cmd) assert.ok(cmd.includes(next.script), cmd);
  } finally {
    await stopByCommand(e, hub, ['hub', '--stop'], { cwd: e.base, env });
  }
}));

test('hub: a plugin update onto a copy that does not load is reported, and the hub starts on that copy once it loads, on the same address', withEnv({ git: false }, async (e) => {
  const cache = path.join(e.base, 'cache');
  const old = copyOf(cache, '0.2.0');
  const next = copyOf(cache, '0.2.1');
  const file = path.join(next.dir, 'skills', 'minions', 'scripts', 'lib', 'engine.mjs');
  const good = fs.readFileSync(file, 'utf8');
  const claude = path.join(e.base, 'claude');
  installed(claude, old);
  const env = e.env({ CLAUDE_CONFIG_DIR: claude });
  const record = path.join(e.base, 'home', 'hub.json');
  const pidOf = () => {
    try {
      return JSON.parse(fs.readFileSync(record, 'utf8')).pid;
    } catch {
      return null;
    }
  };
  let said = '';
  const hub = track(spawn(process.execPath, [old.script, 'hub', '--port', '0'], { cwd: e.base, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  hub.stdout.on('data', (d) => (said += d));
  hub.stderr.on('data', (d) => (said += d));
  const urls = () => [...said.matchAll(/^(http:\/\/\S+)$/gm)].map((m) => m[1]);
  try {
    const url = await until('the hub prints its address', () => urls()[0]);
    const before = await until('the hub records itself', pidOf);
    fs.writeFileSync(file, `${good}\nexport const broken = ;\n`);
    installed(claude, next);
    await until('the hub reports the copy that does not load', () => /the hub ended with exit 1: it starts again once its code changes/.test(said));
    fs.writeFileSync(file, good);
    const after = await until('the hub starts on the mended copy', () => {
      const pid = pidOf();
      return pid && pid !== before ? pid : null;
    });
    await until('the new hub prints its address', () => urls()[1]);
    assert.equal(urls()[1], url, 'the new hub listens on the same address');
    assert.equal((await fetch(new URL('/state', url))).status, 200);
    const cmd = commandOf(after);
    if (cmd) assert.ok(cmd.includes(next.script), cmd);
  } finally {
    await stopByCommand(e, hub, ['hub', '--stop'], { cwd: e.base, env });
  }
}));
