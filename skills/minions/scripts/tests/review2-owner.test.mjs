import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('an agent cannot put away an accepted card by tagging it into a parked series', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'later', '--park', '--why', 'not now', '--words', 'put the later things away']);
  e.ok(['add', 'login page', '--c', '[see] it signs in', '--words', 'build the login page']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.equal(e.run(['edit', '1', '--tag', 'later', '--by', 'agentA']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('an agent cannot bring back an accepted card of a parked series by taking its tag away', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'export to pdf', '--c', '[see] it exports', '--tag', 'later', '--words', 'export to pdf, later']);
  e.ok(['tag', 'later', '--park', '--why', 'not now', '--words', 'put the later things away']);
  assert.equal(e.json(['show', '1']).column, 'parked');
  assert.equal(e.run(['edit', '1', '--tag', 'now', '--by', 'agentA']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'parked');
}));

test('a seen recorded with words an agent wrote does not hide the earlier acts recorded in the owner\'s name from his digest', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.run(['seen', '--words', 'I looked']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'delete old accounts', '--c', '[see] they are gone']);
  e.ok(['accept', '1', '--words', 'yes, delete them']);
  assert.equal(e.run(['seen', '--words', 'seen']).code, 2);
  const digest = e.json(['owner']);
  assert.ok(digest.words.some((g) => /yes, delete them/.test(g.words) || /seen/.test(g.what)), JSON.stringify(digest.words));
}));
