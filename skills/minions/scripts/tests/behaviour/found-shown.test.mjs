import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, codeOf } from '../board.mjs';

const words = ['--words', 'tak'];
const PLAIN = 'A customer gets a wrong total.';
const RED = 'node -e "process.exit(1)"';
const DONE = { 4: { state: 'done', proof: 'work.txt' } };

// 2.1 is judged by a person, 3.1 by a run; card 4 brings the code to 2.1 and is in work in B1
function shop(e) {
  e.board('a shop that sells', words);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total reads right', ...words]);
  e.ok(['add', 'receipts go out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt goes out.', '--c', '[run] a receipt goes out', ...words]);
  e.ok(['add', '--under', '2.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt, 'work.txt', 'x\n', '4: work');
  return wt;
}

const defects = (e) => e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect');

test('a found entry that a command failing now or, on a criterion a person judges, what was seen shows is filed as a defect with no words of its own, and any other is refused with nothing recorded', withEnv({}, (e) => {
  const wt = shop(e);
  const report = (found) => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: DONE, found }) });
  for (const [entry, why] of [
    [{ under: '2.1' }, /names nothing that shows it broken: give it exactly one of "test"/],
    [{ under: '2.1', cmd: RED, seen: 'a total is off' }, /gives "cmd" and "seen": give it exactly one of/],
    [{ under: '3.1', seen: 'no receipt came' }, /gives "seen" on a criterion no person judges/],
    [{ under: '2.1', probe: RED }, /the command that shows a defect goes in "cmd"/],
    [{ under: '2.1', cmd: 'node -e "process.exit(0)"' }, /found entry 1: its command passes/],
    [{ under: '2.1', cmd: 'node no-such.mjs' }, /found entry 1: its command runs no-such\.mjs, which cannot be found/],
  ]) {
    const r = report([entry]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, why);
    assert.deepEqual(defects(e), []);
  }
  const r = report([{ under: '3.1', cmd: RED }, { under: '2.1', seen: 'the total of two lines shows one' }]);
  assert.equal(r.code, 0, r.all);
  const [byCommand, bySight] = defects(e).map((c) => e.thing(c.no));
  assert.equal(byCommand.title, 'receipts go out (criterion 1): broken');
  assert.equal(bySight.title, 'invoices add up (criterion 1): broken');
  assert.equal(bySight.column, 'ideas');
  assert.match(e.ok(['show', String(bySight.no)]), /seen broken: "the total of two lines shows one"/);
  assert.deepEqual(e.json(['list', 'probes']).probes.map((p) => p.cmd), [RED]);
}));

test('a review finding that blocks nothing is shown by a command failing now or by what was seen, and waits in Ideas', withEnv({}, (e) => {
  const wt = shop(e);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: DONE }) });
  const d = e.ok(['review', '--debt']);
  const finding = (title, requirement, quote, more) => ({ title, plain: PLAIN, blocks: false, breaks: { requirement, quote }, ...more });
  const verdict = (findings) => e.run(['verdict', 'V1', '--code', codeOf(d), '-'], { input: JSON.stringify({ findings }) });
  const passing = verdict([finding('a receipt is lost', 3, 'a receipt goes out', { cmd: 'node -e "process.exit(0)"' })]);
  assert.equal(passing.code, 1, passing.all);
  assert.match(passing.err, /its command passes .*nothing is recorded/);
  const unseen = verdict([finding('a receipt is lost', 3, 'a receipt goes out', { seen: 'no receipt came' })]);
  assert.match(unseen.err, /gives "seen" on a criterion no person judges/);
  const r = verdict([finding('a receipt is lost', 3, 'a receipt goes out', { cmd: RED }), finding('a total is off', 2, 'every total reads right', { seen: 'two lines show one' })]);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(defects(e).map((c) => c.column), ['ideas', 'ideas']);
  assert.match(e.ok(['show', String(defects(e)[1].no)]), /seen broken: "two lines show one"/);
}));
