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

test('a question that would hold only finished work is refused with the flag that fits, and nothing is recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--done', '--note', 'in 0.9', '--ref', 'jira:A-1', '--words', 'w']);
  for (const blocks of ['1', 'jira:A-1']) {
    const refused = e.run(['ask', 'Which way?', ...parts({ blocks })]);
    assert.notEqual(refused.code, 0, `a question that holds ${blocks} is refused`);
    assert.match(refused.all, /would hold only finished work \(card 1\)/);
    assert.match(refused.all, /--nothing-waits/);
  }
  assert.doesNotMatch(e.ok(['owner']), /Which way\?/, 'nothing was recorded');
  assert.match(e.ok(['ask', '--scope', 'once', 'Which way?', ...parts()]), /^Q1 asked to the owner: holds nothing$/m);
  assert.match(e.ok(['ask', 'Which order for the card?', ...parts(), '--card', '1']), /^Q2 asked to the owner: holds nothing$/m, 'a question about a finished card is still asked');
  assert.match(e.ok(['owner']), /Q1: Which way\?/);
  assert.match(e.ok(['owner']), /Q2: Which order for the card\?/);
}));

test('a question about one card that holds nothing leaves the owner\'s list when he ticks that card, and says why', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'written']);
  e.ok(['ask', 'Is it right?', ...parts(), '--card', '1']);
  assert.match(e.ok(['owner']), /Q1: Is it right\?/);
  e.ok(['tick', '1', '--words', 'ok']);
  assert.doesNotMatch(e.ok(['owner']), /Is it right\?/, 'ticked by the owner himself: nothing is left to answer');
  const shown = e.ok(['show', 'Q1']);
  assert.match(shown, /withdrawn: card 1 was ticked after the question was asked/);
  assert.doesNotMatch(shown, /comes back/, 'a question that holds no card does not come back');
}));

test('a question about one card that holds nothing leaves the owner\'s list when he sends that card back', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'written']);
  e.ok(['ask', 'Is it right?', ...parts(), '--card', '1']);
  e.ok(['return', '1', '--words', 'no']);
  assert.doesNotMatch(e.ok(['owner']), /Is it right\?/);
  assert.match(e.ok(['show', 'Q1']), /withdrawn: card 1 was sent back after the question was asked/);
}));

test('a question asked after the owner ticked its card stays, and a question that holds the card stays when he sends it back', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['tick', '1', '--words', 'ok']);
  e.ok(['ask', 'Which way?', ...parts(), '--card', '1']);
  assert.match(e.ok(['owner']), /Q1: Which way\?/, 'asked after the tick: nothing has decided it since');
  e.ok(['add', 'Two', '--words', 'w']);
  e.ok(['ask', 'Which order?', ...parts({ blocks: '2' }), '--card', '2']);
  e.ok(['done', '2', '--note', 'written']);
  e.ok(['return', '2', '--words', 'no']);
  assert.match(e.ok(['owner']), /Q2: Which order\?/, 'a question that holds its card waits for the card');
}));

test('a ruling that runs on its chosen option about one card stays on the owner\'s list when he ticks or sends that card back, and he can still answer it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['add', 'Two', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'written']);
  e.ok(['done', '2', '--note', 'written']);
  e.ok(['ask', 'Which order for one?', ...parts({ meanwhile: 'go on as planned' }), '--card', '1']);
  e.ok(['ask', 'Which order for two?', ...parts({ meanwhile: 'go on as planned' }), '--card', '2']);
  e.ok(['tick', '1', '--words', 'ok']);
  e.ok(['return', '2', '--words', 'no']);
  const owner = e.ok(['owner']);
  assert.match(owner, /Q1: Which order for one\?/, 'ticked: the ruling still waits for an answer');
  assert.match(owner, /Q2: Which order for two\?/, 'sent back: the ruling still waits for an answer');
  assert.doesNotMatch(e.ok(['show', 'Q2']), /withdrawn:/);
  e.ok(['answer', 'Q2', 'go on as planned', '--pick', '1', '--words', 'go on as planned']);
  assert.doesNotMatch(e.ok(['owner']), /Which order for two\?/, 'answered: it leaves the list');
}));
