import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, waitForGo, SCRIPT } from './helpers.mjs';
import { makeDoor } from '../lib/peers.mjs';

const SENTENCE = 'loading or running a model';
// a beat of 2 seconds: a call to the keeper gets 1 second to answer, a wait asks every 0.4 seconds
const BEAT = '2';

function heavy(e, name, code = 0) {
  const file = path.join(e.base, 'scripts', `${name}.mjs`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const log = path.join(e.base, 'order.log');
  fs.writeFileSync(file, `const fs = await import('node:fs');
fs.appendFileSync(${JSON.stringify(log)}, 'start ${name}\\n');
${waitForGo(path.join(e.base, `go-${name}`)).trim()}
fs.appendFileSync(${JSON.stringify(log)}, 'end ${name}\\n');
process.exit(${code});
`);
  return [process.execPath, file];
}

const order = (e) => {
  const log = path.join(e.base, 'order.log');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
};
const go = (e, name) => fs.writeFileSync(path.join(e.base, `go-${name}`), '');

// one machine: a user folder of its own and a name of its own
function machine(e, name) {
  const home = path.join(e.base, `home-${name}`);
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ machine: name }));
  const env = (extra = {}) => ({ MINIONS_HOME: home, MINIONS_RESOURCE_BEAT: BEAT, ...extra });
  return { name, home, env, ok: (args, o = {}) => e.ok(args, { ...o, env: env(o.env) }), run: (args, o = {}) => e.run(args, { ...o, env: env(o.env) }) };
}

function use(e, m, args, { env = {}, argv = null } = {}) {
  const child = track(spawn(process.execPath, [SCRIPT, ...(argv ?? ['use', ...args])], { cwd: e.base, env: e.env(m.env(env)), stdio: ['ignore', 'pipe', 'pipe'] }));
  let err = '';
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const done = new Promise((r) => child.once('close', (code, signal) => r({ code, signal, err, out })));
  return { child, done, err: () => err };
}

// the command as another process, while this one keeps answering at the door
async function cli(e, m, args) {
  const r = await use(e, m, [], { argv: args }).done;
  assert.equal(r.code, 0, r.err);
  return r.out;
}

const table = (m) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(m.home, 'resources.json'), 'utf8'));
  } catch {
    return {};
  }
};

// the host: its hub keeps the queue of gpu behind its key, and its door listens on a port of this test
async function host(e, { port = 0 } = {}) {
  const k = machine(e, 'host');
  k.ok(['hub', 'key', '--new']);
  k.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const key = JSON.parse(fs.readFileSync(path.join(k.home, 'settings.json'), 'utf8')).hub.key;
  const door = makeDoor({ env: e.env(k.env()) }).server;
  await new Promise((r) => door.listen(port, '127.0.0.1', r));
  const address = `http://127.0.0.1:${door.address().port}`;
  return { ...k, key, address, close: () => new Promise((r) => { door.closeAllConnections?.(); door.close(r); }) };
}

function share(m, keeper, key, extra = []) {
  if (key != null) m.ok(['hub', 'key', '-'], { input: `${key}\n` });
  m.ok(['hub', 'resource', 'gpu', '--keeper', keeper, ...extra]);
}

async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

