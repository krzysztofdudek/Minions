import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, git } from '../board.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
`);
  e.board('g', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  const req = e.leaf('invoices show the tax', '[run] the tax test passes');
  return { req, card: bring(e, req) };
}

const bring = (e, ...reqs) => Number(e.ok(['add', ...reqs.flatMap((r) => ['--under', `${r}.1`]), '--words', 'w']).match(/^(\d+) /m)[1]);
const namedOf = (e, req) => e.json(['show', String(req)]).delivery.tests.map((t) => ({ criterion: t.criterion, check: t.named?.check, tests: t.named?.tests }));

const TAX = `import { test } from 'node:test';

test('the tax line shows the rate', () => {
  const rate = 23;
  if (rate !== 23) throw new Error('rate');
});
`;

const write = (wt, file, text, msg) => {
  fs.mkdirSync(path.dirname(path.join(wt, file)), { recursive: true });
  fs.writeFileSync(path.join(wt, file), text);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', msg);
};

const report = (e, batch, wt, body) => e.run(['report', batch, '-'], { cwd: wt, input: JSON.stringify(body) });

function landFirst(e) {
  const ids = board(e);
  const wt = wtOf(e.ok(['dispatch', String(ids.card)]));
  fs.writeFileSync(path.join(wt, 'results.txt'), 'the tax line shows the rate passed\n');
  write(wt, 'tests/tax.test.mjs', TAX, 'the tax line and its test');
  const r = report(e, 'B1', wt, { cards: { [ids.card]: { state: 'done', proof: 'the tax line shows', tests: { [`${ids.req}.1`]: ['the tax line shows the rate'] } } } });
  assert.equal(r.code, 0, r.all);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  return { wt, ...ids };
}

test('a landing records, per card, the requirement it served with the version of its text, its commits and the tests named for the criterion it brought, read from the record and not from commit subjects', withEnv({}, (e) => {
  const { req, card } = landFirst(e);
  const served = e.json(['show', 'B1']).landed.served;
  const mine = served[card];
  assert.deepEqual(mine.requirements.map((x) => ({ requirement: x.requirement, tense: x.tense })), [{ requirement: req, tense: 'builds' }]);
  assert.ok(Number.isInteger(mine.requirements[0].text), 'the version of the requirement text it served');
  assert.equal(mine.commits.length, 1);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', mine.commits[0]), 'the tax line and its test', 'a subject that names no card still serves it');
  assert.deepEqual(mine.tests, [{ criterion: `${req}.1`, tests: ['the tax line shows the rate'] }]);
  assert.match(e.ok(['show', 'B1']), new RegExp(`^served by card ${card}: requirement ${req} \\(text v\\d+, builds a change on its way\\) · 1 commit [0-9a-f]{7} · tests ${req}\\.1 "the tax line shows the rate"$`, 'm'));
}));

test('a report is refused while a [run] criterion its card brings has no test named; a test the batch adds stands on the criterion the worker names, never on one by default', withEnv({}, (e) => {
  const { req, card } = board(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  assert.match(e.ok(['brief', 'B1']), /^ {3}Tests: one you add stands on the \[run\] criterion you name for it on the card: "tests": \{"<card>\.<n>": \["<test>"\]\}, or on the one whose text is its exact name\. A \[run\] criterion of a requirement your card brings into force needs its tests named so\./m);
  write(wt, 'tax.mjs', 'export const rate = 23;\n', 'the tax line');
  let bare;
  assert.equal(e.wrote(() => { bare = report(e, 'B1', wt, { cards: { [card]: 'done' } }); }), false, 'a refused report records nothing');
  assert.equal(bare.code, 1);
  assert.match(bare.err, new RegExp(`card ${card} brings \\[run\\] 1 of requirement ${req} \\("the tax test passes"\\), and no test is named on it: name the tests that prove it under card ${card}'s "tests": \\{"${req}\\.1": \\["<test>", …\\]\\}; nothing is recorded`));

  write(wt, 'tests/tax.test.mjs', TAX, 'its test');
  const unnamed = report(e, 'B1', wt, { cards: { [card]: 'done' } });
  assert.equal(unnamed.code, 1, 'a test the worker does not name is placed on no criterion by default');
  assert.match(unnamed.err, /and no test is named on it/);
  const r = report(e, 'B1', wt, { cards: { [card]: { state: 'done', tests: { [`${req}.1`]: ['the tax line shows the rate'] } } } });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(namedOf(e, req), [{ criterion: 1, check: 'fast', tests: ['the tax line shows the rate'] }]);
  assert.deepEqual(e.json(['show', 'B1']).landed.served[card].tests, [{ criterion: `${req}.1`, tests: ['the tax line shows the rate'] }]);
}));

