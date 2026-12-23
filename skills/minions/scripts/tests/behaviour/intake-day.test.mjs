import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

test('a card the lead took and the owner then changed has no undo left to offer', withEnv({ git: false }, (e) => {
  e.board('g');
  const idea = Number(e.ok(['add', 'a search box', '--kind', 'idea', '--result', 'record', '--plain', 'You would wait less.']).match(/^(\d+) /m)[1]);
  e.ok(['accept', String(idea), '--words', 'take it']);
  e.ok(['drop', String(idea), '--why', 'not wanted', '--words', 'no']);
  assert.doesNotMatch(e.ok(['owner']), /intake of the last day|undo with/);
}));
