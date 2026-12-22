import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, wtOf, codeOf } from './helpers.mjs';
import { standing } from '../lib/rebase.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const met = (e, no) => e.ok(['show', String(no)]).match(/^met on the target: .*$/m)[0].replace('met on the target: ', '');
const column = (e, no) => e.json(['show', String(no)]).column;
const results = (e, lines, dir = e.dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');
const report = (e, label, wt, cards) => e.run(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, not_covered: 'nothing', landing_message: 'The total is right' }) });
const ADDS = '[run] every total adds up';
const TAX = '[run] the tax is rounded once';

// a suite that reads results.txt, one test and its outcome on each line; 2 invoices, with two [run] criteria, stands under 1 the shop
function board(e, criteria = [ADDS, TAX]) {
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
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', ...criteria.flatMap((c) => ['--c', c])]);
}

const text = (list) => list.flatMap((c) => ['--replace-c', c]);

function proven(e) {
  results(e, ['totals passed', 'rounding passed', 'cents passed']);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'rounding', '--criterion', '2']);
  assert.equal(column(e, 2), 'delivered');
}

test('a [run] criterion whose agreed text changes reads not met until a result is named on the new text, show and next give the command, and the criterion beside it keeps its results', withEnv({}, (e) => {
  board(e);
  proven(e);
  owner(e, ['edit', '2', ...text(['[run] every total adds up to the cent', TAX])]);
  assert.equal(met(e, 2), '1 of 2 · 1 not met · 2 met');
  assert.equal(column(e, 2), 'agreed');
  e.ok(['run', 'fast']);
  assert.equal(met(e, 2), '1 of 2 · 1 not met · 2 met', 'a later green run of the test named on the earlier text proves nothing');
  const show = e.ok(['show', '2']);
  assert.match(show, /^ {2}1\. pending: \[run\] every total adds up to the cent: its text changed, and "totals", named on the earlier text, no longer proves it: name a result on the text as it reads now: minions probe 2 --test "<test name>" --criterion 1, or the same one with why it still covers it: minions probe 2 --test "totals" --criterion 1 --why "…"$/m);
  assert.match(show, /^requirement: agreed · .*text changed, no result named on it yet: \[run\] 1$/m);
  assert.match(e.ok(['next']), /the text of \[run\] 1 of requirement 2 changed, and "totals", named on its earlier text, proves it no longer: .* → minions probe 2 --test "<test name>" --criterion 1/);
  e.ok(['probe', '2', '--test', 'cents', '--criterion', '1']);
  assert.equal(met(e, 2), '2 of 2 · 1 met · 2 met');
  assert.equal(column(e, 2), 'delivered');
  assert.doesNotMatch(e.ok(['next']), /the text of \[run\]/);
}));

