import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const stage = (e, no) => e.json(['show', String(no)]).stage;

// 1 is the owner's top; under it the session agreed 2 and 3 below 2 in a branch he set to decide, and 4 by his words; 5 is work cut from 2
function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=true']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] the tax is shown', '--words', 'agreed']);
  e.ok(['branch', '1', 'decide', '--words', 'decyduj w tej gałęzi']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--c', '[run] each line has its tax', '--plain', 'Each line of an invoice shows its own tax.']);
  e.ok(['accept', '2']);
  e.ok(['add', 'the tax rounded per line', '--kind', 'requirement', '--from', '2', '--c', '[see] rounded', '--plain', 'The tax of each line is rounded.']);
  e.ok(['accept', '3']);
  e.ok(['add', 'the tax in words', '--kind', 'requirement', '--from', '1', '--c', '[see] written out', '--plain', 'The tax is written out in words.', '--words', 'tak']);
  e.ok(['add', 'the tax line on screen', '--from', '2', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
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

test('the tree view and next show each proposed requirement under its branch as waiting for the owner, grouped by branch, and one answer agrees a branch', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the tax in two languages', '--kind', 'requirement', '--from', '4', '--c', '[see] both languages', '--plain', 'The tax in words is written in two languages.']);
  e.ok(['requirements', '--demote']);

  const tree = e.ok(['requirements']);
  assert.match(tree, /^ {2}2 · the tax per line · requirement, proposed, waits for the owner/m);
  assert.match(tree, /^ {4}3 · the tax rounded per line · requirement, proposed, waits for the owner/m);
  assert.match(tree, /^waiting for the owner's yes: 3 proposed requirements in 2 branches; one answer agrees a branch's requirements$/m);
  assert.match(tree, /^ {2}branch 2 \(the tax per line\): 2 3 {5}→ .* accept 2 3 --words "<his exact words>"$/m);
  assert.match(tree, /^ {2}branch 4 \(the tax in words\): 6 {5}→ .* accept 6 --words "<his exact words>"$/m);
  assert.deepEqual(e.json(['requirements']).waiting, [{ branch: 2, title: 'the tax per line', requirements: [2, 3] }, { branch: 4, title: 'the tax in words', requirements: [6] }]);

  const next = e.ok(['next']);
  assert.match(next, /^requirements waiting for the owner's yes: 3 proposed requirements in 2 branches; one answer agrees a branch's requirements {5}→ .* requirements$/m);
  assert.match(next, /^- branch 2 \(the tax per line\): 2 3 {5}→ .* requirements 2$/m);
  assert.match(next, /^- branch 4 \(the tax in words\): 6 {5}→ .* requirements 4$/m);
  assert.deepEqual(e.json(['next']).waiting.map((g) => g.branch), [2, 4]);

  assert.match(e.ok(['accept', '2', '3', '--words', 'tak, cała gałąź']), /^accepted 2 3: /m);
  assert.deepEqual([2, 3].map((no) => stage(e, no)), ['agreed', 'agreed']);
  assert.match(e.ok(['show', '2']), /^accepted: owner$/m);
  const after = e.ok(['next']);
  assert.match(after, /^requirements waiting for the owner's yes: 1 proposed requirement in 1 branch; /m);
  assert.doesNotMatch(after, /^- branch 2 /m);
}));
