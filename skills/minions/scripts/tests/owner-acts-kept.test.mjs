import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const ADD = ['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'The menu shows.'];

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
}

function refused(e, args, opts, who) {
  const before = e.events().length;
  const r = e.run(args, opts);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp(`is the owner's: this call comes from ${who}, an agent of this board, .*; nothing is recorded$`, 'm'));
  assert.match(r.err, /^do: go on with everything else; name what needs this act of his as waiting on him in what you hand in, and it stops nothing else\. /m);
  assert.doesNotMatch(r.err, /ask him|minions ask/);
  assert.doesNotMatch(r.err, /the owner's exact words/);
  assert.equal(e.events().length, before, 'nothing is recorded');
}

test('a session that opens a debt review from its own working copy still records the owner\'s words there; a checkout made for a review does not', withEnv({}, (e) => {
  setup(e);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'one.txt', 'one\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  const thread = path.join(e.base, 'thread');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'thread', thread, 'main');
  e.ok(['review', '--debt', '--area', 'a'], { cwd: thread });
  e.ok(ADD, { cwd: thread });
  e.ok(['review', '--debt']);
  const [own, made] = e.events().filter((x) => x.do === 'review.open');
  assert.equal(own.borrowed, true);
  assert.ok(!made.borrowed);
  refused(e, ADD, { cwd: made.worktree }, made.reviewer);
}));
