import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { setup, settle } from './engine-kit.mjs';

test('on a board with no product a matter the lead files about work the owner accepted waits for him beside a product idea, with no write-up', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'a product idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  const owner = e.ok(['owner']);
  assert.match(owner, /^1\. 2 {3}→ .*\n {3}A new idea, not agreed yet: You would find things sooner\.$/m);
  assert.match(owner, /^2\. 3 {3}→ .*\n {3}A new idea, not agreed yet: You would wait less\.$/m);
  assert.doesNotMatch(owner, /to be written up for you/);
  assert.deepEqual(e.json(['owner']).to_write_up, []);
  assert.doesNotMatch(e.ok(['next']), /to write up/);
  assert.ok(!e.state().settle.some((x) => x.kind === 'ideas'), 'no call takes it in: it waits for the session that leads the board');
  assert.match(e.ok(['next']), /1 card in Ideas waits for the word of the session that leads the board or the owner's: 2/);
}));

test('once work has landed in a repository, a defect with no source is the lead\'s, while an idea or a task with no source still waits for the owner', withEnv({ traces: true }, async (e) => {
  setup(e);
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'w']);
  e.ok(['add', 'it is made', '--kind', 'requirement', '--from', '1', '--plain', 'It is made.', '--c', '[see] it works', '--words', 'w']);
  e.older(['add', 'make it', '--c', 'it works', '--area', 'a', '--tag', 'feature:work', '--from', '2', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await settle(e);
  e.ok(['_engine', '--once']);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  e.older(['add', 'a fault found later', '--kind', 'defect', '--plain', 'You would see it fail.']);
  e.older(['add', 'a product idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.older(['add', 'a task nobody sent', '--plain', 'You would be told sooner.']);
  const owner = e.ok(['owner']);
  assert.match(owner, /You would wait less/);
  assert.match(owner, /You would be told sooner/);
  assert.doesNotMatch(owner, /You would see it fail/);
  assert.equal(e.json(['show', '4']).column, 'ideas');
  assert.match(e.ok(['accept', '4', '--note', 'a fault in landed work']), /accepted 4/);
  assert.equal(e.json(['show', '4']).column, 'ready');
  assert.notEqual(e.run(['accept', '6', '--note', 'nobody sent it']).code, 0, 'a task with no source is not the lead\'s');
  assert.equal(e.json(['show', '6']).column, 'ideas');
}));

test('a task caused by work the owner accepted is what is missing from it: on a board that traces from init the lead takes it into Ready', withEnv({ traces: true }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'w']);
  e.ok(['add', 'the first card works', '--kind', 'requirement', '--from', '1', '--plain', 'The first card works.', '--c', '[see] it works', '--words', 'w']);
  e.older(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--from', '2', '--words', 'w']);
  e.older(['add', 'the rest of it', '--caused-by', '3', '--plain', 'You would find the rest sooner.']);
  assert.equal(e.json(['show', '4']).column, 'ideas');
  assert.match(e.ok(['accept', '4', '--note', 'it finishes the first card the owner commissioned']), /accepted 4/);
  assert.equal(e.json(['show', '4']).column, 'ready');
}));
