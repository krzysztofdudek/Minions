import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a search box', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['add', 'a dark theme', '--kind', 'idea', '--plain', 'The screen would be easier on the eyes.']);
}

test('owner prints no line of what the lead dropped, and drop takes no sentence for one', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.equal(e.run(['drop', '2', '3', '--why', 'not about this product', '--line', 'Dropped both.'], LEAD).code, 2);
  e.ok(['drop', '2', '3', '--why', 'not about this product'], LEAD);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day/);
}));

test('owner prints no intake line on a day when the lead has dropped no card, and none once its acts are older than a day', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day/);
  e.ok(['drop', '2', '--why', 'not about this product'], LEAD);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day/);
}));
