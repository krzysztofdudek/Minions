import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf } from '../board.mjs';

const words = ['--words', 'yes'];
const TEST = 'the total adds up';
const WHAT = 'the total of an invoice adds up every line';

// a landed batch in the debt, and the verdict of the debt review on it: one blocking finding, shown this way
function judged(e, shown) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'lists.mjs', `console.log('failed ${TEST}');\n`)}`, ...words]);
  e.ok(['tag', 'release:1', '--title', 'The first release', ...words]);
  e.ok(['set', 'land.auto', 'false', ...words]);
  const card = e.card('invoice totals', `[see] ${WHAT}`, ['--tag', 'release:1', '--area', 'a']);
  const other = e.card('another thing', '[see] it is there', ['--tag', 'release:1', '--area', 'b']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'total.txt', 'wrong\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.match(e.ok(['health']), /debt: 1 card/);
  const opened = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1', '--code', codeOf(opened)]);
  const finding = { title: 'long invoices drop their last line', plain: 'Invoices would show a wrong total, so a customer pays too much.', why: 'twelve lines or more', blocks: true, about: card, breaks: { card, quote: WHAT }, done: ['[see] every line is counted'], ...shown };
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [finding], covered: 'all' }));
  const said = e.ok(['verdict', 'V1', '--code', codeOf(opened)]);
  const { no } = e.json(['list', 'findings']).findings[0];
  return { said, brief, card, other, no };
}

const gate = (e) => e.run(['gate', '--tag', 'release:1']).all;

for (const [shown, says, name] of [
  [{ test: TEST }, /the result "the total adds up" of fast fails at [0-9a-f]{7,}/, 'a debt review sends nothing back for a blocker shown by a named result: its batch leaves the debt, and the defect waits on the list of findings with what shows it, holds the release and leads Ready once he takes it in'],
  [{ probe: 'node -e "process.exit(1)"' }, /probe P1/, 'a debt review sends nothing back for a blocker shown by a command: its batch leaves the debt, and the defect waits on the list of findings with what shows it, holds the release and leads Ready once he takes it in'],
]) {
  test(name, withEnv({}, (e) => {
    const { said, card, other, no } = judged(e, shown);
    assert.match(said, new RegExp(`^V1 findings: 1 batch leaves the debt · 1 card filed \\(${no}\\) · blocker ${no} waits on the list of findings the owner reads at the release$`, 'm'));
    assert.equal(e.thing('B1').state, 'landed');
    assert.equal(e.thing(card).column, 'checking', 'its look waits for the defect');
    assert.match(e.ok(['health']), /debt: 0 cards/);
    assert.equal(e.thing(no).column, 'ideas');
    assert.match(e.ok(['show', String(no)]), says);
    assert.match(gate(e), new RegExp(`held in ideas: ${no} \\(blocker of V1\\)`));
    e.ok(['accept', String(no), '--words', 'mend it']);
    assert.deepEqual(e.json(['list', 'cards', '--column', 'ready']).cards.map((c) => c.no), [no, other]);
    assert.match(gate(e), /^not ready: /m);
  }));
}

test('a blocking finding of a debt review that nothing shows is an ordinary finding: it holds no release', withEnv({}, (e) => {
  const { said, card, no } = judged(e, {});
  assert.match(said, /a blocking finding that no result and no command shows cannot hold a debt review: it becomes a card/);
  assert.match(said, /^V1 findings: 1 batch leaves the debt · 1 card filed \(\d+\)$/m);
  assert.doesNotMatch(gate(e), new RegExp(`held in ideas: ${no}`));
  assert.equal(e.thing(card).column, 'done', 'the review gave the card its look');
}));

test('the brief of a debt review asks for a result or a command that fails now, and says where a confirmed blocker waits', withEnv({}, (e) => {
  const { brief } = judged(e, {});
  assert.match(brief, /^4\. A finding blocks only when it breaks what is written, a real user of the result would hit it, and a result or a command that fails now shows it\. A confirmed blocking finding waits on the list the owner reads and holds the release\.$/m);
  assert.match(brief, /^ {3}Show a finding by "test", a check's result by exact name, or by "probe", one whole command that exits 1 on the defect/m);
}));
