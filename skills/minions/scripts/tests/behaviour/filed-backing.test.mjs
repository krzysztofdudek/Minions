import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome; given names, it runs only those it has
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const flip = ${JSON.stringify(path.join(e.base, 'flip'))};
if (fs.existsSync(flip)) { fs.rmSync(flip); for (const c of all) c.o = c.n === 'tax' ? 'failed' : c.o; }
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : c.o === 'skipped' ? '<skipped/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
}

function board(e) {
  const cmd = suite(e);
  e.board('g', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

const results = (e, lines) => commitFile(e.dir, 'results.txt', `${lines.join('\n')}\n`, 'results');

function requirement(e, title, tests) {
  const no = e.leaf(title, `[run] ${title}`, ['--words', 'agreed']);
  e.ok(['probe', String(no), ...tests.flatMap((t) => ['--test', t]), '--criterion', '1']);
  return no;
}

const whole = (e) => e.ok(['probe', String(e.leaf('the suite stays green', '[run] the suite is green', ['--words', 'agreed'])), '--test', 'fast']);

function landCard(e, title) {
  const no = e.card(title, '[see] green', ['--area', title, '--words', title]);
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  commitFile(wt, `${title}.txt`, `${title}\n`, `${title}`);
  return e.run(['report', batch, '--done', 'all'], { cwd: wt }).all;
}

const cards = (e) => e.json(['list', 'cards']).cards;
const cardTitled = (e, re) => cards(e).filter((x) => re.test(x.title));
// a defect the tool files for a red test reads as the criteria and the test it names
const testCards = (e, name) => cards(e).filter((x) => (name ? x.title.includes(`: the test "${name}" `) : /: the test "/.test(x.title)));
const titleOf = (e, card) => e.json(['show', String(card.no)]).title;
const cameFrom = (e, no) => [...e.thing(no).links.from].sort((x, y) => x - y);

test('a check whose every failed test a criterion names files no card for itself: the known red is held by a test\'s card', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  results(e, ['tax failed', 'other passed']);
  const out = landCard(e, 'menu');
  assert.match(out, /^B1 not charged for fast: it is red on main by itself too \(R\d+\); filed \d+ ready \(defect under criterion 1 of requirement \d+, which the owner agreed\); it holds no landing/m);
  assert.ok(out.includes(`requirement ${one}, which the owner agreed`), out);
  const [tax] = testCards(e, 's > tax');
  assert.deepEqual(cameFrom(e, tax.no), [one]);
  assert.equal(cardTitled(e, /^main is red by itself/).length, 0);
  assert.deepEqual(e.state().known.map((k) => k.card), [tax.no]);
  assert.deepEqual(e.state().known.map((k) => [k.check, k.card]), [['fast', tax.no]]);
}));

test('a named test gone from a whole run that lists as many tests as the last one on the target files its own card', withEnv({}, (e) => {
  board(e);
  whole(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  e.run(['run', 'fast']);
  results(e, ['taxes passed', 'other failed']);
  landCard(e, 'menu');
  const [gone] = testCards(e, 'tax');
  assert.ok(gone, 'the renamed test is gone');
  assert.deepEqual(cameFrom(e, gone.no), [one]);
  assert.equal(titleOf(e, gone), 'invoices show the tax (criterion 1): the test "tax" is gone');
  assert.equal(testCards(e, 's > other').length, 1, 'the failed test nobody names stands under the criterion that names the check');
}));

test('a run that lists fewer tests than the last whole run on the target says nothing of a named test it does not list', withEnv({}, (e) => {
  board(e);
  whole(e);
  results(e, ['tax passed', 'other passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  e.run(['run', 'fast']);
  results(e, ['other failed']);
  landCard(e, 'menu');
  assert.equal(testCards(e, 'tax').length, 0);
  assert.equal(testCards(e, 's > other').length, 1);
}));

const red = (e) => testCards(e).map((c) => e.thing(c.no));

test('a red result leaves an agent\'s waiting finding out of Ready, files its own defect and joins to it a finding that says no more; one that says more stays on the list', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  const two = requirement(e, 'invoices round each line', ['rounding']);
  const menu = e.card('menu', '[see] green', ['--area', 'menu', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(menu)]));
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast', '--test', 'tax']);
  const same = Number(e.ok(['add', '--kind', 'defect', '--under', `${one}.1`, '--test', 'tax'], { cwd: wt }).match(/^(\d+) /m)[1]);
  const more = Number(e.ok(['add', '--kind', 'defect', '--under', `${one}.1`, '--under', `${two}.1`, '--test', 'tax', '--again'], { cwd: wt }).match(/^(\d+) /m)[1]);
  assert.deepEqual([same, more].map((n) => e.thing(n).column), ['ideas', 'ideas'], 'SETUP: the findings wait');
  commitFile(wt, 'menu.txt', 'menu\n', 'menu');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.deepEqual([same, more].map((n) => e.thing(n).column), ['dropped', 'ideas']);
  const [tool, ...others] = testCards(e, 's > tax').filter((c) => c.column === 'ready');
  assert.equal(others.length, 0);
  assert.match(e.ok(['show', String(tool.no)]), new RegExp(`added by a finding of ${same} `));
  assert.match(e.ok(['show', String(same)]), new RegExp(`the same fault as card ${tool.no}`));
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [more]);
}));

test('the batch that mends one of two tests red on the target lands while the other still fails there', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'rounding passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  requirement(e, 'invoices round each line', ['rounding']);
  results(e, ['tax failed', 'rounding failed']);
  landCard(e, 'menu');
  const [known] = e.state().known;
  const mine = cards(e).find((c) => c.no === known.card);
  const out = e.ok(['dispatch', String(mine.no)]);
  const wt = wtOf(out);
  const tax = mine.title.includes('the test "s > tax"');
  commitFile(wt, 'results.txt', `tax ${tax ? 'passed' : 'failed'}\nrounding ${tax ? 'failed' : 'passed'}\n`, 'mend one');
  commitFile(e.dir, 'elsewhere.txt', 'x\n', 'main moved on');
  const b2 = out.match(/^(B\d+) open: /m)[1];
  e.run(['report', b2, '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', b2]).state, 'landed');
}));

