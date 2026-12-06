import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'make it', '--c', 'it works', '--words', 'w']);
}

function checkout(e, name, { branch = null } = {}) {
  const dir = path.join(e.base, 'Worktrees', name);
  git(e.dir, 'worktree', 'add', '-q', ...(branch ? ['-b', branch] : ['--detach']), dir, 'main');
  return fs.realpathSync.native(dir);
}

test('health: lists the T3 checkouts that no batch names, with whether each holds changes that exist nowhere else, and removes none', withEnv({}, (e) => {
  setup(e);
  const clean = checkout(e, 't3-aaaaaaaa-0000000000000001');
  const dirty = checkout(e, 't3-aaaaaaaa-0000000000000002');
  fs.writeFileSync(path.join(dirty, 'notes.txt'), 'half a thought\n');
  const loose = checkout(e, 't3-aaaaaaaa-0000000000000003');
  commitFile(loose, 'made.txt', 'x\n', 'a commit only this checkout holds');
  const kept = checkout(e, 't3-aaaaaaaa-0000000000000004', { branch: 'feat/kept' });
  commitFile(kept, 'made.txt', 'x\n', 'a commit on its own branch');
  const named = checkout(e, 't3-aaaaaaaa-0000000000000005', { branch: 'feat/named' });
  e.ok(['dispatch', '1', '--bring']);
  e.ok(['brief', 'B1'], { cwd: named });
  const plain = checkout(e, 'plain-checkout', { branch: 'feat/plain' });

  const out = e.ok(['health', 'checkouts']);
  assert.ok(out.includes(`${clean} · no branch · holds no changes that exist nowhere else`), out);
  assert.ok(out.includes(`${dirty} · no branch · holds changes that exist nowhere else: 1 changed file`), out);
  assert.ok(out.includes(`${loose} · no branch · holds changes that exist nowhere else: 1 commit`), out);
  assert.ok(out.includes(`${kept} · branch feat/kept · holds no changes that exist nowhere else`), out);
  assert.ok(!out.includes(named) && !out.includes(plain), out);
  assert.match(e.ok(['health']), /^T3 checkouts with no batch: 4 +→ minions health checkouts$/m);

  const d = e.json(['health', 'checkouts']);
  assert.equal(d.indicator.value, 4);
  const item = (p) => d.items.find((x) => x.label === p);
  assert.deepEqual([item(clean).changedFiles, item(clean).commits], [0, 0]);
  assert.deepEqual([item(dirty).changedFiles, item(dirty).commits], [1, 0]);
  assert.deepEqual([item(loose).changedFiles, item(loose).commits], [0, 1]);
  assert.deepEqual([item(kept).changedFiles, item(kept).commits], [0, 0]);

  assert.ok(fs.existsSync(path.join(dirty, 'notes.txt')));
  for (const dir of [clean, dirty, loose, kept, named]) assert.ok(fs.existsSync(dir), dir);
}));
