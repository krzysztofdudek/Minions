import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, SCRIPT, stopServer, until, PATIENCE, track } from './helpers.mjs';
import { readJson, OWNERLESS_MS, pidAlive } from '../lib/util.mjs';
import { engineLoop, engineDriver, BEAT_MS, BEAT_LOST_MS } from '../lib/engine.mjs';
import { S, setup, of, settle, started, serveUntilUrl } from './engine-kit.mjs';

test('engine: serve --stop turns the engine off, a plain serve then starts no agent, and serve --drive turns it on again', withEnv({}, async (e) => {
  setup(e);
  let child = await serveUntilUrl(e);
  const closed = new Promise((r) => child.once('close', r));
  assert.match(e.ok(['serve', '--stop']), /^stopped the server at \S+; the engine is off$/m);
  await closed;
  assert.equal(e.json(['board']).board.engine.on, false);
  assert.equal(of(e, 'engine').pop().on, false);
  assert.equal(e.ok(['serve', '--stop']).trim(), 'not running');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const since = Date.now();
  child = await serveUntilUrl(e);
  try {
    const round = path.join(e.dir, '.minions', 'local', 'engine.round.json');
    await until('the plain server\'s engine ended a round', () => {
      const r = readJson(round, null);
      return r && !r.busy && Date.parse(r.at) >= since;
    });
    assert.deepEqual(of(e, 'agent.start'), []);
    assert.deepEqual(of(e, 'batch.open'), []);
  } finally {
    await stopServer(e, child);
  }
  child = await serveUntilUrl(e, ['--drive', '--words', 'drive it again']);
  try {
    const end = Date.now() + PATIENCE;
    while (!of(e, 'agent.start').length) {
      if (Date.now() > end) throw new Error(`no agent started: ${e.ok(['next'])}\nthe server said:\n${child.said}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(of(e, 'agent.start')[0].role, 'worker');
    await settle(e);
  } finally {
    await stopServer(e, child);
  }
  assert.equal(e.json(['board']).board.engine.on, false);
}));

test('engine: an engine that finds a lock named by no one, left longer ago than a lock is taken, takes it instead of leaving the board without one', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), '');
  const left = (Date.now() - OWNERLESS_MS - 60000) / 1000;
  fs.utimesSync(lock, left, left);
  const ac = new AbortController();
  const said = [];
  const loop = engineLoop(e.dir, { signal: ac.signal, log: (l) => said.push(l), via: 'test' });
  try {
    assert.equal(Number(fs.readFileSync(path.join(lock, 'owner'), 'utf8').split('\n')[0]), process.pid);
    assert.deepEqual(said.filter((l) => /another engine/.test(l)), []);
  } finally {
    ac.abort();
    await loop;
  }
  assert.ok(!fs.existsSync(lock));
}));

test('engine: an engine that finds the lock held by the engine of a stopped server waits for it to end, then takes the lock', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const old = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${old.pid}\n`);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: old.pid, via: 'serve', url: null, parent: gone }));
  const next = track(spawn(process.execPath, [SCRIPT, '_engine'], { cwd: e.dir, env: e.env() }));
  let out = '';
  next.stdout.on('data', (d) => (out += d));
  next.stderr.on('data', (d) => (out += d));
  const ended = new Promise((r) => next.once('close', r));
  try {
    await until(() => `the engine waits for the old one: ${out}`, () => new RegExp(`waiting for the engine of a stopped server \\(pid ${old.pid}\\) to end`).test(out));
    old.kill('SIGKILL');
    const owner = () => {
      try {
        return fs.readFileSync(path.join(lock, 'owner'), 'utf8');
      } catch {
        return '';
      }
    };
    await until(() => `the engine takes the lock: ${out}`, () => owner().startsWith(`${next.pid}\n`));
    assert.doesNotMatch(out, /another engine runs/);
  } finally {
    old.kill('SIGKILL');
    next.kill('SIGTERM');
    await ended;
  }
}));

test('engine: an engine that cannot take its lock for another reason says why, not that another engine runs', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const local = path.join(e.dir, '.minions', 'local');
  fs.chmodSync(local, 0o500);
  const said = [];
  try {
    assert.equal(await engineLoop(e.dir, { log: (l) => said.push(l), via: 'test' }), null);
  } finally {
    fs.chmodSync(local, 0o700);
  }
  assert.deepEqual(said.filter((l) => /another engine/.test(l)), []);
  assert.match(said.join('\n'), /^the engine cannot take its lock .*engine\.lock: EACCES/m);
}));

