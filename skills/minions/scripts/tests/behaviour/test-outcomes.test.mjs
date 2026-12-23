import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';
import { parseJunit, parseTap, parseLines, quoteFor, namedOutcomes } from '../../lib/outcomes.mjs';

const JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<!-- <testcase name="in a comment"/> -->
<testsuites>
  <testsuite name="board" tests="6">
    <testcase classname="board" name="pin &amp; back" time="0.1"/>
    <testcase classname="board" name="drag"><failure message="no"><![CDATA[<testcase name="in the text"/>]]></failure></testcase>
    <testcase classname="board" name="crash"><error type="TypeError"/></testcase>
    <testcase classname="board" name="later"><skipped message="not now"/></testcase>
    <testcase classname="board" name="rerun"><flakyFailure message="once"/></testcase>
    <testcase name='alone' status="notrun"></testcase>
  </testsuite>
</testsuites>`;

test('the JUnit reader takes each test case of the report, in the dialects test tools write', () => {
  assert.deepEqual(parseJunit(JUNIT), [
    { name: 'board > pin & back', outcome: 'passed' },
    { name: 'board > drag', outcome: 'failed' },
    { name: 'board > crash', outcome: 'failed' },
    { name: 'board > later', outcome: 'skipped' },
    { name: 'board > rerun', outcome: 'passed' },
    { name: 'alone', outcome: 'skipped' },
  ]);
  assert.deepEqual(parseJunit('<testsuite><testcase classname="same" name="same"/></testsuite>'), [{ name: 'same', outcome: 'passed' }]);
  assert.deepEqual(parseJunit('not xml at all'), []);
});

test('the JUnit reader reads a test whose name holds a > sign whole, and every test after it, names with quotes included', () => {
  const xml = `<testsuites>
  <testsuite name="s">
    <testcase classname="s" name="deliver.&lt;name> and push"/>
    <testcase classname="s" name="next one"/>
    <testcase classname="s" name='said "stop" > go'><failure/></testcase>
    <testcase classname="s" name="x > y" time="0.1"/>
    <testcase classname="s" name="it&apos;s &quot;quoted&quot;"/>
    <testcase classname="s" name="last one" status="notrun"/>
  </testsuite>
</testsuites>`;
  assert.deepEqual(parseJunit(xml), [
    { name: 's > deliver.<name> and push', outcome: 'passed' },
    { name: 's > next one', outcome: 'passed' },
    { name: 's > said "stop" > go', outcome: 'failed' },
    { name: 's > x > y', outcome: 'passed' },
    { name: `s > it's "quoted"`, outcome: 'passed' },
    { name: 's > last one', outcome: 'skipped' },
  ]);
});

test('the JUnit reader reads a quotation mark that a report writes twice as the plain mark, so a criterion that names the test meets it', () => {
  const run = { tests: parseJunit('<testsuites><testcase name="say &amp;quot;hi&amp;quot; twice" time="0.000418" classname="test"/></testsuites>') };
  assert.deepEqual(run.tests, [{ name: 'test > say "hi" twice', outcome: 'passed' }]);
  assert.deepEqual(namedOutcomes(run, ['say "hi" twice']), [{ name: 'say "hi" twice', outcome: 'passed' }]);
});

test('the TAP reader takes the tests, names a subtest under its parent and counts the parent as no test of its own', () => {
  const tap = [
    'TAP version 13',
    '# Subtest: board',
    '    # Subtest: pin',
    '    ok 1 - pin',
    '      ---',
    '      duration_ms: 1',
    "      error: 'not ok 9 - in a block'",
    '      ...',
    '    not ok 2 - drag # TODO later',
    '    ok 3 - wide # SKIP no screen',
    '    1..3',
    'ok 1 - board',
    'not ok 2 - top level',
    'ok 3 a hash \\# in its name',
    '1..3',
  ].join('\n');
  assert.deepEqual(parseTap(tap), [
    { name: 'board > pin', outcome: 'passed' },
    { name: 'board > drag', outcome: 'skipped' },
    { name: 'board > wide', outcome: 'skipped' },
    { name: 'top level', outcome: 'failed' },
    { name: 'a hash # in its name', outcome: 'passed' },
  ]);
});

