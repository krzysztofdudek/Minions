import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a check marked heavy is named as one not to run in the worker and the reviewer brief', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`, '--check', `slow=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.slow.heavy', 'true', '--words', 'w']);
  const card = e.card('ux card', '[run:slow] the slow check passes');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const worker = e.ok(['brief', 'B1']);
  assert.ok(worker.split('\n').includes(`slow: ${chk} (heavy: do not run it)`));
  assert.ok(worker.split('\n').includes(`fast: ${chk}`));
  commitFile(wt, 'u.txt', 'u\n', '1: u');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1']);
  assert.ok(reviewer.split('\n').includes(`slow: ${chk} (heavy: do not run it)`));
  assert.equal(reviewer.match(/heavy: do not run it/g).length, 1);
}));
