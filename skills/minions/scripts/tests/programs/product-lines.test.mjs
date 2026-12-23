import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from '../board.mjs';

test('on a board that names its product a line committed by hand after init and before the first landing came with no landing, one from before init is older than the board, and no list of lines names the product', withEnv({}, (e) => {
  commitFile(e.dir, 'old.txt', 'old\n', 'before the board');
  e.board('a shop', e.passing());
  commitFile(e.dir, 'hand.txt', 'by hand\n', 'by hand');
  const till = e.card('a till', '[run] it opens', ['--area', 'shop']);
  const wt = wtOf(e.ok(['dispatch', String(till)]));
  commitFile(wt, 'till.txt', 'till\n', 'the till');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['impact', 'hand.txt', '--lines']), /came with no landing of the board/);
  assert.match(e.ok(['impact', 'old.txt', '--lines']), /before the board/);
  const leaf = e.thing(till).brings[0].requirement;
  const lines = e.ok(['impact', String(leaf), '--lines']);
  assert.match(lines, /^serves it on main at /m);
  assert.match(lines, /^ {2}till\.txt: 1$/m);
  assert.equal(e.json(['impact', String(leaf), '--lines']).files[0].repo, undefined);
  assert.doesNotMatch(e.ok(['show', String(till)]), /· repo /);
}));
