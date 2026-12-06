import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('an idea about work the owner accepted stays with the lead: the owner gets no write-up and no count for it; a product idea still waits for him', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'a product idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  const owner = e.ok(['owner']);
  assert.match(owner, /idea 3 · a product idea: You would wait less/);
  assert.doesNotMatch(owner, /a defect in it/);
  assert.doesNotMatch(owner, /to be written up for you/);
  assert.deepEqual(e.json(['owner']).to_write_up, []);
  assert.doesNotMatch(e.ok(['next']), /to write up/);
  assert.ok(e.json(['board']).settle.some((x) => x.kind === 'ideas' && JSON.stringify(x.cards) === '[2]'));
}));
