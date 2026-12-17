import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

test('the note of a look is shown with who looked on the criterion of its card', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'an invoice shows the tax', '--c', '[see] an invoice shows 23%', '--words', 'w']);
  e.ok(['done', '1', '--note', 'built']);
  e.ok(['see', '1', '--note', 'looked at the total of the invoice', '--by', 'tester']);
  const said = '[see] an invoice shows 23%: seen by tester: looked at the total of the invoice';
  assert.ok(e.ok(['show', '1']).split('\n').includes(`  1. said: ${said}`));
  assert.deepEqual(e.json(['show', '1']).evidence, [{ level: 'said', text: said }]);
}));
