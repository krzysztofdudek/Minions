import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, waitForGo, stopByCommand, pagePiece, SCRIPT } from './helpers.mjs';
import { makeDoor, hubKey, KEY_HEADER } from '../lib/peers.mjs';
import { hubState, HUB_PAGE } from '../lib/hub.mjs';
import { machineName } from '../lib/machine.mjs';
import { realMs } from '../lib/clock.mjs';
import { VERSION } from '../lib/util.mjs';

const SENTENCE = 'loading or running a model';
const POSIX = process.platform !== 'win32';

function call(base, p, { method = 'GET', key = null, body = null } = {}) {
  const u = new URL(p, base);
  return new Promise((resolve, reject) => {
    const data = body == null ? null : JSON.stringify(body);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers: { ...(key == null ? {} : { [KEY_HEADER]: key }), ...(data ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function openDoor(e, { env = {}, clock } = {}) {
  const door = makeDoor({ env: e.env(env), clock }).server;
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${door.address().port}/`;
  return { base, close: () => new Promise((r) => door.close(r)) };
}

const settingsOf = (e) => JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8'));
const table = (e) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'resources.json'), 'utf8'));
  } catch {
    return {};
  }
};
const peer = (id, extra = {}) => ({ id, machine: 'studio-vm', board: 'ImageStudio', batch: 'B12', cmd: 'python trials.py', ...extra });
const take = (d, key, id, extra = {}, name = 'gpu') => call(d.base, `/peer/v1/resources/${name}/take`, { method: 'POST', key, body: peer(id, extra) });

test('hub key makes, reads, tells and drops the key without ever printing it, and the environment holds over the file', withEnv({ git: false }, async (e) => {
  assert.match(e.ok(['hub', 'key']), /^no key is set: this machine's hub keeps no queue for other machines/m);
  const made = e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  assert.ok(typeof key === 'string' && key.length >= 32, 'a key is stored in the settings');
  assert.ok(!made.includes(key), 'the key is not printed');
  if (POSIX) assert.equal(fs.statSync(path.join(e.base, 'home', 'settings.json')).mode & 0o777, 0o600, 'only the user reads the file that holds it');
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  if (POSIX) assert.equal(fs.statSync(path.join(e.base, 'home', 'settings.json')).mode & 0o777, 0o600, 'another setting keeps the file private');
  const told = e.ok(['hub', 'key']);
  assert.match(told, /^a key is set in .*settings\.json$/m);
  assert.ok(!told.includes(key));
  assert.ok(!e.ok(['hub', 'key', '--json']).includes(key), 'its answer for a machine carries no key either');
  const refused = e.run(['hub', 'key', 'typed-on-the-line']);
  assert.notEqual(refused.code, 0);
  assert.ok(!refused.all.includes('typed-on-the-line'), 'a key given as an argument is refused and not repeated');
  assert.equal(settingsOf(e).hub.key, key);
  const read = e.ok(['hub', 'key', '-'], { input: 'carried-from-the-host\n' });
  assert.ok(!read.includes('carried-from-the-host'));
  assert.equal(settingsOf(e).hub.key, 'carried-from-the-host');
  assert.notEqual(e.run(['hub', 'key', '-'], { input: '' }).code, 0, 'nothing on standard input is refused');
  assert.equal(settingsOf(e).hub.key, 'carried-from-the-host');
  assert.match(e.ok(['hub', 'key'], { env: { MINIONS_HUB_KEY: 'from-the-container' } }), /^a key is set: MINIONS_HUB_KEY holds it$/m);
  assert.deepEqual(hubKey(e.env({ MINIONS_HUB_KEY: 'from-the-container' })), { key: 'from-the-container', from: 'env' });
  const door = await openDoor(e, { env: { MINIONS_HUB_KEY: 'from-the-container' } });
  try {
    assert.equal((await call(door.base, '/peer/v1/hello', { key: 'from-the-container' })).status, 200);
    assert.equal((await call(door.base, '/peer/v1/hello', { key: 'carried-from-the-host' })).status, 401, 'the file\'s key gives way to the environment');
  } finally {
    await door.close();
  }
  assert.match(e.ok(['hub', 'key', '--drop']), /^removed the key from /m);
  assert.equal(settingsOf(e).hub.key, undefined);
  assert.equal(settingsOf(e).hub.resources.gpu.what, SENTENCE, 'dropping the key keeps the other settings');
  assert.match(e.ok(['hub', 'key']), /^no key is set/m);
}));

test('a hub with no key refuses every resource request, and one with a key refuses a request with none or another, never showing a part of it', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const door = await openDoor(e);
  const requests = [['/peer/v1/hello'], ['/peer/v1/resources'], ['/peer/v1/resources/gpu/take', 'POST'], ['/peer/v1/resources/gpu/free', 'POST']];
  try {
    for (const [p, method] of requests) {
      const r = await call(door.base, p, { method, key: 'any', body: method ? peer('a1') : null });
      assert.equal(r.status, 403, p);
      assert.equal(r.json.cause, 'no-key');
      assert.match(r.json.said, /no key is set on it/);
    }
    assert.deepEqual(table(e), {}, 'nothing stood in the line');
    e.ok(['hub', 'key', '--new']);
    const key = settingsOf(e).hub.key;
    const pieces = Array.from({ length: key.length - 5 }, (_, i) => key.slice(i, i + 6));
    for (const [p, method] of requests) {
      for (const sent of [null, 'another-key', key.slice(0, -1), `${key}x`]) {
        const r = await call(door.base, p, { method, key: sent, body: method ? peer('a1') : null });
        assert.equal(r.status, 401, `${p} with ${sent == null ? 'no key' : 'another key'}`);
        assert.equal(r.json.cause, 'key');
        assert.ok(!pieces.some((x) => r.text.includes(x)), 'the refusal carries no part of the key');
      }
    }
    assert.deepEqual(table(e), {});
    assert.equal((await call(door.base, '/peer/v1/hello', { key })).status, 200);
  } finally {
    await door.close();
  }
}));

test('a take is granted when the place is free and waits with the number ahead when it is not; the same id finds the same entry, and free ends it', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const door = await openDoor(e);
  try {
    assert.equal((await take(door, key, 'one')).json.state, 'granted');
    const two = await take(door, key, 'two', { machine: 'render-box' });
    assert.equal(two.json.state, 'waiting');
    assert.equal(two.json.ahead, 0);
    assert.equal(two.json.using[0].machine, 'studio-vm');
    const three = await take(door, key, 'three', { machine: 'render-box' });
    assert.deepEqual([three.json.state, three.json.ahead], ['waiting', 1]);
    assert.equal((await take(door, key, 'one')).json.state, 'granted', 'a take repeated by the holder finds its own place');
    assert.equal((await take(door, key, 'one', { holds: true })).json.state, 'granted');
    assert.deepEqual([(await take(door, key, 'two', { machine: 'render-box' })).json.ahead, (await take(door, key, 'three', { machine: 'render-box' })).json.ahead], [0, 1], 'a repeated wait keeps its place');
    assert.equal(table(e).gpu.using.length, 1, 'the holder takes one place');
    assert.equal(table(e).gpu.waiting.length, 2, 'each waiting command stands once');
    const freed = await call(door.base, '/peer/v1/resources/gpu/free', { method: 'POST', key, body: peer('one') });
    assert.deepEqual([freed.status, freed.json.state], [200, 'ok']);
    assert.equal((await take(door, key, 'two', { machine: 'render-box' })).json.state, 'granted');
    assert.equal((await take(door, key, 'three', { machine: 'render-box' })).json.ahead, 0);
    await call(door.base, '/peer/v1/resources/gpu/free', { method: 'POST', key, body: peer('two', { machine: 'render-box' }) });
    await call(door.base, '/peer/v1/resources/gpu/free', { method: 'POST', key, body: peer('three', { machine: 'render-box' }) });
    assert.deepEqual(table(e), {}, 'free ends each entry');
  } finally {
    await door.close();
  }
}));

// a command that writes when it starts and ends, and ends only once its go file is there
function heavy(e, name) {
  const file = path.join(e.base, 'scripts', `${name}.mjs`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const log = path.join(e.base, 'order.log');
  fs.writeFileSync(file, `const fs = await import('node:fs');
fs.appendFileSync(${JSON.stringify(log)}, 'start ${name}\\n');
${waitForGo(path.join(e.base, `go-${name}`)).trim()}
fs.appendFileSync(${JSON.stringify(log)}, 'end ${name}\\n');
`);
  return [process.execPath, file];
}
const order = (e) => {
  const log = path.join(e.base, 'order.log');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
};

function use(e, args) {
  const child = track(spawn(process.execPath, [SCRIPT, 'use', ...args], { cwd: e.base, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const done = new Promise((r) => child.once('close', (code) => r({ code, err })));
  return { done, err: () => err };
}

test('a command of the keeper\'s own machine and a take from another machine stand in one line: neither is granted while the other holds', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const here = machineName(e.env());
  const door = await openDoor(e);
  try {
    const local = use(e, ['gpu', '--', ...heavy(e, 'local')]);
    await until('the local command runs', () => order(e).includes('start local'));
    const waits = await take(door, key, 'vm1');
    assert.equal(waits.json.state, 'waiting');
    assert.equal(waits.json.using[0].machine, here, 'the take names the machine whose command holds');
    fs.writeFileSync(path.join(e.base, 'go-local'), '');
    assert.equal((await local.done).code, 0);
    assert.equal((await take(door, key, 'vm1')).json.state, 'granted');
    const second = use(e, ['gpu', '--', ...heavy(e, 'second')]);
    await until('the local command waits for the other machine', () => /waiting for gpu/.test(second.err()));
    assert.match(second.err(), /used now by B12 of ImageStudio on studio-vm \("python trials\.py"\)/);
    await new Promise((d) => setTimeout(d, 1000));
    assert.ok(!order(e).includes('start second'), 'it does not run while the other machine holds');
    assert.equal((await take(door, key, 'vm1', { holds: true })).json.state, 'granted');
    await call(door.base, '/peer/v1/resources/gpu/free', { method: 'POST', key, body: peer('vm1') });
    await until('the local command runs once the other machine frees it', () => order(e).includes('start second'));
    fs.writeFileSync(path.join(e.base, 'go-second'), '');
    assert.equal((await second.done).code, 0);
    assert.deepEqual(order(e), ['start local', 'end local', 'start second', 'end second']);
  } finally {
    await door.close();
  }
}));

test('an entry of another machine whose takes stopped is dropped once its lease is over, and time in which the hub did not run does not count', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  let slept = 0;
  // a beat of 0.2 s makes the lease 1.2 s
  const door = await openDoor(e, { env: { MINIONS_RESOURCE_BEAT: '0.2' }, clock: () => realMs() + slept });
  try {
    assert.equal((await take(door, key, 'dies')).json.state, 'granted');
    const since = Date.now();
    await until('the next in line is granted once the lease of the silent one is over', async () => (await take(door, key, 'next', { machine: 'render-box' })).json.state === 'granted', 20000);
    assert.ok(Date.now() - since >= 1000, 'not before the lease is over');
    assert.equal((await take(door, key, 'dies', { holds: true })).json.state, 'lost', 'the dropped one learns it lost its place');

    assert.equal((await take(door, key, 'later', { machine: 'third-vm' })).json.state, 'waiting');
    slept += 120000;
    for (let i = 0; i < 3; i++) {
      assert.equal((await take(door, key, 'later', { machine: 'third-vm' })).json.state, 'waiting', 'two minutes the hub slept do not end the holder\'s lease');
      await new Promise((d) => setTimeout(d, 100));
    }
    await until('the holder is dropped once its lease runs out in time the hub ran', async () => (await take(door, key, 'later', { machine: 'third-vm' })).json.state === 'granted', 20000);
  } finally {
    await door.close();
  }
}));

test('a take that says it holds, for an entry no longer in the table, is answered lost and takes no place', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const door = await openDoor(e);
  try {
    const r = await take(door, key, 'gone', { holds: true });
    assert.deepEqual([r.status, r.json.state], [200, 'lost']);
    assert.deepEqual(table(e), {}, 'it takes no place');
    assert.equal((await take(door, key, 'holder')).json.state, 'granted');
    assert.equal((await take(door, key, 'gone', { holds: true })).json.state, 'lost');
    assert.deepEqual(table(e).gpu.waiting, [], 'nor a place in the line');
  } finally {
    await door.close();
  }
}));

test('a take for a resource the machine does not name, or for one that names a keeper itself, is refused with that reason', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'resource', 'vpn', '--what', 'reaching the office network']);
  e.ok(['hub', 'key', '--new']);
  const s = settingsOf(e);
  s.hub.resources.vpn.keeper = 'http://office-host:4517';
  fs.writeFileSync(path.join(e.base, 'home', 'settings.json'), JSON.stringify(s));
  const key = s.hub.key;
  const door = await openDoor(e);
  try {
    const unknown = await take(door, key, 'a', {}, 'tpu');
    assert.deepEqual([unknown.status, unknown.json.cause], [404, 'unknown']);
    assert.match(unknown.json.said, /names no resource tpu/);
    const chained = await take(door, key, 'a', {}, 'vpn');
    assert.deepEqual([chained.status, chained.json.cause], [409, 'kept-elsewhere']);
    assert.match(chained.json.said, /hands the queue of vpn on to a keeper of its own/);
    assert.deepEqual(table(e), {});
  } finally {
    await door.close();
  }
}));

test('the hub\'s state names for each resource what uses it and what waits, each with its machine, and the hub page draws that line', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const here = machineName(e.env());
  const door = await openDoor(e);
  try {
    const local = use(e, ['gpu', '--', ...heavy(e, 'local')]);
    await until('the local command runs', () => order(e).includes('start local'));
    assert.equal((await take(door, key, 'vm1')).json.state, 'waiting');
    const st = hubState([], new Map(), [], process.pid, new Map(), e.env());
    const [gpu] = st.resources;
    assert.equal(gpu.name, 'gpu');
    assert.equal(gpu.using[0].machine, here);
    assert.equal(gpu.waiting[0].machine, 'studio-vm');
    assert.match(gpu.line, new RegExp(`^gpu: used by .* on ${here.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(".*local\\.mjs"\\) since \\d\\d:\\d\\d · waits: B12 of ImageStudio on studio-vm \\("python trials\\.py"\\) since \\d\\d:\\d\\d$`));
    const listed = await call(door.base, '/peer/v1/resources', { key });
    assert.equal(listed.json.resources[0].waiting[0].machine, 'studio-vm');
    const source = fs.readFileSync(HUB_PAGE, 'utf8');
    const draw = new Function(`const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');\n${pagePiece(source, 'resourcesHtml')}\nreturn resourcesHtml;`)();
    assert.ok(draw(st.resources).includes(`>${gpu.line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`));
    assert.match(pagePiece(source, 'boardsHtml'), /resourcesHtml\(d\.resources\)/, 'the page draws the lines in its first section');
    fs.writeFileSync(path.join(e.base, 'go-local'), '');
    assert.equal((await local.done).code, 0);
  } finally {
    await door.close();
  }
}));

function startHub(e, args) {
  const child = track(spawn(process.execPath, [SCRIPT, 'hub', '--port', '0', ...args], { cwd: e.base, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n(?:door for other machines: (http:\/\/\S+?)(?: ·.*)?\n)?/m);
      if (m && (!args.includes('--door') || m[2])) resolve({ child, url: m[1], door: m[2] ?? null, out: () => out });
    });
    child.on('close', (code) => reject(new Error(`hub ended with ${code}: ${out}`)));
  });
}

test('the door listens on an address of its own and answers only the requests of other hubs: no board, no page and no act', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const hub = await startHub(e, ['--door', '127.0.0.1', '--door-port', '0']);
  try {
    assert.ok(hub.door && hub.door !== hub.url, 'the door has an address of its own');
    assert.match(hub.out(), /no key is set, so it refuses every request until .*hub key --new/);
    assert.match(e.ok(['hub', '--status']), /^door for other machines: http:\/\/127\.0\.0\.1:\d+\/ · no key is set/m);
    e.ok(['hub', 'key', '--new']);
    const key = settingsOf(e).hub.key;
    for (const [p, method] of [['/'], ['/index.html'], ['/state'], ['/events'], ['/ping'], ['/b/any/'], ['/b/any/act', 'POST'], ['/b/any/state'], ['/icon.svg']]) {
      const r = await call(hub.door, p, { method, key });
      assert.equal(r.status, 404, `${p} is not on the door`);
      assert.match(r.json.said, /answers only the requests of other hubs/);
    }
    const hello = await call(hub.door, '/peer/v1/hello', { key });
    assert.equal(hello.status, 200);
    const own = await call(hub.url, '/peer/v1/hello', { key });
    assert.equal(own.status, 404, 'the hub\'s own address keeps no door');
    assert.equal((await call(hub.url, '/ping')).status, 200, 'the hub\'s page is where it was');
  } finally {
    await stopByCommand(e, hub.child, ['hub', '--stop'], { cwd: e.base });
  }
  assert.notEqual(e.run(['hub', '--door-port', '4999', '--port', '0']).code, 0, 'a door port without a door is refused');
}));

