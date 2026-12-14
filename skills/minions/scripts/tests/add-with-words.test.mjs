import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const words = ['--words', 'tak'];

// a board that traces its work: 1 the shop, 2 invoices add up (one criterion), 3 receipts print (one criterion)
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale', ...words]);
}

const count = (e) => e.events().length;
const column = (e, no) => e.json(['show', String(no)]).column;
const since = (e, before) => e.events().slice(before);

test('add with --words files the card and accepts it with those words in one step, as accept would, and refuses what accept would refuse, recording nothing then', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const done = e.ok(['add', 'print the footer', '--from', '2', '--c', '[see] the footer prints', '--plain', 'A footer.', ...words]);
  assert.match(done, /^4 ready \(owner\)$/m);
  const added = since(e, before);
  assert.deepEqual(added.map((x) => x.do), ['card.add'], 'the card is accepted in the write that files it');
  assert.deepEqual(added.map((x) => [x.by, x.words]), [['owner', 'tak']], 'it carries his words');
  assert.equal(column(e, 4), 'ready');

  const afterAdd = count(e);
  const held = e.run(['add', 'round each line', '--c', '[see] each line rounds', '--plain', 'Lines round.', ...words]);
  assert.equal(held.code, 1);
  assert.match(held.all, /the card you add has no agreed requirement behind it: work enters Ready only under a requirement it builds or keeps; nothing is recorded/);
  assert.equal(count(e), afterAdd, 'a refusal records nothing');

  e.ok(['add', 'round each line', '--c', '[see] each line rounds', '--plain', 'Lines round.']);
  assert.equal(column(e, 5), 'ideas', 'the number of the refused card was not taken');
  const refused = e.run(['accept', '5', ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /card 5 has no agreed requirement behind it: work enters Ready only under a requirement it builds or keeps; nothing is recorded/, 'accept refuses the same card for the same reason');
}));

test('add with --words leaves an idea in Ideas whatever the words say, and refuses an idea with no requirement behind it', withEnv({}, (e) => {
  tree(e);
  const refused = e.run(['add', 'a weather widget', '--kind', 'idea', '--c', '[see] weather', '--plain', 'Weather.', ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the idea you add has no agreed requirement behind it/);

  const filed = e.ok(['add', 'a receipt in colour', '--kind', 'idea', '--from', '3', '--c', '[see] colour', '--plain', 'Colour.', ...words]);
  assert.match(filed, /^4 ideas/m);
  assert.doesNotMatch(filed, /is a task now/);
  assert.equal(e.json(['show', '4']).kind, 'idea');
  assert.equal(column(e, 4), 'ideas');

  e.ok(['accept', '4', ...words]);
  assert.equal(e.json(['show', '4']).kind, 'task');
  assert.equal(column(e, 4), 'ready');
}));

test('add with --words agrees a new requirement in the same step, as accept does', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  e.ok(['add', 'refunds are paid back', '--kind', 'requirement', '--plain', 'Money comes back.', '--c', '[see] a refund is paid back', ...words]);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add']);
  assert.equal(column(e, 4), 'agreed');
}));

test('add with --words refuses a defect that names no criterion it breaks, with the way to accept it under one, and records nothing', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.run(['add', 'totals off by a cent', '--kind', 'defect', '--from', '2', '--c', '[see] totals right', '--plain', 'Totals.', ...words]);
  assert.equal(r.code, 1);
  assert.match(r.all, /the defect you add names no criterion it breaks: a defect enters work under the criterion of a text in force it breaks; nothing is recorded/);
  assert.match(r.all, /accept <card> --under <requirement>\.<criterion> --words/);
  assert.equal(count(e), before);
}));

test('add with --words files a card done in the same write, and files a defect with the probe that shows its fault in that write', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  e.ok(['add', 'print the receipt', '--from', '2', '--done', '--note', 'shipped', '--c', '[see] receipt', '--plain', 'Receipt.', ...words]);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add', 'card.done']);

  const red = e.ok(['add', 'the list jumps', '--kind', 'defect', '--from', '2', '--c', '[run] green', '--probe', 'node -e "process.exit(1)"', '--plain', 'List.', ...words]);
  assert.match(red, /^P\d+ registered: red now/m);
  assert.equal(column(e, 5), 'ready');
  assert.ok(since(e, before).some((x) => x.do === 'probe.add'), 'the probe is filed with the card');
}));

test('add with --words refuses a defect whose probe does not show its fault: no card is filed, and only the probe run stays in the record', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.run(['add', 'the menu jumps', '--kind', 'defect', '--from', '2', '--c', '[run] green', '--probe', 'node -e "process.exit(0)"', '--plain', 'Menu.', ...words]);
  assert.equal(r.code, 1);
  assert.match(r.all, /the probe passes already: it shows nothing \(R\d+\); no card is filed/);
  assert.deepEqual(since(e, before).map((x) => x.do), ['run'], 'the probe run is the only record');
  assert.equal(e.run(['show', '4']).code, 1, 'no card took the number');
}));

test('add with --words refuses a defect whose probe cannot run (exit 127): the first line says the probe shows nothing and why, and no card is filed', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.run(['add', 'the menu jumps', '--kind', 'defect', '--from', '2', '--c', '[run] green', '--probe', 'node -e "process.exit(127)"', '--plain', 'Menu.', ...words]);
  assert.equal(r.code, 1);
  assert.match(r.all.split('\n')[0], /the probe shows nothing \(R\d+\): it exits 127, not 1/);
  assert.doesNotMatch(r.all, /names no criterion/);
  assert.deepEqual(since(e, before).map((x) => x.do), ['run'], 'the probe run is the only record');
  assert.equal(e.run(['show', '4']).code, 1, 'no card took the number');
}));

test('add with --words on a board that does not trace its work refuses a defect whose probe cannot run (exit 127), and files nothing', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  const before = count(e);
  const r = e.run(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', 'node -e "process.exit(127)"', '--plain', 'Menu.', ...words]);
  assert.equal(r.code, 1);
  assert.match(r.all.split('\n')[0], /the probe shows nothing \(R\d+\): it exits 127, not 1/);
  assert.deepEqual(since(e, before).map((x) => x.do), ['run'], 'the probe run is the only record');
}));

test('add with --words on a board that does not trace its work accepts the task in the same step, as accept does', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  const before = count(e);
  const done = e.ok(['add', 'print a receipt', '--c', '[see] a receipt prints', '--plain', 'Paragon.', ...words]);
  assert.match(done, /^1 ready \(owner\)$/m);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add']);
}));
