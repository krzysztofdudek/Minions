import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from '../board.mjs';

function init(e) {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
}

function reported(e) {
  init(e);
  const one = e.card('one', '[run] works', ['--area', 'a']);
  e.ok(['dispatch', String(one)]);
  const wt = e.json(['show', 'B1']).worktree;
  commitFile(wt, 'one.txt', 'x\n', `${one}: one`);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'see one.txt'], { cwd: wt });
  return one;
}

test('an open review of a batch shows in next, owner and the page state, with what it covers', withEnv({}, async (e) => {
  e.board('the goal');
  e.ok(['mode', 'strict', '--words', 'w']);
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  const one = e.card('one', '[see] works', ['--area', 'a']);
  e.ok(['dispatch', String(one)]);
  const wt = e.json(['show', 'B1']).worktree;
  commitFile(wt, 'one.txt', 'x\n', `${one}: one`);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'see one.txt'], { cwd: wt });
  assert.doesNotMatch(e.ok(['next']), /review open/);
  e.ok(['review', 'B1']);
  const line = new RegExp(`V1 of B1 · cards ${one} · reviewer r1`);
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), line);
  for (const got of [e.state(), e.owner(), e.json(['next'])]) {
    assert.deepEqual(got.reviews.map((r) => [r.label, r.kind, r.batches, r.cards]), [['V1', 'batch', ['B1'], [one]]]);
  }
}));

test('an open review of the debt shows while no card is doing or checking, and goes with its verdict', withEnv({}, async (e) => {
  const one = reported(e);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const out = e.ok(['review', '--debt']);
  const line = new RegExp(`review open: V1 of the debt · covers B1 · cards ${one} · reviewer r1`);
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), new RegExp(`- V1 of the debt · covers B1 · cards ${one}`));
  assert.deepEqual(e.state().reviews.map((r) => [r.label, r.kind, r.batches, r.cards]), [['V1', 'debt', ['B1'], [one]]]);
  const code = out.match(/--code ([a-z0-9]+)/)[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  e.ok(['verdict', 'V1', '--code', code]);
  assert.doesNotMatch(e.ok(['next']), /review open/);
  assert.deepEqual(e.state().reviews, []);
}));

test('config prints the worktrees value in force and says when the environment set it', withEnv({}, async (e) => {
  init(e);
  const set = path.join(e.wt, '{name}');
  const out = e.ok(['config']);
  assert.ok(out.split('\n').includes(`worktrees = ${set}   (set by the environment variable MINIONS_WORKTREES)   · this machine`), out);
  assert.equal(e.json(['config']).worktrees, set);
  assert.equal(e.json(['config'])['worktrees.from'], 'MINIONS_WORKTREES');
  const plain = { env: { MINIONS_WORKTREES: undefined } };
  assert.match(e.ok(['config'], plain), /^worktrees = \{repo\}\.minions\/\{name\} {3}· this machine$/m);
  assert.equal('worktrees.from' in e.json(['config'], plain), false);
}));
