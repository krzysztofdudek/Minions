import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, agreedBySession } from './helpers.mjs';

const stage = (e, no) => e.json(['show', String(no)]).stage;

// 1 is the owner's top; under it the session agreed 2 and 3 below 2, as an older board's record holds, and 4 by his words; 5 is work cut from 2
function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=true']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] the tax is shown', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--c', '[run] each line has its tax', '--plain', 'Each line of an invoice shows its own tax.']);
  agreedBySession(e, 2);
  e.ok(['add', 'the tax rounded per line', '--kind', 'requirement', '--from', '2', '--c', '[see] rounded', '--plain', 'The tax of each line is rounded.']);
  agreedBySession(e, 3);
  e.ok(['add', 'the tax in words', '--kind', 'requirement', '--from', '1', '--c', '[see] written out', '--plain', 'The tax is written out in words.', '--words', 'tak']);
  e.older(['add', 'the tax line on screen', '--from', '2', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['probe', '2', '--test', 'each line taxed', '--criterion', '1']);
}

test('requirements --demote turns every requirement agreed without the owner\'s words to proposed, in its place with its children, tests and cards, and lists them', withEnv({}, (e) => {
  board(e);
  assert.deepEqual([1, 2, 3, 4].map((no) => stage(e, no)), ['agreed', 'agreed', 'agreed', 'agreed']);
  const writer = e.events()[0].id.split('.')[0];
  const agent = e.run(['requirements', '--demote'], { env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } });
  assert.equal(agent.code, 1, 'an agent turns nothing');

  const out = e.ok(['requirements', '--demote']);
  assert.match(out, /^turned to proposed: 2 requirements agreed without the owner's words; each keeps its place, children, tests and cards$/m);
  assert.match(out, /^2 · the tax per line · was agreed, agreed by lead \(the session\) · under requirement 1 \(invoices show the tax\)$/m);
  assert.match(out, /^3 · the tax rounded per line · was agreed, agreed by lead \(the session\) · under requirement 2 \(the tax per line\)$/m);
  assert.doesNotMatch(out, /^[14] · /m, 'what his words agreed stays agreed');
  assert.deepEqual([1, 2, 3, 4].map((no) => stage(e, no)), ['agreed', 'proposed', 'proposed', 'agreed']);

  const three = e.json(['requirements', '2']).tree[0];
  assert.equal(three.card, 2);
  assert.deepEqual(three.children.map((c) => c.card).sort(), [3, 5], 'its child requirement and its card still hang under it');
  assert.equal(e.json(['show', '5']).column, 'ready', 'the card cut from it stays as it was');
  assert.match(e.ok(['show', '2']), /its tests "each line taxed" of fast/, 'it still names its test');
  assert.match(e.ok(['show', '2']), /^proposed again on \d{4}-\d{2}-\d{2}: it was agreed by lead without the owner's words, and waits for his yes$/m);

  assert.match(e.ok(['requirements', '--demote']), /^every agreed requirement carries the owner's words; nothing is recorded$/m);
}));
