import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function setup(e, { clears = true } = {}) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\nfour\n', 'tests');
  if (clears) e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
}

function landTrimmed(e, no, file = 'tests/a.test.mjs') {
  e.ok(['add', `trim ${no}`, '--plain', 'The import tests.', '--c', 'works', '--area', `a${no}`, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, 'one\n', `${no}: trim the test`);
  assert.match(e.ok(['report', `B${no}`, '--done', 'all'], { cwd: wt }), /landed at/);
  return wt;
}

const health = (e) => e.json(['health']).protection;

const ASK = ['Three checks of the import were removed without a reason: keep that?', '--context', 'Some checks that guard the import were taken out while other work was done.', '--option', 'keep the change => the checks stay out', '--option', 'restore them => a card puts the checks back', '--recommend', '2', '--because', 'nothing asked for their removal', '--meanwhile', '1', '--allowed-by', 'go on with what you recommend'];
const DOUBT = 'Three checks of the import were removed, and nothing in the work asked for it.';

const RESTORE_ASK = ['A check of finished work was taken out: bring it back?', '--context', 'A check that guards finished work was taken out while other work was done.', '--option', 'leave it out => the check stays out', '--option', 'bring it back => a card brings the check back', '--recommend', '2', '--because', 'nothing asked for it', '--nothing-waits'];
const filedTitles = (e, before) => e.json(['list', 'cards']).cards.slice(before).map((c) => c.title);
function twoChecksOnOneCard(e) {
  const dir = path.join(e.dir, '.minions', 'probes');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['f1.mjs', 'f2.mjs']) fs.writeFileSync(path.join(dir, f), 'process.exit(1)\n');
  e.ok(['add', 'invoice total', '--plain', 'The invoice total is wrong.', '--kind', 'defect', '--probe', 'node {probes}/f1.mjs', '--words', 'w']);
  e.ok(['probe', '1', 'node {probes}/f2.mjs']);
}

test('a doubt is never handed to the owner: doubt --asked is refused with nothing recorded and the doubt stays with the lead, and the restore option of his own question still files its card', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: DOUBT }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  e.ok(['ask', '--scope', 'once', ...ASK, '--act', '2 restore B1']);
  const events = e.events().length;
  const refused = e.run(['doubt', 'V1', '1', '--asked', 'Q1', '--note', 'his checks']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /a doubted change to what protects is settled by the session that leads the board and never handed to the owner: settle V1 doubt 1 with --keep, which keeps the change, or --card <n>, the card you filed that restores what it removed; nothing is recorded\ntry: minions doubt V1 1 --note "his checks" --keep$/m);
  assert.equal(e.events().length, events, 'nothing is recorded');
  assert.equal(health(e).value, 1, 'the doubt stays open');
  assert.match(e.ok(['next']), /doubts in V1 the change to what protects in B1 \(V1 doubt 1\)/);
  assert.match(e.ok(['owner']), /option 2: restore them => a card puts the checks back · picking it files the card that restores what the change to “The import tests” removed from what protects/);
  const before = e.json(['list', 'cards']).cards.length;
  const said = e.ok(['answer', 'Q1', '--pick', '2', '--words', 'restore them']);
  assert.match(said, /option 2 files the card that restores what the change to “The import tests” removed from what protects/);
  const cards = e.json(['list', 'cards']).cards;
  assert.equal(cards.length, before + 1);
  const filed = cards.at(-1);
  assert.equal(filed.title, 'Restore the checks that the change to “The import tests” removed');
  assert.equal(filed.column, 'ready');
  assert.match(e.ok(['show', String(filed.no)]), /deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)/);
}));

test('the owner asks two checks of one card back, one question each: each pick files its own card, and the titles tell the checks apart in words', withEnv({}, (e) => {
  setup(e);
  twoChecksOnOneCard(e);
  for (const p of ['P1', 'P2']) e.ok(['probe', 'retire', p, '--words', 'not needed', '--why', 'not needed']);
  for (const p of ['P1', 'P2']) e.ok(['ask', '--scope', 'once', ...RESTORE_ASK, '--act', `2 restore ${p}`]);
  const before = e.json(['list', 'cards']).cards.length;
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'bring it back']);
  const second = e.run(['answer', 'Q2', '--pick', '2', '--words', 'bring this one back too']);
  assert.equal(second.code, 0, second.all);
  assert.doesNotMatch(second.all, /not done/);
  assert.deepEqual(filedTitles(e, before), ['Bring back the first check on “The invoice total is wrong”', 'Bring back the second check on “The invoice total is wrong”']);
}));

test('the owner asks back what two changes to cards that read alike removed: each pick files its own card, and the titles count the changes', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  landTrimmed(e, 1);
  landTrimmed(e, 2, 'tests/b.test.mjs');
  for (const b of ['B1', 'B2']) e.ok(['ask', '--scope', 'once', ...ASK, '--act', `2 restore ${b}`]);
  const before = e.json(['list', 'cards']).cards.length;
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'restore them']);
  const second = e.run(['answer', 'Q2', '--pick', '2', '--words', 'restore these too']);
  assert.equal(second.code, 0, second.all);
  assert.doesNotMatch(second.all, /not done/);
  assert.deepEqual(filedTitles(e, before), ['Restore the checks that the first change to “The import tests” removed', 'Restore the checks that the second change to “The import tests” removed']);
}));

test('the owner asks the same check back twice: the second pick files no second card', withEnv({}, (e) => {
  setup(e);
  twoChecksOnOneCard(e);
  e.ok(['probe', 'retire', 'P2', '--words', 'not needed', '--why', 'not needed']);
  for (let i = 0; i < 2; i++) e.ok(['ask', '--scope', 'once', ...RESTORE_ASK, '--act', '2 restore P2']);
  const before = e.json(['list', 'cards']).cards.length;
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'bring it back']);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'bring it back']), /has this title already: "Bring back the second check on “The invoice total is wrong”"/);
  assert.deepEqual(filedTitles(e, before), ['Bring back the second check on “The invoice total is wrong”']);
}));
