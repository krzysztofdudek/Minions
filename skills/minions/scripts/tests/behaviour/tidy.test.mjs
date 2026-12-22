import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf } from '../board.mjs';
import { keepRef } from '../../lib/git.mjs';

const branchesOf = (e) => git(e.dir, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean).sort();
const checkoutsOf = (e) => git(e.dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;
const kept = (loop, name) => keepRef(loop, name);
const refsOf = (e) => git(e.dir, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/keep/');
const opened = (e, no) => e.thing(`B${no}`);

function start(e) {
  const loop = e.board('g').match(/ · loop (\w+)$/m)[1];
  const cards = [['one', 'a'], ['two', 'b'], ['three', 'c']].map(([title, area]) => String(e.card(title, '[see] ok', ['--area', area])));
  return { loop, cards };
}

function leftBehind(e, no, at) {
  const b = opened(e, no);
  git(e.dir, 'worktree', 'add', '-q', '-b', b.branch, b.worktree, at);
  return b;
}

test('a landed batch takes its checkout and its branch with it', withEnv({}, (e) => {
  const { cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(branchesOf(e), ['main']);
}));

test('a cancelled batch takes its checkout and its branch with it, and its commits are kept under a ref of the record', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  const made = commitFile(wt, 'one.txt', '1\n', '1: one');
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^removed the worktree and the branch .*; its 1 commit is kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(branchesOf(e), ['main']);
  assert.match(refsOf(e), new RegExp(`^${kept(loop, 'B1-unlanded')} ${made}$`, 'm'));
}));

test('tidy takes the checkouts and branches of finished batches, keeps the checkout of an open batch, and a dry run changes nothing', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt1 = wtOf(e.ok(['dispatch', cards[0]]));
  commitFile(wt1, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const b1 = leftBehind(e, 1, git(e.dir, 'rev-parse', 'main'));
  const wt2 = wtOf(e.ok(['dispatch', cards[1]]));
  const made = commitFile(wt2, 'two.txt', '2\n', '2: two');
  e.ok(['cancel', 'B2', '--why', 'not now']);
  const b2 = leftBehind(e, 2, made);
  const wt3 = wtOf(e.ok(['dispatch', cards[2]]));
  const b3 = opened(e, 3);

  const dry = e.ok(['tidy', '--dry']);
  assert.match(dry, /^B1 landed: would remove the worktree and the branch .*$/m);
  assert.match(dry, new RegExp(`^B2 cancelled: would remove the worktree and the branch .*; its 1 commit would be kept under refs/keep/[0-9a-f]{16}$`, 'm'));
  assert.match(dry, /^would clear 2 finished batches · 0 checkouts kept · open batches with a checkout here: 1 of 1$/m);
  assert.ok(fs.existsSync(b1.worktree) && fs.existsSync(b2.worktree));
  assert.equal(checkoutsOf(e), 4);

  const out = e.ok(['tidy']);
  assert.match(out, /^B1 landed: removed the worktree and the branch .*$/m);
  assert.match(out, /^B2 cancelled: removed the worktree and the branch .*; its 1 commit is kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.match(out, /^cleared 2 finished batches · 0 checkouts kept · open batches with a checkout here: 1 of 1$/m);
  assert.ok(!fs.existsSync(b1.worktree) && !fs.existsSync(b2.worktree));
  assert.ok(fs.existsSync(wt3));
  assert.equal(checkoutsOf(e), 2, 'the main checkout and the one of the open batch, and no other');
  assert.deepEqual(branchesOf(e), ['main', b3.branch].sort());
  assert.match(refsOf(e), new RegExp(`^${kept(loop, 'B2-unlanded')} ${made}$`, 'm'));
  assert.equal(e.ok(['tidy']).split('\n').filter((l) => /removed/.test(l)).length, 0, 'a second run finds nothing to remove');
}));

test('tidy keeps a checkout that holds uncommitted changes and names what it holds', withEnv({}, (e) => {
  const { cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  const made = commitFile(wt, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const b1 = leftBehind(e, 1, made);
  fs.writeFileSync(path.join(b1.worktree, 'scratch.txt'), 'so far\n');
  assert.match(e.ok(['tidy']), /^B1 landed: its checkout .* stays: it holds uncommitted changes in scratch\.txt$/m);
  assert.ok(fs.existsSync(path.join(b1.worktree, 'scratch.txt')));
  assert.match(e.ok(['tidy']), /^cleared 0 finished batches · 1 checkout kept · open batches with a checkout here: 0 of 0$/m);
}));

test('tidy takes the checkout and branch of a landed batch whose worker committed after its report, and keeps that commit under a ref', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  const made = commitFile(wt, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const b1 = leftBehind(e, 1, made);
  const later = commitFile(b1.worktree, 'later.txt', '2\n', '1: after the report');
  assert.match(e.ok(['tidy', '--dry']), /^B1 landed: would remove the worktree and the branch .*; 1 commit on .* came after the report and did not land, and would be kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(fs.existsSync(b1.worktree));
  assert.match(e.ok(['tidy']), /^B1 landed: removed the worktree and the branch .*; 1 commit on .* came after the report and did not land, and is kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(!fs.existsSync(b1.worktree));
  assert.deepEqual(branchesOf(e), ['main']);
  assert.match(refsOf(e), new RegExp(`^${kept(loop, 'B1-unlanded')} ${later}$`, 'm'));
}));

test('cancel keeps a checkout that holds uncommitted changes, whatever its result', withEnv({}, (e) => {
  const { cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  fs.writeFileSync(path.join(wt, 'scratch.txt'), 'not committed\n');
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^the worktree .* and the branch .* stay: they hold 1 commit and uncommitted changes in scratch\.txt$/m);
  assert.ok(fs.existsSync(path.join(wt, 'scratch.txt')));
  assert.equal(branchesOf(e).length, 2);
}));

test('cancel keeps the commits of a detached checkout that is ahead of its branch, under a ref of the record', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  commitFile(wt, 'one.txt', '1\n', '1: on the branch');
  git(wt, 'checkout', '-q', '--detach');
  const made = commitFile(wt, 'two.txt', '2\n', '1: with no branch checked out');
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^removed the worktree and the branch .*; its 2 commits are kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(branchesOf(e), ['main']);
  assert.match(refsOf(e), new RegExp(`^${kept(loop, 'B1-unlanded')} ${made}$`, 'm'));
}));

test('cancel keeps the branch and the detached checkout when they part ways, each under a ref of the record', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  const onBranch = commitFile(wt, 'one.txt', '1\n', '1: on the branch');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  const detached = commitFile(wt, 'two.txt', '2\n', '1: from main, as in the middle of a rebase');
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^removed the worktree and the branch .*; its 2 commits are kept under refs\/keep\/[0-9a-f]{16} and refs\/keep\/[0-9a-f]{16}$/m);
  assert.deepEqual(branchesOf(e), ['main']);
  const refs = refsOf(e);
  assert.match(refs, new RegExp(`^${kept(loop, 'B1-unlanded')} ${onBranch}$`, 'm'));
  assert.match(refs, new RegExp(`^${kept(loop, 'B1-unlanded-head')} ${detached}$`, 'm'));
}));

