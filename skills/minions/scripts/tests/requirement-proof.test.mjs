import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const TAX = 'The rate is 23%.\n';
const NEW_TAX = 'The rate is 8%.\n';

test('who built a card cut from a requirement does not give the look that proves the requirement', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built', '--by', 'w1']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  const own = e.run(['see', '1', '--note', 'my line shows it', '--by', 'w1']);
  assert.equal(own.code, 1, own.all);
  assert.match(own.err, /w1 built card 2 of requirement 1: someone else looks/);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
}));

test('an [owner] criterion of a requirement is proven only by a tick given after the last agreement', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--c', '[owner] the accountant approves the layout', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['tick', '1', '2', '--words', 'the accountant approved the 23% layout']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  assert.match(e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX }), /^C1 proposed: the document of requirement 1 /m);
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  e.ok(['see', '1', '--note', 'an invoice shows 8%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.match(e.ok(['show', '1']), /^ {2}2\. pending: \[owner\] the accountant approves the layout$/m);
  e.ok(['tick', '1', '2', '--words', 'the accountant approved the 8% layout']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['show', '1']), /^ {2}2\. said: \[owner\] the accountant approves the layout: ticked by the owner$/m);
}));

test('the owner returns a delivered requirement: his ticks on it are taken back, and its proof is given again', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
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
