import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

test('takeover and cancel record the reason, and show of the batch prints it, each takeover beside its new worker', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`]);
  const card = String(e.card('make it', 'it works', ['--area', 'a']));
  e.ok(['dispatch', card]);
  assert.doesNotMatch(e.ok(['show', 'B1']), /^(taken over|cancelled) /m);

  e.ok(['takeover', 'B1', '--hand', '--why', 'the first worker stopped answering']);
  e.ok(['takeover', 'B1', '--hand', '--why', 'the second one lost its session']);
  assert.match(e.ok(['show', 'B1']), /^taken over by w1-2 at \S+: the first worker stopped answering\ntaken over by w1-3 at \S+: the second one lost its session$/m);

  e.ok(['cancel', 'B1', '--why', 'the work is not wanted now']);
  const shown = e.ok(['show', 'B1']);
  assert.match(shown, /^cancelled at \S+: the work is not wanted now$/m);
  assert.match(shown, /^taken over by w1-3 at \S+: the second one lost its session$/m);
  const data = e.thing('B1');
  assert.deepEqual(data.takeovers.map((t) => [t.worker, t.why]), [['w1-2', 'the first worker stopped answering'], ['w1-3', 'the second one lost its session']]);
  assert.equal(data.cancelled.why, 'the work is not wanted now');
}));
