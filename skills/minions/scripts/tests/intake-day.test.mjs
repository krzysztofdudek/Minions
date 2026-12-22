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

test('the day line carries the sentence the lead wrote with each decision, as written, and the cards with their undo', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const day = e.json(['board']).intake;
  assert.equal(day.label, LABEL);
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[2, 'taken', 'drop'], [3, 'put', 'bring back']]);
  assert.deepEqual(day.lines, [{ text: LINE_TAKEN, cards: [2] }, { text: LINE_PUT, cards: [3] }]);
  const owner = e.ok(['owner']);
  assert.match(owner, /the lead's intake of the last day: 1 card taken into Ready \(2\) · 1 card put away \(3\)/);
  assert.ok(owner.split('\n').includes(`  ${LINE_TAKEN}`));
  assert.ok(owner.split('\n').includes(`  ${LINE_PUT}`));
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/, 'next shows no list that never empties');
}));

test('owner prints the lead\'s intake of the last day as one line, with the sentences he wrote under it', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const lines = e.ok(['owner']).split('\n');
  const head = lines.filter((l) => l.startsWith(`${LABEL}: `));
  assert.equal(head.length, 1);
  assert.match(head[0], /^the lead's intake of the last day: 1 card taken into Ready \(2\) · 1 card put away \(3\) · undo with \S+ reopen <card> --why "…", or for one taken in \S+ drop <card> --why "…" --words "…"$/);
  assert.ok(lines.indexOf(`  ${LINE_TAKEN}`) > lines.indexOf(head[0]));
  assert.ok(lines.indexOf(`  ${LINE_PUT}`) > lines.indexOf(head[0]));
}));

test('a card the lead took and the owner then changed has no undo left to offer', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  e.ok(['drop', '2', '--why', 'not wanted', '--words', 'nie']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.undo]), [[2, null], [3, 'bring back']]);
}));

test('a card the lead put away and the owner then dropped himself keeps no undo: the drop is his', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  e.ok(['drop', '3', '--why', 'never', '--words', 'nigdy']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[2, 'taken', 'drop'], [3, 'put', null]]);
  e.ok(['reopen', '3', '--why', 'again', '--words', 'jednak']);
  e.ok(['defer', '3', '--why', 'not now after all', '--line', LINE_PUT], LEAD);
  assert.deepEqual(e.json(['board']).intake.cards.map((c) => [c.no, c.undo]), [[2, 'drop'], [3, 'bring back']], 'the lead\'s own later act is its to undo again');
}));

test('a line goes only with the lead\'s intake: the owner\'s own accept refuses one and records nothing', withEnv({ git: false }, (e) => {
  setUp(e);
  const r = e.run(['accept', '2', '--words', 'go', '--line', LINE_TAKEN]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line goes with the lead's intake/);
  assert.equal(e.json(['board']).intake, null);
}));

test('a line that holds no words is refused, and a day with no intake by the lead shows no day line', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.equal(e.json(['board']).intake, null);
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/);
  const r = e.run(['accept', '2', '--note', 'it is about the first card', '--line', '  '], LEAD);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line holds no words/);
  assert.equal(e.json(['board']).intake, null);
}));

test("a defect no command can show, filed with the owner's words, goes to Ready as he filed it, and the lead has nothing to take in or write for it", withEnv({}, (e) => {
  setUp(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--tag', 'feature:work', '--c', '[see] the search box stays on its row', '--area', 'a', '--words', 'w']);
  assert.equal(e.json(['show', '4']).column, 'ready');
  assert.equal(e.json(['board']).intake, null);
}));
