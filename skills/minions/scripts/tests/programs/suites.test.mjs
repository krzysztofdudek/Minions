import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, wtOf, until, track, waitForGo, SCRIPT } from '../board.mjs';

// the check writes which checkout it runs for as it starts and ends; while the hold file is there, it waits for the test's go before it ends
function board(e) {
  const log = path.join(e.base, 'order.log');
  const hold = path.join(e.base, 'hold');
  const go = path.join(e.base, 'go');
  const check = script(e, 'check.mjs', `const fs = await import('node:fs');
let who = 'main';
try { who = fs.readFileSync('who.txt', 'utf8').trim(); } catch {}
fs.appendFileSync(${JSON.stringify(log)}, 'start ' + who + '\\n');
if (fs.existsSync(${JSON.stringify(hold)})) { ${waitForGo(go).trim()} }
fs.appendFileSync(${JSON.stringify(log)}, 'end ' + who + '\\n');
`);
  e.board('the goal', e.passing(check));
  return { log, hold, go, order: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}

// the batches take their numbers in the order they are dispatched, which the cards do not
function open(e, no) {
  const card = e.card(`card ${no}`, '[run] green', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'who.txt', `B${no}\n`, `${card}: who`);
  return wt;
}

function start(e, args, cwd) {
  const child = track(spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
  let all = '';
  child.stdout.on('data', (d) => { all += d; });
  child.stderr.on('data', (d) => { all += d; });
  const done = new Promise((r) => child.once('close', (code) => r({ code, all })));
  return { child, done, said: () => all };
}

const suites = (e) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'suites.json'), 'utf8'));
  } catch {
    return { running: [], waiting: [] };
  }
};

test('with one full suite at a time, two runs of fast started together run one after the other, and the second says it waits for the first', withEnv({}, async (e) => {
  const b = board(e);
  const one = open(e, 1);
  const two = open(e, 2);
  assert.match(e.ok(['hub', 'suites']), /0 of 1 full test suites at once on this machine/);
  fs.writeFileSync(b.hold, '');
  const first = start(e, ['run', 'fast'], one);
  await until('the first run started its check', () => b.order().includes('start B1'), undefined, first.child);
  const second = start(e, ['run', 'fast'], two);
  await until('the second run waits', () => suites(e).waiting.length === 1, undefined, second.child);
  assert.match(e.ok(['hub', 'suites']), /1 of 1 full test suites at once on this machine · 1 waiting\n- runs: check fast of B1 on repo \(pid \d+\)\n- waits: check fast of B2 on repo/);
  await until('the second run says it waits', () => /waiting for a free place/.test(second.said()), undefined, second.child);
  assert.deepEqual(b.order(), ['start B1'], 'the second check does not start while the first runs');
  fs.writeFileSync(b.go, '');
  const [r1, r2] = await Promise.all([first.done, second.done]);
  assert.equal(r1.code, 0, r1.all);
  assert.equal(r2.code, 0, r2.all);
  assert.deepEqual(b.order(), ['start B1', 'end B1', 'start B2', 'end B2']);
  assert.match(r2.all, /minions: waiting for a free place among the full test suites of this machine \(1 at once\); running now: check fast of B1 on repo \(pid \d+\)/);
  assert.match(r2.all, /minions: waited \d+ s for a free place among the full test suites, and runs now/);
  assert.doesNotMatch(r1.all, /waiting for a free place/);
  assert.ok(!fs.existsSync(path.join(e.base, 'home', 'suites.json')), 'no place stays taken once the runs ended');
  assert.match(e.ok(['log', 'R2']), /waiting for a free place/, 'the run\'s own log says it waited');
}));

test('a landing\'s check queued behind a worker\'s run of fast starts before another worker\'s run queued earlier', withEnv({}, async (e) => {
  const b = board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const one = open(e, 1);
  const two = open(e, 2);
  const three = open(e, 3);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: one });
  fs.writeFileSync(b.hold, '');
  const worker = start(e, ['run', 'fast'], two);
  await until('the worker\'s run started its check', () => b.order().includes('start B2'));
  const other = start(e, ['run', 'fast'], three);
  await until('the other worker\'s run waits', () => suites(e).waiting.length === 1);
  const landing = start(e, ['land', 'B1'], e.dir);
  await until('the landing\'s check waits too', () => suites(e).waiting.length === 2);
  assert.match(e.ok(['hub', 'suites']), /- waits \(a landing goes first\): the landing check fast of B1 on repo \(pid \d+\)\n- waits: check fast of B3 on repo/);
  fs.writeFileSync(b.go, '');
  const [w, o, l] = await Promise.all([worker.done, other.done, landing.done]);
  assert.equal(w.code, 0, w.all);
  assert.equal(o.code, 0, o.all);
  assert.equal(l.code, 0, l.all);
  assert.match(l.all, /B1 landed/);
  assert.deepEqual(b.order(), ['start B2', 'end B2', 'start B1', 'end B1', 'start B3', 'end B3']);
}));

test('the limit on full suites is a setting of the machine: a higher one lets that many run at once, and none lifts it', withEnv({}, async (e) => {
  const b = board(e);
  const one = open(e, 1);
  const two = open(e, 2);
  assert.match(e.ok(['hub', 'suites', '2']), /0 of 2 full test suites at once on this machine/);
  e.ok(['set', 'checks.fast.queues', 'true', '--words', 'its command keeps its own time']);
  fs.writeFileSync(b.hold, '');
  const first = start(e, ['run', 'fast'], one);
  const second = start(e, ['run', 'fast'], two);
  await until('both checks run at once', () => b.order().length === 2);
  fs.writeFileSync(b.go, '');
  const [r1, r2] = await Promise.all([first.done, second.done]);
  assert.equal(r1.code, 0, r1.all);
  assert.equal(r2.code, 0, r2.all);
  assert.doesNotMatch(r1.all + r2.all, /waiting for a free place/);
  assert.match(e.ok(['hub', 'suites', 'none']), /no limit on full test suites · 0 suites running now/);
  assert.match(e.ok(['hub', 'suites', '1']), /0 of 1 full test suites at once/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8')).hub.suites, undefined, 'the default is not written down');
  assert.match(e.run(['hub', 'suites', '0']).all, /hub suites takes a whole number from 1, or none, got 0/);
}));
