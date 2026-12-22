import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf } from './helpers.mjs';
import { of } from './engine-kit.mjs';

function board(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['set', 'wip', '5', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  commitFile(e.dir, 'shared.txt', 'start\n', 'the shared file');
}

function open(e, no, file, text) {
  e.ok(['add', '--tag', 'feature:work', `card ${no}`, '--c', '[run] green', '--area', `a${no}`, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, text, `${no}: ${file}`);
  return wt;
}

const report = (e, no, wt) => e.run(['report', `B${no}`, '--done', 'all'], { cwd: wt }).all;
const state = (e, no) => e.json(['show', `B${no}`]).state;

test('a batch that reports after the target changed a file it changes is told to catch up at its report, leaves a mark where it stood, and lands once it reports again', withEnv({}, async (e) => {
  board(e);
  const one = open(e, 1, 'shared.txt', 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  assert.match(report(e, 2, two), /B2 landed at /);
  const before = git(one, 'rev-parse', 'HEAD');
  assert.match(report(e, 1, one), /^B1 main changed shared\.txt, which this checkout changes too: merge main into your branch to catch up \(git merge main\), resolve what conflicts without leaving conflict markers, commit, and report again\. Catching up is not an attempt\.$/m);
  assert.equal(state(e, 1), 'open');
  assert.equal(of(e, 'batch.report').length, 1);
  assert.deepEqual(of(e, 'batch.mark').map((m) => m.tip), [before]);
  assert.deepEqual(of(e, 'batch.fail'), []);
  git(one, 'merge', '-q', '-s', 'ours', '-m', '1: catch up with main', 'main');
  commitFile(one, 'shared.txt', 'two\none\n', '1: both lines');
  assert.match(report(e, 1, one), /B1 landed at /);
  assert.equal(state(e, 1), 'landed');
  assert.deepEqual(of(e, 'batch.fail'), []);
}));
