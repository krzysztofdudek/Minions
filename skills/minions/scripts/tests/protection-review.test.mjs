import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf } from './helpers.mjs';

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

test('with review.clears off a reviewer sees no protection change and the flag waits for the owner as before', withEnv({}, (e) => {
  setup(e, { clears: false });
  assert.equal(e.json(['config'])['review.clears'], false);
  landTrimmed(e, 1);
  assert.equal(health(e).value, 1);
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.doesNotMatch(brief, /what protects/);
  assert.doesNotMatch(brief, /"flags"/);
  inbox(e, 'V1', { findings: [] });
  assert.doesNotMatch(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /cleared/);
  assert.equal(health(e).value, 1);
  assert.equal(e.events().find((x) => x.do === 'review.verdict').flags, undefined);
}));

test('a debt reviewer clears a change to what protects with a reason; health lists it as said by that reviewer; the owner may still mark it fine', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  assert.equal(health(e).value, 1);
  assert.equal(e.run(['review', '--debt', '--reviewer', 'w1']).code, 1);
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^## What the tool saw$/m);
  assert.match(brief, /^Changes to what protects, not cleared \(1\); you judge each one:$/m);
  assert.match(brief, /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
  assert.match(brief, /Changes to what protects: judge each one listed under What the tool saw/);
  assert.match(brief, /"flags": \[\{"flag": "B1", "clear": "<why it is right>"\}\]/);
  const before = e.events().length;
  for (const [flags, what] of [
    [undefined, /V1 leaves 1 change to what protects unjudged \(B1\); nothing is recorded/],
    [[{ flag: 'B9', clear: 'x' }], /flag entry 1 names "B9", which is not one listed for V1 \(B1\)/],
    [[{ flag: 'B1' }], /B1 needs one judgment/],
    [[{ flag: 'B1', clear: 'a', doubt: 'b' }], /B1 needs one judgment/],
    [[{ flag: 'B1', doubt: 'card 1 removed tests' }], /the doubt on B1, which reaches the owner,/],
  ]) {
    inbox(e, 'V1', { findings: [], flags });
    const r = e.run(['verdict', 'V1', '--code', codeOf(d)]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, what);
  }
  assert.equal(e.events().length, before);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', clear: 'the removed cases tested the parser that card 1 deleted' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 findings: 1 batch leaves the debt · cleared B1$/m);
  const h = health(e);
  assert.equal(h.value, 0);
  assert.deepEqual(h.looked, ['B1 looked at: r1 cleared it in V1, said: the removed cases tested the parser that card 1 deleted']);
  assert.match(e.ok(['health']), /^protection changes: 0 · 1 more looked at/m);
  const item = e.json(['health', 'protection']).items.find((x) => x.label === 'B1');
  assert.equal(item.fine, false);
  assert.equal(item.cleared.by, 'r1');
  assert.equal(item.cleared.review, 'V1');
  assert.match(e.ok(['show', 'V1']), /^protection B1: cleared, said: the removed cases tested the parser that card 1 deleted$/m);
  e.ok(['fine', 'B1', '--words', 'yes, those tests went with the parser']);
  const after = e.json(['health', 'protection']).items.find((x) => x.label === 'B1');
  assert.equal(after.fine, true);
  assert.equal(e.events().filter((x) => x.do === 'fine').at(-1).by, 'owner');
}));

