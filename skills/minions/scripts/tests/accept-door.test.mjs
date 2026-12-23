import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { unbacked, unbackedText } from '../lib/door.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'yes'];
const owner = (e, args) => e.ok([...args, ...words]);

// a tree: 1 the shop holds 2 invoices (one criterion) and 3 receipts (one criterion)
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale']);
}

const column = (e, no) => e.json(['show', String(no)]).column;
const count = (e) => e.events().length;

test('a defect enters work under the criterion it breaks; the card that caused it takes nothing in, and a defect that says the text is wrong is no work', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.', ...words]);
  e.older(['add', 'totals off by a cent', '--kind', 'defect', '--caused-by', '4', '--c', '[see] totals right', '--plain', 'Totals are off by a cent.']);
  const before = count(e);
  const bare = e.run(['accept', '5', '--note', 'a buyer meets it at checkout', '--line', 'Taken.']);
  assert.equal(bare.code, 1, 'the card that caused it takes nothing in');
  assert.match(bare.all, /defect 5 has no agreed requirement behind it/);
  assert.match(bare.all, /three doors for a defect:\n {2}1\. it breaks a criterion of a text in force: .* edit 5 --under 2\.<criterion>/);
  assert.match(bare.all, / {2}2\. nothing written covers it, and a person using the product would plausibly meet it: .* otherwise it stays a proposal: no work and no question/);
  assert.match(bare.all, / {2}3\. it says the text is wrong: that is a proposed change to the text, which waits for the owner, and no work/);
  assert.equal(count(e), before);

  e.ok(['edit', '5', '--under', '2.1', '--probe', 'exit 1']);
  assert.match(e.ok(['accept', '5', '--note', 'a buyer meets it at checkout', '--line', 'Taken.']), /^accepted 5: ready/m);

  e.older(['add', 'a cent lost on refunds', '--kind', 'defect', '--c', '[see] refunds exact', '--plain', 'A cent is lost.']);
  assert.equal(column(e, 6), 'ideas', 'a defect filed without his words waits until something backs it');
  assert.match(e.run(['accept', '6', ...words]).all, /defect 6 has no agreed requirement behind it/, 'his words do not back it');
  assert.equal(column(e, 6), 'ideas');

  const b = fold(e.events());
  const arguing = { id: 'x', kind: 'defect', from_cards: [], argues: { ref: b.find('card', 2).id, quote: 'every invoice total adds up' }, probes: [] };
  const why = unbacked(b, arguing);
  assert.equal(why.kind, 'argues');
  assert.match(unbackedText(b, { ...arguing, no: 9 }, why), /^defect 9 says a text is wrong: that is a proposed change to the text, not work$/);
}));

