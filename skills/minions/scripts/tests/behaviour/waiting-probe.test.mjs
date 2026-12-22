import test from 'node:test';
import assert from 'node:assert/strict';
import { git, commitFile, withEnv } from '../board.mjs';

const setup = (e) => e.board('the goal', e.passing('node -e 0'));

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

function land(e, card, batch, file) {
  const no = e.card(`card ${card}`, '[run] green', ['--area', `a${card}`]);
  e.ok(['dispatch', String(no)]);
  const wt = e.json(['show', batch]).worktree;
  commitFile(wt, file, 'x\n', `${card}: ${file}`);
  return { no, out: e.ok(['report', batch, '--done', 'all'], { cwd: wt }) };
}

const column = (e, card) => e.json(['show', String(card)]).column;

test('a probe added to a done card with --at runs on the target at once and the card stays done when it is green', withEnv({}, (e) => {
  setup(e);
  const before = git(e.dir, 'rev-parse', 'main');
  const { no } = land(e, 1, 'B1', 'fix.txt');
  const out = e.ok(['probe', String(no), has('fix.txt'), '--at', before]);
  assert.match(out, new RegExp(`^P1 of card ${no} on main: green \\(R\\d+\\) · card ${no} is in done$`, 'm'));
  assert.equal(column(e, no), 'done');
  assert.doesNotMatch(e.ok(['health']), /standing/, 'a probe of a done card stands guard over nothing');
}));

test('a probe red on the target when added to a done card runs again at later landings and the card is done once it is green', withEnv({}, (e) => {
  setup(e);
  const { no } = land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', String(no), has('later.txt')]);
  assert.equal(column(e, no), 'checking');
  const second = land(e, 2, 'B2', 'other.txt');
  assert.match(second.out, new RegExp(`^P1 of card ${no} on main: RED \\(R\\d+\\) · card ${no} is in checking$`, 'm'));
  assert.equal(column(e, second.no), 'done');
  assert.match(land(e, 3, 'B3', 'later.txt').out, new RegExp(`^P1 of card ${no} on main: green \\(R\\d+\\) · card ${no} is in done$`, 'm'));
  assert.equal(column(e, no), 'done');
}));

test('gate runs the probe a finished card waits on and counts the card by the result', withEnv({}, (e) => {
  setup(e);
  const { no } = land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', String(no), has('hand.txt')]);
  assert.match(e.run(['gate']).out, /open: 3 checking/);
  commitFile(e.dir, 'hand.txt', 'x\n', 'by hand');
  assert.doesNotMatch(e.run(['gate']).out, /open: /);
  assert.equal(column(e, no), 'done');
}));
