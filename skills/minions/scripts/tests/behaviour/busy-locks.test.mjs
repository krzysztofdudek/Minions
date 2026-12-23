import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, tmpDir, PROCESSES } from '../board.mjs';
import { dirLock, HOLDER_LOST_MS, LockHeld } from '../../lib/util.mjs';
import { leave, makeWatch, mirror, take, useView } from '../../lib/use.mjs';
import { takeSuite } from '../../lib/suites.mjs';
import { machineName } from '../../lib/machine.mjs';

// runs fn while each look at the time finds it `step` ms further on, so that a wait of minutes is over in a few looks; onLook is told how many looks there were
function hurried(step, fn, onLook = () => {}) {
  const now = Date.now;
  let looks = 0;
  Date.now = () => {
    onLook(++looks);
    return now() + looks * step;
  };
  try {
    return fn();
  } finally {
    Date.now = now;
  }
}

function heard(fn) {
  const write = process.stderr.write;
  const said = [];
  process.stderr.write = (text) => said.push(String(text));
  try {
    return { value: fn(), said };
  } finally {
    process.stderr.write = write;
  }
}

const tableLock = (e) => path.join(e.base, 'home', 'resources.lock');
const command = (env, cmd = 'python trials.py') => ({ machine: machineName(env), pid: process.pid, cmd });

test('a write of what a command has done waits for a lock as long as a live process holds it and says so once; a command that sets a limit is refused after it', () => {
  const base = tmpDir();
  try {
    const dir = path.join(base, 'lock');
    const held = dirLock(dir);
    assert.throws(() => hurried(3000, () => dirLock(dir, { waitMs: 10000 })), LockHeld);
    let waited = 0;
    const { value: release, said } = heard(() => hurried(10000, () => dirLock(dir), (looks) => {
      if (looks !== 12) return;
      waited = looks * 10000;
      held();
    }));
    assert.equal(waited, 120000, 'the lock was let go two minutes into the wait');
    assert.ok(release.held());
    assert.deepEqual(said, [`waiting for the lock ${dir} (held by pid ${process.pid})\n`]);
    release();
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a lock whose holder lives and has not let go for longer than any write takes is taken over', () => {
  const base = tmpDir();
  try {
    const dir = path.join(base, 'lock');
    dirLock(dir);
    const aged = (ms) => fs.utimesSync(dir, new Date(Date.now() - ms), new Date(Date.now() - ms));
    aged(HOLDER_LOST_MS - 60000);
    assert.throws(() => dirLock(dir, { waitMs: 0 }), LockHeld);
    aged(HOLDER_LOST_MS + 1000);
    const release = dirLock(dir, { waitMs: 0 });
    assert.ok(release.held());
    release();
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('an act on a board whose record another command keeps busy for a minute is recorded once that command lets go', { skip: PROCESSES && 'the time lives in the memory of the test process' }, withEnv({ git: false }, (e) => {
  e.board();
  const lock = path.join(e.dir, '.minions', 'local', 'lock');
  const held = dirLock(lock);
  let met = 0;
  const mkdir = fs.mkdirSync;
  // the minute is counted from the command's first try at the lock
  fs.mkdirSync = (dir, ...rest) => {
    if (dir === lock) met ||= 1;
    return mkdir(dir, ...rest);
  };
  let r;
  try {
    r = hurried(10000, () => e.run(['add', 'written after the wait', '--result', 'record', '--words', 'do it']), () => {
      if (met && ++met === 8) held();
    });
  } finally {
    fs.mkdirSync = mkdir;
  }
  assert.equal(r.code, 0, r.all);
  assert.equal(r.err.split('\n').filter((line) => line.startsWith(`waiting for the lock ${lock} `)).length, 1, r.all);
  assert.deepEqual(e.json(['list', 'cards']).cards.map((c) => c.title), ['written after the wait']);
}));

test('a command that waits for a resource keeps its place when a look finds the lock of the line busy, and takes the resource at a later look', withEnv({ git: false }, (e) => {
  const env = e.env();
  const me = command(env);
  const watch = makeWatch(env);
  assert.equal(take(env, 'gpu', 'first', me, watch).took, true);
  assert.equal(take(env, 'gpu', 'second', me, watch).took, false);
  leave(env, 'gpu', 'first');
  const held = dirLock(tableLock(e));
  assert.equal(hurried(400, () => take(env, 'gpu', 'second', me, watch)), null, 'the look saw nothing');
  hurried(400, () => mirror(env, 'gpu', 'second', me, { keeper: 'http://keeper', using: true }));
  assert.deepEqual(useView(env).gpu.waiting.map((x) => x.id), ['second']);
  held();
  assert.equal(take(env, 'gpu', 'second', me, watch).took, true);
}));

test('a check that comes for a free place while the lock of the line is busy waits for it and then runs', withEnv({ git: false }, async (e) => {
  const env = e.env();
  const held = dirLock(tableLock(e));
  const place = hurried(400, () => takeSuite(env, { what: 'check full' }));
  assert.deepEqual(useView(env), {}, 'the first look saw nothing');
  held();
  const free = await place;
  assert.deepEqual(useView(env).suites.using.map((x) => x.cmd), ['check full']);
  await free();
  assert.deepEqual(useView(env), {});
}));

test('many commands that wait at once look at the line without its lock, and take the resource one at a time in the order they came', withEnv({ git: false }, (e) => {
  const env = e.env();
  const waiters = Array.from({ length: 30 }, (_, i) => ({ id: `w${i}`, me: command(env, `job ${i}`), watch: makeWatch(env) }));
  const look = ({ id, me, watch }) => take(env, 'gpu', id, me, watch);
  assert.deepEqual(waiters.map((w) => look(w).took), waiters.map((_, i) => i === 0));
  const held = dirLock(tableLock(e));
  assert.deepEqual(waiters.slice(1).map((w) => look(w)?.ahead), waiters.slice(1).map((_, i) => i), 'each look tells its place while another command holds the lock');
  held();
  waiters.forEach((w, i) => {
    if (i > 0) assert.equal(look(w).took, true, `${w.id} is next`);
    for (const later of waiters.slice(i + 1)) assert.equal(look(later).took, false);
    assert.deepEqual(useView(env).gpu.using.map((x) => x.id), [w.id]);
    leave(env, 'gpu', w.id);
  });
}));

test('a waiting command writes its beat when one is due, also when nothing else changed in the line', withEnv({ git: false }, (e) => {
  const env = e.env();
  const me = command(env);
  const watch = makeWatch(env);
  const beat = () => useView(env).gpu.waiting[0].beat;
  take(env, 'gpu', 'first', me, watch);
  take(env, 'gpu', 'second', me, watch);
  const at = beat();
  take(env, 'gpu', 'second', me, watch);
  assert.equal(beat(), at);
  hurried(10000, () => take(env, 'gpu', 'second', me, watch));
  assert.ok(beat() >= at + 10000);
}));
