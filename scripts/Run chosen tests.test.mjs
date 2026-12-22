import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { REPORT, ROOT, declaredTests, filesHolding, patternOf, testArgs, unlisted } from './Run chosen tests.mjs';

const SCRIPT = path.join(ROOT, 'scripts', 'Run chosen tests.mjs');

test('the tests a file declares are read by their names, escapes and line breaks included', () => {
  const text = "test('plain', () => {});\ntest(\n  \"on the next line\",\n  () => {},\n);\nit('it\\'s quoted', () => {});\ntest.skip(`skipped`, () => {});\nconst x = latest('not a test');\n";
  assert.deepEqual(declaredTests(text), { written: ['plain', 'on the next line', "it's quoted", 'skipped'], built: [] });
});

test('a name built from parts is matched whole against a chosen name, and one with no word of its own declares nothing', () => {
  const like = (text, name) => declaredTests(text).built.some((one) => one.test(name));
  const text = 'test(`${side} store (new): keeps ${more ? `all of ${"}`"}` : names.map((n) => { return n; })} lines`, () => {});';
  assert.ok(like(text, 'real store (new): keeps its lines'));
  assert.ok(like(text, 'real store (new): keeps two\nlong lines'));
  for (const other of ['real store (new): keeps its lines and more', 'store (new): keeps its lines', 'real store new: keeps its lines', 'real store (new): keeps its', '${side} store']) assert.ok(!like(text, other), other);
  assert.deepEqual(declaredTests("test(`${name}`, f); test(`${a}: ${b}`, f); test('costs ${5}', f); test(`costs \\${6}`, f);"), { written: ['costs ${5}', 'costs ${6}'], built: [] });
});

test('a chosen name of a contract is found in the file that builds it from its side, and a name written out runs only where it is written', () => {
  const contract = 'skills/minions/scripts/tests/contracts/record/store.test.mjs';
  const name = 'real store: offers the operations of the port and no others';
  assert.deepEqual(filesHolding([name, 'real shop: offers the operations of the port and no others']), { files: [contract], unknown: ['real shop: offers the operations of the port and no others'] });
  const written = 'eight processes that each file ten cards at once on one board leave eighty cards with eighty numbers';
  assert.deepEqual(filesHolding([written]).files, ['skills/minions/scripts/tests/programs/record-acts.test.mjs']);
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
