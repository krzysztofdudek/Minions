import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf, codeOf } from './helpers.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome; given names, it runs only those it has
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : c.o === 'skipped' ? '<skipped/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
}

function board(e) {
  const cmd = suite(e);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

const results = (e, lines) => commitFile(e.dir, 'results.txt', `${lines.join('\n')}\n`, 'results');

function requirement(e, title, tests) {
  e.ok(['add', title, '--kind', 'requirement', '--c', `[run] ${title}`, '--words', 'agreed']);
  const no = e.events().filter((x) => x.do === 'card.add').at(-1).no;
  e.ok(['probe', String(no), ...tests.flatMap((t) => ['--test', t]), '--criterion', '1']);
  return no;
}

function landCard(e, title) {
  e.ok(['add', title, '--c', '[run] green', '--area', title, '--words', title]);
  const no = e.events().filter((x) => x.do === 'card.add').at(-1).no;
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  commitFile(wt, `${title}.txt`, `${title}\n`, `${title}`);
  return e.run(['report', batch, '--done', 'all'], { cwd: wt }).all;
}

const cards = (e) => e.events().filter((x) => x.do === 'card.add');
const noOf = (e, id) => cards(e).find((x) => x.id === id)?.no;
const cardTitled = (e, re) => cards(e).filter((x) => re.test(x.title));
const testCards = (e, name) => cards(e).filter((x) => (name ? x.red_test?.test === name : !!x.red_test));
const titleOf = (e, card) => e.json(['show', String(card.no)]).title;
const cameFrom = (e, no) => (cards(e).find((x) => x.no === no).from_cards ?? []).map((id) => Number(noOf(e, id))).sort((x, y) => x - y);

test('a check red on the target files one card per failed test a criterion names, standing under every criterion that names it, and lists the tests nobody names on the check\'s card', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'rounding passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  const two = requirement(e, 'invoices round each line', ['tax', 'rounding']);
  results(e, ['tax failed', 'rounding failed', 'other failed']);

  const out = landCard(e, 'menu');
  assert.match(out, /^B1 not charged for fast: it is red on main by itself too \(R\d+\); filed .*; it holds no landing until it is green on main again$/m);
  const [tax] = testCards(e, 's > tax');
  const [rounding] = testCards(e, 's > rounding');
  assert.ok(tax && rounding, 'each named failed test has a card of its own');
  assert.deepEqual(cameFrom(e, tax.no), [one, two], 'the card stands under every requirement whose criterion names the test');
  assert.deepEqual(cameFrom(e, rounding.no), [two]);
  assert.equal(tax.kind, 'defect');
  assert.deepEqual(tax.red_test, { test: 's > tax', check: 'fast' });
  assert.deepEqual([tax.title, tax.why, tax.plain, tax.criteria, tax.doc], [undefined, undefined, undefined, undefined, undefined], 'the defect holds no words');
  assert.deepEqual(tax.brings.map((x) => [Number(noOf(e, x.ref)), x.criteria]), [[one, [1]], [two, [1]]], 'it names the criteria the result proves');
  assert.equal(titleOf(e, tax), 'invoices show the tax (criterion 1); invoices round each line (criterion 1): the test "s > tax" fails');
  assert.equal(e.json(['show', String(tax.no)]).column, 'ready');

  const [check] = cardTitled(e, /^main is red by itself: fast fails on \w+$/);
  assert.ok(check, 'a failed test nobody names keeps the check\'s own card');
  assert.match(check.why, /1 failing test no requirement names: s > other$/);
  assert.deepEqual(cameFrom(e, check.no), [], 'a test no requirement names backs nothing');
  assert.equal(e.events().find((x) => x.do === 'batch.fail' && x.kind === 'known').card, check.id);
  assert.equal(testCards(e).length, 2, 'one card per test, not one per criterion that names it');

  e.ok(['drop', String(check.no), '--why', 'mended by hand', '--words', 'drop it']);
  const again = landCard(e, 'footer');
  assert.match(again, /cards \d+ \d+ hold tests of it already/);
  assert.equal(testCards(e).length, 2, 'a test red again while its card is open files nothing more: not one card per run');
  assert.equal(cardTitled(e, /^main is red by itself/).length, 2);
}));

test('a check whose every failed test a criterion names files no card for itself: the known red is held by a test\'s card', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  results(e, ['tax failed', 'other passed']);
  const out = landCard(e, 'menu');
  assert.match(out, /^B1 not charged for fast: it is red on main by itself too \(R\d+\); filed \d+ ready \(defect under criterion 1 of requirement 1, which the owner agreed\); it holds no landing/m);
  const [tax] = testCards(e, 's > tax');
  assert.deepEqual(cameFrom(e, tax.no), [one]);
  assert.equal(cardTitled(e, /^main is red by itself/).length, 0);
  assert.equal(e.events().find((x) => x.do === 'batch.fail' && x.kind === 'known').card, tax.id);
  assert.deepEqual(e.json(['board']).known.map((k) => [k.check, k.card]), [['fast', tax.no]]);
}));

