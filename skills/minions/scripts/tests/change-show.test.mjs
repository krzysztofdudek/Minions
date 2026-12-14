import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

// requirement 1 is delivered on its earlier text, with card 2 under it, done and looked at
function delivered(e) {
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--plain', 'The line is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
}

test('change show C<n> reads a change back: its text against the text in force, the words it came from, every card it touches by number and title, and whether it touches each card under its requirement', withEnv({}, (e) => {
  board(e);
  delivered(e);
  e.ok(['add', 'the rate on every invoice', '--plain', 'The rate is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '3', '--words', 'stawka też']);

  const shown = e.ok(['change', 'show', 'C1']);
  assert.match(shown, /^C1 · a change that travels with cards: /m);
  assert.match(shown, /^the words it came from: "stawka też", filed by \S+ on \d{4}-\d{2}-\d{2}$/m);
  assert.match(shown, /^the proposed text against the text in force:\n  requirement 1 · invoices show the tax\n    \+ criterion: \[see\] an invoice shows the rate$/m);
  assert.match(shown, /^the cards it touches:\n  requirement 1 · invoices show the tax: its text changes\n  card 3 · the rate on every invoice: builds it$/m);
  assert.match(shown, /^the cards under requirement 1 · invoices show the tax, and whether C1 touches each:\n  card 2 · the tax line: C1 does not touch it\n  card 3 · the rate on every invoice: C1 touches it \(builds it\)$/m);

  const json = e.json(['change', 'show', 'C1']);
  assert.equal(json.words, 'stawka też');
  assert.deepEqual(json.texts, [{ requirement: 1, title: 'invoices show the tax', lines: ['+ criterion: [see] an invoice shows the rate'] }]);
  assert.deepEqual(json.touches.map((c) => c.card), [1, 3]);
  assert.deepEqual(json.under[0].cards.map((c) => [c.card, c.touched]), [[2, false], [3, true]]);
}));
