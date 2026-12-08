import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failuresOf } from '../lib/failures.mjs';

const run = (tail) => ({ no: 0, tail });

test('the failing tests of two runs compare across checkouts, timings and numbering', () => {
  const a = failuresOf('/nowhere', run('\x1b[31m✖ adds a card (12.5ms)\x1b[0m\nnot ok 3 - saves /home/a/Worktrees/x/board.json\nℹ fail 2\n'));
  const b = failuresOf('/nowhere', run('✖ adds a card (40ms)\nnot ok 7 - saves /tmp/y/board.json\nℹ fail 2\n'));
  assert.deepEqual([...a].sort(), [...b].sort());
  assert.deepEqual([...a].sort(), ['not ok saves board.json', '✖ adds a card']);
});

test('output that names no failing test gives nothing to compare', () => {
  assert.equal(failuresOf('/nowhere', run('Error: cannot find module\nexit 1\n')).size, 0);
  assert.equal(failuresOf('/nowhere', null).size, 0);
});

test('the lines of other common runners count as failing tests', () => {
  const got = failuresOf('/nowhere', run(' FAIL  src/a.test.js\n--- FAIL: TestAdd (0.00s)\nFAILED tests/test_a.py::test_add - assert 1 == 2\ntest tests::adds ... FAILED\n  1) Board adds a card\n'));
  assert.equal(got.size, 5);
});
