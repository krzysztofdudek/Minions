import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';
const ruleTexts = (e, card) => e.json(['rules', card]).rules.map((r) => r.text);

// taken out of tracing, the board accepts a card under a requirement with no criteria, or under none, as before
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  e.ok(['add', 'the tax line on screen', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '4', '--c', '[see] shown', '--words', 'w']);
}

test('a requirement hangs under a tag or another requirement, and rules and prunings reach everything under it', withEnv({ git: false }, (e) => {
  tree(e);
  assert.match(e.ok(['show', '1']), /^hangs under: tag feature:x$/m);
  assert.match(e.ok(['show', '2']), /^hangs under: requirement 1 \(invoices show the tax\)$/m);
  e.ok(['add', 'a requirement on its own', '--kind', 'requirement', '--words', 'agreed']);
  assert.match(e.ok(['show', '6']), /^hangs under: the top of the tree$/m);
  assert.equal(e.ok(['requirements']), [
    'tag release:2.2.0',
    '  tag feature:x',
    '    1 · invoices show the tax · requirement, agreed',
    '      2 · the tax per line · requirement, agreed',
    '        3 · the tax line on screen · ready',
    '  tag feature:y',
    '    4 · credit notes · requirement, agreed',
    '      5 · a credit note screen · ready',
    '6 · a requirement on its own · requirement, agreed',
    '',
  ].join('\n'));
  assert.deepEqual(e.json(['requirements', 'feature:y']).tree, [{ tag: 'feature:y', prunings: [], children: [{ card: 4, title: 'credit notes', kind: 'requirement', stage: 'agreed', column: 'agreed', pruned: [], prunings: [], delivery: { by: null, delivered: null, notMet: null, tests: [] }, children: [{ card: 5, title: 'a credit note screen', kind: 'task', stage: null, column: 'ready', pruned: [], prunings: [], delivery: null, children: [] }] }] }]);

  e.ok(['decide', 'feature x keeps its flag', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'the release keeps its api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'the tax is rounded once', '--scope', 'card:1', '--words', 'his word']);
  e.ok(['decide', 'lines show the rate', '--scope', 'card:2', '--words', 'his word']);
  assert.deepEqual(ruleTexts(e, '3'), ['the release keeps its api', 'feature x keeps its flag', 'the tax is rounded once', 'lines show the rate'], 'a card cut from a requirement under a tag gets the rules of the tag, of every requirement above it and of its own');
  assert.deepEqual(ruleTexts(e, '5'), ['the release keeps its api'], 'a card on another branch gets only the rules above both');

  e.ok(['prune', '--branch', 'feature:x', 'invoices abroad', '--why', 'sold at home', '--words', 'tylko kraj']);
  e.ok(['prune', '--branch', '2', 'rounding per line', '--why', 'per invoice', '--words', 'tnij']);
  assert.deepEqual(e.json(['show', 'X1']).reaches, [1, 2, 3]);
  assert.deepEqual(e.json(['show', 'X2']).reaches, [2, 3]);
  assert.deepEqual(e.json(['show', '5']).pruned, []);
}));

test('a requirement is proposed, agreed, delivered or pruned', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', PLAIN, '--c', '[owner] the tax is right']);
  assert.equal(e.json(['show', '1']).stage, 'proposed');
  assert.match(e.ok(['show', '1']), /^requirement: proposed · /m);
  e.ok(['accept', '1', '--words', 'agreed with the client']);
  assert.equal(e.json(['show', '1']).stage, 'agreed');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · /m);
  e.ok(['tick', '1', '--words', 'delivered, I saw it']);
  assert.equal(e.json(['show', '1']).stage, 'delivered');
  assert.match(e.ok(['show', '1']), /^requirement: delivered · /m);
  e.ok(['add', 'credit notes show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['prune', '--branch', '2', 'all of it', '--why', 'no credit notes are issued', '--words', 'bez not']);
  assert.equal(e.json(['show', '2']).stage, 'pruned');
  assert.match(e.ok(['show', '2']), /^requirement: pruned by X1 · /m);
  assert.match(e.ok(['requirements']), /^2 · credit notes show the tax · requirement, pruned by X1$/m);
  e.ok(['prune', 'lift', 'X1', '--words', 'jednak tak']);
  assert.equal(e.json(['show', '2']).stage, 'agreed');
}));

test('a card with no requirement is treated as its own requirement, its criteria its boundary', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['add', 'a lone task', '--c', '[see] the export opens', '--c', '[owner] the old export still works', '--words', 'w']);
  assert.equal(e.ok(['requirements', '6']), 'card 6 came from no requirement: it is its own requirement (agreed), and its criteria are its boundary:\n  1. [see] the export opens\n  2. [owner] the old export still works\n');
  assert.deepEqual(e.json(['requirements', '6']), { card: 6, own: true, stage: 'agreed', pruned: [], criteria: ['[see] the export opens', '[owner] the old export still works'] });
  assert.equal(e.json(['show', '6']).ownRequirement, true);
  assert.equal(e.json(['show', '3']).ownRequirement, false);
  assert.match(e.ok(['requirements', '3']), /^card 3 hangs under requirement 2 \(the tax per line\), requirement 1 \(invoices show the tax\): /m);
  assert.match(e.ok(['requirements']), /^1 card came from no requirement: each is its own requirement, its criteria its boundary$/m);

  e.ok(['decide', 'the export stays a csv', '--scope', 'card:6', '--words', 'his word']);
  e.ok(['prune', '--branch', '6', 'an excel export', '--why', 'csv is enough', '--words', 'tylko csv']);
  assert.deepEqual(ruleTexts(e, '6'), ['the export stays a csv']);
  assert.equal(e.json(['show', '6']).stage, 'pruned');
  e.ok(['add', 'the export of credit notes', '--from', '6', '--c', '[see] it opens', '--words', 'w']);
  assert.deepEqual(e.json(['show', '7']).pruned, ['X1'], 'what is cut from such a card hangs under it as under a requirement');
  assert.deepEqual(ruleTexts(e, '7'), ['the export stays a csv']);
  assert.deepEqual(e.json(['show', '3']).pruned, []);
}));
