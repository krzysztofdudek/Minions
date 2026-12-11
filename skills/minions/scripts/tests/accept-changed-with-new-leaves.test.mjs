import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('one accept that agrees a changed requirement and its new children leaves both agreed and none stale', withEnv({ git: false }, (e) => {
  e.ok(['init', 'p', '--words', 'p']);
  e.ok(['add', 'R', '--plain', 'p', '--kind', 'requirement', '--c', 'a']);
  e.ok(['accept', '1', '--words', 'x']);
  e.ok(['edit', '1', '--title', 'R changed']);
  e.ok(['add', 'L1', '--plain', 'p', '--kind', 'requirement', '--c', 'a', '--from', '1']);
  e.ok(['add', 'L2', '--plain', 'p', '--kind', 'requirement', '--c', 'a', '--from', '1']);
  e.ok(['accept', '1', '2', '3', '--words', 'x']);
  const listed = e.ok(['requirements']);
  assert.match(listed, /^1 · R changed · requirement, agreed$/m);
  assert.match(listed, /^ {2}2 · L1 · requirement, agreed$/m);
  assert.match(listed, /^ {2}3 · L2 · requirement, agreed$/m);
  assert.doesNotMatch(listed, /stale/);
}));
