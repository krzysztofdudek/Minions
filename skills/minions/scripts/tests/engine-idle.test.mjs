import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { Lander, LANE_REST_MS } from '../lib/lander.mjs';
import { testClock } from '../lib/clock.mjs';

function board(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'it works', '--words', 'w']);
}

test('engine: its own thread folds the board again only once the record has a new event, and starts each round on a fresh day', withEnv({}, (e) => {
  board(e);
  const first = engineCtx(e.dir, process.env, { keep: true }).board();
  const again = engineCtx(e.dir, process.env, { keep: true }).board();
  assert.equal(again, first, 'a round on a record that stands still takes the board it has');
  assert.notEqual(engineCtx(e.dir).board(), first, 'a lane folds its own board for each pass');
  assert.equal(first.since.n, 0, 'everything on it is of today');
  testClock.shift(48 * 60 * 60 * 1000);
  try {
    assert.equal(engineCtx(e.dir, process.env, { keep: true }).board().since.n, first.n, 'a kept board counts what changed from the new day on');
  } finally {
    testClock.reset();
  }
  e.ok(['add', 'another card', '--c', 'it works too', '--words', 'w']);
  const after = engineCtx(e.dir, process.env, { keep: true }).board();
  assert.notEqual(after, first, 'a new event folds the board again');
  assert.ok([...after.cards.values()].some((c) => c.title === 'another card'));
}));

test('engine: a lane runs a pass only when what it reads changed since its last pass began and the board shows it work, when that pass asked for another, or after its rest', withEnv({}, async (e) => {
  board(e);
  let ended = null;
  const lane = new Lander(e.dir, { log: () => {}, ended: () => ended?.() });
  const pass = (mark, again = false) => new Promise((r) => {
    ended = r;
    lane.start(mark);
    lane.again = again;
  });
  try {
    assert.ok(lane.due('a', true), 'the first round of an engine runs a pass');
    await pass('a');
    assert.equal(lane.due('a', true), false, 'nothing changed: no pass');
    assert.ok(lane.due('b', true), 'the record or a target moved: a pass');
    assert.equal(lane.due('b', false), false, 'the record moved, but the board shows the lane no work: no pass');
    await pass('a', true);
    assert.ok(lane.due('a', true), 'a pass asked for another');
    await pass('a');
    assert.equal(lane.due('a', true), false);
    testClock.shift(LANE_REST_MS);
    assert.ok(lane.due('a', true), 'after its rest a lane runs a pass for what only the clock moves');
  } finally {
    testClock.reset();
    lane.close();
  }
}));
