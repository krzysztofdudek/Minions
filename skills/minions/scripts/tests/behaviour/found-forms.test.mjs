import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];
const PLAIN = 'A customer gets a receipt by mail and need not keep the paper one.';

// 1 the shop holds 2 invoices, with two criteria, and 3 receipts, with one; 4 is proposed and not agreed; card 5 brings the code to the receipts and is in work in B1, in the area till
function shop(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + all.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
`);
  e.board('a shop that sells', [...words, '--check', `fast=${cmd}`]);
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

test('a report whose found entry neither names an agreed criterion with a failing test nor proposes a requirement with a title, a plain line and a criterion, or holds a value a requirement refuses, is refused with nothing recorded', withEnv({}, (e) => {
  const wt = shop(e);
  const none = (more, drop = []) => Object.fromEntries(Object.entries({ ...PROPOSED, ...more }).filter(([k]) => !drop.includes(k)));
  const bad = [
    [{}, /names neither a criterion with what shows it broken nor a proposed requirement: an entry either names what the code breaks/],
    [{ under: '2.1' }, /names nothing that shows it broken/],
    [{ under: '2.1', test: ['totals'] }, /gives "test", which is not one string/],
    [{ test: 'totals' }, /names what shows it broken and no criterion/],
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
    [none({ kind: 'defect' }), /is of kind "defect" and names no criterion and what shows it broken/],
    [none({ breaks: { requirement: 2, quote: 'every total adds up' } }), /says what it breaks in "breaks": name the criterion in "under" instead/],
    [none({ probe: 'node -e "process.exit(1)"' }), /gives "probe": a proposed requirement is no work/],
    [none({ priority: 1, window: 'night' }), /gives "priority", "window": a proposed requirement is no work/],
    [none({ for: 'owner' }), /gives "for": work that does not change the product is no found entry/],
    [none({ result: 'record' }), /gives "result": work that does not change the product is no found entry/],
    [none({ argues: { card: 5, quote: 'a receipt prints' } }), /argues with a requirement or with the owner's words, not with a card/],
    [none({ requirement: 5 }), /card 5 is no requirement/],
    [none({ class: 'urgent' }), /class is routine, standard or critical/],
  ];
  for (const [entry, said] of bad) {
    let r;
    assert.equal(e.wrote(() => { r = report(e, wt, [BROKEN, entry]); }), false, `${JSON.stringify(entry)} records nothing`);
    assert.notEqual(r.code, 0, JSON.stringify(entry));
    assert.match(r.err, said);
    assert.match(r.err, /found entry 2/, 'the refusal names the entry');
    assert.match(r.err, /nothing is recorded/);
  }
  assert.equal(report(e, wt, [BROKEN]).code, 0);
}));

test('the worker brief asks for one of the two forms of a found entry on a board with a requirement tree', withEnv({}, (e) => {
  const wt = shop(e);
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^\d+\. Something outside your cards goes into `found`\. .* Each entry takes one of two forms:$/m);
  assert.match(brief, /^ {3}- the code breaks an agreed requirement: "under" names it and its criterion, with exactly one of "test": .*"cmd": .*"seen": .*\. It takes no text of its own\. Give it a difficulty, /m);
  assert.match(brief, /^ {3}- no requirement says it: propose one, with a "title" .*, a plain line and at least one \[run\] or \[see\] criterion; "requirement" names the one it concerns\. It carries "plain": 1 to 3 sentences for the owner/m);
  assert.match(brief, /^ "found": \[\{"under": "<requirement>\.<n>", "test": "…", "difficulty": "…"\}, \{"requirement": <n>, "title": "…", "plain": "…", "criteria": \["\[run\] …"\]\}\],$/m);
  assert.doesNotMatch(brief, /"kind": "defect"/);
}));

test('a found defect that names the criterion and the test of an open defect is added to it, also twice in one report, and no second card is filed', withEnv({}, (e) => {
  const wt = shop(e);
  const r = report(e, wt, [BROKEN, BROKEN]);
  assert.equal(r.code, 0, r.all);
  const [, no] = r.out.match(/^filed (\d+) /m);
  assert.match(r.out, new RegExp(`^added to ${no}: `, 'm'));
  assert.equal(e.json(['list', 'findings']).findings.length, 1);
}));