test('engine: an engine that finds a live engine holding the lock says so at once', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const ac = new AbortController();
  const first = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    const r = e.run(['_engine']);
    assert.match(r.out, /another engine runs for this record: an engine \(pid \d+\)/);
    const said = [];
    const started = Date.now();
    assert.equal(await engineLoop(e.dir, { log: (l) => said.push(l), via: 'test' }), null);
    assert.ok(Date.now() - started < OWNERLESS_MS, 'it waited as for a lock nobody holds');
    assert.match(said.join('\n'), /another engine runs for this record/);
  } finally {
    ac.abort();
    await first;
  }
}));

test('engine: an engine started by a hub ends and lets go of its lock when the hub is killed, even while its process number belongs to a living process', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  const reused = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const start = `const c = require('node:child_process').spawn(process.execPath, [${S}, '_engine', '--parent', '${reused.pid}', '--parent-pipe', '--via', 'hub'], { stdio: ['pipe', 'ignore', 'ignore'], detached: true, windowsHide: true }); console.log(c.pid); setInterval(() => {}, 1000);`;
  const hub = track(spawn(process.execPath, ['-e', start], { cwd: e.dir, env: e.env(), stdio: ['ignore', 'pipe', 'ignore'] }));
  let engine = null;
  try {
    engine = await new Promise((r) => hub.stdout.once('data', (d) => r(Number(String(d).trim()))));
    await until('the engine takes its lock', () => fs.existsSync(path.join(lock, 'holder.json')) && readJson(path.join(lock, 'holder.json'), {}).pid === engine);
    hub.kill('SIGKILL');
    await until('the engine ends with the hub and lets go of its lock', () => !pidAlive(engine) && !fs.existsSync(lock));
  } finally {
    hub.kill('SIGKILL');
    reused.kill('SIGKILL');
    if (engine && pidAlive(engine)) {
      // the engine can end between the look and the kill, and the kill's error would then replace why the test failed
      try {
        process.kill(engine, 'SIGKILL');
      } catch (err) {
        if (err.code !== 'ESRCH') throw err;
      }
    }
  }
}));

test('engine: a lock whose engine stopped beating is free though a living process has its number, and an engine takes it at once', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  const reused = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  try {
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner'), `${reused.pid}\n`);
    fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: reused.pid, via: 'hub', url: null, parent: gone, beat: BEAT_MS }));
    fs.writeFileSync(path.join(lock, 'beat'), '');
    assert.equal(engineDriver(e.dir)?.pid, reused.pid, 'an engine that beats holds its lock');
    const left = (Date.now() - BEAT_LOST_MS - 5000) / 1000;
    fs.utimesSync(path.join(lock, 'beat'), left, left);
    assert.equal(engineDriver(e.dir), null, 'the board does not look driven by the process that took the number');

    const ac = new AbortController();
    const said = [];
    const started = Date.now();
    const loop = engineLoop(e.dir, { signal: ac.signal, log: (l) => said.push(l), via: 'test' });
    try {
      assert.ok(Date.now() - started < OWNERLESS_MS, 'it waited as for a lock nobody holds');
      assert.equal(Number(fs.readFileSync(path.join(lock, 'owner'), 'utf8').split('\n')[0]), process.pid);
      assert.deepEqual(said.filter((l) => /another engine/.test(l)), []);
      assert.equal(readJson(path.join(lock, 'holder.json'), {}).beat, BEAT_MS);
      const first = fs.statSync(path.join(lock, 'beat')).mtimeMs;
      await until('the engine beats', () => fs.statSync(path.join(lock, 'beat')).mtimeMs > first, BEAT_MS * 5);
      assert.equal(engineDriver(e.dir)?.pid, process.pid);
    } finally {
      ac.abort();
      await loop;
    }
    assert.ok(!fs.existsSync(lock));
    assert.ok(pidAlive(reused.pid));
  } finally {
    reused.kill('SIGKILL');
  }
}));

test('engine: a lock its holder let go of reads as free for every reader, though its folder stayed and a living process has its number', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  const reused = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  try {
    const token = 'letgonetoken';
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner'), `${reused.pid}\n${new Date().toISOString()}\n${token}\n`);
    fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: reused.pid, via: 'hub', url: null, parent: gone, beat: BEAT_MS }));
    fs.writeFileSync(path.join(lock, 'beat'), '');
    assert.equal(engineDriver(e.dir)?.pid, reused.pid, 'an engine that beats holds its lock');
    fs.writeFileSync(path.join(lock, `released.${token}`), `${new Date().toISOString()}\n`);
    assert.equal(engineDriver(e.dir), null, 'a lock its holder let go of does not look driven, whatever number it still names');
  } finally {
    reused.kill('SIGKILL');
  }
}));
