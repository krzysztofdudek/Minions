import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { sixGuarded, spans, overlap } from './probe-parallel-kit.mjs';

test('land.parallel 1 runs the probes of a landing one after another', withEnv({}, (e) => {
  const at = spans(sixGuarded(e, 1));
  const names = Object.keys(at);
  for (const a of names) for (const b of names) if (a !== b) assert.ok(!overlap(at[a], at[b]), `${a} and ${b} do not overlap`);
}));
