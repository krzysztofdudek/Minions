import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const PLAIN = 'A customer gets a receipt by mail and need not keep the paper one.';
const read = (e) => fold(e.events().sort((x, y) => x.n - y.n));
const card = (e, no) => read(e).find('card', no);

// 1 the shop holds 2 invoices, with two criteria, and 3 receipts, with one; 4 is proposed and not agreed; card 5 brings the code to the receipts and is in work in B1, in the area till
function shop(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + all.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
`);
  e.ok(['init', 'a shop that sells', ...words, '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', 'totals failed\nrounding passed\n', 'results');
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[run] every total adds up', '--c', '[run] the tax is rounded once', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints', ...words]);
  e.ok(['add', 'refunds work', '--kind', 'requirement', '--from', '1', '--plain', 'A refund reaches the customer.', '--c', '[see] a refund arrives']);
  e.ok(['run', 'fast']);
  e.ok(['add', '--under', '3.1', '--area', 'till', ...words]);
  const wt = wtOf(e.ok(['dispatch', '5']));
  commitFile(wt, 'receipt.txt', 'x\n', '5: a receipt');
  return wt;
}

const report = (e, wt, found) => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 5: { state: 'done', proof: 'receipt.txt' } }, found }) });
const BROKEN = { under: '2.1', test: 'totals' };
const PROPOSED = { title: 'a receipt goes out by mail', plain: PLAIN, criteria: ['[see] a receipt arrives by mail'] };

test('on a board with a requirement tree each found entry is filed from its batch as a defect that names the criterion it breaks with its failing test, or as a proposed requirement under the one it concerns, in the area it names or none', withEnv({}, (e) => {
  const wt = shop(e);
  const r = report(e, wt, [
    { ...BROKEN, difficulty: 'hard' },
    { ...BROKEN, under: ['2.1'], area: 'books' },
    { ...PROPOSED, requirement: 2, why: 'customers ask for it', area: 'mail' },
    { ...PROPOSED, title: 'a receipt shows the shop' },
    { ...PROPOSED, title: 'a total leaves out the tax', argues: { requirement: 2, quote: 'every total adds up' } },
  ]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^filed 6 ideas .* · 7 ideas .* · 8 ideas .* · 9 ideas .* · 10 ideas /m);
  assert.match(r.out, /^8 proposed as a requirement under requirement 2 \(2 proposals there\): no work and no question by itself$/m);

  const b = read(e);
  const batch = b.find('batch', 1);
  for (const no of [6, 7, 8, 9, 10]) {
    const c = b.find('card', no);
    assert.equal(c.from, batch.id, `${no} comes from the batch`);
    assert.equal(c.finding, true);
    assert.equal(b.column(c), 'ideas', `${no} is no work`);
  }
  const ev = e.events().find((x) => x.do === 'card.add' && x.no === 6);
  for (const k of ['title', 'why', 'plain', 'criteria', 'doc']) assert.equal(ev[k], undefined, `the record of the defect holds no ${k}`);
  const six = b.find('card', 6);
  assert.deepEqual([six.kind, six.title, six.difficulty, six.area], ['defect', 'invoices add up (criterion 1): the test "totals" fails', 'hard', null]);
  assert.deepEqual(six.redTest, { test: 'totals', check: 'fast' });
  assert.deepEqual(e.json(['show', '6']).breaks, { card: 2, criterion: 1, quote: 'every total adds up' });
  assert.deepEqual(e.json(['show', '6']).links.from, [2]);
  assert.equal(b.find('card', 7).area, 'books');

  const eight = b.find('card', 8);
  assert.deepEqual([eight.kind, eight.title, eight.plain, eight.area, eight.beyond, !!eight.accepted], ['requirement', PROPOSED.title, PLAIN, 'mail', true, false]);
  assert.deepEqual(eight.criteria.map((c) => c.text), ['a receipt arrives by mail']);
  assert.deepEqual(e.json(['show', '8']).links.from, [2], 'it hangs under the requirement it concerns');
  assert.deepEqual([e.json(['show', '9']).links.from, card(e, 9).area], [[3], null], 'with none named, under the one the batch worked on, and never in its area');
  assert.deepEqual([e.json(['show', '10']).links.from, e.json(['show', '10']).argues], [[2], { requirement: 2, quote: 'every total adds up' }]);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [6, 7, 8, 9, 10], 'all wait on the one list the owner reads');

  e.ok(['accept', '6', '8', ...words]);
  assert.equal(e.json(['show', '6']).column, 'ready', 'his yes takes the defect into work');
  assert.equal(e.json(['show', '8']).stage, 'agreed', 'and the proposed requirement into the tree');
}));

test('a report whose found entry neither names an agreed criterion with a failing test nor proposes a requirement with a title, a plain line and a criterion, or holds a value a requirement refuses, is refused with nothing recorded', withEnv({}, (e) => {
  const wt = shop(e);
  const none = (more, drop = []) => Object.fromEntries(Object.entries({ ...PROPOSED, ...more }).filter(([k]) => !drop.includes(k)));
  const bad = [
    [{}, /names neither a criterion with its failing test nor a proposed requirement: an entry either names what the code breaks/],
    [{ under: '2.1' }, /names no failing test/],
    [{ under: '2.1', test: ['totals'] }, /names no failing test/],
    [{ test: 'totals' }, /names a failing test and no criterion/],
    [{ under: '2', test: 'totals' }, /names requirement 2 and none of its criteria/],
    [{ under: 2.1, test: 'totals' }, /"under" is one string/],
    [{ under: '2.3', test: 'totals' }, /requirement 2 has criteria 1 to 2, got 3/],
    [{ under: '9.1', test: 'totals' }, /there is no requirement 9/],
    [{ under: '4.1', test: 'totals' }, /requirement 4 is proposed, not agreed, so the code breaks nothing agreed there/],
    [{ under: '2.2', test: 'rounding' }, /the test "rounding" passes on main \(R1\): it shows nothing broken/],
    [{ ...BROKEN, title: 'totals are off', plain: PLAIN }, /gives "title", "plain" beside the criterion it breaks: a defect holds no text of its own/],
    [{ ...BROKEN, beyond: true }, /gives "beyond": a defect names what it breaks in "under" alone/],
    [{ ...BROKEN, kind: 'task' }, /its kind is defect, got "task"/],
    [none({}, ['title']), /names neither a criterion/],
    [none({}, ['plain']), /needs a plain line for the owner, and it is missing/],
    [none({ plain: 'See B12.' }), /a label such as B12/],
    [none({}, ['criteria']), /has no \[run\] or \[see\] criterion/],
    [none({ criteria: ['[owner] he likes it'] }), /has no \[run\] or \[see\] criterion/],
    [none({ kind: 'defect' }), /is of kind "defect" and names no criterion with its failing test/],
    [none({ breaks: { requirement: 2, quote: 'every total adds up' } }), /says what it breaks in "breaks": name the criterion and the test that shows it/],
    [none({ probe: 'node -e "process.exit(1)"' }), /gives "probe": a proposed requirement is no work/],
    [none({ priority: 1, window: 'night' }), /gives "priority", "window": a proposed requirement is no work/],
    [none({ for: 'owner' }), /gives "for": work that does not change the product is no found entry/],
    [none({ result: 'record' }), /gives "result": work that does not change the product is no found entry/],
    [none({ argues: { card: 5, quote: 'a receipt prints' } }), /argues with a requirement or with the owner's words, not with a card/],
    [none({ requirement: 5 }), /card 5 is no requirement/],
    [none({ class: 'urgent' }), /class is routine, standard or critical/],
  ];
  const before = e.events().length;
  for (const [entry, said] of bad) {
    const r = report(e, wt, [BROKEN, entry]);
    assert.notEqual(r.code, 0, JSON.stringify(entry));
    assert.match(r.err, said);
    assert.match(r.err, /found entry 2/, 'the refusal names the entry');
    assert.match(r.err, /nothing is recorded/);
    assert.equal(e.events().length, before, `${JSON.stringify(entry)} records nothing`);
  }
  assert.equal(report(e, wt, [BROKEN]).code, 0);
}));

test('the worker brief asks for one of the two forms of a found entry on a board with a requirement tree', withEnv({}, (e) => {
  const wt = shop(e);
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^\d+\. Something outside your cards goes into `found`\. .* Each entry takes one of two forms:$/m);
  assert.match(brief, /^ {3}- the code breaks an agreed requirement: "under" names it and its criterion, "test" the failing test that shows it, by its exact name\. It takes no text of its own\. Give it a difficulty, /m);
  assert.match(brief, /^ {3}- no requirement says it: propose one, with a "title" .*, a plain line and at least one \[run\] or \[see\] criterion; "requirement" names the one it concerns\. It carries "plain": 1 to 3 sentences for the owner/m);
  assert.match(brief, /^ "found": \[\{"under": "<requirement>\.<n>", "test": "…", "difficulty": "…"\}, \{"requirement": <n>, "title": "…", "plain": "…", "criteria": \["\[run\] …"\]\}\],$/m);
  assert.doesNotMatch(brief, /"kind": "defect"/);
}));

test('a board with no requirement tree has no requirement to name, so a found entry there keeps its own words', withEnv({}, (e) => {
  e.ok(['init', 'a shop', ...words]);
  e.ok(['add', 'a till', '--c', '[see] it opens', ...words]);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /Each needs a \[run\] or \[see\] criterion\.$/m);
  commitFile(wt, 'till.txt', 'x\n', '1: till');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ title: 'the till jams', plain: PLAIN, kind: 'defect', criteria: ['[see] it opens each time'], breaks: { card: 1, quote: 'it opens' } }] }) });
  assert.deepEqual([card(e, 2).kind, card(e, 2).title], ['defect', 'the till jams']);
}));