test('the result named on the earlier text of a criterion is named on the new one only with a word why it still covers it', withEnv({}, (e) => {
  board(e);
  proven(e);
  owner(e, ['edit', '2', ...text(['[run] every total adds up to the cent', TAX])]);
  const bare = e.run(['probe', '2', '--test', 'totals', '--criterion', '1']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /"totals" was named on the earlier text of \[run\] 1 of requirement 2, which reads otherwise now: naming the same result again needs why it still covers it; nothing is recorded/);
  assert.match(bare.err, /minions probe 2 --test totals --criterion 1 --why "/);
  assert.equal(met(e, 2), '1 of 2 · 1 not met · 2 met');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1', '--why', 'it compares cents already']);
  assert.equal(column(e, 2), 'delivered');
  assert.match(e.ok(['show', '2']), /^ {2}1\. seen: .* · named again on the changed text: it compares cents already$/m);
}));

test('a test that is a command, set aside when its criterion changed, proves the new text once it is given again with why', withEnv({}, (e) => {
  board(e, ['[run] the tax file is there']);
  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax');
  const cmd = probeScript(e, 'tax.test.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('tax.txt') ? 0 : 1);\n");
  e.ok(['probe', '2', cmd, '--criterion', '1']);
  assert.equal(column(e, 2), 'delivered');
  owner(e, ['edit', '2', ...text(['[run] the tax file is there and is not empty'])]);
  e.run(['gate']);
  assert.equal(met(e, 2), '0 of 1 · 1 not met');
  assert.match(e.run(['probe', '2', cmd, '--criterion', '1']).err, /P1 was named on the earlier text of \[run\] 1/);
  assert.match(e.ok(['probe', '2', cmd, '--criterion', '1', '--why', 'it reads the file']), /^P1 is the test of \[run\] 1 of requirement 2: green on the target now/m);
  assert.match(e.ok(['show', '2']), /^ {2}1\. seen: .* · named again on the changed text: it reads the file$/m);
  assert.equal(column(e, 2), 'delivered');
}));

test('a change of the title, the line for the owner or the document ends no proof, and a criterion keeps its results when it stands under another number', withEnv({}, (e) => {
  board(e);
  proven(e);
  const day = () => e.json(['show', '2']).delivery.delivered;
  const before = day();
  owner(e, ['edit', '2', '--title', 'every invoice adds up']);
  assert.equal(column(e, 2), 'delivered', 'the title');
  owner(e, ['edit', '2', '--plain', 'Each invoice adds up.']);
  assert.equal(column(e, 2), 'delivered', 'the line for the owner');
  assert.deepEqual(day(), before);
  e.ok(['edit', '2', '--doc', '-', ...words], { input: 'Totals are in zloty.\n' });
  assert.equal(column(e, 2), 'delivered', 'the document');
  owner(e, ['edit', '2', ...text(['[run] an invoice has a number', TAX, ADDS])]);
  assert.equal(met(e, 2), '2 of 3 · 1 not met · 2 met · 3 met');
  assert.match(e.ok(['show', '2']), /^ {2}2\. seen: .*"rounding"[^]*^ {2}3\. seen: .*"totals"/m);
}));

test('a criterion whose earlier words come back has the results named on them again', withEnv({}, (e) => {
  board(e);
  proven(e);
  owner(e, ['edit', '2', ...text(['[run] every total adds up to the cent', TAX])]);
  owner(e, ['edit', '2', ...text([ADDS, TAX.replace('[run]', '[run:fast]')])]);
  assert.equal(met(e, 2).split(' · ')[2], '2 met', 'the check named is the one its tests are of');
  assert.doesNotMatch(e.ok(['show', '2']), /its text changed/);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 2), 'delivered');
}));

