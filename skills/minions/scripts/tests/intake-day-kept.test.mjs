import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };
const LINE_TAKEN = 'Wziąłem błąd w pierwszej karcie do Gotowych, bo dotyczy pracy, którą zleciłeś.';
const LINE_PUT = 'Odłożyłem pomysł o wyszukiwarce na później.';
const LABEL = "the lead's intake of the last day";

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'a search box', '--kind', 'idea', '--plain', 'You would wait less.']);
}

function decided(e) {
  e.ok(['accept', '2', '--note', 'it is about the first card', '--line', LINE_TAKEN], LEAD);
  e.ok(['defer', '3', '--why', 'not now', '--line', LINE_PUT], LEAD);
}

test("a defect no command can show, filed with the owner's words, goes to Ready as he filed it, and the lead has nothing to take in or write for it", withEnv({}, (e) => {
  setUp(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--tag', 'feature:work', '--c', '[see] the search box stays on its row', '--area', 'a', '--words', 'w']);
  assert.equal(e.json(['show', '4']).column, 'ready');
  assert.equal(e.json(['board']).intake, null);
}));
