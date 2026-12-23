import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, PROCESSES } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';

test("the engine switched off by the console carries no words and is recorded again a day later, and words given with it sign as the owner's", { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  try {
    for (let day = 0; day < 2; day++) {
      e.ok(['engine', 'off', '--why', 'by hand']);
      testClock.shift(86400000);
    }
    assert.deepEqual(e.events().filter((x) => x.do === 'engine').map((x) => [x.by, x.words]), [['lead', undefined], ['lead', undefined]]);
    for (let day = 0; day < 2; day++) {
      e.ok(['engine', 'off', '--words', 'stop it']);
      testClock.shift(86400000);
    }
    assert.deepEqual(e.events().filter((x) => x.do === 'engine' && x.by === 'owner').map((x) => x.words), ['stop it', 'stop it']);
  } finally {
    testClock.reset();
  }
}));