test('the test a card brings with the change of a criterion wins over the one named on its earlier text, the same one is refused without a word why, and a revert puts the earlier one back', withEnv({}, (e) => {
  board(e);
  proven(e);
  owner(e, ['add', '--under', '2.1']);
  owner(e, ['edit', '2', ...text(['[run] every total adds up to the cent', TAX]), '--with', '3']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  results(e, ['totals passed', 'rounding passed', 'cents passed', 'more passed'], wt);
  const same = report(e, 'B1', wt, { 3: { state: 'done', proof: 'it adds up', tests: { 3.1: ['totals'] } } });
  assert.equal(same.code, 1, same.all);
  assert.match(same.err, /card 3: the test "totals" was named on the earlier text of criterion 3\.1, which reads otherwise now: give it with why it still covers it, "tests": \{"3\.1": \[\{"test": "totals", "why": "…"\}\]\}, or name another/);
  const r = report(e, 'B1', wt, { 3: { state: 'done', proof: 'it adds up', tests: { 3.1: ['cents', { test: 'totals', why: 'it compares cents now' }] } } });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(e.json(['show', '2']).delivery.tests.map((x) => x.named?.tests), [['cents', 'totals'], ['rounding']]);
  e.ok(['run', 'fast']);
  assert.equal(met(e, 2), '2 of 2 · 1 met · 2 met');
  assert.equal(column(e, 2), 'delivered');
  owner(e, ['revert', 'B1', '--why', 'cents are wrong']);
  assert.deepEqual(e.json(['show', '2']).delivery.tests.map((x) => x.named?.tests), [['totals'], ['rounding']]);
}));

// 3 brings a change of the first criterion of 2 and reported the test "cents" on its text; then the text is another one, agreed after it
function reworded(e, again) {
  board(e);
  proven(e);
  owner(e, ['add', '--under', '2.1']);
  owner(e, ['edit', '3', '--class', 'critical']);
  owner(e, ['edit', '2', ...text(['[run] every total adds up to the cent', TAX]), '--with', '3']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  results(e, ['totals passed', 'rounding passed', 'cents passed', 'zloty passed'], wt);
  const hand = (card) => report(e, 'B1', wt, { 3: { state: 'done', proof: 'it adds up', ...card } });
  const first = hand({ tests: { 3.1: ['cents'] } });
  assert.equal(first.code, 0, first.all);
  again();
  assert.match(e.ok(['show', '3']), /^ {2}1\. pending: \[run\] every total is rounded up to a full zloty: its text changed, and .*"cents" stood on the earlier text only: no test stands on it/m);
  commitFile(wt, 'more.txt', 'more\n', 'more work');
  return hand;
}

const LAST = ['[run] every total is rounded up to a full zloty', TAX];

function answersTheNewText(e, hand) {
  const none = hand({ criteria: 'totals are rounded up' });
  assert.equal(none.code, 1, none.all);
  assert.match(none.err, /card 3: the text of criterion 3\.1 \("every total is rounded up to a full zloty"\) changed, and .*"cents", named on the earlier text, no longer proves? it: name a test on the text as it reads now/);
  const bare = hand({ criteria: 'totals are rounded up', tests: { 3.1: ['cents'] } });
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /the test "cents" was named on the earlier text of criterion 3\.1, which reads otherwise now: give it with why/);
}

test('a test a card named on a change that was dropped does not prove the text of the change filed after it: the next report names one, or the same one with why', withEnv({}, (e) => {
  const hand = reworded(e, () => {
    owner(e, ['change', 'drop', 'C1', '--why', 'the words were wrong']);
    owner(e, ['edit', '2', ...text(LAST), '--with', '3']);
  });
  answersTheNewText(e, hand);
  const r = hand({ criteria: 'totals are rounded up', tests: { 3.1: [{ test: 'cents', why: 'it checks the rounding too' }] } });
  assert.equal(r.code, 0, r.all);
  const named = e.events().findLast((x) => x.do === 'criterion.tests');
  assert.deepEqual([named.tests, named.why], [['cents'], 'it checks the rounding too']);
}));

test('a test a card named on a change that is written again does not prove its new text', withEnv({}, (e) => {
  const hand = reworded(e, () => {
    owner(e, ['edit', '2', ...text(['[run] every total adds up twice', TAX])]);
    owner(e, ['edit', '2', ...text(LAST), '--in', 'C1']);
  });
  answersTheNewText(e, hand);
  const r = hand({ criteria: 'totals are rounded up', tests: { 3.1: ['zloty'] } });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(e.events().findLast((x) => x.do === 'criterion.tests').tests, ['zloty']);
}));

test('a test a card named on a change that was dropped does not prove the text the owner puts in force himself', withEnv({}, (e) => {
  const hand = reworded(e, () => {
    owner(e, ['change', 'drop', 'C1', '--why', 'the words were wrong']);
    owner(e, ['edit', '2', ...text(LAST)]);
  });
  const none = hand({ criteria: 'totals are rounded up' });
  assert.match(none.err, /the text of criterion 3\.1 .* changed/);
  assert.match(hand({ criteria: 'totals are rounded up', tests: { 3.1: ['cents'] } }).err, /the test "cents" was named on the earlier text/);
  assert.match(e.run(['probe', '2', '--test', 'cents', '--criterion', '1']).err, /"cents" was named on the earlier text of \[run\] 1 of requirement 2/);
}));

const SEEN = '[see] an invoice shows its total';

test('a look at a card by someone who built no card of the requirement also meets the [see] criterion of the requirement that the card names', withEnv({ git: false }, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices show', '--kind', 'requirement', '--from', '1', '--plain', 'An invoice shows.', '--c', SEEN, '--c', '[see] an invoice shows its date']);
  owner(e, ['add', '--under', '2.1']);
  owner(e, ['add', '--under', '2.2']);
  e.ok(['done', '3', '--note', 'built', '--by', 'w1']);
  e.ok(['done', '4', '--note', 'built', '--by', 'w2']);
  e.ok(['see', '3', '--note', 'the total', '--by', 'w2']);
  assert.equal(column(e, 3), 'done');
  assert.equal(met(e, 2), '0 of 2 · 1 not met · 2 not met', 'w2 built a card of the requirement');
  e.ok(['see', '3', '--note', 'the total', '--by', 'tester']);
  assert.equal(met(e, 2), '1 of 2 · 1 met · 2 not met', 'the look meets the criterion its card names and no other');
  assert.match(e.ok(['show', '2']), /^ {2}1\. said: \[see\] an invoice shows its total: seen by tester on card 3: the total$/m);
  e.ok(['see', '4', '--note', 'the date', '--by', 'tester']);
  assert.equal(column(e, 2), 'delivered');
}));

