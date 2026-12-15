import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, beforeTracing } from './helpers.mjs';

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

test('add with --words files the card and accepts it with those words in one step, as accept would; his words back no card with no requirement behind it, at add as at accept', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const done = e.ok(['add', 'print the footer', '--from', '2', '--c', '[see] the footer prints', '--plain', 'A footer.', ...words]);
  assert.match(done, /^4 ready \(owner\)$/m);
  const added = since(e, before);
  assert.deepEqual(added.map((x) => x.do), ['card.add'], 'the card is accepted in the write that files it');
  assert.deepEqual(added.map((x) => [x.by, x.words]), [['owner', 'tak']], 'it carries his words');
  assert.equal(column(e, 4), 'ready');

  const refusedAt = count(e);
  const refused = e.run(['add', 'round each line', '--c', '[see] each line rounds', '--plain', 'Lines round.', ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /a task with no agreed requirement behind it is taken in by nobody, the owner's words included: .*; nothing is recorded/);
  assert.equal(count(e), refusedAt, 'what accept would refuse is refused at add, with nothing recorded');

  e.ok(['add', 'round each total', '--c', '[see] each total rounds', '--plain', 'Totals round.']);
  assert.equal(column(e, 5), 'ideas', 'filed without his words, nothing backs it');
  assert.match(e.run(['accept', '5', ...words]).all, /card 5 has no agreed requirement behind it/, 'his words at accept do not back it either');
  assert.equal(column(e, 5), 'ideas');
}));

test('add with --words leaves an idea in Ideas whatever the words say, with a requirement behind it or none', withEnv({}, (e) => {
  tree(e);
  assert.match(e.ok(['add', 'a weather widget', '--kind', 'idea', '--c', '[see] weather', '--plain', 'Weather.', ...words]), /^4 ideas/m);

  const filed = e.ok(['add', 'a receipt in colour', '--kind', 'idea', '--from', '3', '--c', '[see] colour', '--plain', 'Colour.', ...words]);
  assert.match(filed, /^5 ideas/m);
  assert.doesNotMatch(filed, /is a task now/);
  assert.equal(e.json(['show', '5']).kind, 'idea');
  assert.equal(column(e, 5), 'ideas');

  e.ok(['accept', '5', ...words]);
  assert.equal(e.json(['show', '5']).kind, 'task');
  assert.equal(column(e, 5), 'ready');
}));

test('add with --words agrees a new requirement in the same step, as accept does', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  e.ok(['add', 'refunds are paid back', '--kind', 'requirement', '--plain', 'Money comes back.', '--c', '[see] a refund is paid back', ...words]);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add']);
  assert.equal(column(e, 4), 'agreed');
}));

test('add with --words takes in a defect that names no criterion it breaks: his words back it', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'totals off by a cent', '--kind', 'defect', '--from', '2', '--c', '[see] totals right', '--plain', 'Totals.', ...words]);
  assert.equal(column(e, 4), 'ready');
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

test('add with --words files a defect whose probe cannot run (exit 127) without the probe, and says in one line why', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.ok(['add', 'the menu jumps', '--kind', 'defect', '--from', '2', '--c', '[run] green', '--probe', 'node -e "process.exit(127)"', '--plain', 'Menu.', ...words]);
  assert.match(r, /^the probe shows nothing \(R\d+\): it exits 127, not 1: .*; card 4 filed without it$/m);
  assert.equal(column(e, 4), 'ready');
  assert.deepEqual(since(e, before).map((x) => x.do), ['run', 'card.add'], 'the probe run and the card are the record: no probe is filed with the card');
}));

test('add with --words on a board that does not trace its work files a defect whose probe cannot run (exit 127) without the probe', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  beforeTracing(e);
  const before = count(e);
  const r = e.ok(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', 'node -e "process.exit(127)"', '--plain', 'Menu.', ...words]);
  assert.match(r, /^the probe shows nothing \(R\d+\): it exits 127, not 1: .*; card 1 filed without it$/m);
  assert.equal(column(e, 1), 'ready');
  assert.deepEqual(since(e, before).map((x) => x.do), ['run', 'card.add'], 'the probe run and the card are the record: no probe is filed with the card');
}));

test('add with --words on a board that does not trace its work accepts the task in the same step, as accept does', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  beforeTracing(e);
  const before = count(e);
  const done = e.ok(['add', 'print a receipt', '--c', '[see] a receipt prints', '--plain', 'Paragon.', ...words]);
  assert.match(done, /^1 ready \(owner\)$/m);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add']);
}));
