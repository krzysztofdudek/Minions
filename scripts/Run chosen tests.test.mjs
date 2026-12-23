import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPORT, ROOT, declarations, declaredTests, filesHolding, holdsByVariable, patternOf, scanFile, testArgs, unlisted } from './Run chosen tests.mjs';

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

test('a name a variable brings is declared by the file that holds it as a string, and by no other', () => {
  const table = "const ROWS = [['the gate is ready', f]];\nfor (const [name, make] of ROWS) test(name, make);\n";
  assert.deepEqual(declarations(table).named, new Set(['the gate is ready']));
  assert.ok(holdsByVariable(declarations(table), 'the gate is ready'));
  assert.ok(!holdsByVariable(declarations(table), 'the gate'));
  const comment = "// the gate is ready only in a comment\n/* and here */\nfor (const name of names) test(name, f);\nassert.ok(s === 'the gate is ready in another test');\n";
  assert.equal(holdsByVariable(declarations(comment), 'the gate is ready only in a comment'), false);
  assert.equal(holdsByVariable(declarations(comment), 'and here'), false);
  assert.equal(holdsByVariable(declarations(comment), 'the gate is ready in another test'), true, 'a string the file holds outside a comment');
  const literal = "test('a plain name', f);\nconst other = 'a plain name too';\n";
  assert.equal(declarations(literal).named, null);
  assert.equal(holdsByVariable(declarations(literal), 'a plain name too'), false);
});

test('the strings of a file are read outside comments, quotes unescaped, and a template with a part is no string', () => {
  assert.deepEqual(scanFile("a('it\\'s'); b(`plain`); c(`with ${x}`); // 'not this'\n/* \"nor this\" */ d(\"kept\")").strings, ["it's", 'plain', 'kept']);
});

test('a quote inside a pattern starts no string, and a slash that divides starts no pattern', () => {
  const text = "m(s, /another one's [/'] page \\/ x/m); const half = (a + b) / 2; const c = d[0] / 3;\nconst ROWS = [['kept', 'too']];\nif (x) return /it's/.test(y);\nfor (const [name] of ROWS) test(name, f);\n";
  assert.deepEqual(scanFile(text).strings, ['kept', 'too']);
  assert.ok(holdsByVariable(declarations(text), 'kept'));
});

test('a chosen name that only a variable brings is found in the file of its table and run there', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chosen-table-'));
  try {
    const name = 'the gate is ready with a requirement not delivered on the board, and prints a line for it';
    const table = `const FORMER = [['${name}', () => {}]];\nfor (const [title, make] of FORMER) test(title, make);\n`;
    fs.writeFileSync(path.join(root, 'table.test.mjs'), table);
    fs.writeFileSync(path.join(root, 'other.test.mjs'), "test('an unrelated test', () => {});\n");
    assert.equal(spawnSync('git', ['-C', root, 'init', '-q'], { encoding: 'utf8' }).status, 0);
    assert.equal(spawnSync('git', ['-C', root, 'add', '-A'], { encoding: 'utf8' }).status, 0);
    assert.deepEqual(filesHolding([name], root), { files: ['table.test.mjs'], unknown: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
