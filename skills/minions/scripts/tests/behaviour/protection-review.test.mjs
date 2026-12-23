import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function setup(e, { clears = true } = {}) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${chk}`]);
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\nfour\n', 'tests');
  if (clears) e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
}

function landTrimmed(e, no, file = 'tests/a.test.mjs') {
  const card = e.card(`trim ${no}`, 'works', ['--area', `a${no}`, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, file, 'one\n', `${no}: trim the test`);
  assert.match(e.ok(['report', `B${no}`, '--done', 'all'], { cwd: wt }), /landed at/);
  return wt;
}

const health = (e) => e.json(['health']).protection;
const DOUBT = 'Three checks of the import were removed, and nothing in the work asked for it.';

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
  assert.doesNotMatch(e.ok(['show', 'V1']), /^protection /m);
}));

test('a debt reviewer clears a change to what protects with a reason; health lists it as said by that reviewer; the owner may still mark it fine', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  assert.equal(health(e).value, 1);
  assert.equal(e.run(['review', '--debt', '--reviewer', 'w1']).code, 1);
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^## What the tool saw$/m);
  assert.match(brief, /^Changes to what protects, not cleared \(1\); you judge each one, on his words "reviewers may clear what they looked at":$/m);
  assert.match(brief, /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
  assert.match(brief, /Changes to what protects: judge each one listed under What the tool saw/);
  assert.match(brief, /"flags": \[\{"flag": "B1", "clear": "<why it is right>"\}\]/);
  const wrote = e.wrote(() => { for (const [flags, what] of [
    [undefined, /V1 leaves 1 change to what protects unjudged \(B1\); nothing is recorded/],
    [[{ flag: 'B9', clear: 'x' }], /flag entry 1 names "B9", which is not one listed for V1 \(B1\)/],
    [[{ flag: 'B1' }], /B1 needs one judgment/],
    [[{ flag: 'B1', clear: 'a', doubt: 'b' }], /B1 needs one judgment/],
    [[{ flag: 'B1', doubt: 'card 1 removed tests' }], /the doubt on B1, which the lead settles,/],
  ]) {
    inbox(e, 'V1', { findings: [], flags });
    const r = e.run(['verdict', 'V1', '--code', codeOf(d)]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, what);
  } });
  assert.equal(wrote, false);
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
  assert.match(e.ok(['filed', '--words', 'yes, those tests went with the parser']), /B1 marked fine/);
}));

test('a doubt goes to the lead, who keeps the change with doubt: the flag clears, no question reaches the owner, and the next debt review lists no flag', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: 'Three checks of the import were removed, and nothing in the work asked for it.' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /· doubts B1 to the lead \(V1 doubt 1\)$/m);
  assert.equal(health(e).value, 1);
  assert.match(e.ok(['next']), /r1 doubts in V1 the change to what protects in B1 \(V1 doubt 1\): "Three checks of the import were removed, and nothing in the work asked for it\." +→ minions doubt V1 1 --keep\|--card <n> --note "<why, one line>"$/m);
  assert.deepEqual(e.json(['list', 'agents']).agents.filter((a) => a.role === 'lead'), [], 'no lead call');
  assert.match(e.run(['doubt', 'V1', '1', '--note', 'x']).err, /a doubt is settled with one of --keep, --card/);
  assert.match(e.run(['doubt', 'V1', '1', '--left', '--note', 'x']).err, /doubt has no option --left; nothing is recorded/);
  assert.match(e.run(['doubt', 'V1', '1', '--keep', '--note', 'x', '--by', 'r9']).err, /the console's/);
  assert.match(e.ok(['doubt', 'V1', '1', '--keep', '--note', 'the checks went with the old import']), /^V1 doubt 1 settled: the change in B1 stays, and the flag clears for what the reviewer doubted · the checks went with the old import$/m);
  assert.equal(health(e).value, 0);
  assert.match(health(e).looked[0], /^B1 looked at: the lead kept the change \(V1 doubt 1\): the checks went with the old import$/);
  assert.equal(e.run(['review', '--debt']).code, 1, 'the settled flag raises no debt review');
  assert.equal(e.json(['list', 'questions']).questions.filter((q) => q.to === 'owner').length, 0, 'no question to the owner');
}));

test("the lead's fine on a doubted change settles it: the doubt ends, the next debt review lists no flag, and no question to the owner exists", withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: 'Three checks of the import were removed, and nothing in the work asked for it.' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(e.ok(['fine', 'B1'], { env: { MINIONS_BY: 'lead' } }), /^B1: the protection change is fine; the flag clears$/m);
  assert.equal(health(e).value, 0);
  assert.match(e.ok(['show', 'V1']), /^protection B1: doubted: .* → closed: the lead said the change is fine$/m);
  assert.doesNotMatch(e.ok(['next']), /doubts in V1 the change to what protects/);
  assert.equal(e.run(['review', '--debt']).code, 1, 'the settled flag raises no debt review');
  assert.equal(e.json(['list', 'questions']).questions.filter((q) => q.to === 'owner').length, 0, 'no question to the owner');
}));

test('the session that leads the board settles a doubt with the card it filed to restore what protected: the flag clears, health protection lists it, and no question to the owner exists', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: 'Three checks of the import were removed, and nothing in the work asked for it.' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(e.run(['doubt', 'V1', '1', '--card', '1', '--note', 'x']).err, /card 1 was filed before V1 gave its verdict/);
  e.card('Restore the import checks', 'the three import checks run again', ['--words', 'w']);
  const no = Math.max(...e.json(['list', 'cards']).cards.map((c) => c.no));
  assert.match(e.ok(['doubt', 'V1', '1', '--card', String(no), '--note', 'they should come back']), new RegExp(`^V1 doubt 1 settled: card ${no} restores what the change removed, and the flag clears for what the reviewer doubted · they should come back$`, 'm'));
  assert.equal(health(e).value, 0);
  const items = e.json(['health', 'protection']).items;
  assert.equal(items[0].answered.by, 'lead');
  assert.equal(items[0].answered.question, null);
  assert.match(items[0].answered.text, new RegExp(`^the lead filed card ${no} to restore it \\(V1 doubt 1\\): they should come back$`));
  assert.equal(e.run(['review', '--debt']).code, 1, 'the settled flag raises no debt review');
  assert.equal(e.json(['list', 'questions']).questions.filter((q) => q.to === 'owner').length, 0, 'no question to the owner');
}));

test('health protection lists a change the lead kept, as the one who settled it', withEnv({}, (e) => {
  setup(e);
  landTrimmed(e, 1);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt: 'Three checks of the import were removed, and nothing in the work asked for it.' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  e.ok(['doubt', 'V1', '1', '--keep', '--note', 'the checks went with the old import']);
  const r = e.run(['health', 'protection', '--json']);
  assert.equal(r.code, 0, r.all);
  const item = JSON.parse(r.out).items[0];
  assert.deepEqual([item.answered.by, item.answered.question, item.answered.answer], ['lead', null, 'the checks went with the old import']);
  assert.equal(e.run(['health', 'protection']).code, 0);
}));

test("the lead's keep on a doubted change covers what the reviewer doubted: more removed by the same open batch is judged again", withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  const card = e.card('trim', 'works', ['--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim the test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r1 = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], breaks: { card, quote: 'works' }, title: 'the parser drops the last line', plain: 'The last line of an import is lost.', why: 'a user loses data', about: card, blocks: true }], flags: [{ flag: 'B1', doubt: DOUBT }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r1)], { cwd: wt }), /^V1 changes/m);
  e.ok(['doubt', 'V1', '1', '--keep', '--note', 'the checks went with the old import']);
  commitFile(wt, 'tests/b.test.mjs', 'one\n', '1: trim another test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r2 = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V2']);
  assert.match(brief, /^- B1: deleted test lines: tests\/b\.test\.mjs \(-3 \+0\)$/m);
  assert.doesNotMatch(brief, /tests\/a\.test\.mjs \(-3 \+0\)/);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'B1', doubt: 'Three more checks were removed.' }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(r2)], { cwd: wt }), /doubts B1 to the lead/);
  assert.match(e.ok(['next']), /r\d+ doubts in V2 the change to what protects in B1 \(V2 doubt 1\)/);
}));

test("the owner's fine on a doubted change closes the doubt, and nothing about it waits for the lead", withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'tests/b.test.mjs', 'one\ntwo\nthree\nfour\n', 'more tests');
  landTrimmed(e, 1);
  landTrimmed(e, 2, 'tests/b.test.mjs');
  const d = e.ok(['review', '--debt']);
  const doubt = 'Some checks of the import were removed, and nothing in the work asked for it.';
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'B1', doubt }, { flag: 'B2', doubt }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /· doubts B1 B2 to the lead \(V1 doubt 1, V1 doubt 2\)$/m);
  e.ok(['fine', 'B1', '--words', 'those checks went with the old import, it is fine']);
  e.ok(['fine', 'B2', '--words', 'these too']);
  assert.equal(health(e).value, 0);
  assert.doesNotMatch(e.ok(['next']), /doubts in V1 the change to what protects/);
  assert.doesNotMatch(e.ok(['owner']), /Three checks of the import/);
  const shown = e.ok(['show', 'V1']);
  assert.match(shown, /^protection B1: doubted: .* → closed: the owner said the change is fine$/m);
  assert.match(shown, /^protection B2: doubted: .* → closed: the owner said the change is fine$/m);
}));

test('a batch reviewer clears what the batch changes before it lands; the cleared flag holds only for the tip it saw', withEnv({}, (e) => {
  setup(e);
  const card = e.card('trim', 'works', ['--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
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
  const card = e.card('trim', 'works', ['--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim the test');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r1 = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], breaks: { card, quote: 'works' }, title: 'the parser drops the last line', plain: 'The last line of an import is lost.', why: 'a user loses data', about: card, blocks: true }], flags: [{ flag: 'B1', clear: 'the cases went with the code they tested' }] });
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
  const other = e.card('other', 'works', ['--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(other), '--worker', 'w9']));
  commitFile(wt, 'other.txt', 'x\n', '2: other');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  let r;
  const wrote = e.wrote(() => (r = e.run(['review', '--debt', '--reviewer', 'w1'])));
  assert.equal(r.code, 1);
  assert.match(r.err, /w1 worked a batch in scope or made a change it would judge/);
  assert.equal(wrote, false);
  const d2 = e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V2']), /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'B1', clear: 'the cases went with the code they tested' }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d2)]), /cleared B1/);
  assert.equal(health(e).value, 0);
}));

test('with review.clears on, a debt review opens for a change to what protects with no batch in the debt, and refuses when there is neither', withEnv({}, (e) => {
  setup(e, { clears: false });
  const none = e.run(['review', '--debt']);
  assert.equal(none.code, 1);
  assert.match(none.all, /nothing landed is waiting for a debt review/);
  landTrimmed(e, 1);
  const first = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [] });
  e.ok(['verdict', 'V1', '--code', codeOf(first)]);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  assert.match(e.ok(['review', '--debt']), /^V2 open: the debt of 0 batches/m);
  const brief = e.ok(['brief', 'V2']);
  assert.match(brief, /^Changes to what protects, not cleared \(1\); you judge each one, on his words "reviewers may clear what they looked at":$/m);
  assert.match(brief, /^- B1: deleted test lines: tests\/a\.test\.mjs \(-3 \+0\)$/m);
}));

test('with review.clears on, a debt review is refused when there is neither a batch in the debt nor an uncleared change to what protects', withEnv({}, (e) => {
  setup(e);
  let r;
  const wrote = e.wrote(() => (r = e.run(['review', '--debt'])));
  assert.equal(r.code, 1);
  assert.match(r.all, /nothing landed is waiting for a debt review/);
  assert.equal(wrote, false);
}));
