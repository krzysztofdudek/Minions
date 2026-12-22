import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const words = ['--words', 'tak'];
const count = (e) => e.events().length;
const column = (e, no) => e.json(['show', String(no)]).column;
const since = (e, before) => e.events().slice(before);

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
