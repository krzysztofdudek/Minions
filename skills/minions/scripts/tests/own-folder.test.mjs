import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, oneLocalDay } from './helpers.mjs';

const branches = (dir) => git(dir, 'for-each-ref', '--format=%(refname)', 'refs/heads').split('\n').sort();

test('a board on a code repository still works its cards in a worktree on a branch of their own', oneLocalDay(withEnv({}, (e) => {
  e.ok(['init', 'code', '--words', 'go']);
  e.ok(['add', 'change', '--c', '[see] ok', '--words', 'w']);
  const before = branches(e.dir).length;
  assert.match(e.ok(['dispatch', '1']), /^B1 open: cards 1 · worker w1 · .*worktrees/m);
  assert.equal(branches(e.dir).length, before + 1);
  assert.match(e.ok(['next']), /target main/);
})));