test('when a card serves several [run] criteria, a test it adds stands on the criterion the worker names, and one it names on a criterion its cards do not serve is refused', withEnv({}, (e) => {
  const { req: tax } = board(e);
  const cancel = e.leaf('credit notes cancel invoices', '[run] the cancel test passes');
  const line = e.leaf('credit note line', '[run] the cancel test of the line passes');
  const card = bring(e, cancel, line);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  write(wt, 'tests/cancel.test.mjs', "import { test } from 'node:test';\ntest('a credit note cancels', () => {});\ntest('a credit note line cancels', () => {});\n", 'credit notes');
  const wrong = report(e, 'B1', wt, { cards: { [card]: { state: 'done', tests: { [`${tax}.1`]: ['a credit note cancels'] } } } });
  assert.match(wrong.err, new RegExp(`card ${card}: "tests" names ${tax}\\.1, which is no \\[run\\] criterion it serves: it serves ${cancel}\\.1, ${line}\\.1`));
  const ok = report(e, 'B1', wt, { cards: { [card]: { state: 'done', tests: { [`${cancel}.1`]: ['a credit note cancels'], [`${line}.1`]: ['a credit note line cancels'] } } } });
  assert.equal(ok.code, 0, ok.all);
  assert.deepEqual([tax, cancel, line].flatMap((req) => namedOf(e, req).map((t) => t.tests)), [undefined, ['a credit note cancels'], ['a credit note line cancels']]);
}));

