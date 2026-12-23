import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('a requirement is delivered once each of its own criteria is proven on the target, whatever cards were cut for it, and its line says what it still lacks; a change of a criterion undoes it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'its cards are done and none of its own criteria is proven');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 1 card came from it, all done · its own criteria not proven on the target: 0 of 2 met \(not met: 1, 2\) · no test of its own: \[run\] 1$/m, 'a green run of the whole suite proves no [run] criterion of a requirement');
  e.ok(['probe', '1', '--test', 'fast', '--criterion', '1']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · its own criteria not proven on the target: 1 of 2 met \(not met: 2\)$/m);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  const show = e.ok(['show', '1']);
  assert.match(show, /^requirement: delivered · its own criteria proven on the target on \d{4}-\d{2}-\d{2}(?: at [0-9a-f]{7})? · 1 card came from it, all done$/m);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: the result of check fast itself: passed in R\d+ on the target at [0-9a-f]{7}$/m);
  assert.equal(e.state().requirements[0].delivered_by, 'proof');

  e.ok(['add', 'a second tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  assert.equal(e.json(['show', '1']).column, 'delivered', 'a card cut from it later takes nothing from its proof');

  assert.match(e.ok(['edit', '1', '--replace-c', '[run] the tax tests pass', '--replace-c', '[see] an invoice shows the tax of 8%']), /^C1 proposed: /m);
  assert.equal(e.json(['show', '1']).column, 'delivered', 'the earlier text holds while the change waits');
  e.ok(['change', 'apply', 'C1', '--words', 'eight percent']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'a look given to the earlier text does not count');
  const whole = e.run(['tick', '1', '--words', 'it is delivered, I checked the invoices']);
  assert.equal(whole.code, 1, whole.all);
  assert.match(whole.err, /requirement 1 has no \[owner\] criterion: a tick meets only those, and a requirement is delivered once each of its own criteria is proven on the target/);
  e.ok(['see', '1', '--note', 'an invoice shows 8%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['add', 'invoices show the currency', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['edit', '4', '--plain', 'Every invoice names its currency.']);
  assert.equal(e.json(['show', '4']).column, 'agreed', 'nothing hangs under it: changed since agreed');
  const tick = e.run(['tick', '4', '--words', 'done']);
  assert.equal(tick.code, 1);
  assert.match(tick.err, /requirement 4 changed since agreed: agree it again first/);
}));
