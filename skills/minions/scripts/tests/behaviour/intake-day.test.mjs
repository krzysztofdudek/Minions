import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };
const LINE_TAKEN = 'Wziąłem błąd w pierwszej karcie do Gotowych, bo dotyczy pracy, którą zleciłeś.';
const LINE_PUT = 'Odłożyłem pomysł o wyszukiwarce na później.';
const LABEL = "the lead's intake of the last day";

const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);

function setUp(e) {
  const failing = script(e, 'outcomes.mjs', "console.log('failed the first card finds things');\n");
  e.board('the goal', ['--check', `fast=${script(e, 'check.mjs', '')}`]);
  e.ok(['set', 'checks.fast.outcomes', `command ${failing}`, '--words', 'go']);
  const first = e.card('the first card', '[see] it works', ['--area', 'a']);
  const leaf = e.thing(first).brings[0].requirement;
  const defect = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the first card finds things', '--caused-by', String(first), '--by', 'agentA']));
  const idea = numberOf(e.ok(['add', 'a search box', '--kind', 'idea', '--result', 'record', '--plain', 'You would wait less.']));
  e.run(['run', 'fast']);
  return { first, defect, idea };
}

function decided(e, { defect, idea }) {
  e.ok(['accept', String(defect), '--note', 'it is about the first card', '--line', LINE_TAKEN], LEAD);
  e.ok(['defer', String(idea), '--why', 'not now', '--line', LINE_PUT], LEAD);
}

test('the day line carries the sentence the lead wrote with each decision, as written, and the cards with their undo', withEnv({}, (e) => {
  const cards = setUp(e);
  const { defect, idea } = cards;
  decided(e, cards);
  const day = e.json(['board']).intake;
  assert.equal(day.label, LABEL);
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[defect, 'taken', 'drop'], [idea, 'put', 'bring back']]);
  assert.deepEqual(day.lines, [{ text: LINE_TAKEN, cards: [defect] }, { text: LINE_PUT, cards: [idea] }]);
  const owner = e.ok(['owner']);
  assert.match(owner, new RegExp(`the lead's intake of the last day: 1 card taken into Ready \\(${defect}\\) · 1 card put away \\(${idea}\\)`));
  assert.ok(owner.split('\n').includes(`  ${LINE_TAKEN}`));
  assert.ok(owner.split('\n').includes(`  ${LINE_PUT}`));
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/, 'next shows no list that never empties');
}));

test('owner prints the lead\'s intake of the last day as one line, with the sentences he wrote under it', withEnv({}, (e) => {
  const cards = setUp(e);
  const { defect, idea } = cards;
  decided(e, cards);
  const lines = e.ok(['owner']).split('\n');
  const head = lines.filter((l) => l.startsWith(`${LABEL}: `));
  assert.equal(head.length, 1);
  assert.match(head[0], new RegExp(`^the lead's intake of the last day: 1 card taken into Ready \\(${defect}\\) · 1 card put away \\(${idea}\\) · undo with \\S+ reopen <card> --why "…", or for one taken in \\S+ drop <card> --why "…" --words "…"$`));
  assert.ok(lines.indexOf(`  ${LINE_TAKEN}`) > lines.indexOf(head[0]));
  assert.ok(lines.indexOf(`  ${LINE_PUT}`) > lines.indexOf(head[0]));
}));

test('a card the lead took and the owner then changed has no undo left to offer', withEnv({}, (e) => {
  const cards = setUp(e);
  const { defect, idea } = cards;
  decided(e, cards);
  e.ok(['drop', String(defect), '--why', 'not wanted', '--words', 'nie']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.undo]), [[defect, null], [idea, 'bring back']]);
}));

test('a card the lead put away and the owner then dropped himself keeps no undo: the drop is his', withEnv({}, (e) => {
  const cards = setUp(e);
  const { defect, idea } = cards;
  decided(e, cards);
  e.ok(['drop', String(idea), '--why', 'never', '--words', 'nigdy']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[defect, 'taken', 'drop'], [idea, 'put', null]]);
  e.ok(['reopen', String(idea), '--why', 'again', '--words', 'jednak']);
  e.ok(['defer', String(idea), '--why', 'not now after all', '--line', LINE_PUT], LEAD);
  assert.deepEqual(e.json(['board']).intake.cards.map((c) => [c.no, c.undo]), [[defect, 'drop'], [idea, 'bring back']], 'the lead\'s own later act is its to undo again');
}));

test('a line goes only with the lead\'s intake: the owner\'s own accept refuses one and records nothing', withEnv({}, (e) => {
  const { defect } = setUp(e);
  const r = e.run(['accept', String(defect), '--words', 'go', '--line', LINE_TAKEN]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line goes with the lead's intake/);
  assert.equal(e.json(['board']).intake, null);
}));

test('a line that holds no words is refused, and a day with no intake by the lead shows no day line', withEnv({}, (e) => {
  const { defect } = setUp(e);
  assert.equal(e.json(['board']).intake, null);
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/);
  const r = e.run(['accept', String(defect), '--note', 'it is about the first card', '--line', '  '], LEAD);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line holds no words/);
  assert.equal(e.json(['board']).intake, null);
}));
