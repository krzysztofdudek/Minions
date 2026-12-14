import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from './helpers.mjs';

const PLAIN = 'An invoice in another currency would show no tax, so the customer is billed wrong.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// requirement 1 is agreed, card 2 is cut from it and Ready, card 3 stands outside it
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'the tax line on screen', '--from', '1', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'the date on every page', '--c', '[see] shown', '--area', 'b', '--words', 'w']);
}

test('a pruning of a situation leaves its branch agreed and at work, and the brief of a card under it lists the pruning', withEnv({ git: false }, (e) => {
  tree(e);
  const out = e.ok(['prune', '1', 'an invoice in a foreign currency', '--why', 'the client sells at home', '--words', 'tnij']);
  assert.match(out, /^X1 recorded: an invoice in a foreign currency is out of requirement 1 \(invoices show the tax\), which stays agreed and at work · why: the client sells at home$/m);
  assert.match(out, /^reaches 2 cards, which stay at work with this sentence in their briefs: 1 2$/m);
  assert.equal(e.json(['show', 'X1']).kind, 'situation');
  assert.equal(e.json(['show', '1']).stage, 'agreed');
  assert.deepEqual(e.json(['show', '2']).pruned, []);
  assert.doesNotMatch(e.ok(['show', '2']), /blocked by/);
  assert.match(e.ok(['show', '2']), /^a situation is pruned in its branch: X1 \(an invoice in a foreign currency\)$/m);
  assert.match(e.ok(['dispatch', '2', '--here']), /B1 open/);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^## Pruned in reach of your cards\n- X1 on requirement 1 \(invoices show the tax\): an invoice in a foreign currency is out, the rest of the branch stays at work · why: the client sells at home$/m);
  assert.match(e.ok(['requirements']), /^ {2}X1 pruned situation: an invoice in a foreign currency \(why: the client sells at home\)$/m);
}));

test('a finding under a situation pruning that names it closes there and is counted; a beyond finding that does not name it is not closed by it', withEnv({}, (e) => {
  tree(e);
  e.ok(['prune', '1', 'an invoice in a foreign currency', '--why', 'the client sells at home', '--words', 'tnij']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  const reported = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [
    { title: 'an invoice in dollars shows no tax', plain: PLAIN, kind: 'defect', beyond: true, pruned: 'X1' },
    { criteria: ['[see] it is settled'], title: 'the tax line could show the rate as well', plain: 'The customer would see the rate next to the tax.', kind: 'idea', beyond: true },
  ] }) });
  assert.match(reported, /^"an invoice in dollars shows no tax" falls under X1 \(an invoice in a foreign currency\): closed there, no card and no question · X1 knocked on 1 time$/m);
  assert.doesNotMatch(reported, /"the tax line could show the rate as well" falls under X1/);
  const x1 = e.json(['show', 'X1']);
  assert.equal(x1.knocks, 1);
  assert.deepEqual(x1.closed.map((k) => [k.title, k.named]), [['an invoice in dollars shows no tax', true]]);
  assert.equal(e.json(['show', '1']).stage, 'agreed', 'the requirement stays agreed after the knock');
}));

test('a pruning of the whole branch puts the node and everything under it out, and its cards are held', withEnv({ git: false }, (e) => {
  tree(e);
  const out = e.ok(['prune', '--branch', '1', 'invoices show the tax', '--why', 'the client drops it', '--words', 'tnij']);
  assert.match(out, /^X1 recorded: requirement 1 \(invoices show the tax\) is out, and everything under it: invoices show the tax · why: the client drops it$/m);
  assert.match(out, /^reaches 2 cards, each held until it is lifted or ends: 1 2$/m);
  assert.equal(e.json(['show', 'X1']).kind, 'branch');
  assert.equal(e.json(['show', '1']).stage, 'pruned');
  assert.deepEqual(e.json(['show', '2']).pruned, ['X1']);
  const d = e.run(['dispatch', '2', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /card 2 is blocked by requirement 1, pruned by X1/);
  assert.match(e.ok(['dispatch', '3', '--here']), /B1 open/, 'a card outside the branch goes to work as before');
}));
