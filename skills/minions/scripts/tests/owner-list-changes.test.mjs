import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
}

// a top branch 1 with requirements 2 and 3 under it, and a top branch 4 with requirement 5 under it and card 6 cut from 5
function tree(e) {
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', '--words', 'agreed']);
  e.ok(['add', 'invoices are complete', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices show the tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'Receipts print.', '--c', '[see] a receipt prints', '--words', 'agreed']);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', '--words', 'agreed']);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '4', '--plain', 'The doors open.', '--c', '[see] the doors open', '--words', 'agreed']);
  e.ok(['add', 'the door handle', '--from', '5', '--plain', 'The handle is there.', '--c', '[see] ok', '--words', 'w']);
}

const idea = (e, title) => e.ok(['add', title, '--plain', `${title}.`, '--c', '[see] ok']);
const task = (e, title) => e.ok(['add', title, '--plain', `${title}.`, '--c', '[see] ok', '--words', 'w']);
const changeItems = (o) => o.waiting.filter((it) => it.kind === 'change');

test('the owner\'s list holds one item per change; stale requirements are one line with the count of requirements and of the cards behind them; changes agreed with no work are one line with a count; two changes that meet carry one line, and are a question only when they cannot both hold', withEnv({}, (e) => {
  board(e);
  tree(e);
  task(e, 'tax in euro');
  task(e, 'tax in every currency');
  idea(e, 'a darker receipt');
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--with', '7']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in every currency', '--with', '8', '--onto', 'C1']);
  e.ok(['edit', '3', '--replace-c', '[see] a receipt prints darker', '--with', '9']);

  const first = e.json(['owner']);
  assert.deepEqual(first.waiting.map((it) => it.name), ['C1', 'C2', 'C3'], 'one item per change, and nothing else waits on him');
  const [c1, c2, c3] = changeItems(first);
  assert.deepEqual(c2.meets, [{ change: 'C1', requirement: 2, cannot: false }]);
  assert.match(c2.line, / · stands on C1 at requirement 2: if C1 is dropped or changed, this one is read again$/);
  assert.equal(c2.told.filter((l) => l.startsWith('It is written on top of another change to the same promise that is not in force yet: if that one is dropped or changed, this one is read again')).length, 1, 'the later item carries one line about the change it stands on');
  for (const it of [c1, c3]) {
    assert.deepEqual(it.meets, []);
    assert.doesNotMatch(it.line, /stands on|cannot both hold/);
  }
  assert.equal(first.stale, null);
  assert.equal(first.unbuilt, null);

  e.ok(['change', 'agree', 'C3', '--words', 'tak']);
  e.ok(['edit', '4', '--plain', 'The shop opens every day.', '--words', 'codziennie']);
  const after = e.json(['owner']);
  assert.deepEqual(after.waiting.map((it) => it.name), ['C1', 'C2'], 'a stale requirement and an agreed change nobody builds are no items of their own');
  assert.deepEqual(after.stale, { requirements: [5], cards: [6], line: '1 requirement stale, agreed under an earlier text above it, and 1 card behind it wait until each is agreed again, rewritten or pruned (5)' });
  assert.deepEqual(after.unbuilt.changes, ['C3']);
  assert.match(after.unbuilt.line, /^1 change you agreed has no work: nobody builds it, agreed on \d{4}-\d{2}-\d{2} \(C3\)$/);
  const text = e.ok(['owner']);
  assert.equal(text.split('\n').filter((l) => /stale/.test(l)).length, 1, 'the stale requirements are one line');
  assert.equal(text.split('\n').filter((l) => /no work: nobody builds/.test(l)).length, 1, 'the changes agreed with no work are one line');

  e.ok(['add', 'more stale', '--kind', 'requirement', '--from', '4', '--plain', 'The windows open.', '--c', '[see] the windows open', '--words', 'agreed']);
  e.ok(['add', 'the window latch', '--from', '10', '--plain', 'The latch is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the window glass', '--from', '10', '--plain', 'The glass is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '4', '--plain', 'The shop opens every day of the year.', '--words', 'cały rok']);
  const many = e.json(['owner']).stale;
  assert.deepEqual([many.requirements, many.cards], [[5, 10], [6, 11, 12]]);
  assert.match(many.line, /^2 requirements stale, agreed under an earlier text above them, and 3 cards behind them wait/);

  task(e, 'tax rounded');
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in every currency, rounded', '--with', '13', '--onto', 'C2']);
  e.ok(['change', 'drop', 'C1', '--why', 'euro is not enough', '--words', 'nie']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in each currency', '--in', 'C2']);
  const again = e.json(['owner']);
  assert.deepEqual(again.waiting.map((it) => it.name), ['C2', 'C4'], 'two changes that cannot both hold are still one item each: no question of their own');
  const c4 = changeItems(again).find((it) => it.name === 'C4');
  assert.deepEqual(c4.meets, [{ change: 'C2', requirement: 2, cannot: true }]);
  assert.match(c4.line, / · cannot both hold with C2 on requirement 2 as written: one of them gives way, and the owner chooses which$/);
  assert.ok(c4.told.includes('It and another change to the same promise cannot both hold as written: one of them has to give way.'), c4.told.join('\n'));
  assert.doesNotMatch(c4.told.join(' '), /written on top of another change/, 'one line about the meeting, not two');
}));
