import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play, stale, doubled } from '../Random orders of the board kit.mjs';

// picked for the faults they show when one is planted: a change that comes in, a card or a requirement that moves or is put away, and a cut that a result, a landing,
// a return or a tag ends
const SEEDS = [3, 9, 19, 139, 365, 372];
const MOVES = 30;

for (const seed of SEEDS) {
  test(`after each entry of a random order the board keeps what it says when asked whole, and right after a version the next one has nothing to list (seed ${seed})`, withEnv({}, (e) => {
    const roll = dice(seed);
    const { order, twice, events } = play(e, roll, MOVES);
    assert.deepEqual([...twice, ...stale(events)], [], order.join(', '));
    for (let i = 0; i < 4; i++) assert.deepEqual(stale(doubled(events, roll)), [], `an entry written twice, ${order.join(', ')}`);
  }));
}
