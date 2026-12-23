import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const words = ['--words', 'tak'];

// two top branches: 1 holds 2 and 3, 4 holds 5
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt comes out.', '--c', '[run] a receipt prints', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '4', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
}

const home = (e, no) => e.json(['show', String(no)]).home;

test('a card put under a requirement before its text is built builds a change on its way, and one put under it after restores the text in force', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'print the receipt', '--from', '3', '--done', ...words]);
  e.older(['add', 'the receipt prints the date', '--plain', 'The receipt prints the date.']);
  assert.match(e.ok(['edit', '7', '--from', '3']), /^7 edited: from_cards/m);
  e.ok(['accept', '7', ...words]);
  e.ok(['done', '7', '--note', 'built']);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', ...words]);
  e.ok(['probe', '3', '--test', 'fast', '--criterion', '1']);
  e.ok(['run', 'fast']);
  e.older(['add', 'the receipt prints twice', '--plain', 'The receipt prints twice.', '--kind', 'defect', '--c', '[see] once']);
  e.ok(['edit', '8', '--from', '3'], { env: { MINIONS_BY: 'w2' } });
  assert.match(e.ok(['show', '8']), /^place in the tree: requirement 3 \(receipts come out\), in the branch of 1 \(money is right\) · it came from it, linked by w2 · restores a text in force$/m);
  assert.equal(home(e, 8).tense, 'restores');
  assert.equal(home(e, 7).tense, 'builds', 'a card put under it before it was proven builds the text');
  assert.match(e.ok(['show', '6']), /^place in the tree: requirement 3 \(receipts come out\), .* · it came from it, linked by owner · builds a change on its way$/m);
  assert.deepEqual(e.json(['show', '3']).links.to, [6, 7, 8], 'each card put under it is among its cards');
}));

test('the first mend for a card with no requirement behind it names one it can stand under, and the printed command puts it there', withEnv({}, (e) => {
  tree(e);
  const filed = e.older(['add', 'the receipt prints the date', '--plain', 'The receipt prints the date.']);
  assert.match(filed, /^ {2}1\. name the criteria it brings the code to: .* edit 6 --under 2\.<criterion>$/m);
  e.ok(['edit', '6', '--under', '2.1']);
  assert.match(e.ok(['show', '6']), /^place in the tree: requirement 2 \(invoices add up\)/m);
}));
