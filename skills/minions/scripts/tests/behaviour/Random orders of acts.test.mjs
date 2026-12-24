import { test } from 'node:test';
import { withEnv } from '../board.mjs';
import { playOnTwoCards } from '../Random orders of two cards kit.mjs';

// The seeds are fixed, so a failure names an order that fails again; they were picked for orders in which the criteria are met and lost often, a result turns while
// the test is named elsewhere, and a command of the check is put back after a change. The others are in More random orders of acts, so that neither file starts git too often.
const SEEDS = [7, 10, 11, 12, 22];

for (const seed of SEEDS) {
  test(`after each act of a random order a criterion reads as the rule says, and so does whether it was met since any moment before (seed ${seed})`, withEnv({}, (e) => playOnTwoCards(e, seed)));
}