test('a doubt goes to the lead, who asks the owner; the flag stays open until he answers', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: 'Three checks of the import were removed, and nothing in the work asked for it.' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /· doubts B1 to the lead \(L1\)$/m);
  assert.equal(health(e).value, 1);
  assert.match(e.ok(['next']), /V1 doubts the change to what protects in B1; you ask the owner as the lead \(L1\) +→ minions brief L1/);
  const lb = e.ok(['brief', 'L1']);
  assert.match(lb, /doubts a change to what protects, B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)/);
  assert.match(lb, /keep the change, or file the card that restores what protected/);
  assert.match(lb, /^minions lead L1 --asked <Q> --note /m);
  assert.match(e.run(['lead', 'L1', '--note', 'x']).err, /closes when it is asked, --asked <Q>/);
  assert.match(e.run(['lead', 'L1', '--left', '--note', 'x']).err, /closes only with its question: --asked <Q>/);
  e.ok(['ask', 'Three checks of the import were removed without a reason: keep that?', '--context', 'Some checks that guard the import were taken out while other work was done.', '--option', 'keep the change => the checks stay out', '--option', 'restore them => a card puts the checks back', '--recommend', '2', '--because', 'nothing asked for their removal', '--meanwhile', '1', '--act', '2 restore B1']);
  assert.match(e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'his checks']), /^L1 closed: asked the owner as Q1; the flag stays open until he answers · his checks$/m);
  assert.equal(health(e).value, 1);
  assert.equal(e.json(['health', 'protection']).items[0].doubt.question, 'Q1');
  assert.match(e.ok(['show', 'V1']), /^protection B1: doubted: Three checks .* → asked the owner as Q1, not answered yet$/m);
  const again = e.run(['review', '--debt']);
  assert.equal(again.code, 1, 'a doubt that waits is not listed again');
  e.ok(['answer', 'Q1', 'restore them', '--words', 'restore them']);
  const h = health(e);
  assert.equal(h.value, 0);
  assert.match(h.looked[0], /^B1 looked at: the owner answered Q1: restore them$/);
}));

const ASK = ['Three checks of the import were removed without a reason: keep that?', '--context', 'Some checks that guard the import were taken out while other work was done.', '--option', 'keep the change => the checks stay out', '--option', 'restore them => a card puts the checks back', '--recommend', '2', '--because', 'nothing asked for their removal', '--meanwhile', '1'];
const DOUBT = 'Three checks of the import were removed, and nothing in the work asked for it.';

test('the owner\'s pick of the option that restores files the card that puts the removed checks back; a question without that option does not close the lead call', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: DOUBT }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(e.ok(['brief', 'L1']), /--act "2 restore B1"/);
  e.ok(['ask', ...ASK]);
  const refused = e.run(['lead', 'L1', '--asked', 'Q1', '--note', 'his checks']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /Q1 has no option that files the card restoring what B1 removed: ask again with --act "<option number> restore B1"/);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  e.ok(['ask', ...ASK, '--act', '2 restore B1']);
  e.ok(['lead', 'L1', '--asked', 'Q2', '--note', 'his checks']);
  assert.match(e.ok(['owner']), /option 2: restore them => a card puts the checks back · picking it files the card that restores what the change to “The import tests” removed from what protects/);
  const before = e.json(['list', 'cards']).cards.length;
  const said = e.ok(['answer', 'Q2', '--pick', '2', '--words', 'restore them']);
  assert.match(said, /option 2 files the card that restores what the change to “The import tests” removed from what protects/);
  const cards = e.json(['list', 'cards']).cards;
  assert.equal(cards.length, before + 1);
  const filed = cards.at(-1);
  assert.equal(filed.title, 'Restore the checks that the change to “The import tests” removed');
  assert.equal(filed.column, 'ready');
  assert.match(e.ok(['show', String(filed.no)]), /deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)/);
  assert.equal(health(e).value, 0);
}));

