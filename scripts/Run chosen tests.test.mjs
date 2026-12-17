import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { REPORT, ROOT, declaredTests, filesHolding, patternOf, testArgs, unlisted } from './Run chosen tests.mjs';

const SCRIPT = path.join(ROOT, 'scripts', 'Run chosen tests.mjs');

test('the tests a file declares are read by their names, escapes and line breaks included', () => {
  const text = "test('plain', () => {});\ntest(\n  \"on the next line\",\n  () => {},\n);\nit('it\\'s quoted', () => {});\ntest.skip(`skipped`, () => {});\nconst x = latest('not a test');\n";
  assert.deepEqual(declaredTests(text), ['plain', 'on the next line', "it's quoted", 'skipped']);
});

test('only the test files that declare a chosen name run, and a name no file declares is told apart', () => {
  const name = 'the slowest files start first, and each goes to the shard with the least time so far';
  assert.deepEqual(filesHolding([name, 'no test is named like this']), { files: ['scripts/Shard tests.test.mjs'], unknown: ['no test is named like this'] });
});

test('a chosen name matches only the test of that whole name, whatever characters it holds', () => {
  const name = 'a (b) [c] *d* e.f? $g^ {h} i|j k\\l m/n';
  const re = new RegExp(patternOf(name));
  assert.ok(re.test(name));
  assert.ok(!re.test(`${name} and more`));
  assert.ok(!re.test(`more ${name}`));
  const args = testArgs([name], ['a.test.mjs']);
  assert.ok(args.includes(`--test-reporter-destination=${REPORT}`));
  assert.deepEqual(args.slice(-2), [`--test-name-pattern=${patternOf(name)}`, 'a.test.mjs']);
});

test('a chosen name the run report does not list is told, under its suite or alone', () => {
  const report = '<testsuites><testcase name="ran" classname="test"/><testsuite name="s"><testcase name="nested" classname="s"/></testsuite></testsuites>';
  assert.deepEqual(unlisted(['ran', 'nested', 'never ran'], report), ['never ran']);
});

test('a name that matches no test of the suite fails the run before any test starts, and a call without a name is refused', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'no test of the suite is named like this'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /no test of the suite is named "no test of the suite is named like this": nothing runs/);
  assert.equal(spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8' }).status, 2);
});
