import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, commitFile, track, until, withEnv, wtOf } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const LINUX = process.platform === 'linux';
// the engine puts the time before each line it writes
const AT = '^(?:\\d\\d:\\d\\d:\\d\\d )?';

// a probe that fails until the first landing has put go.txt in place, passes until its hold file is there, and then starts a detached child,
// writes its run's mark and its own and the child's pids into the file it is given, and keeps running
const SPAWNS = `import fs from 'node:fs';
import { spawn } from 'node:child_process';
const [seen, hold] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
if (hold && !fs.existsSync(hold)) process.exit(0);
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
child.unref();
fs.writeFileSync(seen, JSON.stringify({ mark: process.env.MINIONS_RUN, probe: process.pid, child: child.pid }));
setInterval(() => {}, 1000);
`;

function seenIn(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// the processes whose environment carries this mark, read straight from the system's list of processes
function withMark(mark) {
  return fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map(Number).filter((pid) => {
    try {
      return fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`MINIONS_RUN=${mark}`);
    } catch {
      return false;
    }
  });
}

async function killedHard(child) {
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
}

test('a probe stopped by the sweep before its own limit leaves no process with its run mark: the detached child it started ends with it', { skip: !LINUX }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'spawns.mjs'), SPAWNS);
  const seen = path.join(e.base, 'seen.json');
  const hold = path.join(e.base, 'hold');
  e.ok(['add', 'part 1', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', `node {probes}/x/spawns.mjs "${seen}" "${hold}"`]);
  const first = wtOf(e.ok(['dispatch', '1']));
  commitFile(first, 'go.txt', 'go\n', '1: go');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: first }), /B1 landed at /);
  fs.writeFileSync(hold, 'hold\n');
  e.ok(['add', 'part 2', '--c', 'works', '--area', 'b', '--words', 'w']);
  const next = wtOf(e.ok(['dispatch', '2']));
  commitFile(next, 'two.txt', 'two\n', '2: two');
  const report = track(spawn(process.execPath, [SCRIPT, 'report', 'B2', '--done', 'all'], { cwd: next, env: e.env(), stdio: 'ignore' }));
  const { mark, child } = await until('the standing probe has started its detached child', () => seenIn(seen));
  assert.ok(withMark(mark).includes(child), 'the detached child carries the mark of the run that started it');
  await killedHard(report);
  await until('no process with the mark is left 5 s after the stop', () => withMark(mark).length === 0, 5000);
  await until('the detached child is not running 5 s after the stop', () => !pidAlive(child), 5000);
}));

test('the leftovers sweep stops what a run started once the run is gone, and leaves a run that still goes alone', { skip: !LINUX }, withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'spawns.mjs'), SPAWNS);
  fs.writeFileSync(path.join(e.dir, 'go.txt'), 'go\n');
  const seen = path.join(e.base, 'seen.json');
  const run = track(spawn(process.execPath, [SCRIPT, 'run', 'guard', '--cmd', `node {probes}/x/spawns.mjs "${seen}"`], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  let probePid = null;
  let child = null;
  try {
    const started = await until('the run has started its detached child', () => seenIn(seen));
    ({ probe: probePid, child } = started);
    const wrapper = Number(started.mark.split('.')[1]);
    e.ok(['_engine', '--once']);
    assert.ok(pidAlive(probePid) && pidAlive(child), 'a sweep leaves alone the processes of a run that still goes');
    process.kill(wrapper, 'SIGKILL');
    await until('the run has lost its process', () => !pidAlive(wrapper), 5000);
    const out = e.ok(['_engine', '--once']);
    assert.match(out, new RegExp(`${AT}leftovers of ended work: removed .*process`, 'm'));
    await until('the sweep stops the run and its detached child', () => !pidAlive(probePid) && !pidAlive(child), 10000);
    assert.equal(withMark(started.mark).length, 0, 'no process with the mark is left');
  } finally {
    for (const pid of [probePid, child]) if (pid && pidAlive(pid)) process.kill(pid, 'SIGKILL');
  }
}));
