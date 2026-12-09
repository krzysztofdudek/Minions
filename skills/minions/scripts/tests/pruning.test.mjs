import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { localDay } from '../lib/util.mjs';

function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  e.ok(['add', 'the tax line on screen', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '5', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'release notes of 2.2.0', '--tag', 'release:2.2.0', '--c', '[see] written', '--words', 'w']);
}

const reached = (e, x) => e.json(['show', x]).reaches;

test('a pruning records what is out, the reason, the owner\'s words, the day and an optional until, and the record reads it back', withEnv({ git: false }, (e) => {
  tree(e);
  const out = e.ok(['prune', '2', 'rounding the tax per line', '--why', 'the client rounds once per invoice', '--until', '2099-01-01', '--words', 'nie zaokrąglamy per linia']);
  assert.match(out, /^X1 recorded: rounding the tax per line is out of requirement 2 \(the tax per line\), which stays agreed and at work · why: the client rounds once per invoice · until 2099-01-01$/m);
  const x1 = e.json(['show', 'X1']);
  assert.equal(x1.label, 'X1');
  assert.equal(x1.kind, 'situation');
  assert.equal(x1.what, 'rounding the tax per line');
  assert.equal(x1.why, 'the client rounds once per invoice');
  assert.equal(x1.by, 'owner');
  assert.equal(x1.words, 'nie zaokrąglamy per linia');
  assert.equal(x1.day, localDay());
  assert.deepEqual(x1.on, { card: 2 });
  assert.deepEqual(x1.until, { day: '2099-01-01' });
  assert.equal(x1.inForce, true);
  const shown = e.ok(['show', 'X1']);
  for (const line of ['X1 · pruned situation: rounding the tax per line', 'on: requirement 2 (the tax per line), and everything under it: only this situation is out, the branch stays agreed and at work', 'why: the client rounds once per invoice', `by owner ("nie zaokrąglamy per linia") on ${localDay()}`, 'until 2099-01-01', 'in force']) assert.ok(shown.split('\n').includes(line), `${line}\n${shown}`);

  e.ok(['prune', 'tag:feature:y', 'credit notes in another currency', '--why', 'only one currency is sold', '--until', 'the client opens a shop abroad', '--words', 'jedna waluta']);
  assert.deepEqual(e.json(['show', 'X2']).until, { words: 'the client opens a shop abroad' });
  assert.match(e.ok(['show', 'X2']), /^until "the client opens a shop abroad" \(only shown: nothing ends it but the owner's words\)$/m);
  e.ok(['prune', '4', 'a total per page', '--why', 'one total is enough', '--until', '6', '--words', 'jedna suma']);
  assert.deepEqual(e.json(['show', 'X3']).until, { card: 6 });
  e.ok(['prune', '6', 'a printed credit note', '--why', 'nobody prints', '--until', 'feature:x', '--words', 'bez druku']);
  assert.deepEqual(e.json(['show', 'X4']).until, { tag: 'feature:x' });
  e.ok(['prune', '5', 'credit notes for gifts', '--why', 'gifts are free', '--words', 'bez prezentów']);
  assert.equal(e.json(['show', 'X5']).until, null);

  assert.deepEqual(e.json(['list', 'prunings']).prunings.map((p) => [p.label, p.what]), [['X1', 'rounding the tax per line'], ['X2', 'credit notes in another currency'], ['X3', 'a total per page'], ['X4', 'a printed credit note'], ['X5', 'credit notes for gifts']]);
  const r = e.run(['prune', '--branch', '2', 'something', '--words', 'w']);
  assert.equal(r.code, 1);
  assert.match(r.err, /a pruning keeps its reason/);
  const noWords = e.run(['prune', '--branch', '3', 'something', '--why', 'because']);
  assert.equal(noWords.code, 1, 'nothing hangs under card 3: no change above to propose');
  assert.match(noWords.err, /a pruning is the owner's: it needs his exact words/);
  assert.match(e.ok(['prune', '--branch', '2', 'something', '--why', 'because']), /^C1 proposed: prune "something" out of requirement 2 \(the tax per line\) \(why: because\)\. Nothing of it holds until it is applied/m, 'card 3 hangs under requirement 2');
  assert.equal(e.events().filter((x) => x.do === 'prune').length, 5);
}));

test('a pruning on a branch reaches every requirement and card under it, and nothing outside it', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '--branch', '2', 'rounding per line', '--why', 'per invoice', '--words', 'tnij']);
  assert.deepEqual(reached(e, 'X1'), [2, 3]);
  assert.deepEqual(e.json(['show', '3']).pruned, ['X1']);
  for (const no of ['1', '4', '5', '6', '7']) assert.deepEqual(e.json(['show', no]).pruned, [], `card ${no} stands outside the branch of requirement 2`);

  e.ok(['prune', '--branch', 'tag:feature:x', 'invoices for companies abroad', '--why', 'the shop sells at home', '--words', 'tylko kraj']);
  assert.deepEqual(reached(e, 'X2'), [1, 2, 3, 4], 'the cards cut from a requirement under the tag hang under the tag too');
  assert.deepEqual(e.json(['show', '6']).pruned, []);
  assert.deepEqual(e.json(['show', '7']).pruned, [], 'the release above the tag is outside the branch');

  e.ok(['prune', '--branch', 'release:2.2.0', 'a second release this year', '--why', 'one is enough', '--words', 'jedno wydanie']);
  assert.deepEqual(reached(e, 'X3'), [1, 2, 3, 4, 5, 6, 7]);

  e.ok(['add', 'a tax line for a discount', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  assert.deepEqual(e.json(['show', '8']).pruned, ['X1', 'X2', 'X3'], 'a card filed later under the branch is reached as well');

  const t = e.ok(['requirements']);
  assert.match(t, /^tag release:2\.2\.0\n {2}X3 pruned branch: a second release this year \(why: one is enough\)\n {2}tag feature:x\n {4}X2 pruned branch: invoices for companies abroad \(why: the shop sells at home\)\n {4}1 · invoices show the tax · requirement, pruned by X2 X3\n {6}2 · the tax per line · requirement, pruned by X1 X2 X3\n {8}X1 pruned branch: rounding per line \(why: per invoice\)\n/m);
  assert.match(e.ok(['show', '2']), /^requirement: pruned by X1 X2 X3 · /m);
}));

test('lifting a pruning without the owner\'s words never lifts it: refused, or a change above that waits for him; his words lift it', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '--branch', '2', 'rounding per line', '--why', 'per invoice', '--words', 'tnij']);
  const owner = e.run(['prune', 'lift', 'X1', '--by', 'owner']);
  assert.equal(owner.code, 1, owner.all);
  assert.match(owner.err, /does not make an act the owner's: it needs his exact words/);
  for (const args of [['prune', 'lift', 'X1', '--why', 'the client changed his mind'], ['prune', 'lift', 'X1', '--by', 'lead']]) assert.match(e.ok(args), /^C\d proposed: lift X1, so that "rounding per line" is no longer out of requirement 2 \(the tax per line\)\. Nothing of it holds until it is applied/m);
  const session = e.run(['change', 'apply', 'C1', '--note', 'nothing changes for him']);
  assert.equal(session.code, 1, session.all);
  assert.match(session.err, /C1 is the owner's: it lifts a pruning, which alters what he gets/);
  e.ok(['prune', '--branch', '4', 'a total per page', '--why', 'one total', '--words', 'jedna']);
  const leaf = e.run(['prune', 'lift', 'X2']);
  assert.equal(leaf.code, 1, 'nothing hangs under card 4: no change above to propose');
  assert.match(leaf.err, /lifting X2 is the owner's: it needs his exact words/);
  assert.equal(e.events().filter((x) => x.do === 'prune.lift').length, 0);
  e.ok(['prune', 'lift', 'X2', '--words', 'jednak']);
  assert.equal(e.json(['show', 'X1']).inForce, true);
  assert.match(e.ok(['prune', 'lift', 'X1', '--words', 'wracamy do tego']), /^X1 lifted: rounding per line is no longer out of requirement 2 \(the tax per line\)$/m);
  const x1 = e.json(['show', 'X1']);
  assert.equal(x1.inForce, false);
  assert.deepEqual([x1.lifted.by, x1.lifted.words], ['owner', 'wracamy do tego']);
  assert.deepEqual(e.json(['show', '3']).pruned, []);
  assert.deepEqual(e.json(['list', 'prunings']).prunings, []);
  assert.equal(e.json(['list', 'prunings', '--all']).prunings.length, 2);
  assert.match(e.run(['prune', 'lift', 'X1', '--words', 'again']).err, /X1 is lifted already/);
}));
