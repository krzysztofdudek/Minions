import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, git } from './helpers.mjs';

function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s"><testcase classname="s" name="the tax line shows the rate"></testcase></testsuite>');
`);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.older(['add', 'build the tax line', '--from', '2', '--c', '[see] the tax line shows', '--words', 'w']);
  e.ok(['cut', '2', '--finished', '--note', 'all of it']);
}

const TAX = `import { test } from 'node:test';

${'test'}('the tax line shows the rate', () => {});
`;

function landTax(e) {
  const wt = wtOf(e.ok(['dispatch', '3']));
  fs.mkdirSync(path.join(wt, 'src'), { recursive: true });
  fs.mkdirSync(path.join(wt, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'src', 'tax.mjs'), 'export const rate = 23;\n');
  fs.writeFileSync(path.join(wt, 'tests', 'tax.test.mjs'), TAX);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', 'a line with no number in its subject');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'it shows', tests: { '2.1': ['the tax line shows the rate'] } } } }) });
  assert.equal(r.code, 0, r.all);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  return e.events().find((x) => x.do === 'batch.land').served[e.events().find((x) => x.do === 'card.add' && x.title === 'build the tax line').id].commits[0];
}

test('impact answers for a requirement, a card, a commit, a change and a file, in two halves: as it is, and on its way', withEnv({}, (e) => {
  board(e);
  const sha = landTax(e);
  e.older(['add', 'the tax line rounds', '--from', '2', '--c', '[see] it rounds', '--words', 'w']);
  e.ok(['edit', '2', '--add-c', '[see] a half cent rounds up', '--with', '4', '--words', 'rounding too']);
  const ch = e.events().filter((x) => x.do === 'change').at(-1);

  const req = e.json(['impact', '2']);
  assert.deepEqual(req.what, { kind: 'requirement', no: 2, title: 'invoices show the tax' });
  assert.deepEqual(req.asItIs.done, [3]);
  assert.deepEqual(req.asItIs.landings.map((l) => [l.batch, l.cards]), [['B1', [3]]]);
  assert.deepEqual(req.asItIs.commits, [sha]);
  assert.deepEqual(req.asItIs.tests, [{ criterion: 1, tests: ['the tax line shows the rate'], check: 'fast' }]);
  assert.deepEqual(req.asItIs.places, ['src/tax.mjs', 'tests/tax.test.mjs']);
  assert.equal(req.onItsWay.length, 1);
  assert.equal(req.onItsWay[0].change, `C${ch.no}`);
  assert.deepEqual(req.onItsWay[0].cards, [{ card: 4, column: 'ready', landed: false }]);

  const shown = e.ok(['impact', '2']);
  assert.match(shown, /^requirement 2 · invoices show the tax$/m);
  assert.match(shown, /^as it is:$/m);
  assert.match(shown, /^ {2}landings: B1 at [0-9a-f]{7} \(cards 3\)$/m);
  assert.match(shown, /^ {2}named tests: \[run\] 1: "the tax line shows the rate"$/m);
  assert.match(shown, /^ {2}places: src\/tax\.mjs tests\/tax\.test\.mjs$/m);
  assert.match(shown, /^on its way: 1 change$/m);
  assert.match(shown, new RegExp(`^ {4}cards: 4 \\(ready\\)$`, 'm'));

  const card = e.json(['impact', '3']);
  assert.deepEqual(card.what, { kind: 'card', no: 3, title: 'build the tax line' });
  assert.deepEqual(card.served.map((x) => [x.requirement, x.tense]), [[2, 'builds']]);
  assert.deepEqual(card.asItIs.places, ['src/tax.mjs', 'tests/tax.test.mjs']);
  assert.deepEqual(card.onItsWay, []);
  assert.deepEqual(e.json(['impact', '4']).onItsWay.map((x) => x.change), [`C${ch.no}`], 'a card on its way names the change it builds');

  const commit = e.json(['impact', sha.slice(0, 9)]);
  assert.equal(commit.what.kind, 'commit');
  assert.deepEqual(commit.cards.map((c) => [c.card, c.batch]), [[3, 'B1']]);
  assert.deepEqual(commit.served.map((x) => x.requirement), [2]);

  const file = e.json(['impact', 'src/tax.mjs']);
  assert.deepEqual(file.what, { kind: 'file', file: 'src/tax.mjs', exists: true });
  assert.deepEqual(file.served.map((x) => x.requirement), [1, 2], 'the requirement its card served, and the one above it');
  assert.deepEqual(file.asItIs.done, [3]);
  assert.deepEqual(file.onItsWay.map((x) => x.change), [`C${ch.no}`]);

  const change = e.json(['impact', `C${ch.no}`]);
  assert.equal(change.what.kind, 'change');
  assert.deepEqual(change.served.map((x) => x.requirement), [2]);
  assert.deepEqual(change.asItIs.places, ['src/tax.mjs', 'tests/tax.test.mjs']);
  assert.deepEqual(change.onItsWay.map((x) => x.cards.map((c) => c.card)), [[4]]);
}));

test('a commit gives its card and requirement from the record, never from its subject; a file the requirements that have it among their places; a proposed change all of it before it holds', withEnv({}, (e) => {
  board(e);
  const sha = landTax(e);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', sha), 'a line with no number in its subject');
  assert.deepEqual(e.json(['impact', `commit:${sha}`]).cards.map((c) => c.card), [3]);
  commitFile(e.dir, 'src/other.mjs', 'export const x = 1;\n', '3: a subject that names card 3, made by no landing');
  const other = git(e.dir, 'rev-parse', 'HEAD');
  const refused = e.run(['impact', `commit:${other}`]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /no landing in the record says it brought the commit [0-9a-f]+: a commit is traced by what a batch's report and its landing recorded, never by its subject/);
  assert.deepEqual(e.json(['impact', 'file:src/other.mjs']).served, [], 'a file no requirement has among its places');
  assert.match(e.ok(['impact', 'src/other.mjs']), /^requirements that have it among their places: none$/m);

  e.older(['add', 'the credit note tax line', '--from', '2', '--c', '[see] it shows', '--words', 'w']);
  e.ok(['edit', '2', '--add-c', '[see] a credit note shows the tax it takes back', '--with', '4']);
  const ch = e.events().filter((x) => x.do === 'change').at(-1);
  const x = e.json(['impact', `C${ch.no}`]);
  assert.equal(x.what.state, 'proposed', 'not agreed yet');
  assert.deepEqual(x.served.map((s) => s.requirement), [2]);
  assert.deepEqual(x.asItIs.done, [3], 'what stands today where it reaches');
  assert.deepEqual(x.asItIs.places, ['src/tax.mjs', 'tests/tax.test.mjs']);
  assert.match(x.onItsWay[0].parts.join(' '), /requirement 2/);
  assert.deepEqual(x.onItsWay[0].cards.map((c) => c.card), [4]);
}));

test('a commit whose short name is only digits is read as a commit, not as a card number', withEnv({}, (e) => {
  board(e);
  landTax(e);
  let sha = '';
  for (let i = 0; i < 400 && !/^[0-9]{7}/.test(sha); i++) sha = commitFile(e.dir, 'src/grind.mjs', `export const n = ${i};\n`, `grind ${i}`);
  assert.match(sha, /^[0-9]{7}/, 'a commit whose first seven characters are digits');
  const r = e.run(['impact', sha.slice(0, 7)]);
  assert.equal(r.code, 1);
  assert.match(r.err, /no landing in the record says it brought the commit [0-9a-f]+/);
  assert.doesNotMatch(r.err, /there is no card/);
}));
