import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { DIES } from '../engine-kit.mjs';
import { setup, card } from '../engine-tree-kit.mjs';

test('cancel: with the engine on, a cancelled card whose tag the engine takes is said to be taken again, with the command that keeps it out', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  const no = card(e, 'make it', 'it works', ['--area', 'a']);
  e.ok(['dispatch', String(no)]);
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.match(out, new RegExp(`the engine is on and will take card ${no} again at once, since its tags are on its list: to keep it out of its reach, put it away, which takes his words: minions defer ${no} --why "…" --words "<his exact words>"`));
}));

test('cancel: with the engine off, nothing is said about the engine taking the card again', withEnv({}, async (e) => {
  e.board('the goal');
  const no = card(e, 'make it', 'it works', ['--area', 'a']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['dispatch', String(no)]);
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.doesNotMatch(out, /will take card/);
}));
