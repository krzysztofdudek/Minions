import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { setup, DIES } from './engine-kit.mjs';

test('cancel: with the engine on, a cancelled card whose tag the engine takes is said to be taken again, with the command that keeps it out', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.match(out, /the engine is on and will take card 1 again at once, since its tags are on its list: to keep it out of its reach, put it away, which takes his words: minions defer 1 --why "…" --words "<his exact words>"/);
}));

test('cancel: with the engine off, nothing is said about the engine taking the card again', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['dispatch', '1']);
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.doesNotMatch(out, /will take card/);
}));
