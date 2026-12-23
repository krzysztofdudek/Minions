import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

test('an open batch with no commit and no event for longer than stale minutes is stalled: next and health show it', withEnv({}, (e) => {
  e.board('the goal');
  const slow = e.card('slow page', '[see] looks right', ['--area', 'ui']);
  e.ok(['dispatch', String(slow)]);
  assert.doesNotMatch(e.ok(['next']), /is stale/);
  assert.match(e.ok(['health']), /^stale: 0\b/m);
  e.ok(['set', 'stale', '0']);
  assert.match(e.ok(['next']), new RegExp(`B1 \\(cards ${slow}\\) gets no worker until you decide: it was handed out by hand, and for 0 min nothing came from it`));
  assert.match(e.ok(['health']), /^stale: 1 · B1\b/m);
  assert.equal(e.json(['health']).stalled.value, 1);
}));
