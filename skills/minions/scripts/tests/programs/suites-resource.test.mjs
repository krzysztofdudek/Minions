import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, wtOf, until, track, waitForGo, SCRIPT } from '../board.mjs';
import { makeDoor } from '../../lib/peers.mjs';

// a beat of 2 seconds: a call to the keeper gets 1 second to answer, a wait asks every 0.4 seconds
const BEAT = '2';
const tool = (...args) => JSON.stringify([SCRIPT, ...args]);

// the check says which checkout it runs for as it starts and ends, and between them waits for the test's go for that checkout
function board(e, inside = '') {
  const log = path.join(e.base, 'order.log');
  const check = script(e, 'check.mjs', `const fs = await import('node:fs');
const { spawnSync } = await import('node:child_process');
let who = 'main';
try { who = fs.readFileSync('who.txt', 'utf8').trim(); } catch {}
const note = (t) => fs.appendFileSync(${JSON.stringify(log)}, t + '\\n');
const run = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
note('start ' + who);
${inside}
if (who !== 'main') { const go = ${JSON.stringify(path.join(e.base, 'go-'))} + who; while (!fs.existsSync(go)) await new Promise((r) => setTimeout(r, 20)); }
note('end ' + who);
`);
  const quick = script(e, 'quick.mjs', `(await import('node:fs')).appendFileSync(${JSON.stringify(log)}, 'quick\\n');\n`);
  e.board('the goal', [...e.passing(check), '--check', `quick=${quick}`]);
  return { order: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []), go: (who) => fs.writeFileSync(path.join(e.base, `go-${who}`), '') };
}

// the batches take their numbers in the order they are dispatched, which the cards do not
function open(e, no) {
  const card = e.card(`card ${no}`, '[run] green', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'who.txt', `B${no}\n`, `${card}: who`);
  return wt;
}

function start(e, args, cwd, env = {}) {
  const child = track(spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env(env), stdio: ['ignore', 'pipe', 'pipe'] }));
  let all = '';
  child.stdout.on('data', (d) => { all += d; });
  child.stderr.on('data', (d) => { all += d; });
  const done = new Promise((r) => child.once('close', (code) => r({ code, all })));
  return { child, done, said: () => all };
}

async function cli(e, args, env) {
  const r = await start(e, args, e.dir, env).done;
  assert.equal(r.code, 0, r.all);
  return r.all;
}

const line = (home) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, 'suites.json'), 'utf8'));
  } catch {
    return { running: [], waiting: [] };
  }
};

test('a run of a configured check and a command under a use of suites stand in one line', withEnv({}, async (e) => {
  const b = board(e);
  const one = open(e, 1);
  const home = path.join(e.base, 'home');
  const holder = path.join(e.base, 'holder.mjs');
  const go = path.join(e.base, 'go-holder');
  fs.writeFileSync(holder, `const fs = await import('node:fs');\n${waitForGo(go)}`);
  const held = start(e, ['use', 'suites', '--', process.execPath, holder], e.base);
  await until('the command holds the place', () => line(home).running.length === 1);
  const run = start(e, ['run', 'fast'], one);
  await until('the run waits for it', () => line(home).waiting.length === 1);
  assert.match(e.ok(['hub', 'suites']), /1 of 1 full test suites at once on this machine · 1 waiting\n- runs: .*holder\.mjs.*\n- waits: check fast of B1 on repo/);
  assert.deepEqual(b.order(), []);
  fs.writeFileSync(go, '');
  b.go('B1');
  const [h, r] = await Promise.all([held.done, run.done]);
  assert.equal(h.code, 0, h.all);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(b.order(), ['start B1', 'end B1']);
  assert.ok(!fs.existsSync(path.join(home, 'suites.json')));
  assert.match(e.run(['hub', 'resource', 'suites', '--drop']).all, /every machine has the resource suites by itself/);
}));

