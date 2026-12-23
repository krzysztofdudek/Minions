import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const TAX = 'The rate is 23%.\n';
const NEW_TAX = 'The rate is 8%.\n';

test('who built a card cut from a requirement does not give the look that proves the requirement', withEnv({}, (e) => {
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

test('an [owner] criterion of a requirement is proven only by a tick given after the last agreement', withEnv({}, (e) => {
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

test('the owner returns a delivered requirement: his ticks on it are taken back, and its proof is given again', withEnv({}, (e) => {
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

test('a requirement is delivered once each of its own criteria is proven on the target, whatever cards were cut for it, and its line says what it still lacks; a change of a criterion undoes it', withEnv({}, (e) => {
  e.board('g', ['--check', 'fast=node -e 0']);
  e.leaf('invoices show the tax', ['[run] the tax tests pass', '[see] an invoice shows the tax'], ['--words', 'agreed']);
  e.ok(['add', '--under', '2', '--words', 'w']);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '2']).column, 'agreed');
  assert.match(e.ok(['show', '2']), /^requirement: agreed · 1 card came from it, all done · its own criteria not proven on the target: 0 of 2 met \(not met: 1, 2\) · no test of its own: \[run\] 1$/m);
  e.ok(['probe', '2', '--test', 'fast', '--criterion', '1']);
  assert.match(e.ok(['show', '2']), /^requirement: agreed · .* · its own criteria not proven on the target: 1 of 2 met \(not met: 2\)$/m);
  e.ok(['see', '2', '--note', 'an invoice shows 23%', '--by', 'tester']);
  const show = e.ok(['show', '2']);
  assert.match(show, /^requirement: delivered · its own criteria proven on the target on \d{4}-\d{2}-\d{2}(?: at [0-9a-f]{7})? · 1 card came from it, all done$/m);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: the result of check fast itself: passed in R\d+ on the target at [0-9a-f]{7}$/m);
  assert.equal(e.state().requirements.find((r) => r.no === 2).delivered_by, 'proof');
  e.ok(['add', '--under', '2', '--again', '--words', 'w']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
  assert.match(e.ok(['edit', '2', '--replace-c', '[run] the tax tests pass', '--replace-c', '[see] an invoice shows the tax of 8%']), /^C1 proposed: /m);
  assert.equal(e.json(['show', '2']).column, 'delivered');
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  assert.equal(e.json(['show', '2']).column, 'agreed');
  const whole = e.run(['tick', '2', '--words', 'it is delivered, I checked the invoices']);
  assert.equal(whole.code, 1, whole.all);
  assert.match(whole.err, /requirement 2 has no \[owner\] criterion: a tick meets only those, and a requirement is delivered once each of its own criteria is proven on the target/);
  e.ok(['see', '2', '--note', 'an invoice shows 8%', '--by', 'tester']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
  const cur = e.leaf('invoices show the currency', [], ['--words', 'agreed']);
  e.ok(['edit', `${cur}`, '--plain', 'Every invoice names its currency.']);
  assert.equal(e.json(['show', `${cur}`]).column, 'agreed');
  const tick = e.run(['tick', `${cur}`, '--words', 'done']);
  assert.equal(tick.code, 1);
  assert.match(tick.err, new RegExp(`requirement ${cur} changed since agreed: agree it again first`));
}));
