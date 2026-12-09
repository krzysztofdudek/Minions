import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
const check = (e, wt) => e.run(['run', 'fast'], { cwd: wt }).all;
const brief = (e, no, wt) => e.run(['brief', `B${no}`], { cwd: wt }).all;
const state = (e, no) => e.json(['show', `B${no}`]).state;

test('an open batch whose checkout changes a file the target has changed is told to catch up, in its run and its brief, and lands clean after it does', withEnv({}, async (e) => {
  board(e);
  const one = open(e, 1, 'shared.txt', 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  const three = open(e, 3, 'other.txt', 'three\n');
  assert.doesNotMatch(check(e, one), /catch up/);
  assert.doesNotMatch(brief(e, 1, one), /## Catch up first/);
  assert.match(report(e, 2, two), /B2 landed at /);
  assert.match(check(e, one), /^B1 main changed shared\.txt, which this checkout changes too: merge main into your branch \(git merge main -m "1: catch up with main"\), resolve what conflicts/m);
  assert.match(brief(e, 1, one), /^## Catch up first\nmain changed shared\.txt, which this checkout changes too: merge main into your branch/m);
  assert.doesNotMatch(check(e, three), /catch up/);
  assert.doesNotMatch(brief(e, 3, three), /## Catch up first/);
  assert.deepEqual(of(e, 'batch.fail'), []);
  git(one, 'merge', '-q', '-s', 'ours', '-m', '1: catch up with main', 'main');
  commitFile(one, 'shared.txt', 'two\none\n', '1: both lines');
  assert.doesNotMatch(check(e, one), /catch up/);
  assert.doesNotMatch(brief(e, 1, one), /## Catch up first/);
  assert.match(report(e, 1, one), /B1 landed at /);
  assert.equal(state(e, 1), 'landed');
  assert.deepEqual(of(e, 'batch.fail'), []);
}));

test('a checkout that changes a file the target has changed, without committing it, is told to catch up too', withEnv({}, async (e) => {
  board(e);
  const one = open(e, 1, 'other.txt', 'one\n');
  fs.writeFileSync(path.join(one, 'shared.txt'), 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  assert.match(report(e, 2, two), /B2 landed at /);
  assert.match(check(e, one), /^B1 main changed shared\.txt, which this checkout changes too/m);
  assert.deepEqual(of(e, 'batch.fail'), []);
}));

test('a catch-up that leaves conflict markers comes back for them the way a landing with markers does', withEnv({}, async (e) => {
  board(e);
  const one = open(e, 1, 'shared.txt', 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  report(e, 2, two);
  assert.match(check(e, one), /^B1 main changed shared\.txt/m);
  spawnSync('git', ['merge', '-q', '--no-edit', 'main'], { cwd: one });
  fs.writeFileSync(path.join(one, 'shared.txt'), '<<<<<<< HEAD\none\n=======\ntwo\n>>>>>>> main\n');
  git(one, 'add', 'shared.txt');
  git(one, 'commit', '-q', '-m', '1: catch up with main');
  assert.doesNotMatch(check(e, one), /catch up/);
  assert.match(report(e, 1, one), /B1 back to you: conflict markers in shared\.txt/);
  assert.deepEqual(of(e, 'batch.fail').map((f) => f.kind), ['markers']);
}));

test('a batch that reports after the target changed a file it changes is told to catch up at its report, leaves a mark where it stood, and lands once it reports again', withEnv({}, async (e) => {
  board(e);
  const one = open(e, 1, 'shared.txt', 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  assert.match(report(e, 2, two), /B2 landed at /);
  const before = git(one, 'rev-parse', 'HEAD');
  assert.match(report(e, 1, one), /^B1 main changed shared\.txt, which this checkout changes too: merge main into your branch \(git merge main -m "1: catch up with main"\), resolve what conflicts without leaving conflict markers, commit, and report again\. Catching up is not an attempt\.$/m);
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

function waiting(e, no, file, text) {
  e.ok(['add', '--tag', 'feature:work', `card ${no}`, '--c', '[run] green', '--area', `a${no}`, '--class', 'critical', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, text, `${no}: ${file}`);
  assert.match(report(e, no, wt), new RegExp(`B${no} .*review`));
  assert.equal(state(e, no), 'reported');
  return wt;
}

test('a reported batch that a landing puts in conflict with the target goes back at once, its checkout untouched, and waits again once it catches up', withEnv({}, async (e) => {
  board(e);
  const one = waiting(e, 1, 'shared.txt', 'one\n');
  fs.writeFileSync(path.join(one, 'notes.txt'), 'left here\n');
  const before = git(one, 'rev-parse', 'HEAD');
  const two = open(e, 2, 'shared.txt', 'two\n');
  const landed = report(e, 2, two);
  assert.match(landed, /B2 landed at /);
  assert.match(landed, /^B1 back to its worker: B2 put it in conflict with main in shared\.txt while it waited to land: merge main into its branch, resolve, commit, report again$/m);
  assert.equal(state(e, 1), 'back');
  const fails = of(e, 'batch.fail');
  assert.deepEqual(fails.map((f) => [f.kind, f.files, f.commit]), [['conflict', ['shared.txt'], git(e.dir, 'rev-parse', 'main')]]);
  assert.equal(git(one, 'rev-parse', 'HEAD'), before);
  assert.equal(fs.readFileSync(path.join(one, 'shared.txt'), 'utf8'), 'one\n');
  assert.equal(fs.readFileSync(path.join(one, 'notes.txt'), 'utf8'), 'left here\n');
  assert.match(brief(e, 1, one), /conflict with main in shared\.txt: merge main into your branch, resolve, commit, report again/);
  fs.rmSync(path.join(one, 'notes.txt'));
  git(one, 'merge', '-q', '-s', 'ours', '-m', '1: catch up with main', 'main');
  commitFile(one, 'shared.txt', 'two\none\n', '1: both lines');
  report(e, 1, one);
  assert.equal(state(e, 1), 'reported');
  assert.equal(of(e, 'batch.fail').length, 1);
}));

test('a reported batch that changes a file a landing changed, with no conflict, keeps waiting where it is', withEnv({}, async (e) => {
  board(e);
  commitFile(e.dir, 'shared.txt', 'a\nb\nc\nd\ne\nf\n', 'six lines');
  const one = waiting(e, 1, 'shared.txt', 'one\nb\nc\nd\ne\nf\n');
  const two = open(e, 2, 'shared.txt', 'a\nb\nc\nd\ne\ntwo\n');
  const landed = report(e, 2, two);
  assert.match(landed, /B2 landed at /);
  assert.doesNotMatch(landed, /B1 back/);
  assert.equal(state(e, 1), 'reported');
  assert.deepEqual(of(e, 'batch.fail'), []);
  assert.ok(one);
}));
