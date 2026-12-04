import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('an open batch with no commit and no event for longer than stale minutes is stalled: next and health show it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'slow page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['next']), /is stale/);
  assert.match(e.ok(['health']), /^stale: 0\b/m);
  e.ok(['set', 'stale', '0']);
  assert.match(e.ok(['next']), /B1 is stale: no agent, commit or event for 0 min/);
  assert.match(e.ok(['health']), /^stale: 1 · B1\b/m);
  assert.equal(e.json(['health']).stalled.value, 1);
}));