test('a named test gone from a whole run that lists as many tests as the last one on the target files its own card', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  e.run(['run', 'fast']);
  results(e, ['taxes passed', 'other failed']);
  landCard(e, 'menu');
  const [gone] = testCards(e, 'tax');
  assert.ok(gone, 'the renamed test is gone');
  assert.deepEqual(cameFrom(e, gone.no), [one]);
  assert.equal(titleOf(e, gone), 'invoices show the tax (criterion 1): the test "tax" is gone');
  assert.equal(cardTitled(e, /^main is red by itself/).length, 1, 'the failed test nobody names keeps the check\'s card');
}));

test('a run that lists fewer tests than the last whole run on the target says nothing of a named test it does not list', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  e.run(['run', 'fast']);
  results(e, ['other failed']);
  landCard(e, 'menu');
  assert.equal(testCards(e).length, 0);
  assert.equal(cardTitled(e, /^main is red by itself/).length, 1);
}));

test('a finding that names a criterion of a requirement or of a card stands under it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'totals add up', '--kind', 'requirement', '--c', '[see] the total of an invoice adds up every line', '--words', 'agreed']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] a credit line counts once', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', 'work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  const finding = (more) => ({ plain: 'A customer pays too much.', why: 'twelve lines or more', blocks: false, about: 2, kind: 'defect', done: ['[see] every line is counted'], ...more });
  fs.writeFileSync(path.join(dir, 'V1.json'), JSON.stringify({ findings: [
    finding({ title: 'long invoices drop their last line', breaks: { requirement: 1, quote: 'the total of an invoice adds up every line' } }),
    finding({ title: 'a credit line is counted twice', breaks: { card: 2, criterion: 1, quote: 'a credit line counts once' } }),
  ], covered: 'all' }));
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const [drop] = cardTitled(e, /^long invoices drop/);
  const [twice] = cardTitled(e, /^a credit line is counted twice/);
  assert.deepEqual(cameFrom(e, drop.no), [1]);
  assert.deepEqual(cameFrom(e, twice.no), [2]);
}));

test('an interval check red on the target files the card of each failed test a criterion names, standing under it, and no card for the check when nothing else failed', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', `slow=${suite(e)}`]);
  e.ok(['set', 'checks.slow.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.slow.when', '1', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  results(e, ['tax passed', 'other passed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run:slow] the tax test passes', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'tax', '--criterion', '1']);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'menu', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'results.txt', 'tax failed\nother passed\n', 'menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const out = e.ok(['land', 'B1']);
  assert.match(out, /filed card 3 for its test "s > tax" at the top of Ready; landings go on/);
  const g = e.events().filter((x) => x.do === 'gate' && x.gate === 'slow').at(-1);
  assert.equal(g.state, 'red');
  assert.deepEqual(g.filed.map((f) => noOf(e, f.card)), [3]);
  const [tax] = testCards(e, 's > tax');
  assert.deepEqual(cameFrom(e, tax.no), [1]);
  assert.equal(cardTitled(e, /^Check slow is red/).length, 0);
}));

const red = (e) => cards(e).filter((c) => c.red_test).map((c) => e.json(['show', String(c.no)]));

test('a red result whose only open defect an agent filed, waiting on the list of findings, lets that defect into Ready and files no other', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'menu', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast']);
  e.ok(['add', '--kind', 'defect', '--under', '1.1', '--test', 'tax'], { cwd: wt });
  assert.deepEqual(red(e).map((c) => c.column), ['ideas'], 'SETUP: the finding waits');
  commitFile(wt, 'menu.txt', 'menu\n', 'menu');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.deepEqual(red(e).map((c) => c.column), ['ready']);
}));

test('the batch that mends one of two tests red on the target lands while the other still fails there', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'rounding passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  requirement(e, 'invoices round each line', ['rounding']);
  results(e, ['tax failed', 'rounding failed']);
  landCard(e, 'menu');
  const known = e.events().find((x) => x.do === 'batch.fail' && x.kind === 'known').card;
  const mine = cards(e).find((c) => c.id === known);
  const out = e.ok(['dispatch', String(mine.no)]);
  const wt = wtOf(out);
  const tax = mine.red_test.test.endsWith('tax');
  commitFile(wt, 'results.txt', `tax ${tax ? 'passed' : 'failed'}\nrounding ${tax ? 'failed' : 'passed'}\n`, 'mend one');
  commitFile(e.dir, 'elsewhere.txt', 'x\n', 'main moved on');
  const b2 = out.match(/^(B\d+) open: /m)[1];
  e.run(['report', b2, '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', b2]).state, 'landed');
}));

test('a red result a defect already names by the name its criterion gives the test files no second defect', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast']);
  e.ok(['add', '--kind', 'defect', '--under', '1.1', '--test', 'tax']);
  landCard(e, 'menu');
  assert.equal(red(e).length, 1);
}));
