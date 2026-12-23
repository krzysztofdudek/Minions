import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('a refused dispatch names the owner\'s words only for a card that needs them: a task the console filed is accepted without them', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'You would see it sooner.']);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.match(e.run(['dispatch', '1']).err, /card 1 waits in ideas: only accepted cards are worked\ntry: minions accept 1$/m);
}));
