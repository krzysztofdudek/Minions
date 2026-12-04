import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('an agent cannot put away an accepted card by tagging it into a parked series', { todo: 'edit --tag is not checked: a tag of a parked series moves an accepted card to parked without the owner\'s words' }, withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['series', 'later', '--park', '--why', 'not now', '--words', 'put the later things away']);
  e.ok(['add', 'login page', '--c', '[see] it signs in', '--words', 'build the login page']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  e.run(['edit', '1', '--tag', 'later']);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('an agent cannot bring back an accepted card of a parked series by taking its tag away', { todo: 'edit --tag is not checked: dropping the tag of a parked series reopens the card without the owner\'s words' }, withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'export to pdf', '--c', '[see] it exports', '--tag', 'later', '--words', 'export to pdf, later']);
  e.ok(['series', 'later', '--park', '--why', 'not now', '--words', 'put the later things away']);
  assert.equal(e.json(['show', '1']).column, 'parked');
  e.run(['edit', '1', '--tag', 'now']);
  assert.equal(e.json(['show', '1']).column, 'parked');
}));

test('a seen recorded with words an agent wrote does not hide the earlier acts recorded in the owner\'s name from his digest', { todo: 'seen with any words ends the window of "recorded in your name since", so an invented quote followed by an invented seen is never shown' }, withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['seen', '--words', 'I looked']);
  e.ok(['add', 'delete old accounts', '--c', '[see] they are gone']);
  e.ok(['accept', '1', '--words', 'yes, delete them']);
  e.ok(['seen', '--words', 'seen']);
  const digest = e.json(['owner']);
  assert.ok(digest.words.some((g) => /yes, delete them/.test(g.words) || /seen/.test(g.what)), JSON.stringify(digest.words));
}));
