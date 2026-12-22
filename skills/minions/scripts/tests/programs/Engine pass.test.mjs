import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, makeRepo, until, waitForGo, PROCESSES } from '../board.mjs';
import { clockNow, clockShift, testClock } from '../../lib/clock.mjs';

const HOUR = 3600000;

// what a pass could leave in the process it runs in, as it stands now
function held() {
  const listeners = (from) => Object.fromEntries(from.eventNames().map((name) => [String(name), from.listenerCount(name)]));
  return {
    cwd: process.cwd(),
    env: { ...process.env },
    exitCode: process.exitCode,
    clock: clockShift(),
    signalsAndEnds: listeners(process),
    stdout: listeners(process.stdout),
    stderr: listeners(process.stderr),
    writes: [process.stdout.write, process.stderr.write],
    keepsRunning: process.getActiveResourcesInfo().sort(),
    openFiles: process.platform === 'linux' ? fs.readdirSync('/proc/self/fd').length : null,
  };
}

function drivenBoard(e, opts, agent = 'process.exit(0)\n') {
  e.board('the goal', [], opts);
  e.card('a till', '[see] it opens', ['--area', 'shop', '--tag', 'feature:work'], opts);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'agent.mjs', agent)} {prompt}`, '--words', 'use the script'], opts);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], opts);
  e.ok(['engine', 'on', '--words', 'drive'], opts);
}

test('two passes of the engine in one test, on two boards, say the same and leave nothing behind in the process of the test', withEnv({}, (e) => {
  const second = { cwd: makeRepo(path.join(e.base, 'second')) };
  drivenBoard(e);
  drivenBoard(e, second);
  const before = held();
  const plain = (said) => said.replace(/^\d\d:\d\d:\d\d /gm, '');
  const first = plain(e.round());
  assert.match(first, /B1 dispatched: 1 card\n.*A1 worker \S+ started on B1/);
  assert.deepEqual(held(), before);
  assert.equal(plain(e.round(second)), first);
  assert.deepEqual(held(), before);
  // what an engine says once in its life, each pass says again
  const passes = [undefined, second].map((opts) => {
    e.ok(['set', 'runner.reviewer.cmd', 'codex exec --json {prompt}', '--words', 'codex reviews'], opts);
    return e.round(opts);
  });
  for (const said of passes) assert.match(said, /the reviewer runner starts codex, and Minions runs agents only through T3 Code/);
  assert.deepEqual(held(), before);
}));

test('a pass of the engine works at the hour the test moved its clock to, and a test that asks for a process gets one, with the hour of the machine', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  drivenBoard(e);
  const hour = (at) => new Date(at).toISOString().slice(11, 13);
  testClock.shift(6 * HOUR);
  const moved = [hour(clockNow())];
  const said = e.round().match(/^(\d\d):\d\d:\d\d B1 dispatched/m)?.[1];
  moved.push(hour(clockNow()));
  assert.ok(moved.includes(said), `${said} is not ${moved.join(' or ')}`);
  e.card('a door', '[see] it opens', ['--area', 'yard', '--tag', 'feature:work']);
  const real = [hour(Date.now())];
  const apart = e.round({ processes: true }).match(/^(\d\d):\d\d:\d\d B2 dispatched/m)?.[1];
  real.push(hour(Date.now()));
  assert.ok(real.includes(apart), `${apart} is not ${real.join(' or ')}`);
}));

test('a pass that found no free seat for an agent holds no place in the line once it has ended: the next board that asks gets the seat', withEnv({}, async (e) => {
  const second = { cwd: makeRepo(path.join(e.base, 'second')) };
  const go = path.join(e.base, 'go');
  const agent = waitForGo(go);
  drivenBoard(e, undefined, agent);
  drivenBoard(e, second, agent);
  e.card('a door', '[see] it opens', ['--area', 'yard', '--tag', 'feature:work']);
  e.ok(['hub', 'agents', '1'], { processes: true });
  assert.match(e.round(), /A1 worker \S+ started on B1/);
  assert.doesNotMatch(e.round(second), /started/, 'the one seat is taken');
  fs.writeFileSync(go, '');
  // a pass can find the seat free before a later one hears how the agent ended
  let said = '';
  await until('the agent of the first board ends', () => {
    said += e.round();
    return /A1 ended/.test(said);
  });
  assert.match(said, /A2 worker \S+ started/, 'the first board gets the seat its agent freed');
}));
