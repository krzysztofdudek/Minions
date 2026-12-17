import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

const note = 'the rounding is not checked';

test('a run given a not covered note shows it with the run and records it on the run', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['run', 'fast', '--not-covered', note]);
  assert.ok(e.ok(['show', 'R1']).split('\n').includes(`not covered: ${note}`));
  assert.equal(e.json(['show', 'R1']).not_covered, note);
  assert.equal(e.events().find((x) => x.do === 'run' && x.check === 'fast').not_covered, note);
  e.ok(['run', 'fast']);
  assert.doesNotMatch(e.ok(['show', 'R2']), /not covered/);
  assert.equal('not_covered' in e.json(['show', 'R2']), false);
}));
