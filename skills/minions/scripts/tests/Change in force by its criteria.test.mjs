import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, git } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const ADDS = '[run] every total adds up';
const TAX = '[run] the tax is rounded once';
const CENTS = '[run] a total shows cents';
const DATE = '[run] an invoice shows its date';
const text = (list) => list.flatMap((c) => ['--replace-c', c]);
const criteria = (e) => fold(e.events().sort((x, y) => x.n - y.n)).find('card', 2).criteria.map((c) => `[run] ${c.text}`);
const state = (e, label = 'C1') => e.json(['show', label]).state;
const way = (e, label = 'C1') => e.ok(['show', label]).match(/^on its way: .*$/m)?.[0] ?? null;

// 2 invoices, with two [run] criteria proven by their tests, stands under 1 the shop
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => l.split(' '));
const cases = named.length ? all.filter(([n]) => named.includes(n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map(([n, o]) => '<testcase classname="s" name="' + n + '">' + (o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some(([, o]) => o === 'failed') ? 1 : 0;
`);
  e.ok(['init', 'a shop that sells', ...words, '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', ...words]);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', 'totals passed\nrounding passed\ncents passed\ndate failed\n', 'results');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', ADDS, '--c', TAX]);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
}

// cards 3 and on, each filed under a criterion of requirement 2
function cards(e, n) {
  for (let i = 0; i < n; i++) owner(e, ['add', '--under', '2.1', '--again']);
}

const done = (e, no) => e.ok(['done', String(no), '--note', 'built']);
const last = (e) => e.events().reduce((x, y) => (y.n > x.n ? y : x));

test('a change stays on its way while the earlier text is in force, and comes into force in the write that lands the last card that names a criterion it adds or rewords', withEnv({}, (e) => {
  board(e);
  cards(e, 2);
  assert.match(owner(e, ['edit', '2', ...text([ADDS, TAX, CENTS, DATE]), '--with', '3', '--with', '4']), /^C1 filed: .* It comes into force by itself, in the write that lands the last card that names a criterion it adds or rewords, once each of them is named by a landed card or met on the target already; the earlier text holds meanwhile/m);
  e.ok(['edit', '3', '--under', '2.3']);
  e.ok(['edit', '4', '--under', '2.4']);
  done(e, 3);
  assert.equal(way(e), 'on its way: 1 of 2 cards landed (waits for 4)');
  assert.deepEqual(criteria(e), [ADDS, TAX]);
  assert.equal(e.json(['show', '2']).column, 'delivered', 'the earlier text keeps its proof');
  done(e, 4);
  assert.equal(last(e).do, 'card.done', 'the landing of the last card is the write that turns the text');
  assert.equal(state(e), 'in force');
  assert.deepEqual(criteria(e), [ADDS, TAX, CENTS, DATE]);
  assert.match(e.ok(['show', '2']), /its own criteria not proven on the target: 2 of 4 met \(not met: 3, 4\)/);
}));

test('a card of a change that names none of the criteria it adds or rewords does not hold it back', withEnv({}, (e) => {
  board(e);
  cards(e, 2);
  owner(e, ['edit', '2', ...text([ADDS, TAX, CENTS]), '--with', '3', '--with', '4']);
  e.ok(['edit', '3', '--under', '2.3']);
  e.ok(['edit', '4', '--under', '2.1']);
  done(e, 3);
  assert.equal(state(e), 'in force');
}));

test('a criterion no card names keeps the change on its way until a test named on it passes on the target, or a card that names it lands', withEnv({}, (e) => {
  board(e);
  cards(e, 2);
  assert.match(owner(e, ['edit', '2', ...text([ADDS, TAX, CENTS, DATE]), '--with', '3']), /^no card names criterion 3 of requirement 2 as it will read: /m, 'the answer to the filing says it at once');
  e.ok(['edit', '3', '--under', '2.4']);
  done(e, 3);
  assert.equal(way(e), 'on its way: 1 of 1 card landed, no card names the criterion "a total shows cents" of requirement 2, and nothing proves it on the target yet');
  assert.deepEqual(e.json(['show', 'C1']).travels.lacks, [{ requirement: 2, criterion: CENTS }]);
  assert.match(e.ok(['show', 'C1']), /no card names criterion 3 of requirement 2 as it will read: name it on a card of C1: minions edit <card> --under 2\.3 \(another card joins first: minions edit 2 --with <card>\), or name the tests that prove it already: minions probe 2 --test "<test name>" --criterion 3 --in C1/);
  assert.match(e.ok(['show', '2']), /being changed, 1 of 1 cards of C1 landed, no card names the criterion/);
  const old = e.run(['probe', '2', '--test', 'cents', '--criterion', '1', '--in', 'C1']);
  assert.equal(old.code, 1, old.all);
  assert.match(old.err, /--criterion names a \[run\] criterion C1 adds or rewords, by its number in the text it leaves: 3\. a total shows cents; 4\. an invoice shows its date; nothing is recorded/);
  assert.match(e.ok(['probe', '2', '--test', 'date', '--criterion', '3', '--in', 'C1']), /^C1 on its way: /m, 'a red test proves nothing');
  assert.match(e.ok(['probe', '2', '--test', 'cents', '--criterion', '3', '--in', 'C1']), /^C1 in force now: requirement 2 reads its text$/m);
  assert.deepEqual(e.json(['show', '2']).delivery.tests.map((x) => x.named?.tests ?? null), [['totals'], ['rounding'], ['cents'], null], 'the test goes with the text');
}));

test('a criterion the target meets already, by a test named on it before, does not hold the last landing back', withEnv({}, (e) => {
  board(e);
  cards(e, 1);
  owner(e, ['edit', '2', ...text([ADDS, TAX, CENTS, DATE]), '--with', '3']);
  e.ok(['edit', '3', '--under', '2.4']);
  assert.match(e.ok(['probe', '2', '--test', 'cents', '--criterion', '3', '--in', 'C1']), /^C1 on its way: 0 of 1 card landed \(waits for 3\)$/m);
  done(e, 3);
  assert.equal(state(e), 'in force');
}));

test('a new requirement whose criterion no card names comes into force once its own test passes on the target, or a card that names it lands', withEnv({}, (e) => {
  board(e);
  cards(e, 1);
  owner(e, ['add', 'invoices print', '--kind', 'requirement', '--from', '1', '--plain', 'An invoice prints.', '--c', CENTS, '--c', DATE, '--with', '3']);
  e.ok(['edit', '3', '--under', '4.2']);
  done(e, 3);
  assert.match(e.ok(['show', '4']), /on its way with C1: no text in force until it comes in, 1 of 1 cards landed, no card names the criterion "a total shows cents"/);
  owner(e, ['add', '--under', '4.1']);
  assert.match(way(e), /waits for 5/);
  e.ok(['probe', '4', '--test', 'cents', '--criterion', '1']);
  assert.equal(state(e), 'on its way', 'a card that names it is still to land');
  owner(e, ['drop', '5', '--why', 'the product does it']);
  assert.equal(state(e), 'in force');
}));

test("a change that only takes a criterion away, or changes a title or a plain line, comes into force with the owner's yes", withEnv({}, (e) => {
  board(e);
  cards(e, 3);
  const filed = e.ok(['edit', '2', ...text([ADDS]), '--with', '3']);
  assert.match(filed, /^C1 filed: .* It adds and rewords no criterion, so it comes into force with the owner's yes; the earlier text holds meanwhile/m);
  assert.deepEqual(criteria(e), [ADDS, TAX]);
  assert.match(owner(e, ['change', 'agree', 'C1']), /^C1 agreed: in force now: requirement 2 reads its text$/m);
  assert.deepEqual(criteria(e), [ADDS]);
  assert.equal(e.json(['show', '3']).column, 'ready');
  assert.equal(e.json(['show', '2']).column, 'delivered', 'what is left of it is proven');
  assert.match(owner(e, ['edit', '2', '--title', 'an invoice adds up', '--with', '4']), /^C2 is in force: requirement 2 reads its text$/m);
  owner(e, ['edit', '2', '--plain', 'Each invoice adds up.', '--with', '5']);
  const now = e.json(['show', '2']);
  assert.deepEqual([now.title, now.plain, state(e, 'C3')], ['an invoice adds up', 'Each invoice adds up.', 'in force']);
}));

test("a revert of a card's landing leaves in force a change that added and reworded no criterion", withEnv({}, (e) => {
  board(e);
  cards(e, 1);
  owner(e, ['edit', '2', '--title', 'an invoice adds up', '--with', '3']);
  commitFile(e.dir, 'results.txt', 'totals passed\nrounding passed\n', 'green');
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'sum.txt', 'sum\n', 'the sum');
  e.ok(['land', '--here', '3', '--since', start]);
  e.ok(['revert', 'B1', '--why', 'not this way']);
  assert.equal(state(e), 'in force');
  assert.deepEqual(e.json(['show', 'C1']).travels.outs, []);
  assert.equal(e.json(['show', '2']).title, 'an invoice adds up');
}));

test('a card dropped on the way leaves the criterion only it named to another card, and the change comes in with that one', withEnv({}, (e) => {
  board(e);
  cards(e, 3);
  owner(e, ['edit', '2', ...text([ADDS, TAX, CENTS, DATE]), '--with', '3', '--with', '4']);
  e.ok(['edit', '3', '--under', '2.3']);
  e.ok(['edit', '4', '--under', '2.4']);
  owner(e, ['drop', '4', '--why', 'another way']);
  done(e, 3);
  assert.match(way(e), /no card names the criterion "an invoice shows its date" of requirement 2/);
  assert.match(e.ok(['edit', '2', '--with', '5']), /^card 5 joins C1, travelling with cards 3 5; on its way: 1 of 2 cards landed/m);
  e.ok(['edit', '5', '--under', '2.4']);
  assert.equal(way(e), 'on its way: 1 of 2 cards landed (waits for 5)');
  done(e, 5);
  assert.equal(state(e), 'in force');
}));

test('no command marks that cutting is finished', withEnv({}, (e) => {
  board(e);
  for (const at of ['2', 'C1']) assert.notEqual(e.run(['cut', at, '--finished', '--note', 'all of it']).code, 0);
}));
