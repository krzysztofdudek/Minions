import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { SCRIPT, track, until, withEnv } from '../board.mjs';
import { BEAT_MS, engineDriver, engineLockDir } from '../../lib/engine.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { changedHub, hubPid } from '../hub-restart-kit.mjs';
import { TAG, driven, slowPush } from '../hub-programs-kit.mjs';

const IDLE = 'setInterval(() => {}, 1000)';
const idle = () => track(spawn(process.execPath, ['-e', IDLE], { stdio: 'ignore' }));
const record = (e, hub) => {
  const file = path.join(e.base, 'home', 'hub.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ started: new Date().toISOString(), hub: true, ...hub }));
  return file;
};

// a hub command in a process of its own, while this one goes on answering
function hubCommand(e, args, env = {}) {
  const child = track(spawn(process.execPath, [SCRIPT, 'hub', ...args], { cwd: e.base, env: e.env(env) }));
  const run = { child, all: '', code: null };
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (run.all += d));
  run.ended = new Promise((resolve) => child.once('close', (code) => {
    run.code = code;
    resolve(run);
  }));
  return run;
}

async function served(answer) {
  const server = http.createServer(answer);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { port, url: `http://127.0.0.1:${port}/`, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}

test('hub --stop returns only once the hub and its engines are gone: it waits for the step an engine is in and says so', withEnv({ git: false }, async (e) => {
  const slow = driven(e, 'slow');
  const push = slowPush(e, slow);
  const h = home(e, 'machine', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  e.card('the slow work', '[see] it is there', TAG, slow.at);
  const hub = await startHub(e, h);
  try {
    await push.begun();
    const engine = engineDriver(slow.dir).pid;
    const stop = hubCommand(e, ['--stop'], { MINIONS_HOME: h });
    await until(() => `the stop says what it waits for: ${stop.all}`, () => stop.all.includes(`waiting for the step its engine is in to end: slow (pid ${engine})`));
    assert.ok(!pidAlive(hub.child.pid), 'the hub is gone');
    assert.ok(pidAlive(engine), 'the engine ends its step');
    assert.equal(stop.code, null, 'the stop has not returned');
    push.go();
    await stop.ended;
    assert.equal(stop.code, 0, stop.all);
    assert.match(stop.all, /^stopped the hub at \S+; every engine stays on in its record$/m);
    assert.ok(!pidAlive(engine), 'the engine is gone');
    assert.ok(!fs.existsSync(engineLockDir(slow.dir)), 'and let go of its lock');
  } finally {
    push.go();
    await stopHub(e, h, hub.child);
  }
}));

test('hub --stop of a hub that restarted on new code returns only once the process that ran the restart is gone too', withEnv({ git: false }, async (e) => {
  const { h, code, hub } = await changedHub(e);
  try {
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub restarts\n${hub.out()}`, () => hubPid(h) && hubPid(h) !== hub.child.pid);
    const restarted = hubPid(h);
    await until('the restarted hub answers', async () => (await fetch(new URL('/ping', hub.url)).catch(() => null))?.status === 200);
    e.ok(['hub', '--stop'], { cwd: e.base, env: { MINIONS_HOME: h } });
    assert.deepEqual([restarted, hub.child.pid].map(pidAlive), [false, false]);
  } finally {
    await stopHub(e, h, hub.child);
  }
}));

test('hub --stop never ends a process that only reuses the number of a hub or of an engine that is gone', withEnv({}, async (e) => {
  e.board();
  e.ok(['hub', 'find', 'add', e.dir]);
  // the process ends by itself when its input closes: a signal sent to it is pending before that and wins, so the way it ended tells who ended it
  const other = track(spawn(process.execPath, ['-e', "process.stdin.on('data', () => {}).on('end', () => process.exit(7))"], { stdio: ['pipe', 'ignore', 'ignore'] }));
  const ended = new Promise((resolve) => other.once('exit', (code, signal) => resolve(signal ?? code)));
  record(e, { pid: other.pid, port: 1, url: 'http://127.0.0.1:1/' });
  const lock = engineLockDir(e.dir);
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'owner'), `${other.pid}\n`);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: other.pid, via: 'hub', url: null, parent: spawnSync(process.execPath, ['-e', '']).pid, beat: BEAT_MS }));
  const long = new Date(Date.now() - 60 * 60 * 1000);
  fs.writeFileSync(path.join(lock, 'beat'), '');
  fs.utimesSync(path.join(lock, 'beat'), long, long);
  assert.equal(e.ok(['hub', '--status']).trim(), 'not running');
  assert.equal(e.ok(['hub', '--stop']).trim(), 'not running');
  other.stdin.end();
  assert.equal(await ended, 7, 'the stranger ended by itself');
}));

test('hub --stop and --status keep the record of a hub that does not answer while its process lives', withEnv({ git: false }, async (e) => {
  const mute = idle();
  const gone = new Promise((r) => mute.once('exit', r));
  const port = await new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const at = s.address().port;
      s.close(() => r(at));
    });
  });
  const url = `http://127.0.0.1:${port}/`;
  const file = record(e, { pid: mute.pid, port, url, id: 'mute-hub' });
  assert.equal(e.ok(['hub', '--status'], { cwd: e.base }).trim(), `no answer from ${url}; its process ${mute.pid} still runs`);
  const stop = e.run(['hub', '--stop'], { cwd: e.base });
  assert.equal(stop.code, 1);
  assert.match(stop.all, /the hub at \S+ was not stopped: it does not answer/);
  assert.ok(fs.existsSync(file), 'the record stays');
  assert.ok(pidAlive(mute.pid), 'the process lives');
  mute.kill('SIGKILL');
  await gone;
  assert.equal(e.ok(['hub', '--stop'], { cwd: e.base }).trim(), 'not running');
  assert.ok(!fs.existsSync(file));
}));

test('hub --stop keeps the record of a living hub while another server answers at its address', withEnv({ git: false }, async (e) => {
  const mine = idle();
  const stranger = await served((req, res) => res.end(JSON.stringify({ id: 'another-server' })));
  const file = record(e, { pid: mine.pid, port: stranger.port, url: stranger.url, id: 'recorded-hub' });
  try {
    const status = await hubCommand(e, ['--status']).ended;
    assert.equal(status.all.trim(), `no answer from ${stranger.url}; its process ${mine.pid} still runs`);
    const stop = await hubCommand(e, ['--stop']).ended;
    assert.equal(stop.code, 1);
    assert.match(stop.all, /was not stopped/);
    assert.ok(fs.existsSync(file), 'the record stays');
    assert.ok(pidAlive(mine.pid), 'the process lives');
  } finally {
    mine.kill('SIGKILL');
    await stranger.close();
  }
}));

test('hub --stop stops a hub too busy to answer its first ping in time', withEnv({ git: false }, async (e) => {
  const busy = idle();
  const gone = new Promise((r) => busy.once('exit', r));
  let pings = 0;
  const fake = await served((req, res) => {
    pings++;
    if (pings > 1) res.end(JSON.stringify({ id: 'busy-hub' }));
  });
  record(e, { pid: busy.pid, port: fake.port, url: fake.url, id: 'busy-hub' });
  try {
    const stop = await hubCommand(e, ['--stop']).ended;
    assert.match(stop.all, new RegExp(`^stopped the hub at ${fake.url}`, 'm'));
    assert.equal(pings, 2);
    await gone;
  } finally {
    busy.kill('SIGKILL');
    await fake.close();
  }
}));

test('the hub answers whether it runs and nothing else, and only to a request that names this machine or a name it was given', withEnv({}, async (e) => {
  e.board();
  e.ok(['hub', 'find', 'add', e.dir]);
  const h = path.join(e.base, 'home');
  const hub = await startHub(e, h, ['--allow-host', 'board.example']);
  const { port } = new URL(hub.url);
  const ask = (p, { host = `127.0.0.1:${port}`, method = 'GET' } = {}) => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: p, method, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    }).on('error', reject).end();
  });
  try {
    const ping = await ask('/ping');
    assert.deepEqual(JSON.parse(ping.body), { id: JSON.parse(fs.readFileSync(path.join(h, 'hub.json'), 'utf8')).id, hub: true, pid: hub.child.pid });
    assert.equal(ping.headers['access-control-allow-origin'], undefined);
    for (const p of ['/', '/index.html', '/state', '/state?scan', '/events', '/b/any/', '/b/any/state', '//', '/nothing']) assert.equal((await ask(p)).status, 404, p);
    for (const p of ['/ping', '/act', '/b/any/act']) assert.equal((await ask(p, { method: 'POST' })).status, 404, `POST ${p}`);
    for (const host of [`LOCALHOST:${port}`, `[::1]:${port}`, '127.0.0.1', `board.example:${port}`]) assert.equal((await ask('/ping', { host })).status, 200, host);
    for (const host of [`localhost.:${port}`, `127.0.0.2:${port}`, `evil.example:${port}`, `localhost.evil.example:${port}`]) assert.equal((await ask('/ping', { host })).status, 403, host);
  } finally {
    await stopHub(e, h, hub.child);
  }
}));