test('a red result a defect already names by the name its criterion gives the test files no second defect', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast', '--test', 'tax']);
  e.ok(['add', '--kind', 'defect', '--under', `${one}.1`, '--test', 'tax']);
  landCard(e, 'menu');
  assert.equal(red(e).length, 1);
}));

test('a check that is red and then green lets no waiting defect into Ready: the defect takes the flaky mark and goes on waiting', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  e.ok(['set', 'checks.fast.retries', '1', '--words', 'w']);
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast', '--test', 'tax']);
  e.ok(['add', '--kind', 'defect', '--under', `${one}.1`, '--test', 'tax', '--by', 'agentA']);
  results(e, ['tax passed', 'other passed']);
  const [waiting] = testCards(e, 'tax');
  assert.equal(waiting.column, 'ideas', 'SETUP: the finding waits');
  fs.writeFileSync(path.join(e.base, 'flip'), '');
  e.ok(['run', 'fast']);
  assert.deepEqual(testCards(e, 'tax').map((c) => c.column), ['ideas']);
  assert.ok(e.thing(waiting.no).tags.includes('flaky'));
}));

test('a red result on the target leaves a waiting defect that names no criterion asking for it, and files a defect under the agreed one', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  requirement(e, 'invoices show the tax', ['tax']);
  const open = Number(e.ok(['add', 'refunds work', '--kind', 'requirement', '--from', '1', '--plain', 'Refunds work.', '--c', '[see] ok']).match(/^(\d+) /m)[1]);
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast', '--test', 'tax']);
  const other = Number(e.ok(['add', '--kind', 'defect', '--under', `${open}.1`, '--test', 'tax', '--by', 'agentA']).match(/^(\d+) /m)[1]);
  e.run(['run', 'fast']);
  assert.equal(e.thing(other).column, 'ideas');
  assert.equal(testCards(e, 's > tax').filter((c) => c.column === 'ready').length, 1);
}));

test('a red result leaves in Ideas a waiting defect the door would hold for another requirement it names, and files a defect under the agreed one', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'other passed']);
  const one = requirement(e, 'invoices show the tax', ['tax']);
  const open = Number(e.ok(['add', 'refunds work', '--kind', 'requirement', '--from', '1', '--plain', 'Refunds work.', '--c', '[see] ok']).match(/^(\d+) /m)[1]);
  results(e, ['tax failed', 'other passed']);
  e.run(['run', 'fast', '--test', 'tax']);
  const both = Number(e.ok(['add', '--kind', 'defect', '--under', `${one}.1`, '--under', `${open}.1`, '--test', 'tax', '--by', 'agentA']).match(/^(\d+) /m)[1]);
  e.run(['run', 'fast']);
  assert.equal(e.thing(both).column, 'ideas');
  assert.equal(testCards(e, 's > tax').filter((c) => c.column === 'ready').length, 1);
}));
