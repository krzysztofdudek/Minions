import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';

test('the wall lists Ready cards in the start order, and shows each card its priority and its hours', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'no number', '--plain', PLAIN, '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'two', '--plain', PLAIN, '--c', '[see] ok', '--priority', '2', '--words', 'w']);
  e.ok(['add', 'one at night', '--plain', PLAIN, '--c', '[see] ok', '--priority', '1', '--window', '23:00-07:00', '--area', 'a', '--words', 'w']);
  const wall = e.json(['board']).wall;
  const ready = wall.places.none.ready;
  assert.deepEqual(ready, [3, 2, 1], 'the card with the smallest number starts first, the card without one last');
  assert.equal(wall.cards[3].priority, 1);
  assert.equal(wall.cards[3].window, '23:00-07:00');
  assert.equal(wall.cards[2].priority, 2);
  assert.equal(wall.cards[2].window, null);
  assert.equal(wall.cards[1].priority, null);
  assert.equal(wall.cards[1].window, null);
}));