test('every request between hubs goes under /peer/v1, and a request of another version is refused with the versions this hub speaks', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const door = await openDoor(e);
  try {
    for (const p of ['/peer/v2/hello', '/peer/v0/resources', '/peer/latest/resources/gpu/take']) {
      const r = await call(door.base, p, { method: p.endsWith('take') ? 'POST' : 'GET', key, body: p.endsWith('take') ? peer('a') : null });
      assert.equal(r.status, 400, p);
      assert.equal(r.json.cause, 'version');
      assert.deepEqual(r.json.versions, ['v1']);
      assert.match(r.json.said, /^this hub speaks \/peer\/v1, not /);
    }
    assert.equal((await call(door.base, '/resources', { key })).status, 404, 'a request outside the prefix is not answered');
    assert.deepEqual(table(e), {});
  } finally {
    await door.close();
  }
}));

test('a hello on the door answers the machine\'s name, the tool\'s version and the resources this hub keeps, and needs the key', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'resource', 'vpn', '--what', 'reaching the office network']);
  e.ok(['hub', 'key', '--new']);
  const s = settingsOf(e);
  s.machine = 'the-host';
  s.hub.resources.vpn.keeper = 'http://office-host:4517';
  fs.writeFileSync(path.join(e.base, 'home', 'settings.json'), JSON.stringify(s));
  const door = await openDoor(e);
  try {
    assert.equal((await call(door.base, '/peer/v1/hello')).status, 401);
    assert.equal((await call(door.base, '/peer/v1/hello', { key: 'wrong' })).status, 401);
    const r = await call(door.base, '/peer/v1/hello', { key: s.hub.key });
    assert.equal(r.status, 200);
    assert.equal(r.json.machine, 'the-host');
    assert.equal(r.json.version, VERSION);
    assert.deepEqual(r.json.resources, ['gpu'], 'a resource it hands on to a keeper is not one it keeps');
  } finally {
    await door.close();
  }
}));

test('an open hub page hears of a change in the queue of a resource, as of a change on a board', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'key', '--new']);
  const key = settingsOf(e).hub.key;
  const hub = await startHub(e, ['--door', '127.0.0.1', '--door-port', '0']);
  let events = '';
  const u = new URL('/events', hub.url);
  const req = http.get({ host: u.hostname, port: u.port, path: u.pathname }, (res) => res.on('data', (d) => { events += d; }));
  req.on('error', () => {});
  try {
    await until('the page is connected', () => events.includes('event: hello'));
    await new Promise((d) => setTimeout(d, 2500));
    assert.ok(!events.includes('event: change'), 'nothing changed yet');
    assert.equal((await call(hub.door, '/peer/v1/resources/gpu/take', { method: 'POST', key, body: peer('vm1') })).json.state, 'granted');
    await until('the page hears of the take', () => events.includes('event: change'), 15000);
    const st = JSON.parse((await call(hub.url, '/state')).text);
    assert.match(st.resources[0].line, /^gpu: used by B12 of ImageStudio on studio-vm/);
  } finally {
    req.destroy();
    await stopByCommand(e, hub.child, ['hub', '--stop'], { cwd: e.base });
  }
}));