test('a look given to the earlier text of a [see] criterion does not count once the text is agreed anew, on the requirement or on a card, and one given to a criterion left as it was does', withEnv({ git: false }, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices show', '--kind', 'requirement', '--from', '1', '--plain', 'An invoice shows.', '--c', SEEN, '--c', '[see] an invoice shows its date']);
  owner(e, ['add', '--under', '2.1']);
  e.ok(['done', '3', '--note', 'built', '--by', 'w1']);
  e.ok(['see', '3', '--note', 'the total', '--by', 'tester']);
  e.ok(['see', '2', '--note', 'both', '--by', 'tester']);
  assert.equal(column(e, 2), 'delivered');
  const reads = (c) => owner(e, ['edit', '2', ...text([c, '[see] an invoice shows its date'])]);
  reads('[see] an invoice shows its total in bold');
  assert.equal(met(e, 2), '1 of 2 · 1 not met · 2 met');
  reads(SEEN);
  assert.equal(met(e, 2), '1 of 2 · 1 not met · 2 met', 'the words are back, agreed after both looks');
  e.ok(['see', '3', '--note', 'the total again', '--by', 'tester']);
  assert.equal(column(e, 2), 'delivered');
}));

test('a review that covers a card gives the requirement its look, also when it came before the landing that brought the text into force', withEnv({}, (e) => {
  board(e);
  proven(e);
  owner(e, ['add', '--under', '2']);
  owner(e, ['edit', '3', '--class', 'critical']);
  owner(e, ['edit', '2', '--add-c', SEEN, '--with', '3']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  commitFile(wt, 'total.txt', 'ok\n', 'the total');
  const r = report(e, 'B1', wt, { 3: { state: 'done', proof: 'the total shows' } });
  assert.equal(r.code, 0, r.all);
  const sent = e.ok(['review', 'B1', '--by', 'lead']);
  const v = e.run(['verdict', 'V1', '-', '--code', codeOf(sent)], { input: JSON.stringify({ verdict: 'approve', findings: [], covered: 'all', not_covered: 'nothing' }) });
  assert.equal(v.code, 0, v.all);
  if (column(e, 3) !== 'done') e.ok(['land', 'B1']);
  assert.equal(met(e, 2), '3 of 3 · 1 met · 2 met · 3 met', v.all);
  assert.match(e.ok(['show', '2']), /^ {2}3\. said: \[see\] an invoice shows its total: V1 by \S+ on card 3$/m);
}));

test('criteria are followed by their words when some are added, moved, reworded or taken away', () => {
  const list = (s) => [...s].map((c) => ({ text: c, by: 'run' }));
  const at = (was, now) => {
    const { from, took } = standing(list(was), list(now));
    return [from, took];
  };
  assert.deepEqual(at('ab', 'ab'), [[0, 1], [[], []]]);
  assert.deepEqual(at('ab', 'xaB'), [[null, 0, null], [[], [], [1]]], 'one added before, the second reworded');
  assert.deepEqual(at('ab', 'ba'), [[1, 0], [[], []]], 'the two change places');
  assert.deepEqual(at('ab', 'Ba'), [[null, 0], [[1], []]], 'moved and reworded');
  assert.deepEqual(at('abc', 'Xc'), [[null, 2], [[0, 1], []]], 'two made one');
  assert.deepEqual(at('ab', 'b'), [[1], [[]]]);
  assert.deepEqual(at('aa', 'a'), [[0], [[]]]);
});