test('the full runs of two machines whose suites one keeper keeps never run at once, a landing\'s goes first there, and hub suites on the keeper names each run\'s machine', withEnv({}, async (e) => {
  const b = board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const [one, two, three] = [open(e, 1), open(e, 2), open(e, 3)];
  e.ok(['report', 'B3', '--done', 'all'], { cwd: three });
  const machine = (name) => {
    const home = path.join(e.base, `home-${name}`);
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ machine: name }));
    return { home, env: { MINIONS_HOME: home, MINIONS_RESOURCE_BEAT: BEAT, MINIONS_HUB_KEY: 'the-key-of-this-test' } };
  };
  const host = machine('host');
  const vm1 = machine('vm-one');
  const vm2 = machine('vm-two');
  const door = makeDoor({ env: e.env(host.env) }).server;
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  try {
    const address = `http://127.0.0.1:${door.address().port}`;
    for (const m of [vm1, vm2]) assert.match(await cli(e, ['hub', 'resource', 'suites', '--keeper', address], m.env), /suites is kept by http/);
    const first = start(e, ['run', 'fast'], one, vm1.env);
    await until('the first machine runs its check', () => b.order().includes('start B1'), undefined, first.child);
    const second = start(e, ['run', 'fast'], two, vm2.env);
    await until('the second machine waits at the keeper', () => line(host.home).waiting.length === 1, undefined, second.child);
    await until('its run says what it waits for', () => /waiting for a free place among the full test suites kept by http\S+; running now: check fast of B1 on repo \(on vm-one\)/.test(second.said()), undefined, second.child);
    const landing = start(e, ['land', 'B3'], e.dir, vm2.env);
    await until('the landing waits there too', () => line(host.home).waiting.length === 2, undefined, landing.child);
    assert.match(await cli(e, ['hub', 'suites'], host.env), /1 of 1 full test suites at once on this machine · 2 waiting\n- runs: check fast of B1 on repo \(on vm-one\)\n- waits \(a landing goes first\): the landing check fast of B3 on repo \(on vm-two\)\n- waits: check fast of B2 on repo \(on vm-two\)/);
    assert.match(await cli(e, ['hub', 'suites'], vm2.env), /full test suites are kept by http[^]*- waits at the keeper: check fast of B2 on repo/);
    assert.deepEqual(b.order(), ['start B1']);
    for (const who of ['B1', 'B2', 'B3']) b.go(who);
    for (const r of await Promise.all([first.done, second.done, landing.done])) assert.equal(r.code, 0, r.all);
    const ran = b.order().filter((x) => x !== 'quick');
    for (let i = 0; i < ran.length; i += 2) assert.equal(ran[i + 1], ran[i].replace('start', 'end'), `two full runs at once: ${ran.join(', ')}`);
    assert.ok(ran.indexOf('start B3') < ran.indexOf('start B2'), `the landing goes first: ${ran.join(', ')}`);
    assert.ok(!fs.existsSync(path.join(host.home, 'suites.json')), 'no place stays taken at the keeper');
    assert.match(await cli(e, ['hub', 'resource', 'suites', '--keeper', 'none'], vm2.env), /suites is kept on vm-two/);
    assert.match(await cli(e, ['hub', 'suites'], vm2.env), /^0 of 1 full test suites at once on this machine/);
  } finally {
    door.closeAllConnections?.();
    await new Promise((r) => door.close(r));
  }
}));

test('a full run under a use of another resource takes its place among the suites, refuses a use of a third inside it, and never waits for a run it starts itself', withEnv({}, async (e) => {
  const b = board(e, `if (who === 'B2') {
  const vpn = run(${tool('use', 'vpn', '--', process.execPath, '--version')});
  note('vpn ' + vpn.status + ' ' + vpn.stderr.split('\\n')[0]);
  note('gpu ' + run(${tool('use', 'gpu', '--', process.execPath, '--version')}).status);
  note('nested ' + run(${tool('run', 'quick')}, ${JSON.stringify(path.join(e.base, 'own'))}).status);
}`);
  // a suite records nothing on the board it runs for: the run it starts is one of a board of its own
  fs.mkdirSync(path.join(e.base, 'own'));
  e.ok(['init', 'a board of the suite', '--words', 'go', '--check', `quick=node "${path.join(e.base, 'scripts', 'quick.mjs')}"`], { cwd: path.join(e.base, 'own') });
  const one = open(e, 1);
  const two = open(e, 2);
  for (const name of ['gpu', 'vpn']) e.ok(['hub', 'resource', name, '--what', 'a thing the test shares']);
  const first = start(e, ['run', 'fast'], one);
  await until('the first run started its check', () => b.order().includes('start B1'));
  const second = start(e, ['use', 'gpu', '--', process.execPath, SCRIPT, 'run', 'fast'], two);
  await until('the run under the use waits among the suites', () => line(path.join(e.base, 'home')).waiting.length === 1, undefined, second.child);
  assert.deepEqual(b.order(), ['start B1']);
  b.go('B1');
  b.go('B2');
  for (const r of await Promise.all([first.done, second.done])) assert.equal(r.code, 0, r.all);
  const ran = b.order();
  assert.deepEqual(ran.slice(0, 3), ['start B1', 'end B1', 'start B2']);
  assert.match(ran[3], /^vpn 2 minions: this command runs under a use of gpu and a full test suite, and a use of vpn inside it is refused/);
  assert.deepEqual(ran.slice(4), ['gpu 0', 'quick', 'nested 0', 'end B2']);
}));
