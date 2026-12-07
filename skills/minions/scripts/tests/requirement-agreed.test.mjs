import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const TAX = '# Tax\nThe rate is 23%.\n';
const NEW_TAX = '# Tax\nThe rate is 8%.\n';

test('agreeing a requirement pins its document; a change shows with the difference, holds the cards not started and marks the done ones until someone confirms each', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows it', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  assert.doesNotMatch(e.ok(['show', '1']), /changed since agreed/);
  assert.doesNotMatch(e.ok(['next']), /requirement 1/);

  assert.match(e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX }), /^1 edited: doc · 1 agreed \(owner\) · changed since agreed · /m);
  const show = e.ok(['show', '1']);
  assert.match(show, /^requirement: agreed · changed since agreed · 2 cards came from it: 1 done, 0 with a proof the tool saw · 1 built to the earlier text$/m);
  assert.match(show, /^changed since agreed: its cards not started wait until the owner agrees it again \(minions accept 1 --words "…"\)\n {2}- The rate is 23%\.\n {2}\+ The rate is 8%\.$/m);
  assert.match(show, /^built to the earlier text: 2, until someone confirms each \(minions confirm 2 --note "…"\)$/m);
  assert.match(e.ok(['show', '3']), /^blocked by: requirement 1, changed since agreed$/m);
  assert.match(e.ok(['show', '2']), /^built to the earlier text of requirement 1: someone confirms it holds to the text as it reads now \(minions confirm 2 --note "…"\)$/m);
  const d = e.run(['dispatch', '3', '--here']);
  assert.equal(d.code, 1, d.all);
  assert.match(d.err, /card 3 is blocked by requirement 1, changed since agreed/);
  const next = e.ok(['next']);
  assert.match(next, /requirement 1 changed since agreed: its cards not started wait until the owner agrees it again +→ minions show 1/);
  assert.match(next, /card 2 was built to the earlier text of requirement 1: someone confirms it holds to the text as it reads now +→ minions confirm 2 --note "…"/);
  const state = e.json(['board']).requirements[0];
  assert.deepEqual([state.changed, state.diff, state.cut.map((c) => [c.no, c.earlier])], [true, ['- The rate is 23%.', '+ The rate is 8%.'], [[2, true], [3, false]]]);

  const nothing = e.run(['confirm', '3', '--note', 'x']);
  assert.equal(nothing.code, 1);
  assert.match(nothing.err, /card 3 is built to no earlier text of a requirement: nothing to confirm/);
  const agentAccepts = e.run(['accept', '1', '--by', 'lead']);
  assert.equal(agentAccepts.code, 1, agentAccepts.all);

  assert.match(e.ok(['accept', '1', '--words', 'the new rate holds']), /^agreed again 1: its title, plain line, criteria and document as they read now are the agreed text; its cards not started are free; cutting it is marked finished again once nothing more comes from the new text \(minions cut 1 --finished --note "…"\) · built to the earlier text: 2, until someone confirms each/m);
  assert.doesNotMatch(e.ok(['show', '1']), /changed since agreed/);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  assert.match(e.ok(['confirm', '2', '--note', 'the line takes the rate from the settings, 8% shows', '--by', 'tester']), /^2 confirmed: it holds to requirement 1 as it reads now$/m);
  assert.doesNotMatch(e.ok(['show', '1']), /built to the earlier text/);
  assert.doesNotMatch(e.ok(['next']), /requirement 1|card 2 was built/);
  e.ok(['dispatch', '3', '--here']);
}));

test('a requirement is delivered only when cutting it is finished, its cards are done and its own criteria are proven on the target, or by the owner\'s tick; a change undoes either', withEnv({}, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['run', 'fast']);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'its cards done and its criteria proven, with cutting not finished');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 1 card came from it, all done · cutting not finished$/m);

  const early = e.run(['cut', '1', '--note', 'x']);
  assert.equal(early.code, 2, early.all);
  assert.match(e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']), /^1 cut: nothing more comes from it · 1 agreed/m);
  let show = e.ok(['show', '1']);
  assert.match(show, /^requirement: agreed · 1 card came from it, all done · its own criteria not proven on the target$/m);
  assert.match(show, /^cutting finished: lead: the line is all of it$/m);
  assert.match(show, /^ {2}1\. pending: \[run\] the tax tests pass: a green run of fast on the target, after its cards are done and cutting it is finished$/m);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'the [see] criterion was seen before cutting finished');
  e.ok(['see', '1', '--note', 'an invoice shows 23% on the target', '--by', 'tester']);
  show = e.ok(['show', '1']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(show, /^requirement: delivered · its own criteria proven on the target · 1 card came from it, all done$/m);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: R\d+ fast green on the target at /m);
  assert.equal(e.json(['board']).requirements[0].delivered_by, 'proof');

  e.ok(['add', 'a second tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'a card cut from it later is not done');
  e.ok(['drop', '3', '--why', 'not needed', '--words', 'drop it']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['edit', '1', '--doc', '-'], { input: 'The rate is 8%.\n' });
  assert.equal(e.json(['show', '1']).column, 'agreed', 'changed since agreed');
  const tick = e.run(['tick', '1', '--words', 'done']);
  assert.equal(tick.code, 1);
  assert.match(tick.err, /requirement 1 changed since agreed: agree it again first/);
  e.ok(['accept', '1', '--words', 'eight percent']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'proofs before the new agreement do not count');
  assert.match(e.ok(['tick', '1', '--words', 'it is delivered, I checked the invoices']), /^ticked: 1 delivered/m);
  assert.match(e.ok(['show', '1']), /^requirement: delivered · by the owner's tick · 1 card came from it, all done · 1 built to the earlier text$/m);
  assert.equal(e.json(['board']).requirements[0].delivered_by, 'tick');
}));

