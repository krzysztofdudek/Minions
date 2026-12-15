import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, PROCESSES } from './helpers.mjs';
import { act } from '../lib/server.mjs';
import { testClock } from '../lib/clock.mjs';

test('the engine switch of the page is an act of the console without words: pressed again a day later it records, and words typed on the page sign as his', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  try {
    const press = async (words) => {
      const r = await act(e.dir, { do: 'engine', on: false, ...(words ? { words } : {}) });
      assert.equal(r.ok, true, r.said);
      testClock.shift(86400000);
    };
    await press();
    await press();
    assert.deepEqual(e.events().filter((x) => x.do === 'engine').map((x) => [x.by, x.words]), [['lead', undefined], ['lead', undefined]]);
    await press('stop it');
    await press('stop it');
    const signed = e.events().filter((x) => x.do === 'engine' && x.by === 'owner');
    assert.deepEqual(signed.map((x) => [x.via, x.words, x.words_at]), [['board', 'stop it', undefined], ['board', 'stop it', undefined]]);
  } finally {
    testClock.reset();
  }
}));
