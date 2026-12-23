import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, until, track, waitForGo, wtOf, SCRIPT } from '../board.mjs';
import { pidAlive } from '../../lib/util.mjs';

const POSIX = { skip: process.platform === 'win32' };

// a board in a folder of its own, its check named fast; the two boards of a test share the settings of one machine
function boardAt(e, name, cmd, settings = {}) {
  const dir = path.join(e.base, name);
  fs.mkdirSync(dir);
  e.ok(['init', 'the goal', '--words', 'go'], { cwd: dir });
  for (const [key, value] of Object.entries({ 'checks.fast.cmd': cmd, ...settings })) e.ok(['set', key, value, '--words', 'w'], { cwd: dir });
  return dir;
}

function start(e, args, cwd) {
  const child = track(spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
  let all = '';
  child.stdout.on('data', (d) => { all += d; });
  child.stderr.on('data', (d) => { all += d; });
  const done = new Promise((r) => child.once('close', (code) => r({ code, all })));
  return { child, done, said: () => all };
}

const linesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

// writes a line as it starts, then waits for the file go
function holding(e, name, go, log) {
  return script(e, `${name}.mjs`, `const fs = await import('node:fs');
fs.appendFileSync(${JSON.stringify(log)}, '${name} ' + process.pid + '\\n');
${waitForGo(go).trim()}
`);
}

const WAITING = /minions: waiting for check fast of first \(pid \d+\) to end: this machine runs one check at a time/g;

test('a check waits while a check of another board runs, says once what it waits for, and starts when that one ends', withEnv({}, async (e) => {
  e.ok(['hub', 'suites', 'none']);
  const log = path.join(e.base, 'log');
  const go = path.join(e.base, 'go');
  const one = boardAt(e, 'first', holding(e, 'one', go, log));
  const two = boardAt(e, 'second', holding(e, 'two', go, log));
  const first = start(e, ['run', 'fast'], one);
  await until('the first check runs', () => linesOf(log).length === 1, undefined, first.child);
  const second = start(e, ['run', 'fast'], two);
  await until('the second says it waits', () => WAITING.test(second.said()), undefined, second.child);
  assert.equal(linesOf(log).length, 1, 'the second check does not start while the first runs');
  fs.writeFileSync(go, '');
  const [a, b] = await Promise.all([first.done, second.done]);
  assert.equal(a.code, 0, a.all);
  assert.equal(b.code, 0, b.all);
  assert.deepEqual(linesOf(log).map((l) => l.split(' ')[0]), ['one', 'two']);
  assert.equal(b.all.match(WAITING).length, 1, b.all);
  assert.doesNotMatch(a.all, /waiting for check/);
}));

test('a waiting check starts when the process of the running one is killed', POSIX, withEnv({}, async (e) => {
  e.ok(['hub', 'suites', 'none']);
  const log = path.join(e.base, 'log');
  const go = path.join(e.base, 'go');
  const one = boardAt(e, 'first', holding(e, 'one', go, log));
  const two = boardAt(e, 'second', holding(e, 'two', path.join(e.base, 'go-two'), log));
  const first = start(e, ['run', 'fast'], one);
  await until('the first check runs', () => linesOf(log).length === 1, undefined, first.child);
  const second = start(e, ['run', 'fast'], two);
  await until('the second says it waits', () => /waiting for check fast of first/.test(second.said()), undefined, second.child);
  first.child.kill('SIGKILL');
  await until('the second check runs', () => linesOf(log).length === 2, undefined, second.child);
  fs.writeFileSync(path.join(e.base, 'go-two'), '');
  assert.equal((await second.done).code, 0);
}));

test('a check whose command keeps its own time waits for no other check and no other check waits for it', withEnv({}, async (e) => {
  const log = path.join(e.base, 'log');
  const go = path.join(e.base, 'go');
  const one = boardAt(e, 'first', holding(e, 'one', go, log), { 'checks.fast.queues': 'true' });
  const two = boardAt(e, 'second', holding(e, 'two', go, log));
  const three = boardAt(e, 'third', holding(e, 'three', go, log), { 'checks.fast.queues': 'true' });
  const running = [];
  for (const [i, dir] of [one, two, three].entries()) {
    running.push(start(e, ['run', 'fast'], dir));
    await until(`check ${i + 1} runs beside the ones before it`, () => linesOf(log).length === i + 1, undefined, running[i].child);
  }
  fs.writeFileSync(go, '');
  for (const r of await Promise.all(running.map((r) => r.done))) {
    assert.equal(r.code, 0, r.all);
    assert.doesNotMatch(r.all, /waiting for/);
  }
}));

test('a check that keeps its own time and says it was cut is not run a second time, and has no time limit unless the board sets one', withEnv({}, async (e) => {
  const log = path.join(e.base, 'log');
  const cut = script(e, 'cut.mjs', `const fs = await import('node:fs');
fs.appendFileSync(${JSON.stringify(log)}, 'ran\\n');
process.exit(124);
`);
  const dir = boardAt(e, 'first', cut, { 'checks.fast.queues': 'true' });
  const out = e.run(['run', 'fast'], { cwd: dir }).out;
  assert.match(out, /^R1 fast not run: stopped at its time limit/m);
  assert.equal(linesOf(log).length, 1);
}));

test('a time limit the board set on a check that keeps its own time ends a command that hangs, once', POSIX, withEnv({}, async (e) => {
  const log = path.join(e.base, 'log');
  const hang = holding(e, 'one', path.join(e.base, 'never'), log);
  const dir = boardAt(e, 'first', hang, { 'checks.fast.queues': 'true', 'checks.fast.timeout': '2' });
  const out = e.run(['run', 'fast'], { cwd: dir }).out;
  assert.match(out, /^R1 fast not run: stopped at its time limit/m);
  assert.equal(linesOf(log).length, 1);
}));

test('a stop of the board ends a running check that keeps its own time, which reads not run', POSIX, withEnv({}, async (e) => {
  const log = path.join(e.base, 'log');
  const dir = boardAt(e, 'first', holding(e, 'one', path.join(e.base, 'never'), log), { 'checks.fast.queues': 'true' });
  const run = start(e, ['run', 'fast'], dir);
  await until('the check runs', () => linesOf(log).length === 1, undefined, run.child);
  const [pid] = [Number(linesOf(log)[0].split(' ')[1])];
  e.ok(['stop'], { cwd: dir });
  const done = await run.done;
  assert.match(done.all, /R1 fast not run: the board was stopped/);
  assert.equal(linesOf(log).length, 1, 'it is not run again');
  await until('its command ended', () => !pidAlive(pid));
}));

test('the cancel of a batch ends its running check that keeps its own time', POSIX, withEnv({}, async (e) => {
  const log = path.join(e.base, 'log');
  e.board('the goal', ['--words', 'go']);
  for (const [key, value] of [['checks.fast.cmd', holding(e, 'one', path.join(e.base, 'never'), log)], ['checks.fast.queues', 'true']]) e.ok(['set', key, value, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(e.card('sweep the floor', '[run] swept', ['--words', 'w']))]));
  const run = start(e, ['run', 'fast'], wt);
  await until('the check runs', () => linesOf(log).length === 1, undefined, run.child);
  e.ok(['cancel', 'B1', '--why', 'not wanted']);
  const done = await run.done;
  assert.match(done.all, /fast not run: its landing was taken back: the batch was cancelled/);
}));