test('a requirement with no [run] or [see] criterion of its own is delivered only by the owner\'s tick', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'all of it']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 1 card came from it, all done · no \[run\] or \[see\] criterion of its own: only the owner's tick delivers it$/m);
  assert.match(e.run(['gate']).out, /not ready: .*1 requirement not delivered/);
  const agent = e.run(['tick', '1', '--by', 'lead']);
  assert.equal(agent.code, 1, agent.all);
  e.ok(['tick', '1', '--words', 'delivered']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['cut', '1', '--open', '--why', 'one more line is needed']), /^1 open for cutting again · /m);
  assert.equal(e.json(['show', '1']).column, 'delivered', 'the owner\'s tick stands');
}));

test('the agreed text is the title, the plain line, the criteria and the document: an agent changing any of them marks the requirement changed and takes away the cut mark; the owner\'s own edit agrees the new text at once', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['add', 'invoices show the tax in every country', '--kind', 'requirement', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax tests pass', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['cut', '1', '--finished', '--note', 'the line and the total']);

  e.ok(['edit', '1', '--title', 'invoices show the tax in Poland']);
  let show = e.ok(['show', '1']);
  assert.match(show, /^changed since agreed: .*\n {2}- title: invoices show the tax in every country\n {2}\+ title: invoices show the tax in Poland$/m);
  assert.doesNotMatch(show, /^cutting finished/m);
  assert.match(e.ok(['show', '3']), /^blocked by: requirement 1, changed since agreed$/m);
  assert.match(e.ok(['show', '2']), /^built to the earlier text of requirement 1/m);
  e.ok(['accept', '1', '--words', 'Poland only']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · cutting not finished/m);

  for (const args of [['--plain', 'Only Polish invoices show the tax.'], ['--replace-c', '[run:full] the tax tests pass']]) {
    e.ok(['edit', '1', ...args]);
    assert.match(e.ok(['show', '1']), /^requirement: agreed · changed since agreed/m, args.join(' '));
    e.ok(['accept', '1', '--words', 'yes']);
  }
  assert.match(e.ok(['show', '1']), /^ {2}1\. pending: \[run:full\] the tax tests pass: a green run of full on the target/m);

  e.ok(['cut', '1', '--finished', '--note', 'still the line and the total']);
  e.ok(['confirm', '2', '--note', 'the line holds', '--by', 'tester']);
  e.ok(['edit', '1', '--doc', '-', '--words', 'credit notes too'], { input: 'Credit notes show the tax too.\n' });
  show = e.ok(['show', '1']);
  assert.doesNotMatch(show, /changed since agreed/);
  assert.doesNotMatch(show, /^cutting finished/m);
  assert.match(show, /^built to the earlier text: 2, until someone confirms each/m);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
}));

test('the owner\'s own edit agrees only what he changed: an agent\'s change still waiting stays changed since agreed, with its difference', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax in every country', '--kind', 'requirement', '--plain', 'Every invoice shows its tax.', '--c', '[see] an invoice shows it', '--words', 'agreed']);
  e.ok(['edit', '1', '--title', 'invoices show the tax in Poland']);
  assert.match(e.ok(['edit', '1', '--plain', 'Polish invoices show their tax.', '--words', 'Polish invoices']), /^1 edited: plain · 1 agreed \(owner\) · changed since agreed/m);
  const show = e.ok(['show', '1']);
  assert.match(show, /^changed since agreed: .*\n {2}- title: invoices show the tax in every country\n {2}\+ title: invoices show the tax in Poland$/m);
  assert.doesNotMatch(show, /^ {2}[-+] for the owner:/m);
  e.ok(['accept', '1', '--words', 'Poland it is']);
  assert.doesNotMatch(e.ok(['show', '1']), /changed since agreed/);
}));

test('the one who declared a card done does not confirm it holds to a requirement\'s new text', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'tax', '--kind', 'requirement', '--doc', '-', '--words', 'a'], { input: '23%\n' });
  e.ok(['add', 'line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built', '--by', 'w1']);
  e.ok(['edit', '1', '--doc', '-', '--words', 'b'], { input: '8%\n' });
  const own = e.run(['confirm', '2', '--note', 'mine holds', '--by', 'w1']);
  assert.equal(own.code, 1, own.all);
  assert.match(own.err, /w1 declared card 2 done: someone else confirms it/);
  assert.match(e.ok(['show', '2']), /^built to the earlier text of requirement 1/m);
  e.ok(['confirm', '2', '--note', 'the rate shows', '--by', 'tester']);
}));
