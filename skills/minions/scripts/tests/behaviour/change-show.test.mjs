import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', ['--check', `fast=${check}`]);
}

// requirement 2 is delivered on its earlier text, with card 3 under it, done and looked at
function delivered(e) {
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', '--under', '2.1', '--words', 'w']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '2', '--note', 'an invoice shows the tax', '--by', 'tester']);
}

test('change show C<n> reads a change back: its text against the text in force, the words it came from, every card it touches by number and title, and whether it touches each card under its requirement', withEnv({}, (e) => {
  board(e);
  delivered(e);
  e.ok(['add', '--under', '2', '--words', 'w']);
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'stawka też']);

  const shown = e.ok(['change', 'show', 'C1']);
  assert.match(shown, /^C1 · a change that travels with cards: /m);
  assert.match(shown, /^the words it came from: "stawka też", filed by \S+ on \d{4}-\d{2}-\d{2}$/m);
  assert.match(shown, /^the proposed text against the text in force:\n  requirement 2 · invoices show the tax\n    \+ criterion: \[see\] an invoice shows the rate$/m);
  assert.match(shown, /^the cards it touches:\n  requirement 2 · invoices show the tax: its text changes\n  card 4 · invoices show the tax \(criterion 2\): builds it$/m);
  assert.match(shown, /^the cards under requirement 2 · invoices show the tax, and whether C1 touches each:\n  card 3 · invoices show the tax \(criterion 1\): C1 does not touch it\n  card 4 · invoices show the tax \(criterion 2\): C1 touches it \(builds it\)$/m);

  const json = e.json(['change', 'show', 'C1']);
  assert.equal(json.words, 'stawka też');
  assert.deepEqual(json.texts, [{ requirement: 2, title: 'invoices show the tax', lines: ['+ criterion: [see] an invoice shows the rate'] }]);
  assert.deepEqual(json.touches.map((c) => c.card), [2, 4]);
  assert.deepEqual(json.under[0].cards.map((c) => [c.card, c.touched]), [[3, false], [4, true]]);
}));
