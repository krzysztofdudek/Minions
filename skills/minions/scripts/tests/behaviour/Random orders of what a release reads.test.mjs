import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play, stale, doubled } from '../Random orders of the board kit.mjs';

const SEEDS = [1, 2, 3, 4];
const MOVES = 30;

for (const seed of SEEDS) {
  test(`after each entry of a random order the board keeps what it says when asked whole, and right after a version the next one has nothing to list (seed ${seed})`, withEnv({}, (e) => {
    const roll = dice(seed);
    const { order, twice, events } = play(e, roll, MOVES);
    assert.deepEqual([...twice, ...stale(events)], [], order.join(', '));
    for (let i = 0; i < 4; i++) assert.deepEqual(stale(doubled(events, roll)), [], `an entry written twice, ${order.join(', ')}`);
  }));
}
