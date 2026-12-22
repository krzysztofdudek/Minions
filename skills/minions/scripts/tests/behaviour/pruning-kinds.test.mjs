import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from '../board.mjs';

const PLAIN = 'An invoice in another currency would show no tax, so the customer is billed wrong.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// requirement 2 under the top 1 is agreed, card 3 is cut from it and Ready, requirement 4 and its card 5 stand outside it
function tree(e) {
  e.board('g');
  e.leaf('invoices show the tax', '[see] shown');
  e.ok(['add', '--under', '2.1', '--area', 'a', '--words', 'w']);
  e.card('the date on every page', '[see] shown', ['--area', 'b']);
}

test('a pruning of a situation leaves its branch agreed and at work, and the brief of a card under it lists the pruning', withEnv({ git: false }, (e) => {
  tree(e);
  const out = e.ok(['prune', '2', 'an invoice in a foreign currency', '--why', 'the client sells at home', '--words', 'tnij']);
  assert.match(out, /^X1 recorded: an invoice in a foreign currency is out of requirement 2 \(invoices show the tax\), which stays agreed and at work · why: the client sells at home$/m);
  assert.match(out, /^reaches 2 cards, which stay at work with this sentence in their briefs: 2 3$/m);
  assert.equal(e.json(['show', 'X1']).kind, 'situation');
  assert.equal(e.json(['show', '2']).stage, 'agreed');
  assert.deepEqual(e.json(['show', '3']).pruned, []);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  assert.match(e.ok(['show', '3']), /^a situation is pruned in its branch: X1 \(an invoice in a foreign currency\)$/m);
  assert.match(e.ok(['dispatch', '3', '--here']), /B1 open/);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^## Pruned in reach of your cards\n- X1 on requirement 2 \(invoices show the tax\): an invoice in a foreign currency is out, the rest of the branch stays at work · why: the client sells at home$/m);
  assert.match(e.ok(['requirements']), /^ {4}X1 pruned situation: an invoice in a foreign currency \(why: the client sells at home\)$/m);
}));

test('a finding under a situation pruning that names it closes there and is counted; a beyond finding that does not name it is not closed by it', withEnv({}, (e) => {
  tree(e);
  e.ok(['prune', '2', 'an invoice in a foreign currency', '--why', 'the client sells at home', '--words', 'tnij']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  const reported = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [
    { criteria: ['[see] it is settled'], title: 'an invoice in dollars shows no tax', plain: PLAIN, beyond: true, pruned: 'X1' },
    { criteria: ['[see] it is settled'], title: 'the tax line could show the rate as well', plain: 'The customer would see the rate next to the tax.', beyond: true },
  ] }) });
  assert.match(reported, /^"an invoice in dollars shows no tax" falls under X1 \(an invoice in a foreign currency\): closed there, no card and no question · X1 knocked on 1 time$/m);
  assert.doesNotMatch(reported, /"the tax line could show the rate as well" falls under X1/);
  const x1 = e.json(['show', 'X1']);
  assert.equal(x1.knocks, 1);
  assert.deepEqual(x1.closed.map((k) => [k.title, k.named]), [['an invoice in dollars shows no tax', true]]);
  assert.equal(e.json(['show', '2']).stage, 'agreed', 'the requirement stays agreed after the knock');
}));

test('a pruning of the whole branch puts the node and everything under it out, and its cards are held', withEnv({ git: false }, (e) => {
  tree(e);
  const out = e.ok(['prune', '--branch', '2', 'invoices show the tax', '--why', 'the client drops it', '--words', 'tnij']);
  assert.match(out, /^X1 recorded: requirement 2 \(invoices show the tax\) is out, and everything under it: invoices show the tax · why: the client drops it$/m);
  assert.match(out, /^reaches 2 cards, each held until it is lifted or ends: 2 3$/m);
  assert.equal(e.json(['show', 'X1']).kind, 'branch');
  assert.equal(e.json(['show', '2']).stage, 'pruned');
  assert.deepEqual(e.json(['show', '3']).pruned, ['X1']);
  const d = e.run(['dispatch', '3', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /card 3 is blocked by requirement 2, pruned by X1/);
  assert.match(e.ok(['dispatch', '5', '--here']), /B1 open/, 'a card outside the branch goes to work as before');
}));
