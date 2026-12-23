import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, ruledByLead } from './helpers.mjs';

import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const card = (e, no) => e.json(['show', String(no)]);
const count = (e) => e.events().length;
const PLAIN = 'The prices of the three suppliers stand side by side.';
const NOTE = ['--result', 'record', '--c', '[see] each price has its source', '--plain', PLAIN];

// 1 the shop holds 2 invoices and 3 receipts; card 4 builds receipts
function tree(e, init = []) {
  e.ok(['init', 'a shop that sells', ...init, ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints']);
  e.older(['add', 'print the footer', '--from', '3', '--plain', 'A footer.', '--c', '[see] the footer prints', ...words]);
}

const refused = (e, args, what) => {
  const before = count(e);
  const r = e.run(args);
  assert.equal(r.code, 1, args.join(' '));
  assert.match(r.err, what);
  assert.equal(count(e), before, `${args.join(' ')} records nothing`);
  return r.err;
};

test('a card that becomes a matter gives no requirement a line in the release note', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'print the totals', '--from', '4', '--plain', 'Totals.', '--c', '[see] the totals print', ...words]);
  e.ok(['done', '4', '5', '--note', 'printed']);
  const cards = () => e.json(['release', '0.1.0']).leaves.map((x) => [x.no, x.cards]);
  assert.deepEqual(cards(), [[3, [4, 5]]]);
  owner(e, ['edit', '5', '--result', 'record']);
  assert.deepEqual(cards(), [[3, [4]]]);
  assert.doesNotMatch(e.ok(['release', '0.1.0']), /print the totals/);
}));

test('a matter an agent filed waits for the owner\'s yes under any intake and any rule of the lead, and an accept without his words is refused', withEnv({}, (e) => {
  tree(e);
  ruledByLead(e, 'every task goes into work', ['all'], { accepts: 'kind:task' });
  assert.match(e.ok(['add', 'a note of prices', ...NOTE]), /^5 ideas \(waits for the owner: .* accept 5 --words "…"\)$/m);
  e.ok(['add', 'a mock of the till', '--result', 'show', '--from', '4', '--c', '[see] shown', '--plain', PLAIN]);
  e.ok(['add', 'call the supplier', '--for', 'owner', '--plain', PLAIN, '--why', 'the price']);
  e.ok(['add', 'a note of rents', ...NOTE, '--by', 'agentA']);
  assert.deepEqual([5, 6, 7, 8].map((no) => [card(e, no).column, card(e, no).accepted ?? null]), [['ideas', null], ['ideas', null], ['owner', null], ['ideas', null]]);
  assert.match(e.ok(['show', '6']), /held by: the owner: a matter an agent filed waits for his yes/, 'work he commissioned does not let its matter in');
  assert.match(e.ok(['owner']), /^2\. 6 .*accept 6 --words/m, 'it stands on his list');
  assert.doesNotMatch(e.ok(['next']), /accept [5-8] --note/);

  for (const no of ['5', '6', '7']) refused(e, ['accept', no, '--note', 'n'], new RegExp(`card ${no} is a matter, work that does not change the product, filed by an agent: only the owner's yes, or a rule of his own words that selects it, takes it in; nothing is recorded\\n.*accept ${no} --words`));
  refused(e, ['accept', '5', '6'], /cards 5 6 are matters/);
  refused(e, ['accept', '8', '--note', 'n'], /card 8 is a finding an agent filed/);
  owner(e, ['accept', '5', '6', '7', '8']);
  assert.deepEqual([5, 6, 7, 8].map((no) => card(e, no).column), ['ready', 'ready', 'owner', 'ready']);
  assert.ok(fold(e.events()).find('card', 7).accepted);
}));

test('product work that went in without the owner\'s words becomes a matter only with them', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  ruledByLead(e, 'every task goes into work', ['all'], { accepts: 'kind:task' });
  e.ok(['add', 'a page', '--c', '[see] ok', '--plain', PLAIN]);
  assert.equal(card(e, 1).column, 'ready');
  for (const how of [['--result', 'record'], ['--for', 'owner']]) refused(e, ['edit', '1', ...how], /card 1 went into work without the owner's words, and a matter takes his yes or a rule of his own words/);
  owner(e, ['edit', '1', '--result', 'record']);
  assert.equal(card(e, 1).column, 'ready');
}));


test('a matter the lead filed waits also on a replay without its mark: no open intake lets one in', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', 'a note of prices', ...NOTE]);
  const events = e.events();
  assert.equal(fold(events).find('card', 1).accepted, null);
  assert.equal(fold(events.map(({ matter, ...x }) => x)).find('card', 1).accepted, null);
}));
