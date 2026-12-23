import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'a search box', '--kind', 'idea', '--plain', 'You would wait less.']);
}

test("a defect no command can show, filed with the owner's words, goes to Ready as he filed it, and the lead has nothing to take in or write for it", withEnv({}, (e) => {
  setUp(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--tag', 'feature:work', '--c', '[see] the search box stays on its row', '--area', 'a', '--words', 'w']);
  assert.equal(e.json(['show', '4']).column, 'ready');
  assert.equal(e.state().intake, null);
}));
