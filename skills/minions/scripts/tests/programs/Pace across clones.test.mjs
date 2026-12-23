import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { world, onMachine } from '../sync-kit.mjs';

const HOUR = 60 * 60 * 1000;

test('a card that arrives from another clone counts as filed and done at its own time, not at the time of the sync', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Mac');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  const no = one.ok(['add', 'made on the first', '--c', '[owner] it works', '--words', 'w']).match(/(\d+)/)[1];
  one.ok(['tick', no, '--words', 'w']);
  one.ok(['done', no, '--note', 'checked', '--words', 'w']);
  one.ok(['sync']);
  e.clock.shift(5 * HOUR);
  two.ok(['sync']);
  const { done, filed } = two.json(['pace']);
  assert.deepEqual(done, { 3: 0, 12: 1, 24: 1 });
  assert.deepEqual(filed, { 3: 0, 12: 1, 24: 1 });
}));
