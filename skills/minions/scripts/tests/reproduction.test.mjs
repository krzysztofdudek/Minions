import test from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, withEnv } from './helpers.mjs';

const setup = (e) => e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a defect whose probe is red on the target is given to a worker', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  assert.match(e.ok(['dispatch', '1']), /^B1 open: /m);
  assert.match(e.ok(['brief', 'B1']), /A defect you cannot reproduce: report it "stuck" with "reproduced": false and what you tried\./);
}));

test('a defect with no probe and no check of its own is not given to a worker, and the board says so', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box', '--words', 'w']);
  const r = e.run(['dispatch', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1 is a defect with nothing a command can run to show its fault/);
  assert.equal(e.events().filter((x) => x.do === 'batch.open').length, 0);
  assert.match(e.ok(['next']), /1 ready defect card has nothing a command can run to show its fault: 1/);
}));

test('a defect with a check of its own and no red run of it on the target is not given to a worker', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] the search box stays on its row', '--words', 'w']);
  const r = e.run(['dispatch', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1 is a defect with no reproduction red on main now/);
}));

test('a defect whose probe passes on the target is not given to a worker, and the probe is not run again for the same commit', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  commitFile(e.dir, 'fixed.txt', 'x\n', 'the fix');
  const r = e.run(['dispatch', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1 is a defect with no reproduction red on main now/);
  const runs = () => e.events().filter((x) => x.do === 'run' && x.probe).length;
  const before = runs();
  assert.equal(e.run(['dispatch', '1']).code, 1);
  assert.equal(runs(), before);
}));

test('a defect its worker could not reproduce is not dispatched again until a probe is added', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false } } }) });
  e.ok(['answer', 'Q1', 'look at the steps again']);
  assert.match(e.run(['dispatch', '1', '--force']).err, /card 1 is a defect its worker could not reproduce \(B1\)/);
  e.ok(['probe', '1', has('other.txt')]);
  assert.match(e.ok(['dispatch', '1', '--force']), /^B2 open: /m);
}));

test('"reproduced": false is taken only from a defect reported stuck', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'z', reproduced: false } } }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /"reproduced": false goes with a defect reported stuck/);
}));

test('a defect with a check of its own and no red run of it on the target is named as waiting, and no dispatch is offered', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] the search box stays on its row', '--words', 'w']);
  const next = e.ok(['next']);
  assert.match(next, /1 ready defect card waits for its fault to be shown, and no worker is given it until a probe shows it: 1/);
  assert.doesNotMatch(next, /dispatch 1\b/);
  assert.match(e.ok(['health', 'waits']), /card 1 waits for its fault to be shown/);
}));

test('a defect whose probe passes on the target is named as waiting once a run has shown it passes', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  commitFile(e.dir, 'fixed.txt', 'x\n', 'the fix');
  assert.match(e.ok(['next']), /dispatch 1\b/);
  assert.equal(e.run(['dispatch', '1']).code, 1);
  const next = e.ok(['next']);
  assert.match(next, /1 ready defect card waits for its fault to be shown/);
  assert.doesNotMatch(next, /dispatch 1\b/);
  assert.match(e.ok(['health', 'waits']), /card 1 waits for its fault to be shown/);
}));

test('a defect whose probe is red on the target is offered for dispatch and not named as waiting', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  const next = e.ok(['next']);
  assert.match(next, /dispatch 1\b/);
  assert.doesNotMatch(next, /waits for its fault to be shown/);
}));

test('a defect its worker could not reproduce is named as waiting until a probe is added', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--probe', has('fixed.txt'), '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false } } }) });
  e.ok(['answer', 'Q1', 'look at the steps again']);
  assert.match(e.ok(['health', 'waits']), /card 1 waits for its fault to be shown, and its worker could not reproduce it/);
  e.ok(['probe', '1', has('other.txt')]);
  assert.doesNotMatch(e.ok(['health', 'waits']), /card 1 waits for its fault/);
}));
