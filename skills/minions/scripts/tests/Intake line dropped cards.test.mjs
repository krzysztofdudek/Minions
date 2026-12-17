import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, yesterday } from './helpers.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };
const LABEL = "the lead's intake of the last day";
const LINE = 'Dropped both ideas: neither is about this product.';

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a search box', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['add', 'a dark theme', '--kind', 'idea', '--plain', 'The screen would be easier on the eyes.']);
}

test('owner prints the lead\'s intake of the last day with the count of the cards it dropped and their numbers, in one line', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['drop', '2', '3', '--why', 'not about this product', '--line', LINE], LEAD);
  const lines = e.ok(['owner']).split('\n');
  const head = lines.filter((l) => l.startsWith(`${LABEL}: `));
  assert.equal(head.length, 1);
  assert.match(head[0], /^the lead's intake of the last day: 2 cards dropped \(2 3\) · undo with \S+ reopen <card> --why "…", or for one taken in \S+ drop <card> --why "…" --words "…"$/);
  assert.ok(lines.indexOf(`  ${LINE}`) > lines.indexOf(head[0]));
}));

test('owner prints no intake line on a day when the lead has dropped no card, and none once its acts are older than a day', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day/);
  e.ok(['drop', '2', '--why', 'not about this product', '--line', LINE], LEAD);
  assert.match(e.ok(['owner']), /intake of the last day: 1 card dropped \(2\)/);
  yesterday(e);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day/);
}));
