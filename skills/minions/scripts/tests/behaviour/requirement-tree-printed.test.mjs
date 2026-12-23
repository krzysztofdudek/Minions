import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, makeRepo } from '../board.mjs';

function board(e) {
  e.board('a shop that sells');
  e.ok(['tag', 'feature:x', '--title', 'invoices', '--words', 'x']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--tag', 'feature:x', '--plain', 'Every invoice adds up.', '--words', 'tak']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[see] the total is the sum', '--words', 'the total has to be the sum of the lines, the client checks it by hand']);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt comes out.', '--c', '[see] a receipt prints']);
}

test('requirements prints each requirement under the requirement it came from, else under its tags, with its stage.', withEnv({}, (e) => {
  board(e);
  const lines = e.ok(['requirements']).split('\n');
  const at = lines.indexOf('tag feature:x');
  assert.ok(at >= 0, lines.join('\n'));
  assert.match(lines[at + 1], /^ {2}1 · invoices are right · requirement, agreed/);
  assert.match(lines[at + 2], /^ {4}2 · the total adds the lines · requirement, agreed/);
  assert.match(lines[at + 3], /^ {4}3 · receipts come out · requirement, proposed, waits for the owner/);
}));

test('requirements shows the tree, a branch and the requirements with no recorded reason; requirements export and import move a tree.', withEnv({}, (e) => {
  board(e);
  const branch = e.ok(['requirements', '2']);
  assert.match(branch, /^2 · the total adds the lines · requirement, agreed/m);
  assert.doesNotMatch(branch, /receipts come out · requirement/);

  const unreasoned = e.ok(['requirements', '--unreasoned']);
  assert.match(unreasoned, /^1 · invoices are right · /m);
  assert.doesNotMatch(unreasoned, /^2 · /m);

  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const there = path.join(e.base, 'there');
  makeRepo(there);
  e.board('the same shop', [], { cwd: there });
  e.ok(['requirements', 'import', dir, '--words', 'move the invoices here'], { cwd: there });
  const moved = e.ok(['requirements'], { cwd: there });
  assert.match(moved, /^ {2}1 · invoices are right · requirement, agreed/m);
  assert.match(moved, /^ {4}2 · the total adds the lines · requirement, agreed/m);
  assert.match(moved, /^ {4}3 · receipts come out · requirement, proposed/m);
}));
