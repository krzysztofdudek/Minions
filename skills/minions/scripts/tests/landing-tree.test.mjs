import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, git } from './helpers.mjs';

const PLAIN = 'The owner would lose track of what the work proves.';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
`);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['add', 'build the tax line', '--from', '1', '--c', '[see] the tax line shows', '--words', 'w']);
  e.ok(['cut', '1', '--finished', '--note', 'all of it']);
}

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
  board(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  write(wt, 'tests/tax.test.mjs', TAX, 'the tax line and its test');
  const r = report(e, 'B1', wt, { cards: { 2: { state: 'done', proof: 'the tax line shows' } } });
  assert.equal(r.code, 0, r.all);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  return wt;
}

test('a landing records, per card, the requirement it served with the version of its text, its commits and the tests named for the criterion it brought, read from the record and not from commit subjects', withEnv({}, (e) => {
  landFirst(e);
  const land = e.events().find((x) => x.do === 'batch.land');
  const req = e.events().find((x) => x.do === 'card.add' && x.kind === 'requirement');
  const card = e.events().find((x) => x.do === 'card.add' && x.title === 'build the tax line');
  const mine = land.served[card.id];
  assert.deepEqual(mine.requirements.map((x) => ({ requirement: x.requirement, tense: x.tense })), [{ requirement: req.id, tense: 'builds' }]);
  assert.ok(Number.isInteger(mine.requirements[0].text), 'the version of the requirement text it served');
  assert.equal(mine.commits.length, 1);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', mine.commits[0]), 'the tax line and its test', 'a subject that names no card still serves it');
  assert.deepEqual(mine.tests, [{ card: req.id, criterion: 0, tests: ['the tax line shows the rate'] }]);
  const show = e.json(['show', 'B1']).landed.served;
  assert.deepEqual(show['2'].tests, [{ criterion: '1.1', tests: ['the tax line shows the rate'] }]);
  assert.match(e.ok(['show', 'B1']), /^served by card 2: requirement 1 \(text v\d+, builds a change on its way\) · 1 commit [0-9a-f]{7} · tests 1\.1 "the tax line shows the rate"$/m);
}));

test('a report is refused while a [run] criterion its card brings has no test named; the test a batch adds is named on the one criterion its card serves by default', withEnv({}, (e) => {
  board(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  assert.match(e.ok(['brief', 'B1']), /^ {3}Tests: one you add stands on the one \[run\] criterion your card serves; with several, say which on the card: "tests": \{"<card>\.<n>": \["<test>"\]\}\. A \[run\] criterion of a requirement your card brings into force needs its tests named so\./m);
  write(wt, 'tax.mjs', 'export const rate = 23;\n', 'the tax line');
  const before = e.events().length;
  const bare = report(e, 'B1', wt, { cards: { 2: 'done' } });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /card 2 brings \[run\] 1 of requirement 1 \("the tax test passes"\), and no test is named on it: name the tests that prove it under card 2's "tests": \{"1\.1": \["<test>", …\]\}; nothing is recorded/);
  assert.equal(e.events().length, before, 'a refused report records nothing');

  write(wt, 'tests/tax.test.mjs', TAX, 'its test');
  const r = report(e, 'B1', wt, { cards: { 2: 'done' } });
  assert.equal(r.code, 0, r.all);
  const named = e.events().filter((x) => x.do === 'criterion.tests');
  assert.deepEqual(named.map((x) => ({ criterion: x.criterion, check: x.check, tests: x.tests })), [{ criterion: 0, check: 'fast', tests: ['the tax line shows the rate'] }], 'named on the criterion by default');
  assert.deepEqual(e.events().find((x) => x.do === 'batch.report').placed.map((p) => ({ criterion: p.criterion, tests: p.tests, default: p.default })), [{ criterion: 0, tests: ['the tax line shows the rate'], default: true }]);
}));

test('when a card serves several [run] criteria, the worker says which a test it adds stands on', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--c', '[run] the cancel test passes', '--words', 'agreed']);
  e.ok(['add', 'credit note line', '--from', '3', '--c', '[run] the cancel test of the line passes', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  write(wt, 'tests/cancel.test.mjs', "import { test } from 'node:test';\ntest('a credit note cancels', () => {});\n", 'credit notes');
  const r = report(e, 'B1', wt, { cards: { 4: 'done' } });
  assert.equal(r.code, 1);
  assert.match(r.err, /the branch adds the test "a credit note cancels", and the batch's cards serve 2 \[run\] criteria \(3\.1, 4\.1\): say which each stands on, under the card's "tests": \{"<criterion>": \["<test>", …\]\}/);
  const wrong = report(e, 'B1', wt, { cards: { 4: { state: 'done', tests: { '1.1': ['a credit note cancels'] } } } });
  assert.match(wrong.err, /card 4: "tests" names 1\.1, which is no \[run\] criterion it serves: it serves 3\.1, 4\.1/);
  const ok = report(e, 'B1', wt, { cards: { 4: { state: 'done', tests: { '3.1': ['a credit note cancels'] } } } });
  assert.equal(ok.code, 0, ok.all);
  assert.deepEqual(e.events().filter((x) => x.do === 'criterion.tests').map((x) => x.tests), [['a credit note cancels']]);
}));

test('a test a criterion of the batch\'s cards names by its exact name stands on that criterion, so the worker does not say which when its card serves several', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--c', '[run] a credit note cancels', '--words', 'agreed']);
  e.ok(['add', 'credit note line', '--from', '3', '--c', '[run] test: a credit note cancels the line', '--c', '[run] test: a credit note keeps the tax', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  const named = "import { test } from 'node:test';\ntest('a credit note cancels the line', () => {});\ntest('a credit note keeps the tax', () => {});\n";
  write(wt, 'tests/credit.test.mjs', named + "\ntest('a credit note is printed', () => {});\n", 'credit note line and its tests');
  const before = e.events().length;
  const extra = report(e, 'B1', wt, { cards: { 4: 'done' } });
  assert.equal(extra.code, 1, extra.all);
  assert.match(extra.err, /the branch adds the test "a credit note is printed", and the batch's cards serve 3 \[run\] criteria \(3\.1, 4\.1, 4\.2\): say which each stands on/);
  assert.equal(e.events().length, before, 'a refused report records nothing');

  write(wt, 'tests/credit.test.mjs', named, 'the printed test goes');
  const ok = report(e, 'B1', wt, { cards: { 4: 'done' } });
  assert.equal(ok.code, 0, ok.all);
  assert.deepEqual(e.events().find((x) => x.do === 'batch.report').placed.map((p) => ({ criterion: p.criterion, tests: p.tests })), [{ criterion: 0, tests: ['a credit note cancels the line'] }, { criterion: 1, tests: ['a credit note keeps the tax'] }]);
  assert.deepEqual(e.events().filter((x) => x.do === 'criterion.tests').map((x) => ({ criterion: x.criterion, check: x.check, tests: x.tests })), [{ criterion: 0, check: 'fast', tests: ['a credit note cancels the line'] }, { criterion: 1, check: 'fast', tests: ['a credit note keeps the tax'] }]);
}));

test('a test a criterion names that the branch takes out is accounted for in the report, and a renamed test follows on its criterion in the landing\'s write', withEnv({}, (e) => {
  landFirst(e);
  e.ok(['add', 'the tax line rounds', '--from', '1', '--c', '[see] it rounds', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  write(wt, 'tests/tax.test.mjs', TAX.replace('shows the rate', 'shows its rate'), 'a clearer name');
  const bare = report(e, 'B2', wt, { cards: { 3: 'done' } });
  assert.equal(bare.code, 1, bare.all + JSON.stringify(e.events().filter((x) => x.do === 'criterion.tests')));
  assert.match(bare.all, /the test "the tax line shows the rate", which requirement 1 names on criterion 1, is gone from the branch: say what became of it under "test_accounts": \{"test": "the tax line shows the rate", "renamed": "<its new name>"\}, or \{"test": "the tax line shows the rate", "gone": "<the part that retires or changes criterion 1\.1>"\}/);
  const gone = report(e, 'B2', wt, { cards: { 3: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', gone: 'not needed' }] });
  assert.match(gone.err, /"test_accounts" says "the tax line shows the rate" is gone, and no change this batch builds retires or changes criterion 1\.1 that names it: put the test back, or say what it was renamed/);
  const elsewhere = report(e, 'B2', wt, { cards: { 3: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', renamed: 'no such test' }] });
  assert.match(elsewhere.err, /"test_accounts" says "the tax line shows the rate" is renamed "no such test", and no file of the branch holds that name/);
  const ok = report(e, 'B2', wt, { cards: { 3: 'done' }, test_accounts: [{ test: 'the tax line shows the rate', renamed: 'the tax line shows its rate' }] });
  assert.equal(ok.code, 0, ok.all);
  const landedAtReport = e.json(['show', 'B2']).state === 'landed';
  if (!landedAtReport) assert.deepEqual(e.json(['show', '1']).delivery.tests[0].named.tests, ['the tax line shows the rate'], 'the name follows only when the landing writes');
  assert.ok(!e.events().some((x) => x.do === 'criterion.tests' && x.tests.includes('the tax line shows its rate')), 'no naming of its own: the landing\'s write carries the new name');
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B2']).state !== 'landed') e.ok(['land', 'B2']);
  assert.deepEqual(e.json(['show', '1']).delivery.tests[0].named.tests, ['the tax line shows its rate']);
  assert.deepEqual(e.events().filter((x) => x.do === 'batch.land').at(-1).renames.map((x) => [x.from, x.to]), [['the tax line shows the rate', 'the tax line shows its rate']]);
}));

test('a new test about nothing the batch\'s cards serve is a finding before the landing: the worker takes it out and it is filed as an idea', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices look tidy', '--kind', 'requirement', '--c', '[see] the layout is tidy', '--words', 'agreed']);
  e.ok(['add', 'tidy layout', '--from', '3', '--c', '[see] tidy', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  write(wt, 'tests/export.test.mjs', "import { test } from 'node:test';\ntest('invoices export to a spreadsheet', () => {});\n", 'tidy layout, and an export test');
  const extra = report(e, 'B1', wt, { cards: { 4: 'done' } });
  assert.equal(extra.code, 1);
  assert.match(extra.err, /the branch adds the test "invoices export to a spreadsheet", about nothing the batch's cards serve: none of them has a \[run\] criterion to stand on; take it out of the branch and file each as an idea under "found" \("kind": "idea"\), or name it on a criterion a card serves/);
  git(wt, 'rm', '-q', 'tests/export.test.mjs');
  git(wt, 'commit', '-q', '-m', 'the export test goes');
  const ok = report(e, 'B1', wt, { cards: { 4: 'done' }, found: [{ criteria: ['[see] it is settled'], title: 'invoices export to a spreadsheet', plain: PLAIN, test: 'invoices export to a spreadsheet' }] });
  assert.equal(ok.code, 0, ok.all);
  const filed = e.events().filter((x) => x.do === 'card.add').at(-1);
  assert.equal(filed.title, 'invoices export to a spreadsheet');
  assert.equal(filed.kind, 'idea', 'a test taken out is filed as an idea by default');
}));

test('a batch that edits a test named on a requirement it does not serve is reviewed before it lands', withEnv({}, (e) => {
  const first = landFirst(e);
  assert.ok(first);
  e.ok(['add', 'invoices look tidy', '--kind', 'requirement', '--c', '[see] the layout is tidy', '--words', 'agreed']);
  e.ok(['add', 'tidy layout', '--from', '3', '--c', '[see] tidy', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  write(wt, 'tests/tax.test.mjs', TAX.replace('const rate = 23;', 'const rate = 23.0;'), 'tidy layout');
  const r = report(e, 'B2', wt, { cards: { 4: 'done' } });
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^B2 reported: waits for a review\. Your part is done\.$/m);
  const rep = e.events().filter((x) => x.do === 'batch.report').at(-1);
  assert.deepEqual(rep.edits_named.map((x) => [x.test, x.criterion]), [['the tax line shows the rate', 0]]);
  assert.equal(e.run(['land', 'B2']).code, 1, 'it does not land before its review');
}));
