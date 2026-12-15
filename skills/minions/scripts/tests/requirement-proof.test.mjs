import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, beforeTracing } from './helpers.mjs';

const TAX = 'The rate is 23%.\n';
const NEW_TAX = 'The rate is 8%.\n';

test('who built a card cut from a requirement does not give the look that proves the requirement', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built', '--by', 'w1']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  const own = e.run(['see', '1', '--note', 'my line shows it', '--by', 'w1']);
  assert.equal(own.code, 1, own.all);
  assert.match(own.err, /w1 built card 2 of requirement 1: someone else looks/);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
}));

test('an [owner] criterion of a requirement is proven only by a tick given after the last agreement', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--c', '[owner] the accountant approves the layout', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['tick', '1', '2', '--words', 'the accountant approved the 23% layout']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  assert.match(e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX }), /^C1 proposed: the document of requirement 1 /m);
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  e.ok(['confirm', '2', '--note', 'the line takes the rate from the settings', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows 8%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.match(e.ok(['show', '1']), /^ {2}2\. pending: \[owner\] the accountant approves the layout$/m);
  e.ok(['tick', '1', '2', '--words', 'the accountant approved the 8% layout']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['show', '1']), /^ {2}2\. said: \[owner\] the accountant approves the layout: ticked by the owner$/m);
}));

test('a card built to the earlier text keeps a requirement from being delivered by proof, and next asks to confirm it while the owner\'s tick delivers', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  assert.match(e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX }), /^C1 proposed: the document of requirement 1 /m);
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows a tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 1 card came from it, all done · 1 built to the earlier text$/m);
  assert.match(e.ok(['next']), /confirm 2/);
  e.ok(['tick', '1', '--words', 'I checked the invoices']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['next']), /card 2 was built to the earlier text of requirement 1: .* +→ minions confirm 2 --note "…"/);
  e.ok(['confirm', '2', '--note', 'the line takes the rate from the settings', '--by', 'tester']);
  assert.doesNotMatch(e.ok(['next']), /confirm 2/);
}));

test('a card back in Ready from a cancelled batch is built again, so it loses the mark of the earlier text', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '2']);
  assert.match(e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX }), /^C1 proposed: the document of requirement 1 /m);
  assert.doesNotMatch(e.ok(['show', '2']), /built to the earlier text/, 'the earlier text holds while the change waits');
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  assert.match(e.ok(['show', '2']), /built to the earlier text of requirement 1/);
  e.ok(['cancel', 'B1', '--why', 'the rate changed', '--words', 'stop it']);
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.doesNotMatch(e.ok(['show', '2']), /built to the earlier text/);
  assert.doesNotMatch(e.ok(['next']), /confirm 2/);
}));

test('the owner returns a requirement he ticked delivered: the tick and the cut mark are taken back, and its proof is given again', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  const early = e.run(['return', '1', '--words', 'not yet']);
  assert.equal(early.code, 1, early.all);
  assert.match(early.err, /requirement 1 is not delivered: nothing to return/);
  e.ok(['tick', '1', '--words', 'delivered']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['return', '1', '--words', 'not delivered: euro invoices miss the tax']), /^1 not delivered: back in agreed, with your words as a rule for it; .* · 1 card came from it, all done · cutting not finished · its own criteria not proven on the target$/m);
  assert.equal(e.json(['show', '1']).column, 'agreed');

  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['return', '1', '--words', 'euro invoices still miss the tax']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'the look before the return proves nothing');
  assert.match(e.ok(['show', '1']), /cutting not finished/);
}));
