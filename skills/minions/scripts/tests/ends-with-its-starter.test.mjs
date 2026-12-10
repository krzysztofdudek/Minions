import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, commitFile, track, until, withEnv, wtOf } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

// holds only once the hold file is there, so the landing of its own card passes it at once
const HOLD = `import fs from 'node:fs';
const [pids, hold] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
if (!fs.existsSync(hold)) process.exit(0);
fs.appendFileSync(pids, process.pid + '\\n');
await new Promise((r) => setTimeout(r, 60000));
`;

const pidsIn = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : []);

function leftInRuns(e) {
  const dir = path.join(e.dir, '.minions', 'local', 'runs');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith('.')) : [];
}

async function killedHard(child) {
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
}

test('a check whose command is killed with SIGKILL while it runs leaves neither its command nor its files behind', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const pids = path.join(e.base, 'pids');
  const run = track(spawn(process.execPath, [SCRIPT, 'run', 'guard', '--cmd', `echo $$ >> "${pids}"; exec sleep 60`], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the command has started', () => pidsIn(pids).length === 1);
  const [pid] = pidsIn(pids);
  await killedHard(run);
  await until('the command of the killed check has ended', () => !pidAlive(pid), 10000);
  await until('the killed check left no files', () => leftInRuns(e).length === 0, 10000);
}));

test('a landing killed with SIGKILL while its sweep runs standing probes leaves none of them running and none of their files', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hold.mjs'), HOLD);
  const pids = path.join(e.base, 'pids');
  const hold = path.join(e.base, 'hold');
  e.ok(['add', 'part 1', '--c', 'works', '--area', 'a', '--words', 'w']);
  for (const k of ['one', 'two', 'three']) e.ok(['probe', '1', `node {probes}/x/hold.mjs "${pids}" "${hold}" ${k}`]);
  const first = wtOf(e.ok(['dispatch', '1']));
  commitFile(first, 'go.txt', 'go\n', '1: go');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: first }), /B1 landed at /);
  fs.writeFileSync(hold, 'hold\n');
  e.ok(['add', 'part 2', '--c', 'works', '--area', 'b', '--words', 'w']);
  const next = wtOf(e.ok(['dispatch', '2']));
  commitFile(next, 'two.txt', 'two\n', '2: two');
  const report = track(spawn(process.execPath, [SCRIPT, 'report', 'B2', '--done', 'all'], { cwd: next, env: e.env(), stdio: 'ignore' }));
  await until('the sweep has started its standing probes', () => pidsIn(pids).length >= Math.min(3, Math.max(1, os.availableParallelism() - 1)));
  await killedHard(report);
  await until('no standing probe of the killed sweep runs', () => pidsIn(pids).every((p) => !pidAlive(p)), 10000);
  await until('the killed sweep left no files of its probes', () => leftInRuns(e).length === 0, 10000);
}));

test('a check whose starter is killed with SIGKILL is told to stop first, so its command can end what it started where its process tree does not reach', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const pids = path.join(e.base, 'pids');
  const ended = path.join(e.base, 'ended');
  const run = track(spawn(process.execPath, [SCRIPT, 'run', 'guard', '--cmd', `trap 'echo ended > "${ended}"; exit 0' TERM; echo $$ >> "${pids}"; sleep 60 & wait`], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the command has started', () => pidsIn(pids).length === 1);
  const [pid] = pidsIn(pids);
  await killedHard(run);
  await until('the command of the killed check has ended', () => !pidAlive(pid), 10000);
  assert.ok(fs.existsSync(ended), 'the command was killed before it could end what it started');
  await until('the killed check left no files', () => leftInRuns(e).length === 0, 10000);
}));

test('a check that is a script, whose stop handler gives up its trap and then takes a while, is told to stop once and ends that handler when its starter is killed', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const pids = path.join(e.base, 'pids');
  const ended = path.join(e.base, 'ended');
  fs.writeFileSync(path.join(e.dir, 'suite.sh'), `#!/bin/sh
stop() {
  trap - HUP INT TERM
  sleep 1
  echo ended > "${ended}"
  exit 143
}
trap stop HUP INT TERM
echo $$ >> "${pids}"
sleep 60
`, { mode: 0o755 });
  const run = track(spawn(process.execPath, [SCRIPT, 'run', 'guard', '--cmd', './suite.sh'], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the script has started', () => pidsIn(pids).length === 1);
  const [pid] = pidsIn(pids);
  await killedHard(run);
  await until('the script of the killed check has ended', () => !pidAlive(pid), 10000);
  assert.ok(fs.existsSync(ended), 'the script was killed before its stop handler ended');
  await until('the killed check left no files', () => leftInRuns(e).length === 0, 10000);
}));
