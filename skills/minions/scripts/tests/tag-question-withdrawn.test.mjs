import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';

test('a question about a tag that nothing waits on leaves the owner\'s list once he ticks the whole tag, with the reason shown', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'Two', '--plain', 'Two is wanted.', '--tag', 'rel', '--words', 'w']);
  e.ok(['tag', 'rel', '--c', '[owner] the release reads well', '--c', '[owner] the notes read well', '--words', 'w']);
  e.ok(['ask', 'Is the release right?', ...parts(), '--tag', 'rel']);
  assert.match(e.ok(['owner']), /Is the release right\?/);

  e.ok(['tick', 'rel', '1', '--words', 'ok']);
  assert.match(e.ok(['owner']), /Is the release right\?/, 'one criterion of the tag ticked is not the whole tag');

  e.ok(['tick', 'rel', '--words', 'ok']);
  assert.doesNotMatch(e.ok(['owner']), /Is the release right\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: the tag rel was ticked after the question was asked$/m);
  const refused = e.run(['answer', 'Q1', 'go on as planned', '--words', 'go on as planned']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn: the tag rel was ticked after the question was asked, so there is nothing to answer/);
  assert.doesNotMatch(refused.all, /comes back/, 'a tag holds no card that could come back');
}));

test('a question about a tag asked after he ticked the whole tag stays on the owner\'s list', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'Two', '--plain', 'Two is wanted.', '--tag', 'rel', '--words', 'w']);
  e.ok(['tag', 'rel', '--c', '[owner] the release reads well', '--words', 'w']);
  e.ok(['tick', 'rel', '--words', 'ok']);
  e.ok(['ask', 'Is the release right?', ...parts(), '--tag', 'rel']);
  assert.match(e.ok(['owner']), /Is the release right\?/);
}));

test('a question about a tag that nothing waits on leaves the owner\'s list once he ticks each of the tag\'s criteria of his by its number', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'Two', '--plain', 'Two is wanted.', '--tag', 'rel', '--words', 'w']);
  e.ok(['tag', 'rel', '--c', '[owner] the release reads well', '--c', '[owner] the notes read well', '--words', 'w']);
  e.ok(['ask', 'Is the release right?', ...parts(), '--tag', 'rel']);
  e.ok(['tick', 'rel', '1', '--words', 'ok']);
  assert.match(e.ok(['owner']), /Is the release right\?/, 'one criterion of his ticked is not the whole tag');

  e.ok(['tick', 'rel', '2', '--words', 'ok']);
  assert.doesNotMatch(e.ok(['owner']), /Is the release right\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: the tag rel was ticked after the question was asked$/m);
}));
