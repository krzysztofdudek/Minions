import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const TAX = '# Tax\nThe rate is 23%.\n';
const NEW_TAX = '# Tax\nThe rate is 8%.\n';

test('agreeing a requirement pins its document; an agent\'s change to it with cards under it waits as a change above while the earlier text holds, and applied on the owner\'s yes it is the agreed text, which marks no card and frees those not started', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows it', '--doc', '-', '--words', 'agreed'], { input: TAX });
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  assert.doesNotMatch(e.ok(['show', '1']), /changed since agreed/);
  assert.doesNotMatch(e.ok(['next']), /requirement 1/);

  const proposed = e.ok(['edit', '1', '--doc', '-'], { input: NEW_TAX });
  assert.match(proposed, /^C1 proposed: the document of requirement 1 \(invoices show the tax\)\. Nothing of it holds until it is applied: the earlier text holds meanwhile$/m);
  assert.match(proposed, /^C1 touches 0 requirements, 0 cards in work and 0 checks; 2 other cards hang under it$/m);
  let show = e.ok(['show', '1']);
  assert.doesNotMatch(show, /changed since agreed/);
  assert.match(show, /^a change waits: C1, the document of requirement 1 \(invoices show the tax\); the agreed text holds until it is applied \(minions show C1\)$/m);
  assert.match(e.ok(['show', '1', '--doc']), /The rate is 23%\./);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  assert.match(e.ok(['show', 'C1']), /^it would read:\n(?: {2}.*\n)* {2}- The rate is 23%\.\n {2}\+ The rate is 8%\.$/m);
  const worker = e.run(['change', 'apply', 'C1', '--by', 'w1']);
  assert.equal(worker.code, 1, worker.all);
  assert.match(worker.err, /w1 proposes changes and never applies one/);

  assert.match(e.ok(['change', 'apply', 'C1', '--words', 'the new rate holds']), /^C1 applied$/m);
  show = e.ok(['show', '1']);
  assert.doesNotMatch(show, /changed since agreed|a change waits/);
  assert.match(e.ok(['show', '1', '--doc']), /The rate is 8%\./);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  assert.doesNotMatch(e.ok(['next']), /requirement 1|card 2 /);
  e.ok(['dispatch', '3', '--here']);

  e.ok(['add', 'invoices show the currency', '--kind', 'requirement', '--c', '[see] shown', '--doc', '-', '--words', 'agreed'], { input: '# Currency\nPLN.\n' });
  assert.match(e.ok(['edit', '4', '--doc', '-'], { input: '# Currency\nEUR.\n' }), /^4 edited: doc · 4 agreed \(owner\) · changed since agreed · /m, 'nothing hangs under it: the change holds as changed since agreed');
  e.ok(['add', 'the currency line', '--from', '4', '--c', '[see] ok', '--words', 'w']);
  show = e.ok(['show', '4']);
  assert.match(show, /^requirement: agreed · changed since agreed · 1 card came from it: 0 done, 0 with a proof the tool saw$/m);
  assert.match(show, /^changed since agreed: its cards not started wait until the owner agrees it again \(minions accept 4 --words "…"\)\n {2}- PLN\.\n {2}\+ EUR\.$/m);
  assert.match(e.ok(['show', '5']), /^blocked by: requirement 4, changed since agreed$/m);
  const d = e.run(['dispatch', '5', '--here']);
  assert.equal(d.code, 1, d.all);
  assert.match(d.err, /card 5 is blocked by requirement 4, changed since agreed/);
  assert.match(e.ok(['next']), /requirement 4 changed since agreed: its cards not started wait until the owner agrees it again +→ minions show 4/);
  const state = e.json(['board']).requirements.find((r) => r.no === 4);
  assert.deepEqual([state.changed, state.diff, state.cut.map((c) => c.no)], [true, ['- PLN.', '+ EUR.'], [5]]);
  const agentAccepts = e.run(['accept', '4', '--by', 'lead']);
  assert.equal(agentAccepts.code, 1, agentAccepts.all);
  assert.match(e.ok(['accept', '4', '--words', 'euro']), /^agreed again 4: its title, plain line, criteria and document as they read now are the agreed text; its cards not started are free/m);
  assert.doesNotMatch(e.ok(['show', '4']), /changed since agreed/);
  assert.doesNotMatch(e.ok(['show', '5']), /blocked by/);
  assert.doesNotMatch(e.ok(['next']), /requirement 4/);
}));

test('a requirement is delivered once each of its own criteria is proven on the target, whatever cards were cut for it, and its line says what it still lacks; a change of a criterion undoes it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'agreed', 'its cards are done and none of its own criteria is proven');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 1 card came from it, all done · its own criteria not proven on the target: 0 of 2 met \(not met: 1, 2\) · no test of its own: \[run\] 1$/m, 'a green run of the whole suite proves no [run] criterion of a requirement');
  e.ok(['probe', '1', 'node -e "process.exit(0)"', '--criterion', '1']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · its own criteria not proven on the target: 1 of 2 met \(not met: 2\)$/m);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  const show = e.ok(['show', '1']);
  assert.match(show, /^requirement: delivered · its own criteria proven on the target on \d{4}-\d{2}-\d{2}(?: at [0-9a-f]{7})? · 1 card came from it, all done$/m);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: its test P1 green on the target at [0-9a-f]{7} \(R\d+\)$/m);
  assert.equal(e.json(['board']).requirements[0].delivered_by, 'proof');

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