test('tidy keeps the checkout and the branch that an open batch took over from a cancelled one', withEnv({}, (e) => {
  const { cards } = start(e);
  e.ok(['dispatch', cards[0], '--bring']);
  const wt = path.join(e.base, 'thread');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'thread', wt);
  e.ok(['brief', 'B1'], { cwd: wt });
  fs.writeFileSync(path.join(wt, 'half.txt'), 'half\n');
  e.ok(['cancel', 'B1', '--why', 'start again']);
  e.ok(['dispatch', cards[0], '--bring']);
  assert.match(e.ok(['brief', 'B2'], { cwd: wt }), /^B2 lives here now: /m);
  commitFile(wt, 'half.txt', 'half\nmore\n', '1: the first half');
  const out = e.ok(['tidy']);
  assert.match(out, /^B1 cancelled: kept the worktree and the branch thread, which B2 works in now$/m);
  assert.match(out, /^cleared 0 finished batches · 1 checkout kept · open batches with a checkout here: 1 of 1$/m);
  assert.ok(fs.existsSync(path.join(wt, 'half.txt')));
  assert.deepEqual(branchesOf(e), ['main', 'thread']);
}));

test('cancel keeps the commits made on a detached checkout when the branch holds none of them', withEnv({}, (e) => {
  const { loop, cards } = start(e);
  const wt = wtOf(e.ok(['dispatch', cards[0]]));
  git(wt, 'checkout', '-q', '--detach');
  const made = commitFile(wt, 'two.txt', '2\n', '1: detached, the branch holds no commit');
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^removed the worktree and the branch .*; its 1 commit is kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(branchesOf(e), ['main']);
  assert.match(refsOf(e), new RegExp(`^${kept(loop, 'B1-unlanded')} ${made}$`, 'm'));
}));
