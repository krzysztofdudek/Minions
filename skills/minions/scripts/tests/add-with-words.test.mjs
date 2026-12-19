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

test('add with --words files the card and accepts it with those words in one step, as accept would; his words back no card with no requirement behind it, at add as at accept', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const done = e.ok(['add', '--under', '2.1', ...words]);
  assert.match(done, /^4 ready \(owner\)$/m);
  const added = since(e, before);
  assert.deepEqual(added.map((x) => x.do), ['card.add'], 'the card is accepted in the write that files it');
  assert.deepEqual(added.map((x) => [x.by, x.words]), [['owner', 'tak']], 'it carries his words');
  assert.equal(column(e, 4), 'ready');

  e.ok(['add', 'lines round', '--kind', 'requirement', '--from', '1', '--plain', 'Lines round.', '--c', '[see] each line rounds']);
  const refusedAt = count(e);
  const refused = e.run(['add', '--under', '5.1', ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /a task with no agreed requirement behind it is taken in by nobody, the owner's words included: .*; nothing is recorded/);
  assert.equal(count(e), refusedAt, 'what accept would refuse is refused at add, with nothing recorded');

  e.ok(['add', '--under', '5.1']);
  assert.equal(column(e, 6), 'ideas', 'filed without his words, nothing agreed backs it');
  assert.match(e.run(['accept', '6', ...words]).all, /card 6 has no agreed requirement behind it/, 'his words at accept do not back it either');
  assert.equal(column(e, 6), 'ideas');
}));

test('add with --words leaves an idea in Ideas whatever the words say, with a requirement behind it or none', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'the weather shows', '--kind', 'requirement', '--from', '1', '--c', '[see] weather', '--plain', 'Weather.']);
  assert.match(e.ok(['add', '--kind', 'idea', '--under', '4.1', ...words]), /^5 ideas/m);

  const filed = e.ok(['add', '--kind', 'idea', '--under', '3.1', ...words]);
  assert.match(filed, /^6 ideas/m);
  assert.doesNotMatch(filed, /is a task now/);
  assert.equal(e.json(['show', '6']).kind, 'idea');
  assert.equal(column(e, 6), 'ideas');

  e.ok(['accept', '6', ...words]);
  assert.equal(e.json(['show', '6']).kind, 'task');
  assert.equal(column(e, 6), 'ready');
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
  e.ok(['add', '--kind', 'defect', '--under', '2', '--test', 'totals are right', ...words]);
  assert.equal(column(e, 4), 'ready');
}));

test('add with --words files a card done in the same write, and files a defect with the probe that shows its fault in that write', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  e.ok(['add', '--under', '2.1', '--done', '--note', 'shipped', ...words]);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add', 'card.done']);

  const red = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--probe', 'node -e "process.exit(1)"', ...words]);
  assert.match(red, /^P\d+ registered: red now/m);
  assert.equal(column(e, 5), 'ready');
  assert.ok(since(e, before).some((x) => x.do === 'probe.add'), 'the probe is filed with the card');
}));

test('add with --words refuses a defect whose probe does not show its fault: no card is filed, and only the probe run stays in the record', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.run(['add', '--kind', 'defect', '--under', '2.1', '--probe', 'node -e "process.exit(0)"', ...words]);
  assert.equal(r.code, 1);
  assert.match(r.all, /the probe passes already: it shows nothing broken \(R\d+\); no card is filed/);
  assert.deepEqual(since(e, before).map((x) => x.do), ['run'], 'the probe run is the only record');
  assert.equal(e.run(['show', '4']).code, 1, 'no card took the number');
}));

test('add with --words files a defect whose probe cannot run (exit 127) without the probe, and says in one line why', withEnv({}, (e) => {
  tree(e);
  const before = count(e);
  const r = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'totals are right', '--probe', 'node -e "process.exit(127)"', ...words]);
  assert.match(r, /^the probe shows nothing \(R\d+\): it exits 127, not 1: .*; card 4 filed without it$/m);
  assert.equal(column(e, 4), 'ready');
  assert.deepEqual(since(e, before).map((x) => x.do), ['run', 'card.add'], 'the probe run and the card are the record: no probe is filed with the card');
}));

test('add with --words on a board that does not trace its work files a defect whose probe cannot run (exit 127) without the probe', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  const before = count(e);
  const r = e.ok(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', 'node -e "process.exit(127)"', '--plain', 'Menu.', ...words]);
  assert.match(r, /^the probe shows nothing \(R\d+\): it exits 127, not 1: .*; card 1 filed without it$/m);
  assert.equal(column(e, 1), 'ready');
  assert.deepEqual(since(e, before).map((x) => x.do), ['run', 'card.add'], 'the probe run and the card are the record: no probe is filed with the card');
}));

test('add with --words on a board that does not trace its work accepts the task in the same step, as accept does', withEnv({}, (e) => {
  e.ok(['init', 'a till that sells', ...words]);
  const before = count(e);
  const done = e.ok(['add', 'print a receipt', '--c', '[see] a receipt prints', '--plain', 'Paragon.', ...words]);
  assert.match(done, /^1 ready \(owner\)$/m);
  assert.deepEqual(since(e, before).map((x) => x.do), ['card.add']);
}));
