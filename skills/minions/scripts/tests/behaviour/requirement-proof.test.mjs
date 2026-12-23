import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const TAX = 'The rate is 23%.\n';
const NEW_TAX = 'The rate is 8%.\n';

test('who built a card cut from a requirement does not give the look that proves the requirement', withEnv({ git: false }, (e) => {
  e.board('g');
  const req = e.leaf('invoices show the tax', '[see] an invoice shows the tax', ['--words', 'agreed']);
  const card = Number(e.ok(['add', '--under', `${req}.1`, '--words', 'w']).match(/^(\d+) /m)[1]);
  e.ok(['done', String(card), '--note', 'built', '--by', 'w1']);
  const own = e.run(['see', String(req), '--note', 'my line shows it', '--by', 'w1']);
  assert.equal(own.code, 1, own.all);
  assert.match(own.err, new RegExp(`w1 built card ${card} of requirement ${req}: someone else looks`));
  assert.equal(e.thing(req).column, 'agreed');
  e.ok(['see', String(req), '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.thing(req).column, 'delivered');
}));

test('an [owner] criterion of a requirement is proven only by a tick given after the last agreement', withEnv({ git: false }, (e) => {
  e.board('g');
  const req = e.leaf('invoices show the tax', ['[see] an invoice shows the tax', '[owner] the accountant approves the layout'], ['--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['tick', String(req), '2', '--words', 'the accountant approved the 23% layout']);
  const card = Number(e.ok(['add', '--under', `${req}.1`, '--words', 'w']).match(/^(\d+) /m)[1]);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  assert.match(e.ok(['edit', String(req), '--doc', '-'], { input: NEW_TAX }), new RegExp(`^C1 proposed: the document of requirement ${req} `, 'm'));
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  e.ok(['see', String(req), '--note', 'an invoice shows 8%', '--by', 'tester']);
  assert.equal(e.thing(req).column, 'agreed');
  assert.match(e.ok(['show', String(req)]), /^ {2}2\. pending: \[owner\] the accountant approves the layout$/m);
  e.ok(['tick', String(req), '2', '--words', 'the accountant approved the 8% layout']);
  assert.equal(e.thing(req).column, 'delivered');
  assert.match(e.ok(['show', String(req)]), /^ {2}2\. said: \[owner\] the accountant approves the layout: ticked by the owner$/m);
}));

test('the owner returns a delivered requirement: his ticks on it are taken back, and its proof is given again', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--c', '[owner] the layout pleases him', '--words', 'agreed']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  const early = e.run(['return', '1', '--words', 'not yet']);
  assert.equal(early.code, 1, early.all);
  assert.match(early.err, /requirement 1 is not delivered: nothing to return/);
  e.ok(['tick', '1', '--words', 'it does']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['return', '1', '--words', 'not delivered: euro invoices miss the tax']), /^1 not delivered: back in agreed, with your words as a rule for it; your ticks on it are taken back, .* · its own criteria not proven on the target: 0 of 2 met \(not met: 1, 2\)$/m);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'the look before the return proves nothing');
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  e.ok(['tick', '1', '--words', 'now it does']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
}));
