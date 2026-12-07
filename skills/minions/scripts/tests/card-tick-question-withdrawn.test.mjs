import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';

test('a tick asked as a question about one card leaves the owner\'s list once he ticks each of the card\'s criteria of his by its number, and the refused answer promises no return', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--plain', 'One is wanted.', '--c', '[owner] I like it', '--c', '[owner] it reads well', '--words', 'w']);
  e.ok(['done', '1', '--note', 'written']);
  e.ok(['ask', 'Is it right?', ...parts(), '--card', '1']);
  assert.match(e.ok(['owner']), /Is it right\?/);

  e.ok(['tick', '1', '1', '--words', 'ok']);
  assert.match(e.ok(['owner']), /Is it right\?/, 'one criterion of his ticked is not the whole card');

  e.ok(['tick', '1', '2', '--words', 'ok']);
  assert.doesNotMatch(e.ok(['owner']), /Is it right\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: card 1 was ticked after the question was asked$/m);
  const refused = e.run(['answer', 'Q1', 'yes', '--words', 'yes']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn: card 1 was ticked after the question was asked, so there is nothing to answer/);
  assert.doesNotMatch(refused.all, /comes back/, 'a question that holds no card never comes back');
}));

test('a tick asked as a question about one card leaves the owner\'s list once the card is sent back, and does not return with the card', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--plain', 'One is wanted.', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'written']);
  e.ok(['ask', 'Is it right?', ...parts(), '--card', '1']);
  assert.match(e.ok(['owner']), /Is it right\?/);

  e.ok(['return', '1', '--words', 'not yet']);
  assert.doesNotMatch(e.ok(['owner']), /Is it right\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: card 1 was sent back after the question was asked$/m);
  const refused = e.run(['answer', 'Q1', 'yes', '--words', 'yes']);
  assert.notEqual(refused.code, 0);
  assert.doesNotMatch(refused.all, /comes back/, 'a question that holds no card never comes back');
}));
