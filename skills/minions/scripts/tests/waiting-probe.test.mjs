import test from 'node:test';
import assert from 'node:assert/strict';
import { git, commitFile, withEnv } from './helpers.mjs';

const setup = (e) => e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

function land(e, card, batch, file) {
  e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, '--words', 'w']);
  e.ok(['dispatch', String(card)]);
  const wt = e.json(['show', batch]).worktree;
  commitFile(wt, file, 'x\n', `${card}: ${file}`);
  return e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

const column = (e, card) => e.json(['show', String(card)]).column;

test('a probe added to a done card with --at runs on the target at once and the card stays done when it is green', withEnv({}, (e) => {
  setup(e);
  const before = git(e.dir, 'rev-parse', 'main');
  land(e, 1, 'B1', 'fix.txt');
  const out = e.ok(['probe', '1', has('fix.txt'), '--at', before]);
  assert.match(out, /^P1 of card 1 on main: green \(R\d+\) · card 1 is in done$/m);
  assert.equal(column(e, 1), 'done');
  assert.match(e.ok(['health']), /probes: 1 standing, 1 green at the tip/);
}));

test('a probe red on the target when added to a done card runs again at later landings and the card is done once it is green', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('later.txt')]);
  assert.equal(column(e, 1), 'checking');
  assert.match(land(e, 2, 'B2', 'other.txt'), /^P1 of card 1 on main: RED \(R\d+\) · card 1 is in checking$/m);
  assert.equal(column(e, 2), 'done');
  assert.match(land(e, 3, 'B3', 'later.txt'), /^P1 of card 1 on main: green \(R\d+\) · card 1 is in done$/m);
  assert.equal(column(e, 1), 'done');
}));

test('gate runs the probe a finished card waits on and counts the card by the result', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('hand.txt')]);
  assert.match(e.run(['gate']).out, /open: 1 checking/);
  commitFile(e.dir, 'hand.txt', 'x\n', 'by hand');
  assert.doesNotMatch(e.run(['gate']).out, /open: /);
  assert.equal(column(e, 1), 'done');
}));

test('with land.probes set to batch a landing leaves the probe of a finished card to the gate', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.probes', 'batch', '--words', 'w']);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('later.txt')]);
  assert.doesNotMatch(land(e, 2, 'B2', 'later.txt'), /^P1 of card 1/m);
  assert.equal(column(e, 1), 'checking');
  e.run(['gate']);
  assert.equal(column(e, 1), 'done');
}));