test('a doubt call asks the lead, the lead asks the owner keep or restore, and his answer settles the flag: restore files the card, and no other doubt call or debt review is raised on it', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: DOUBT }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const writer = e.events()[0].id.split('.')[0];
  const call = { env: { MINIONS_AGENT: `${writer}-L1`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } };
  assert.match(e.ok(['ask', 'Three checks of the import were removed without a reason: keep that or restore them?', '--default', 'the checks stay out until the owner says'], call), /^Q1 asked to the lead: /m);
  assert.match(e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'his checks'], call), /^L1 closed: asked the lead as Q1; the flag stays open until the owner answers · his checks$/m);
  assert.match(e.ok(['show', 'V1']), /^protection B1: doubted: .* → asked the lead as Q1, not answered yet$/m);

  e.ok(['ask', ...ASK]);
  const before = e.events().length;
  const bare = e.run(['answer', 'Q1', 'asked the owner: Q2']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /Q1 asks about the doubted change B1, and Q2 has no option that files the card restoring what B1 removed; nothing is recorded/);
  assert.equal(e.events().length, before);
  e.ok(['ask', ...ASK, '--act', '2 restore B1']);
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q3']), /^Q1 answered: asked the owner as Q3/m);
  assert.equal(health(e).value, 1);
  assert.equal(e.json(['health', 'protection']).items[0].doubt.question, 'Q3');
  assert.match(e.ok(['show', 'V1']), /^protection B1: doubted: .* → asked the owner as Q3, not answered yet$/m);
  assert.equal(e.run(['review', '--debt']).code, 1, 'a doubt that waits on the owner is not reviewed again');

  const cards = e.json(['list', 'cards']).cards.length;
  e.ok(['answer', 'Q3', '--pick', '2', '--words', 'restore them']);
  const filed = e.json(['list', 'cards']).cards;
  assert.equal(filed.length, cards + 1);
  assert.equal(filed.at(-1).title, 'Restore the checks that the change to “The import tests” removed');
  assert.equal(health(e).value, 0);
  assert.equal(e.run(['review', '--debt']).code, 1, 'the settled flag raises no debt review');
  assert.equal(e.events().filter((x) => x.do === 'lead.open').length, 1, 'no other doubt call');
}));

const RESTORE_ASK = ['A check of finished work was taken out: bring it back?', '--context', 'A check that guards finished work was taken out while other work was done.', '--option', 'leave it out => the check stays out', '--option', 'bring it back => a card brings the check back', '--recommend', '2', '--because', 'nothing asked for it', '--nothing-waits'];
const filedTitles = (e, before) => e.json(['list', 'cards']).cards.slice(before).map((c) => c.title);
function twoChecksOnOneCard(e) {
  const dir = path.join(e.dir, '.minions', 'probes');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['f1.mjs', 'f2.mjs']) fs.writeFileSync(path.join(dir, f), 'process.exit(1)\n');
  e.ok(['add', 'invoice total', '--plain', 'The invoice total is wrong.', '--kind', 'defect', '--probe', 'node {probes}/f1.mjs', '--words', 'w']);
  e.ok(['probe', '1', 'node {probes}/f2.mjs']);
}

test('the owner asks two checks of one card back, one question each: each pick files its own card, and the titles tell the checks apart in words', withEnv({}, (e) => {
  setup(e);
  twoChecksOnOneCard(e);
  for (const p of ['P1', 'P2']) e.ok(['probe', 'retire', p, '--words', 'not needed', '--why', 'not needed']);
  for (const p of ['P1', 'P2']) e.ok(['ask', ...RESTORE_ASK, '--act', `2 restore ${p}`]);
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
  for (const b of ['B1', 'B2']) e.ok(['ask', ...ASK, '--act', `2 restore ${b}`]);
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
  for (let i = 0; i < 2; i++) e.ok(['ask', ...RESTORE_ASK, '--act', '2 restore P2']);
  const before = e.json(['list', 'cards']).cards.length;
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'bring it back']);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'bring it back']), /has this title already: "Bring back the second check on “The invoice total is wrong”"/);
  assert.deepEqual(filedTitles(e, before), ['Bring back the second check on “The invoice total is wrong”']);
}));

test('the owner\'s keep on a doubted change covers what he was asked about: more removed by the same open batch is judged again', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  e.ok(['add', 'trim', '--c', 'works', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim the test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r1 = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'works' }, title: 'the parser drops the last line', plain: 'The last line of an import is lost.', why: 'a user loses data', about: 1, blocks: true }], flags: [{ flag: 'B1', doubt: DOUBT }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r1)], { cwd: wt }), /^V1 changes/m);
  e.ok(['ask', ...ASK, '--act', '2 restore B1']);
  e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'his checks']);
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'keep the change']);
  commitFile(wt, 'tests/b.test.mjs', 'one\n', '1: trim another test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r2 = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V2']);
  assert.match(brief, /^- B1: deleted test lines: tests\/b\.test\.mjs \(-3 \+0\)$/m);
  assert.doesNotMatch(brief, /tests\/a\.test\.mjs \(-3 \+0\)/);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'B1', doubt: 'Three more checks were removed.' }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(r2)], { cwd: wt }), /doubts B1 to the lead/);
  assert.match(e.ok(['next']), /V2 doubts the change to what protects in B1/);
}));

