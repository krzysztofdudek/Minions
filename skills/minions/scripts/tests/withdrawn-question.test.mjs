import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';

test('a question whose only card is dropped leaves the owner\'s list with its reason, comes back when the card is reopened, and a question that holds another open card stays', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--plain', 'One is wanted.']);
  e.ok(['add', 'Two', '--plain', 'Two is wanted.']);
  e.ok(['ask', 'Which way?', ...parts({ blocks: '1' })]);
  e.ok(['ask', 'Which order?', ...parts({ blocks: '1 2' })]);
  assert.match(e.ok(['owner']), /Q1: Which way\? · holds card 1/);

  e.ok(['drop', '1', '--why', 'a duplicate']);
  const owner = e.ok(['owner']);
  assert.doesNotMatch(owner, /Which way\?/, 'withdrawn: nothing is left to answer');
  assert.match(owner, /Q2: Which order\?/, 'a question that holds another open card stays');
  const shown = e.ok(['show', 'Q1']);
  assert.match(shown, /withdrawn: every card it holds \(1\) is dropped or done/);
  assert.match(e.json(['show', 'Q1']).withdrawn, /every card it holds \(1\) is dropped or done/);
  const refused = e.run(['answer', 'Q1', 'go on', '--words', 'go on']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn/);

  e.ok(['reopen', '1', '--why', 'it is needed after all']);
  assert.match(e.ok(['owner']), /Q1: Which way\? · holds card 1/, 'it comes back once the card is reopened');
  assert.doesNotMatch(e.ok(['show', 'Q1']), /withdrawn:/);
}));
