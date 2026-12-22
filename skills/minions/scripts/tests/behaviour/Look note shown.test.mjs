import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

test('the note of a look is shown with who looked on the criterion of its card', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  const card = String(e.card('an invoice shows the tax', '[see] an invoice shows 23%'));
  e.ok(['done', card, '--note', 'built']);
  e.ok(['see', card, '--note', 'looked at the total of the invoice', '--by', 'tester']);
  const said = '[see] an invoice shows 23%: seen by tester: looked at the total of the invoice';
  assert.ok(e.ok(['show', card]).split('\n').includes(`  1. said: ${said}`));
  assert.deepEqual(e.json(['show', card]).evidence, [{ level: 'said', text: said }]);
}));