test('a test a criterion of the batch\'s cards names by its exact name stands on that criterion, so the worker does not say which when its card serves several, and a test named on none stands on none', withEnv({}, (e) => {
  board(e);
  const credit = e.leaf('credit note line', ['[run] test: a credit note cancels the line', '[run] test: a credit note keeps the tax']);
  const card = Number(e.ok(['add', '--under', `${credit}.1`, '--under', `${credit}.2`, '--words', 'w']).match(/^(\d+) /m)[1]);
  e.card('credit note print', '[see] it prints', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const named = "import { test } from 'node:test';\ntest('a credit note cancels the line', () => {});\ntest('a credit note keeps the tax', () => {});\n";
  write(wt, 'tests/credit.test.mjs', named + "\ntest('a credit note is printed', () => {});\n", 'credit note line and its tests');
  const ok = report(e, 'B1', wt, { cards: { [card]: 'done' } });
  assert.equal(ok.code, 0, ok.all);
  assert.deepEqual(e.json(['show', 'B1']).landed.served[card].tests, [{ criterion: `${credit}.1`, tests: ['a credit note cancels the line'] }, { criterion: `${credit}.2`, tests: ['a credit note keeps the tax'] }]);
  assert.deepEqual(namedOf(e, credit), [{ criterion: 1, check: 'fast', tests: ['a credit note cancels the line'] }, { criterion: 2, check: 'fast', tests: ['a credit note keeps the tax'] }]);
}));

test('a test a criterion names that the branch takes out is accounted for in the report, and a renamed test follows on its criterion in the landing\'s write', withEnv({}, (e) => {
  const { req } = landFirst(e);
  const card = Number(e.ok(['add', '--under', `${req}.1`, '--again', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  fs.writeFileSync(path.join(wt, 'results.txt'), 'the tax line shows its rate passed\n');
  write(wt, 'tests/tax.test.mjs', TAX.replace('shows the rate', 'shows its rate'), 'a clearer name');
  const bare = report(e, 'B2', wt, { cards: { [card]: 'done' } });
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.all, new RegExp(`the test "the tax line shows the rate", which requirement ${req} names on criterion 1, is gone from the branch: say what became of it under "test_accounts": \\{"test": "the tax line shows the rate", "renamed": "<its new name>"\\}, or \\{"test": "the tax line shows the rate", "gone": "<the part that retires or changes criterion ${req}\\.1>"\\}`));
  const gone = report(e, 'B2', wt, { cards: { [card]: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', gone: 'not needed' }] });
  assert.match(gone.err, new RegExp(`"test_accounts" says "the tax line shows the rate" is gone, and no change this batch builds retires or changes criterion ${req}\\.1 that names it: put the test back, or say what it was renamed`));
  const elsewhere = report(e, 'B2', wt, { cards: { [card]: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', renamed: 'no such test' }] });
  assert.match(elsewhere.err, /"test_accounts" says "the tax line shows the rate" is renamed "no such test", and no file of the branch holds that name/);
  const ok = report(e, 'B2', wt, { cards: { [card]: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', renamed: 'the tax line shows its rate' }] });
  assert.equal(ok.code, 0, ok.all);
  const landedAtReport = e.json(['show', 'B2']).state === 'landed';
  if (!landedAtReport) assert.deepEqual(namedOf(e, req)[0].tests, ['the tax line shows the rate'], 'the name follows only when the landing writes');
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B2']).state !== 'landed') e.ok(['land', 'B2']);
  assert.deepEqual(namedOf(e, req)[0].tests, ['the tax line shows its rate']);
  assert.equal(e.json(['show', String(req)]).delivery.tests[0].proven, true, 'the criterion is proven under its new name');
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

test('a new test about nothing the batch\'s cards serve stands on no criterion: the report is not refused, and nothing is recorded or filed for it', withEnv({}, (e) => {
  const { req } = board(e);
  const card = e.card('invoices look tidy', '[see] the layout is tidy', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  write(wt, 'tests/export.test.mjs', "import { test } from 'node:test';\ntest('invoices export to a spreadsheet', () => {});\n", 'tidy layout, and an export test');
  const count = () => e.json(['list', 'cards']).cards.length;
  const cards = count();
  const ok = report(e, 'B1', wt, { cards: { [card]: 'done' } });
  assert.equal(ok.code, 0, ok.all);
  assert.deepEqual(namedOf(e, req).map((t) => t.tests), [undefined], 'the test stands on no criterion');
  assert.equal(count(), cards, 'nothing is filed for it');
}));

test('a batch that edits a test named on a requirement it does not serve is reviewed before it lands', withEnv({}, (e) => {
  const first = landFirst(e);
  assert.ok(first.wt);
  const card = e.card('invoices look tidy', '[see] the layout is tidy', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  write(wt, 'tests/tax.test.mjs', TAX.replace('const rate = 23;', 'const rate = 23.0;'), 'tidy layout');
  const r = report(e, 'B2', wt, { cards: { [card]: 'done' } });
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^B2 reported: waits for a review\. Your part is done\.$/m);
  assert.equal(e.run(['land', 'B2']).code, 1, 'it does not land before its review');
  const brief = e.ok(['brief', e.ok(['review', 'B2']).match(/\bV\d+/)[0]]);
  assert.match(brief, /^Tests named on requirements the batch does not serve, which its branch edits, each to judge \(1\):/m);
  assert.match(brief, new RegExp(`^- "the tax line shows the rate", named on criterion 1 of requirement ${first.req} \\(B2\\)$`, 'm'));
}));

const APOSTROPHE = "import { test } from 'node:test';\n\ntest('the lead\\'s tax line shows the rate', () => {});\n";

test('a named test whose title holds an apostrophe or an escaped letter is seen as gone when the branch takes it out, and can be the new name of a renamed one', withEnv({}, (e) => {
  const { req, card } = board(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  fs.writeFileSync(path.join(wt, 'results.txt'), "the lead's tax line shows the rate passed\n");
  write(wt, 'tests/tax.test.mjs', APOSTROPHE, 'the tax line and its test');
  const first = report(e, 'B1', wt, { cards: { [card]: { state: 'done', proof: 'the line shows', tests: { [`${req}.1`]: ["the lead's tax line shows the rate"] } } } });
  assert.equal(first.code, 0, first.all);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);

  const again = Number(e.ok(['add', '--under', `${req}.1`, '--again', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt2 = wtOf(e.ok(['dispatch', String(again)]));
  fs.writeFileSync(path.join(wt2, 'results.txt'), "the lead's café line shows the rate passed\n");
  write(wt2, 'tests/tax.test.mjs', "import { test } from 'node:test';\n\ntest('the lead\\'s caf\\u00e9 line shows the rate', () => {});\n", 'a clearer name');
  const bare = report(e, 'B2', wt2, { cards: { [again]: 'done' } });
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.all, /the test "the lead's tax line shows the rate", which requirement \d+ names on criterion 1, is gone from the branch/);
  const ok = report(e, 'B2', wt2, { cards: { [again]: 'done' }, test_accounts: [{ test: "the lead's tax line shows the rate", renamed: "the lead's café line shows the rate" }] });
  assert.equal(ok.code, 0, ok.all);
}));
