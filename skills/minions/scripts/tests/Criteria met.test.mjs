import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';
import { tenseOf } from '../lib/tree.mjs';
import { partlyLanded, textInForce } from '../lib/shipping.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const read = (e) => fold(e.events().sort((x, y) => x.n - y.n));
const line = (e, no) => e.ok(['show', String(no)]).match(/^requirement: .*$/m)[0];
const met = (e, no) => e.ok(['show', String(no)]).match(/^met on the target: .*$/m)[0];
const column = (e, no) => e.json(['show', String(no)]).column;
const results = (e, lines, dir = e.dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');
const report = (e, label, wt, cards) => e.run(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, not_covered: 'nothing', landing_message: 'The total is right' }) });

// a suite that reads results.txt, one test and its outcome on each line; 2 invoices with two [run] criteria stands under 1 the shop
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
  e.ok(['init', 'a shop that sells', ...words, '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', ...words]);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[run] every total adds up', '--c', '[run] the tax is rounded once']);
}

test('a requirement shows each of its criteria met or not from its tests on the target, and what a later run there breaks reads not met', withEnv({}, (e) => {
  board(e);
  results(e, ['totals passed', 'rounding failed']);
  assert.equal(met(e, 2), 'met on the target: 0 of 2 · 1 not met · 2 not met');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.run(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  assert.equal(met(e, 2), 'met on the target: 1 of 2 · 1 met · 2 not met');
  assert.match(line(e, 2), /its own criteria not proven on the target: 1 of 2 met \(not met: 2\)/);
  assert.deepEqual(e.json(['show', '2']).evidence.map((x) => x.met), [true, false]);
  results(e, ['totals failed', 'rounding passed']);
  e.run(['run', 'fast']);
  assert.equal(met(e, 2), 'met on the target: 1 of 2 · 1 not met · 2 met');
}));

test('a card is done only when every criterion it names is met: one no test stands on keeps it in Checking, and its test passing on the target closes it', withEnv({}, (e) => {
  board(e);
  results(e, ['totals passed', 'rounding passed']);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  owner(e, ['add', '--under', '2.1', '--under', '2.2']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 3), 'checking', 'a green run of the whole check proves no criterion that names no test');
  assert.match(e.ok(['show', '3']), /^ {2}1\. seen: .*\n {2}2\. pending: \[run\] the tax is rounded once: no test stands on it: minions probe 2 --test "<test name>" --criterion 2$/m);
  e.ok(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  assert.equal(column(e, 3), 'done');
}));

test('a card that names a criterion whose test is a command is done once that command passes on the target', withEnv({}, (e) => {
  board(e);
  results(e, ['totals passed']);
  e.ok(['probe', '2', probeScript(e, 'tax.test.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('tax.txt') ? 0 : 1);\n"), '--criterion', '2']);
  owner(e, ['add', '--under', '2.2']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 3), 'checking');
  assert.match(e.ok(['show', '3']), /^ {2}1\. pending: \[run\] the tax is rounded once: its test P1 green on the target$/m);
  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax line');
  e.run(['gate']);
  assert.equal(column(e, 3), 'done', 'the test runs where a waiting probe of a card does');
  assert.equal(met(e, 2), 'met on the target: 1 of 2 · 1 not met · 2 met');
}));

test('a requirement is delivered once its criteria are proven after the last card naming it landed, with no mark that cutting is finished, and until then its line says which proof it lacks', withEnv({}, (e) => {
  board(e);
  results(e, ['totals passed', 'rounding failed']);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.run(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  owner(e, ['add', '--under', '2.2']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  results(e, ['totals passed', 'rounding passed'], wt);
  const r = report(e, 'B1', wt, { 3: { state: 'done', proof: 'the rounding test passes' } });
  assert.equal(r.code, 0, r.all);
  assert.equal(column(e, 3), 'done', r.all);
  if (column(e, 2) !== 'delivered') {
    assert.match(line(e, 2), /to be proven after its last card landed: 1, 2\)/);
    e.ok(['run', 'fast']);
  }
  assert.equal(column(e, 2), 'delivered');
  assert.doesNotMatch(e.ok(['show', '2']), /cutting/);
  assert.equal(e.json(['board']).requirements.find((x) => x.no === 2).delivered_by, 'proof');
}));

test('a requirement delivered with no cut mark holds no release, and a card put under it later restores its text, which stays in force', withEnv({}, (e) => {
  board(e);
  results(e, ['totals passed', 'rounding passed']);
  owner(e, ['add', '--under', '2.1', '--under', '2.2']);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 2), 'delivered');
  let b = read(e);
  b.doorStart ??= { n: 0 };
  assert.deepEqual(partlyLanded(b).map((x) => x.label), []);
  owner(e, ['add', '--under', '2.1']);
  assert.equal(column(e, 2), 'agreed', 'a card naming it is open');
  b = read(e);
  assert.equal(tenseOf(b, b.find('card', 4), b.find('card', 2)), 'restores');
  assert.equal(tenseOf(b, b.find('card', 3), b.find('card', 2)), 'builds');
  assert.equal(textInForce(b, b.find('card', 2)), true);
}));

test('a new requirement on its way is not delivered by its tests while its change is not in force', withEnv({}, (e) => {
  board(e);
  results(e, ['receipts passed']);
  e.ok(['add', '--under', '1']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[run] a receipt prints', '--with', '3']);
  owner(e, ['accept', '3']);
  e.ok(['cut', 'C1', '--open', '--why', 'one more card may come']);
  e.ok(['probe', '4', '--test', 'receipts', '--criterion', '1']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 4), 'agreed');
  e.ok(['cut', 'C1', '--finished', '--note', 'all of it']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 4), 'delivered');
}));

test('a proposed requirement with no test of its own shows its criterion not met however green the whole suite is, and agreeing it changes nothing in that', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'refunds are paid', '--kind', 'requirement', '--from', '1', '--plain', 'A refund is paid back.', '--c', '[run] a refund is paid back']);
  results(e, ['totals passed']);
  e.ok(['run', 'fast']);
  for (const stage of ['ideas', 'agreed']) {
    if (stage === 'agreed') owner(e, ['accept', '3']);
    assert.equal(column(e, 3), stage);
    assert.equal(met(e, 3), 'met on the target: 0 of 1 · 1 not met', stage);
    assert.equal(e.json(['show', '3']).evidence[0].met, false, stage);
    assert.match(e.ok(['show', '3']), /^ {2}1\. pending: \[run\] a refund is paid back: no test of its own: /m, stage);
  }
}));

test('a card that names a criterion of a proposed requirement is not proven by a green run of the whole suite', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'refunds are paid', '--kind', 'requirement', '--from', '1', '--plain', 'A refund is paid back.', '--c', '[run] a refund is paid back']);
  e.ok(['add', '--under', '3.1']);
  results(e, ['totals passed']);
  e.ok(['run', 'fast']);
  const b = read(e);
  assert.deepEqual(b.cardStatus(b.find('card', 4)).items.map((x) => [x.ok, !!x.detail?.untested]), [[false, true]]);
}));