// a stand-in for a keeper that answers each take as the test says
async function fakeKeeper(answerOf) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      let json = {};
      try {
        json = JSON.parse(body || '{}');
      } catch {}
      seen.push({ path: req.url, body: json });
      const a = answerOf(req.url, json, seen);
      if (a == null) return;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(a));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { address: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

const settingsOf = (m) => JSON.parse(fs.readFileSync(path.join(m.home, 'settings.json'), 'utf8'));

test('hub resource --keeper records the keeper and none brings the queue back; --unreachable records run or wait, and without it the setting is run', withEnv({ git: false }, async (e) => {
  const vm = machine(e, 'vm-one');
  const set = vm.ok(['hub', 'resource', 'gpu', '--keeper', 'http://host.internal:4517/']);
  assert.match(set, /^gpu is kept by http:\/\/host\.internal:4517; when the keeper does not answer, a command takes its place in this machine's own queue$/m);
  assert.equal(settingsOf(vm).hub.resources.gpu.keeper, 'http://host.internal:4517');
  assert.equal(JSON.parse(vm.ok(['hub', 'resource', 'gpu', '--json'])).unreachable, 'run', 'without --unreachable the setting is run');
  vm.ok(['hub', 'resource', 'gpu', '--unreachable', 'wait']);
  assert.equal(settingsOf(vm).hub.resources.gpu.unreachable, 'wait');
  assert.match(vm.ok(['hub', 'resource', 'gpu']), /when the keeper does not answer, a command waits until it answers$/m);
  vm.ok(['hub', 'resource', 'gpu', '--unreachable', 'run']);
  assert.equal(settingsOf(vm).hub.resources.gpu.unreachable, undefined);
  vm.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  assert.equal(settingsOf(vm).hub.resources.gpu.keeper, 'http://host.internal:4517', 'a sentence keeps the keeper');
  assert.notEqual(vm.run(['hub', 'resource', 'gpu', '--unreachable', 'sometimes']).code, 0);
  assert.notEqual(vm.run(['hub', 'resource', 'gpu', '--keeper', 'host.internal']).code, 0, 'an address with no scheme is refused');
  assert.equal(settingsOf(vm).hub.resources.gpu.keeper, 'http://host.internal:4517');
  assert.match(vm.ok(['hub', 'resource', 'gpu', '--keeper', 'none']), /^gpu is kept on vm-one: its queue is this machine's own$/m);
  assert.equal(settingsOf(vm).hub.resources.gpu.keeper, undefined);
  assert.equal(settingsOf(vm).hub.resources.gpu.what, SENTENCE);
}));

test('use of a kept resource on one machine waits while a command of another machine holds it at the keeper, names that machine, and runs when it is freed', withEnv({ git: false }, async (e) => {
  const k = await host(e);
  try {
    const one = machine(e, 'vm-one');
    const two = machine(e, 'vm-two');
    share(one, k.address, k.key);
    share(two, k.address, k.key);
    const first = use(e, one, ['gpu', '--', ...heavy(e, 'first')]);
    await until('the first command runs', () => order(e).includes('start first'), undefined, first.child);
    const second = use(e, two, ['gpu', '--', ...heavy(e, 'second', 3)]);
    await until('the second use says what it waits for', () => /waiting for gpu/.test(second.err()), undefined, second.child);
    assert.match(second.err(), /^minions: waiting for gpu at its keeper http:\/\/127\.0\.0\.1:\d+; used now by .* on vm-one \(".*first\.mjs"\) since \d\d:\d\d$/m);
    assert.equal(table(two).gpu.waiting[0].keeper, k.address, 'the waiting machine notes the wait in its own table');
    await new Promise((d) => setTimeout(d, 1500));
    assert.deepEqual(order(e), ['start first'], 'the second command does not start while the first holds the resource at the keeper');
    go(e, 'first');
    assert.equal((await first.done).code, 0);
    await until('the second command runs', () => order(e).includes('start second'), undefined, second.child);
    go(e, 'second');
    const r = await second.done;
    assert.equal(r.code, 3, r.err);
    assert.deepEqual(order(e), ['start first', 'end first', 'start second', 'end second']);
    assert.deepEqual(table(k), {}, 'both freed their places at the keeper');
    assert.deepEqual(table(two), {});
  } finally {
    await k.close();
  }
}));

test('with a keeper that does not answer, run says so once and runs the command in the machine\'s own queue, and wait says it waits and runs once the keeper answers', withEnv({ git: false }, async (e) => {
  const port = await freePort();
  const address = `http://127.0.0.1:${port}`;
  const vm = machine(e, 'vm-one');
  share(vm, address, 'the-key');
  const plain = use(e, vm, ['gpu', '--', process.execPath, '-e', 'process.exit(4)']);
  const r = await plain.done;
  assert.equal(r.code, 4, r.err);
  assert.equal(r.err, `minions: the keeper of gpu at ${address} does not answer: this machine's own queue holds it\n`);

  const holder = use(e, vm, ['gpu', '--', ...heavy(e, 'local')]);
  await until('the command runs in the machine\'s own queue', () => order(e).includes('start local'), undefined, holder.child);
  const waiter = use(e, vm, ['gpu', '--', process.execPath, '-e', '0']);
  await until('a second command waits in the machine\'s own queue', () => /waiting for gpu; used now by/.test(waiter.err()), undefined, waiter.child);
  go(e, 'local');
  assert.equal((await holder.done).code, 0);
  assert.equal((await waiter.done).code, 0);

  vm.ok(['hub', 'resource', 'gpu', '--unreachable', 'wait']);
  const patient = use(e, vm, ['gpu', '--', ...heavy(e, 'patient', 6)]);
  await until('the use says it waits for the keeper', () => patient.err().includes(`minions: waiting for the keeper of gpu at ${address} to answer`), undefined, patient.child);
  await new Promise((d) => setTimeout(d, 1200));
  assert.deepEqual(order(e).filter((x) => x.includes('patient')), [], 'nothing runs while the keeper is silent');
  assert.equal(patient.err().split('\n').filter((l) => l.includes('waiting for the keeper')).length, 1, 'it says so once');
  const k = await host(e, { port });
  try {
    share(vm, address, k.key, ['--unreachable', 'wait']);
    await until('the command runs once the keeper answers', () => order(e).includes('start patient'), undefined, patient.child);
    assert.equal(table(k).gpu.using[0].machine, 'vm-one', 'it holds the resource at the keeper');
    go(e, 'patient');
    assert.equal((await patient.done).code, 6);
  } finally {
    await k.close();
  }
}));

test('a refused key and a resource the keeper does not name are each told in one line that names the cause, and follow the same setting', withEnv({ git: false }, async (e) => {
  const k = await host(e);
  try {
    const vm = machine(e, 'vm-one');
    share(vm, k.address, 'not-the-key');
    const wrong = await use(e, vm, ['gpu', '--', process.execPath, '-e', 'process.exit(2)']).done;
    assert.equal(wrong.code, 2, wrong.err);
    assert.equal(wrong.err, `minions: the keeper of gpu at ${k.address} refuses this machine's key: this machine's own queue holds it\n`);
    assert.ok(!wrong.err.includes(k.key));

    share(vm, k.address, k.key);
    vm.ok(['hub', 'resource', 'tpu', '--what', 'loading a model on the other card', '--keeper', k.address]);
    const unknown = await use(e, vm, ['tpu', '--', process.execPath, '-e', 'process.exit(0)']).done;
    assert.equal(unknown.code, 0, unknown.err);
    assert.equal(unknown.err, `minions: the keeper of tpu at ${k.address} names no resource tpu: this machine's own queue holds it\n`);

    vm.ok(['hub', 'resource', 'tpu', '--unreachable', 'wait']);
    const waits = use(e, vm, ['tpu', '--', ...heavy(e, 'tpu')]);
    await until('the use says why it waits', () => waits.err().includes(`minions: the keeper of tpu at ${k.address} names no resource tpu: this command waits until the keeper lets it in`), undefined, waits.child);
    await new Promise((d) => setTimeout(d, 1000));
    assert.deepEqual(order(e), [], 'with wait the command does not run');
    k.ok(['hub', 'resource', 'tpu', '--what', 'loading a model on the other card']);
    await until('it runs once the keeper names the resource', () => order(e).includes('start tpu'), undefined, waits.child);
    go(e, 'tpu');
    assert.equal((await waits.done).code, 0);
  } finally {
    await k.close();
  }
}));

test('a keeper that stops answering while the command runs changes nothing for it, and one that answers lost is told once while the command goes on', withEnv({ git: false }, async (e) => {
  let silent = false;
  const quiet = await fakeKeeper((p) => (silent ? null : p.endsWith('/take') ? { ok: true, state: 'granted' } : { ok: true, state: 'ok' }));
  const vm = machine(e, 'vm-one');
  try {
    share(vm, quiet.address, 'the-key');
    const run = use(e, vm, ['gpu', '--', ...heavy(e, 'quiet', 5)]);
    await until('the command runs', () => order(e).includes('start quiet'), undefined, run.child);
    silent = true;
    const asked = quiet.seen.length;
    await until('a beat goes to the silent keeper', () => quiet.seen.length > asked, 10000, run.child);
    await new Promise((d) => setTimeout(d, 2500));
    go(e, 'quiet');
    const r = await run.done;
    assert.equal(r.code, 5, r.err);
    assert.equal(r.err, '', 'the command went on with nothing said');
    assert.ok(quiet.seen.slice(asked).some((s) => s.body.holds === true), 'its beat says it holds');
  } finally {
    await quiet.close();
  }

  const lost = await fakeKeeper((p, body) => (p.endsWith('/take') ? { ok: true, state: body.holds ? 'lost' : 'granted' } : { ok: true, state: 'ok' }));
  try {
    share(vm, lost.address, null);
    const run = use(e, vm, ['gpu', '--', ...heavy(e, 'lost', 9)]);
    await until('the use is told it lost its place', () => /gave its place to the next command/.test(run.err()), 15000, run.child);
    await new Promise((d) => setTimeout(d, 2500));
    assert.ok(!order(e).includes('end lost'), 'the command goes on');
    go(e, 'lost');
    const r = await run.done;
    assert.equal(r.code, 9, r.err);
    assert.equal(r.err.split('\n').filter((l) => l.includes('gave its place')).length, 1, 'it says so once');
    assert.ok(!lost.seen.some((s) => s.path.endsWith('/free')), 'a lost place is not freed again');
  } finally {
    await lost.close();
  }
}));

test('hub resource on a machine that names a keeper names it, says whether it answers, and lists the machine\'s own commands that wait or hold there', withEnv({ git: false }, async (e) => {
  const k = await host(e);
  const one = machine(e, 'vm-one');
  const two = machine(e, 'vm-two');
  try {
    share(one, k.address, k.key);
    share(two, k.address, k.key);
    assert.match(await cli(e, one, ['hub', 'resource']), new RegExp(`^ {2}kept by ${k.address.replace(/[.]/g, '\\.')}: it answers; when it does not answer, a command takes its place in this machine's own queue\\n {2}no command of vm-one waits or holds there$`, 'm'));
    const holder = use(e, one, ['gpu', '--', ...heavy(e, 'held')]);
    await until('the command runs', () => order(e).includes('start held'), undefined, holder.child);
    const waiter = use(e, two, ['gpu', '--', process.execPath, '-e', '0']);
    await until('the second machine waits', () => /waiting for gpu at its keeper/.test(waiter.err()), undefined, waiter.child);
    assert.match(await cli(e, one, ['hub', 'resource']), /^ {2}holds there: .* on vm-one \(".*held\.mjs"\) since \d\d:\d\d$/m);
    const listed = await cli(e, two, ['hub', 'resource']);
    assert.match(listed, /^ {2}waits there: .* on vm-two \(".* -e 0"\) since \d\d:\d\d, used by .* on vm-one /m);
    assert.ok(!/holds there/.test(listed), 'a machine lists only its own commands');
    const json = JSON.parse(await cli(e, two, ['hub', 'resource', '--json'])).resources[0];
    assert.equal(json.keeper.address, k.address);
    assert.equal(json.keeper.answers, true);
    assert.equal(json.keeper.waits[0].machine, 'vm-two');
    go(e, 'held');
    await Promise.all([holder.done, waiter.done]);
  } finally {
    await k.close();
  }
  assert.match(await cli(e, one, ['hub', 'resource']), new RegExp(`^ {2}kept by ${k.address.replace(/[.]/g, '\\.')}: the keeper of gpu at ${k.address.replace(/[.]/g, '\\.')} does not answer; `, 'm'));
  assert.equal(JSON.parse(await cli(e, one, ['hub', 'resource', '--json'])).resources[0].keeper.answers, false);
}));
