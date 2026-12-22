import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const SENTENCE = 'all of billing is there, ticked';

function billing(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'billing', '--words', 'agreed']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'billing', '--words', 'agreed']);
  e.ok(['add', 'invoices go out by e-mail', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'billing/mail', '--words', 'agreed']);
  e.ok(['add', 'the login remembers the user', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'login', '--words', 'agreed']);
}

test('one sentence ticks a selector of requirements as one act of the owner, naming every requirement it covered', withEnv({ git: false }, (e) => {
  billing(e);
  const said = e.ok(['tick', '--select', 'kind:requirement area:billing', '--words', SENTENCE]);
  assert.match(said, /^ticked as one act of yours, 3 cards of the selector "kind:requirement area:billing": 1 2 3$/m);

  const ticks = e.events().filter((x) => x.do === 'tick');
  assert.equal(ticks.length, 1, 'one act in the record, not one per requirement');
  assert.equal(ticks[0].by, 'owner');
  assert.equal(ticks[0].words, SENTENCE);
  assert.equal(ticks[0].select, 'kind:requirement area:billing');
  const ids = ticks[0].cards;
  assert.equal(ids.length, 3);

  for (const no of ['1', '2', '3']) assert.equal(e.json(['show', no]).stage, 'delivered', `requirement ${no} is delivered by the one tick`);
  assert.equal(e.json(['show', '4']).stage, 'agreed', 'a requirement outside the selector stays as it was');

  const words = e.json(['owner']).words.filter((w) => w.words === SENTENCE);
  assert.equal(words.length, 1, 'the owner\'s words list shows the sentence once');
  assert.equal(words[0].what, 'tick');
  assert.deepEqual(words[0].covered, ['1', '2', '3']);
}));

test('a list of cards is ticked as one act too, and a set with a card that cannot be ticked records nothing', withEnv({ git: false }, (e) => {
  billing(e);
  e.ok(['add', 'paper invoices', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'billing', '--plain', 'Paper invoices would go by post, so a customer without e-mail gets his.']);
  const refused = e.run(['tick', '1,2,5', '--words', SENTENCE]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /the set cannot be ticked as one act: requirement 5 waits in /);
  assert.equal(e.events().filter((x) => x.do === 'tick').length, 0, 'nothing is recorded');
  assert.match(e.run(['tick', '--select', 'kind:requirement area:billing', '--words', SENTENCE]).err, /requirement 5 waits in /, 'a selector reaching a proposal is refused whole');

  e.ok(['tick', '1-2', '--words', 'these two are done']);
  const ticks = e.events().filter((x) => x.do === 'tick');
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].cards.length, 2);
  assert.equal(e.json(['show', '1']).stage, 'delivered');
  assert.equal(e.json(['show', '2']).stage, 'delivered');
  assert.equal(e.json(['show', '3']).stage, 'agreed');
  assert.match(e.run(['tick', '1,2', '3', '--words', 'w']).err, /no criterion number goes with it/);
  assert.match(e.run(['tick', '--select', 'colour:red', '--words', 'w']).err, /selector colour:red means nothing/);
}));

test('accept takes a selector and records one act of the owner for the whole set', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const plain = 'The customer would see this on his invoice.';
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--area', 'billing', '--plain', plain]);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--area', 'billing', '--plain', plain]);
  e.ok(['add', 'the login remembers the user', '--kind', 'requirement', '--area', 'login', '--plain', plain]);
  e.ok(['accept', '--select', 'kind:requirement area:billing', '--words', 'billing is agreed']);
  const acts = e.events().filter((x) => x.do === 'card.accept' && x.by === 'owner');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].cards.length, 2);
  assert.equal(e.json(['show', '1']).stage, 'agreed');
  assert.equal(e.json(['show', '2']).stage, 'agreed');
  assert.equal(e.json(['show', '3']).stage, 'proposed');
  assert.deepEqual(e.json(['owner']).words.find((w) => w.words === 'billing is agreed').covered, ['1', '2']);
}));