test("the owner's tick on a requirement as a whole meets its [owner] criteria and no other", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--c', '[owner] the layout pleases him', '--c', '[owner] the accountant takes it', '--words', 'agreed']);
  const agent = e.run(['tick', '1', '--by', 'lead']);
  assert.equal(agent.code, 1, agent.all);
  e.ok(['tick', '1', '--words', 'both are fine']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .*its own criteria not proven on the target: 2 of 3 met \(not met: 1\)$/m);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['add', 'invoices look right', '--kind', 'requirement', '--c', '[owner] the layout pleases him', '--words', 'agreed']);
  assert.match(e.ok(['show', '2']), /^requirement: agreed · nothing cut from it yet · waits for the owner's tick: 0 of 1 met \(his: 1\)$/m);
  assert.match(e.run(['gate']).out, /^not delivered, holding nothing: 1 requirement$/m);
  e.ok(['tick', '2', '--words', 'it does']);
  assert.equal(e.json(['show', '2']).column, 'delivered', 'his criteria alone are met by his tick, with no card cut for it');

  e.ok(['add', 'invoices are nice', '--kind', 'requirement', '--words', 'agreed']);
  assert.match(e.ok(['show', '3']), /^requirement: agreed · nothing cut from it yet · no criterion of its own: nothing says when it is delivered$/m);
  assert.equal(e.run(['tick', '3', '--words', 'they are']).code, 1);
}));

test('the agreed text is the title, the plain line, the criteria and the document: an agent changing any of them on a requirement with cards under it waits as a change above, which on the owner\'s yes agrees the new text; the owner\'s own edit agrees the new text at once', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['add', 'invoices show the tax in every country', '--kind', 'requirement', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax tests pass', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);

  assert.match(e.ok(['edit', '1', '--title', 'invoices show the tax in Poland']), /^C1 proposed: the title of requirement 1 /m);
  let show = e.ok(['show', '1']);
  assert.doesNotMatch(show, /changed since agreed/);
  assert.match(e.ok(['show', 'C1']), /^it would read:\n {2}- title: invoices show the tax in every country\n {2}\+ title: invoices show the tax in Poland$/m);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  e.ok(['change', 'apply', 'C1', '--words', 'Poland only']);
  show = e.ok(['show', '1']);
  assert.match(show, /^requirement: agreed · /m);
  assert.match(show, /^1 · invoices show the tax in Poland$/m);

  for (const [n, args, part] of [[2, ['--plain', 'Only Polish invoices show the tax.'], 'plain line'], [3, ['--replace-c', '[run:full] the tax tests pass'], 'criteria']]) {
    assert.match(e.ok(['edit', '1', ...args]), new RegExp(`^C${n} proposed: the ${part} of requirement 1 `, 'm'), args.join(' '));
    assert.doesNotMatch(e.ok(['show', '1']), /changed since agreed/, args.join(' '));
    e.ok(['change', 'apply', `C${n}`, '--words', 'yes']);
  }
  assert.match(e.ok(['show', '1']), /^ {2}1\. pending: \[run:full\] the tax tests pass: no test of its own: minions probe 1 "<a command that runs only its test>" --criterion 1, or minions probe 1 --test "<test name>" --criterion 1$/m);

  e.ok(['edit', '1', '--doc', '-', '--words', 'credit notes too'], { input: 'Credit notes show the tax too.\n' });
  show = e.ok(['show', '1']);
  assert.doesNotMatch(show, /changed since agreed/);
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

test('a delivered requirement made stale by a change above and agreed again with its own text unchanged stays delivered; agreed again with a new text it waits for a new tick', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[owner] the total is right', '--words', 'agreed']);
  e.ok(['tick', '2', '--words', 'it is delivered, I checked the invoices']);
  e.ok(['edit', '1', '--plain', 'Every document adds up.', '--words', 'every document adds up']);
  assert.match(e.ok(['show', '2']), /^requirement: stale · /m);
  e.ok(['accept', '2', '--words', 'still true']);
  assert.match(e.ok(['show', '2']), /^delivered · /m);
  assert.match(e.ok(['show', '2']), /^requirement: delivered · its own criteria proven on the target on /m);

  e.ok(['edit', '1', '--plain', 'Every invoice adds up again.', '--words', 'back to invoices']);
  e.ok(['edit', '2', '--replace-c', '[owner] the total is right with taxes']);
  e.ok(['accept', '2', '--words', 'agreed with taxes']);
  assert.match(e.ok(['show', '2']), /^agreed · /m, 'a new text agreed again waits for a new tick');
  e.ok(['tick', '2', '--words', 'checked again']);
  assert.match(e.ok(['show', '2']), /^delivered · /m);
}));
