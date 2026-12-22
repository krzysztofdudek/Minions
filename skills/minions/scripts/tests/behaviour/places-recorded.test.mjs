import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from '../board.mjs';

// a requirement, and the card that brings the code to it, attached with land --here to the commits made after `since`
function setUp(e) {
  e.board('the goal', e.passing());
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  return { leaf, card };
}

function landHere(e, card) {
  commitFile(e.dir, 'docs/notes.md', 'a note\n', 'Write a note');
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', 'Total the invoice');
  e.ok(['land', '--here', String(card), '--since', since]);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
}

test('land --here records which commits serve its cards, and a requirement lists exactly the files those commits changed', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  assert.deepEqual(e.thing(leaf).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [card] });
}));

test('places whose commits git cannot read are said to be unread, with git\'s reason, and are not shown as none', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  // the history is rewritten and the commits the card's landing recorded are pruned
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  git(e.dir, 'reflog', 'expire', '--expire=now', '--all');
  git(e.dir, 'gc', '-q', '--prune=now');
  const places = e.thing(leaf).places;
  assert.match(places.unread, /bad object|bad revision|unable to read/);
  const text = e.ok(['show', String(leaf)]);
  assert.match(text, /^places: unread, git could not read the commits of card \d+: fatal: /m);
  assert.doesNotMatch(text, /^places: none yet$/m);
}));
