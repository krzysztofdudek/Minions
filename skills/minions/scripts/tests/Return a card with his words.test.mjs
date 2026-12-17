import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

test('the owner returns a done card with his words: it goes back to the top of Ready, and his words are recorded as a decision scoped to that card', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the first card', '--plain', 'The first card.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the second card', '--plain', 'The second card.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  assert.match(e.ok(['return', '2', '--words', 'not this one']), /^2 back in Ready at the top, with your words as a rule for it$/m);
  assert.equal(e.json(['board']).columns.ready[0].no, 2);
  const card = fold(e.events()).find('card', 2);
  const decisions = e.events().filter((x) => x.do === 'decision' && x.scope?.includes(`card:${card.id}`));
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].text, 'not this one');
}));