test('a named group of proposed prunings is put in force by one sentence, recorded as one act of the owner', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['prune', '1', 'paper invoices', '--why', 'every customer has e-mail', '--group', 'paper', '--by', 'lead']);
  e.ok(['prune', '2', 'paper credit notes', '--why', 'every customer has e-mail', '--group', 'paper', '--by', 'lead']);
  e.ok(['prune', '1', 'invoices in dollars', '--why', 'one currency', '--by', 'lead']);
  assert.match(e.ok(['show', 'X1']), /^group: paper \(X1 X2\); the owner's words put the whole group in force: .*prune --group paper --words "…"$/m);
  assert.equal(e.json(['show', 'X2']).group, 'paper');

  const said = e.ok(['prune', '--group', 'paper', '--words', 'no paper at all']);
  assert.match(said, /^in force as one act of yours, 2 prunings of the group paper: X1 X2$/m);
  const acts = e.events().filter((x) => x.do === 'prune.accept');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].prunings.length, 2);
  assert.equal(acts[0].group, 'paper');
  assert.equal(e.json(['show', 'X1']).inForce, true);
  assert.equal(e.json(['show', 'X2']).inForce, true);
  assert.equal(e.json(['show', 'X3']).proposed, true, 'a pruning outside the group stays proposed');
  const group = e.json(['owner']).words.find((w) => w.words === 'no paper at all');
  assert.deepEqual([group.what, group.covered], ['pruning put in force', ['X1', 'X2']], 'one act, in plain words, naming both prunings');
  assert.match(e.run(['prune', '--group', 'paper', '--words', 'again']).err, /none waits for your words/);
  assert.match(e.run(['prune', '--group', 'nothing', '--words', 'w']).err, /no pruning is in the group nothing/);
}));

test('several prunings named together are put in force as one act', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['prune', '1', 'paper invoices', '--why', 'e-mail', '--by', 'lead']);
  e.ok(['prune', '1', 'invoices in dollars', '--why', 'one currency', '--by', 'lead']);
  assert.match(e.ok(['prune', 'X1', 'X2', '--words', 'both out']), /^in force as one act of yours, 2 prunings: X1 X2$/m);
  assert.equal(e.events().filter((x) => x.do === 'prune.accept').length, 1);
  assert.match(e.run(['prune', 'X1', 'extra', '--words', 'tak']).err, /prune X1 takes only the owner's words/);
}));

test('the selector part state:agreed ticks the agreed requirements of a selector and lists those it leaves out', withEnv({ git: false }, (e) => {
  billing(e);
  e.ok(['add', 'invoices show the currency', '--kind', 'requirement', '--area', 'billing', '--c', '[owner] shown', '--doc', '-', '--words', 'agreed'], { input: '# Currency\nPLN.\n' });
  e.ok(['edit', '5', '--doc', '-'], { input: '# Currency\nEUR.\n' });
  e.ok(['add', 'paper invoices', '--kind', 'requirement', '--c', '[owner] it pleases him', '--area', 'billing', '--plain', 'Paper invoices would go by post, so a customer without e-mail gets his.']);

  const refused = e.run(['tick', '--select', 'kind:requirement area:billing', '--words', SENTENCE]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /requirement 5 changed since agreed/);
  assert.match(refused.err, /requirement 6 waits in /);
  assert.match(refused.err, /add state:agreed to the selector/, 'the refusal names the selector part');
  assert.equal(e.events().filter((x) => x.do === 'tick').length, 0, 'nothing is recorded');

  const said = e.ok(['tick', '--select', 'kind:requirement area:billing state:agreed', '--words', SENTENCE]);
  assert.match(said, /^ticked as one act of yours, 3 cards of the selector "kind:requirement area:billing state:agreed": 1 2 3$/m);
  assert.match(said, /^left out, not agreed: requirement 5 changed since agreed: agree it again first$/m);
  assert.match(said, /^left out, not agreed: requirement 6 waits in .*: the owner agrees it first$/m);
  const ticks = e.events().filter((x) => x.do === 'tick');
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].cards.length, 3);
  for (const no of ['1', '2', '3']) assert.equal(e.json(['show', no]).stage, 'delivered', `requirement ${no} is delivered by the one tick`);
  assert.equal(e.json(['show', '6']).stage, 'proposed', 'the one left out stays as it was');
  assert.match(e.run(['tick', '--select', 'state:paid', '--words', 'w']).err, /selector state:paid means nothing/);
}));