test('the owner\'s fine on a doubted change closes the doubt: the lead call ends, and a question it asked leaves his list', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  landTrimmed(e, 1);
  landTrimmed(e, 2, 'tests/b.test.mjs');
  const d = e.ok(['review', '--debt']);
  const doubt = 'Some checks of the import were removed, and nothing in the work asked for it.';
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt }, { flag: 'B2', doubt }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /· doubts B1 B2 to the lead \(L1 L2\)$/m);
  e.ok(['ask', 'Some checks of the import were removed without a reason: keep that?', '--context', 'Checks that guard the import were taken out while other work was done.', '--option', 'keep the change => the checks stay out', '--option', 'restore them => a card puts the checks back', '--recommend', '2', '--because', 'nothing asked for their removal', '--meanwhile', '1', '--act', '2 restore B2']);
  e.ok(['lead', 'L2', '--asked', 'Q1', '--note', 'his checks']);
  e.ok(['fine', 'B1', '--words', 'those checks went with the old import, it is fine']);
  e.ok(['fine', 'B2', '--words', 'these too']);
  assert.equal(health(e).value, 0);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /doubts the change to what protects/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.doesNotMatch(e.ok(['owner']), /Some checks of the import/);
  const shown = e.ok(['show', 'V1']);
  assert.match(shown, /^protection B1: doubted: .* → closed: the owner said the change is fine$/m);
  assert.match(shown, /^protection B2: doubted: .* → asked the owner as Q1, answered: the owner said the change is fine$/m);
}));

test('a batch reviewer clears what the batch changes before it lands; the cleared flag holds only for the tip it saw', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'trim', '--c', 'works', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim the test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', clear: 'the cases went with the code they tested' }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /^V1 approve: B1 · cleared B1$/m);
  assert.match(v, /B1 landed at/);
  const h = health(e);
  assert.equal(h.value, 0);
  assert.match(h.looked[0], /^B1 looked at: r1 cleared it in V1, said: the cases went with the code they tested$/);
}));

test('a batch sent back after a clearance and reported at another tip is judged again by the next reviewer', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  e.ok(['add', 'trim', '--c', 'works', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim the test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r1 = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'works' }, title: 'the parser drops the last line', plain: 'The last line of an import is lost.', why: 'a user loses data', about: 1, blocks: true }], flags: [{ flag: 'B1', clear: 'the cases went with the code they tested' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r1)], { cwd: wt }), /^V1 changes/m);
  commitFile(wt, 'tests/b.test.mjs', 'one\n', '1: trim another test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r2 = e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V2']), /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\); deleted test lines: tests\/b\.test\.mjs \(-3 \+0\)$/m);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'B1', clear: 'both trims went with the code they tested' }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(r2)], { cwd: wt }), /B1 landed at/);
  assert.equal(health(e).value, 0);
}));

test('a reviewer never clears a change it made: a debt review that lists a flag of its batch refuses its worker', withEnv({}, (e) => {
  setup(e, { clears: false });
  landTrimmed(e, 1);
  const d1 = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [] });
  e.ok(['verdict', 'V1', '--code', codeOf(d1)]);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  e.ok(['add', 'other', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2', '--worker', 'w9']));
  commitFile(wt, 'other.txt', 'x\n', '2: other');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  const before = e.events().length;
  const r = e.run(['review', '--debt', '--reviewer', 'w1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /w1 worked a batch in scope or made a change it would judge/);
  assert.equal(e.events().length, before);
  const d2 = e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V2']), /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'B1', clear: 'the cases went with the code they tested' }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d2)]), /cleared B1/);
  assert.equal(health(e).value, 0);
}));
