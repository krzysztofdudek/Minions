import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const named = (e) => e.json(['board']).waiting.filter((w) => w.kind === 'question').map((w) => w.name);
const ask = (e, text) => e.ok(['ask', text, '--context', 'Only you can say.', '--option', 'the old one => keep it', '--option', 'a new one => change it', '--recommend', '1', '--because', 'it matches the paper', '--blocks', '1']);

test('a question asked about one card whose work is in is named by that card\'s number on For you, as the put-off list names it, and two open questions about one card keep their own numbers', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the header reads like paper', '--c', '[see] the header reads like the paper invoice', '--words', 'check the header']);
  e.ok(['done', '1', '--note', 'written']);
  ask(e, 'Which font does the header use?');
  assert.deepEqual(named(e), ['1']);
  assert.match(e.ok(['owner']), /^\d\. 1 · asked as Q1: Which font does the header use\?.*\n(?: {3}.*\n)* {3}he answers an agent with: 1: 1 · 1: 2 · 1: <your words> · 1: later$/m);
  assert.match(e.ok(['later', '1', '--words', '1: later']), /^card 1 put off until .*: it leaves your list until then$/m);
  assert.deepEqual(e.json(['board']).later.map((x) => x.name), ['1']);
  assert.deepEqual(named(e), []);
  e.ok(['later', '1', '--back', '--words', '1: now']);
  assert.deepEqual(named(e), ['1']);
  ask(e, 'Which margin does the header use?');
  assert.deepEqual(named(e), ['Q1', 'Q2']);
  assert.match(e.ok(['owner']), /^\d\. Q1: Which font does the header use\?/m);
}));
