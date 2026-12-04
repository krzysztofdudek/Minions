import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

function initWithCheck(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
}

test('land --here with --since attaches the commits after it to a card; side work goes to zero', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
  assert.match(e.ok(['land', '--here', '1', '--since', start]), /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.events().find((x) => x.do === 'batch.open').base, start);
  assert.match(e.ok(['health']), /^side work: 0 commits/m);
}));

test('land --here with --since a later commit takes only the commits after that one', withEnv({}, (e) => {
  initWithCheck(e);
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  const since = commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  commitFile(e.dir, 'h3.txt', '3\n', 'hand 3');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  assert.match(e.ok(['land', '--here', '1', '--since', since]), /^B1 landed at/m);
  assert.equal(e.events().find((x) => x.do === 'batch.open').base, since);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
}));

test('revert of a batch opened with --here undoes its commits with a new commit, runs the landing check and returns the cards to Ready', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  e.ok(['land', '--here', '1', '--since', start]);
  assert.ok(fs.existsSync(path.join(e.dir, 'h1.txt')));
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at [0-9a-f]{7} · fast green \(R\d+\) · cards 1 back in Ready$/m);
  assert.ok(!fs.existsSync(path.join(e.dir, 'h1.txt')));
  assert.equal(git(e.dir, 'log', '-1', '--format=%s'), 'Revert B1: not wanted');
  const rev = e.events().find((x) => x.do === 'batch.revert');
  assert.equal(rev.commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.equal(e.events().filter((x) => x.do === 'run').pop().commit, rev.commit);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.ok(['health']), /reverts 1/);
}));
