import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf } from '../board.mjs';

// a parent that cannot be written keeps git from deleting the folder, as a process working in it does on Windows
const cannotDelete = process.platform === 'win32' || process.getuid() === 0 ? 'this system lets the folder be deleted' : false;

function cancelledWithItsFolderHeld(e) {
  e.board('g');
  const card = e.card('one');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  const parent = path.dirname(wt);
  fs.chmodSync(parent, 0o555);
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /the worktree .* stays/);
  } finally {
    fs.chmodSync(parent, 0o755);
  }
  assert.ok(fs.existsSync(wt));
  return wt;
}

test('a later pass deletes the folder of a cancelled batch that could not be deleted', { skip: cannotDelete }, withEnv({}, (e) => {
  const wt = cancelledWithItsFolderHeld(e);
  assert.match(e.ok(['tidy']), /^B1 cancelled: removed the worktree /m);
  assert.ok(!fs.existsSync(wt));
}));

test('a later pass keeps the folder of a cancelled batch that holds a file nobody committed', { skip: cannotDelete }, withEnv({}, (e) => {
  const wt = cancelledWithItsFolderHeld(e);
  fs.writeFileSync(path.join(wt, 'scratch.txt'), 'so far\n');
  assert.match(e.ok(['tidy']), /^B1 cancelled: its checkout .* stays: it holds uncommitted changes in scratch\.txt$/m);
  assert.ok(fs.existsSync(path.join(wt, 'scratch.txt')));
}));
