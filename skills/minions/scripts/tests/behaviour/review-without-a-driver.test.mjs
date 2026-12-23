import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from '../board.mjs';

test('opening a debt review by hand while the engine is on and nothing drives it says that no reviewer starts until something drives it, and how to start it', withEnv({}, (e) => {
  e.board('the goal');
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  const card = e.card('banner');
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'banner.txt', 'banner\n', 'banner');
  e.ok(['land', '--here', String(card), '--since', start]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const out = e.ok(['review', '--debt', '--by', 'second']);
  assert.match(out, /^the engine is on, but no hub drives it now: its reviewer starts only once one does \(.+ hub\): raise no agent for it yourself$/m);
  assert.doesNotMatch(out, /on its next round/);
}));
