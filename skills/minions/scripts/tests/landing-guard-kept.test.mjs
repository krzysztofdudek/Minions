import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './board.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { NEXT } from '../lib/store.mjs';

function okCheck(e) {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

// a card of the product, under a requirement of its own that a look proves; its number
const card = (e, title, flags) => String(e.card(title, '[see] ok', flags));

test('a worker started after a conflict with a new target tip is not an attempt; one after the same tip again, or after a red, is', withEnv({}, (e) => {
  okCheck(e);
  const c1 = card(e, 'menu', ['--tag', 'feature:work', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', c1]);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const worker = () => ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch().id, runner: 'x', pid: 999999 }]);
  const fail = (kind, commit) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'x', commit }]);
  const attempts = () => ctx.board().workerAttempts(batch());
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'a'.repeat(40));
  assert.equal(attempts(), 0);
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'b'.repeat(40));
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'b'.repeat(40));
  worker();
  assert.equal(attempts(), 2);
  fail('red');
  worker();
  assert.equal(attempts(), 3);
  ctx.append([{ do: 'batch.takeover', batch: batch().id, worker: 'w9', why: 'fresh' }]);
  assert.equal(attempts(), 0);
}));

test('after two reds, a conflict with a new target tip as the latest return leaves an attempt for the worker that resolves it', withEnv({}, (e) => {
  okCheck(e);
  const c1 = card(e, 'menu', ['--tag', 'feature:work', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', c1]);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const worker = () => ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch().id, runner: 'x', pid: 999999 }]);
  const fail = (kind, tip) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'x', commit: tip ? tip.repeat(40) : undefined }]);
  const attempts = () => ctx.board().workerAttempts(batch());
  for (let i = 0; i < 2; i++) {
    worker();
    fail('red');
  }
  worker();
  fail('conflict', 'a');
  assert.equal(attempts(), 2);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  worker();
  assert.equal(attempts(), 3);
  fail('conflict', 'a');
  assert.equal(attempts(), 3);
  assert.match(e.ok(['next']), /minions takeover B1 /);
}));

test('with no agent on record, next counts attempts from the returns: conflicts with a new tip of the target are free, reds are not', withEnv({}, (e) => {
  okCheck(e);
  const c1 = card(e, 'menu', ['--tag', 'feature:work', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', c1]);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const fail = (kind, tip) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'README.md', commit: tip ? tip.repeat(40) : undefined }]);
  for (const tip of ['a', 'b', 'c']) fail('conflict', tip);
  assert.equal(ctx.board().attemptsUsed(batch()), 1);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  fail('conflict', 'c');
  fail('red');
  assert.equal(ctx.board().attemptsUsed(batch()), 2);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  fail('red');
  assert.equal(ctx.board().attemptsUsed(batch()), 3);
  assert.match(e.ok(['next']), /^\d+\. B1 came back 6 times: .* → minions takeover B1 /m);
  ctx.append([{ do: 'batch.takeover', batch: batch().id, worker: 'w9', why: 'fresh' }]);
  assert.equal(ctx.board().attemptsUsed(batch()), 0);
}));
