import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

test('an open batch with no commit and no event for longer than stale minutes is stalled: next and health show it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'slow page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['next']), /is stale/);
  assert.match(e.ok(['health']), /^stale: 0\b/m);
  e.ok(['set', 'stale', '0']);
  assert.match(e.ok(['next']), /B1 \(cards 1\) gets no worker until you decide: it was handed out by hand, and for 0 min nothing came from it/);
  assert.match(e.ok(['health']), /^stale: 1 · B1\b/m);
  assert.equal(e.json(['health']).stalled.value, 1);
}));

test('the board state asks git about each quiet checkout once, however many views look at its staleness', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  for (const area of ['a', 'b', 'c']) e.ok(['add', `card ${area}`, '--c', '[see] works', '--area', area, '--words', 'w']);
  for (const no of ['1', '2', '3']) e.ok(['dispatch', no]);
  e.ok(['set', 'stale', '0']);
  const trace = path.join(e.base, 'git-trace');
  const st = e.json(['board'], { env: { GIT_TRACE: trace } });
  assert.deepEqual(st.health.stalled.value, 3);
  const statuses = fs.readFileSync(trace, 'utf8').split('\n').filter((l) => /trace: built-in: git .*\bstatus\b.*--untracked-files=all/.test(l));
  assert.equal(statuses.length, 3);
}));