test("a project's own reader prints a line per test, its outcome first; any other line is not read", () => {
  assert.deepEqual(parseLines('passed a test\nnoise\nFAILED  another one \nskipped x\nok y\n'), [
    { name: 'a test', outcome: 'passed' },
    { name: 'another one', outcome: 'failed' },
    { name: 'x', outcome: 'skipped' },
  ]);
});

test('the names of chosen tests are quoted for the shell the check runs in', () => {
  assert.equal(quoteFor(null, 'linux')("it's"), `'it'\\''s'`);
  assert.equal(quoteFor(null, 'win32')('a "b"'), '"a \\"b\\""');
  assert.equal(quoteFor('C:\\Program Files\\PowerShell\\pwsh.exe', 'win32')("it's"), "'it''s'");
  assert.equal(quoteFor('/bin/bash', 'win32')('x y'), "'x y'");
});

// a suite that writes a JUnit report into the folder it runs in: the whole suite with one failure, or only the tests named to it, all passing
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const cases = named.length ? named.map((n) => ({ n })) : [{ n: 'pin' }, { n: 'drag', bad: true }, { n: 'wide', skip: true }];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + esc(c.n) + '">' + (c.bad ? '<failure/>' : c.skip ? '<skipped/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.bad) ? 1 : 0;
`);
}

test('a run of a check records each test with its outcome, read the way the check names; show, log and --json give them', withEnv({}, (e) => {
  const cmd = suite(e);
  e.board('the goal', ['--check', `fast=${cmd}`]);
  const plain = e.run(['run', 'fast']);
  assert.equal(plain.code, 1);
  assert.doesNotMatch(plain.out, /^tests:/m, 'a check that names no reader prints no outcomes when it runs');
  assert.match(e.ok(['show', 'R1']), /^no test outcomes: check fast names no way to read them \(checks\.fast\.outcomes\)$/m);
  assert.equal(e.thing('R1').tests, undefined, 'no outcomes are recorded without a reader');

  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  const red = e.run(['run', 'fast']);
  assert.equal(red.code, 1, 'the exit code counts as before');
  assert.match(red.out, /^R2 fast RED \(exit 1\)/m);
  assert.match(red.out, /^tests: 1 passed · 1 failed · 1 skipped\n {2}failed: s > drag$/m);
  const ev = e.thing('R2');
  assert.deepEqual(ev.tests, [{ name: 's > pin', outcome: 'passed' }, { name: 's > drag', outcome: 'failed' }, { name: 's > wide', outcome: 'skipped' }]);
  assert.match(e.ok(['show', 'R2']), /^tests: 1 passed · 1 failed · 1 skipped\n {2}failed: s > drag$/m);
  assert.match(e.ok(['log', 'R2']), /^minions: tests: 1 passed · 1 failed · 1 skipped\nminions: failed: s > drag$/m);
  const shown = e.json(['show', 'R2']);
  assert.deepEqual(shown.counts, { passed: 1, failed: 1, skipped: 1 });
  assert.equal(shown.tests.length, 3);
  assert.equal(e.json(['log', 'R2']).tests.length, 3);
}));

test('log of a run opens all of a long output, more than the end show keeps', withEnv({}, (e) => {
  const cmd = script(e, 'long.mjs', "for (let i = 1; i <= 500; i++) console.log(`line ${i} of the long output`);\n");
  e.board('the goal', ['--check', `fast=${cmd}`]);
  e.ok(['run', 'fast']);
  const first = /^line 1 of the long output$/m;
  assert.doesNotMatch(e.thing('R1').tail, first);
  const log = e.ok(['log', 'R1']);
  assert.deepEqual(log.match(/^line \d+ of the long output$/gm), Array.from({ length: 500 }, (_, i) => `line ${i + 1} of the long output`));
}));

test('a check may run only chosen tests through its second command; the run is recorded with the tests asked for, read the same way', withEnv({}, (e) => {
  const cmd = suite(e);
  e.board('the goal', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  const refused = e.run(['run', 'fast', '--test', 'pin']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /check fast names no command that runs chosen tests/);
  assert.match(e.run(['set', 'checks.fast.only', `${cmd} tests`, '--words', 'w']).all, /with \{tests\} where their names go/);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  const out = e.ok(['run', 'fast', '--test', "it's & more", '--test', 'pin']);
  assert.match(out, /^R1 fast green/m);
  assert.match(out, /^asked for: it's & more; pin$/m);
  assert.match(out, /^tests: 2 passed · 0 failed · 0 skipped$/m);
  const ev = e.thing('R1');
  assert.deepEqual(ev.asked, ["it's & more", 'pin']);
  assert.deepEqual(ev.tests.map((t) => t.name), ["s > it's & more", 's > pin']);
  assert.equal(ev.cmd, `${cmd} {tests}`);
  assert.deepEqual(e.json(['show', 'R1']).asked, ["it's & more", 'pin']);
  assert.notEqual(e.run(['run', 'adhoc', '--cmd', 'node -e 0', '--test', 'x']).code, 0, 'only a configured check runs chosen tests');
}));

test('a run of chosen tests is not a run of the whole check: it meets no criterion that asks for the check', withEnv({}, (e) => {
  e.board('the goal', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'checks.fast.only', 'node -e 0 {tests}', '--words', 'w']);
  const card = e.matter('work', ['--c', '[run:fast] green', '--area', 'a', '--words', 'w']);
  e.ok(['done', String(card), '--note', 'made by hand']);
  e.ok(['run', 'fast', '--test', 'pin']);
  assert.match(e.ok(['show', String(card)]), /^ {2}1\. pending: \[run:fast\] green$/m);
  e.ok(['run', 'fast']);
  assert.doesNotMatch(e.ok(['show', String(card)]), /pending: \[run:fast\]/);
}));

test('a reader that fails or gives nothing readable records no outcomes and one line that says so', withEnv({}, (e) => {
  const earlier = script(e, 'earlier.mjs', "import fs from 'node:fs';\nfs.writeFileSync('old.tap', 'ok 1 - from an earlier run\\n');\nconst past = new Date(Date.now() - 3600 * 1000);\nfs.utimesSync('old.tap', past, past);\n");
  e.board('the goal', ['--check', `fast=${earlier}`]);
  const cases = [
    ['junit missing.xml', 'no test outcomes: the JUnit report missing.xml is not there after the run'],
    ['tap old.tap', 'no test outcomes: the TAP report old.tap was not written by this run'],
    [`command ${script(e, 'fails.mjs', "process.stderr.write('cannot read\\n'); process.exit(3);")}`, 'no test outcomes: the command that reads them exited 3: cannot read'],
    [`command ${script(e, 'noise.mjs', "console.log('nothing here');")}`, 'no test outcomes: the command that reads them printed no line of a test (passed, failed or skipped, then its name)'],
  ];
  cases.forEach(([how, line], i) => {
    e.ok(['set', 'checks.fast.outcomes', how, '--words', 'w']);
    const out = e.ok(['run', 'fast']);
    assert.match(out, new RegExp(`^R${i + 1} fast green`, 'm'), 'the exit code counts as before');
    assert.ok(out.split('\n').includes(line), `${how}: ${out}`);
    const ev = e.thing(`R${i + 1}`);
    assert.equal(ev.tests, undefined);
    assert.equal(ev.tests_note, line);
  });
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'reads.mjs', "console.log('passed one\\nfailed two');")}`, '--words', 'w']);
  assert.match(e.ok(['run', 'fast']), /^tests: 1 passed · 1 failed · 0 skipped\n {2}failed: two$/m);
  assert.match(e.run(['set', 'checks.fast.outcomes', 'xml out.xml', '--words', 'w']).all, /checks\.fast\.outcomes is junit <report file>, tap <report file>, or command/);
}));

test("a batch's check reads its report in the folder it ran in, before that folder is removed", withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${suite(e)}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  const card = e.card('work', '[run:fast] green', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'a.txt', 'a\n', `${card}: a`);
  const out = e.run(['run', 'fast'], { cwd: wt }).out;
  assert.match(out, /^tests: 1 passed · 1 failed · 1 skipped$/m);
  assert.equal(fs.existsSync(path.join(wt, 'out')), false, "the check wrote its report in its own folder, not in the worker's checkout");
}));

test("a check's report is removed from the folder it ran in once its outcomes are read", withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${suite(e)}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  assert.match(e.run(['run', 'fast']).out, /^tests: 1 passed · 1 failed · 1 skipped$/m);
  assert.equal(fs.existsSync(path.join(e.dir, 'out', 'junit.xml')), false, 'the report is gone once its outcomes are read');
  assert.equal(e.json(['show', 'R1']).counts.failed, 1, 'the outcomes stay in the record');
}));
