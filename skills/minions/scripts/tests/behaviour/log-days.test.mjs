import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { testClock } from '../../lib/clock.mjs';
import { withEnv, commitFile, wtOf, script } from '../board.mjs';

const DAY = 24 * 60 * 60 * 1000;

const red = (e) => e.board('g', ['--check', `fast=${script(e, 'red.mjs', "console.log('the check said no');\nprocess.exit(1);\n")}`]);

// a card in an open batch whose check came back red
function sentBack(e) {
  red(e);
  const card = e.card('one', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.run(['run', 'fast'], { cwd: wt });
  return { card, wt };
}

test('show of a run prints its log on the machine that made it, and show of the card and batch lists it with the day it goes', withEnv({}, (e) => {
  const { card } = sentBack(e);
  assert.match(e.ok(['show', 'R1']), /^log:\n(.*\n)*?the check said no$/m);
  for (const id of ['B1', String(card)]) assert.match(e.ok(['show', id]), /^log here, goes \d{4}-\d\d-\d\d: .*R1/m);
}));

test('once log.days have passed the log of that day is gone, the open batch goes on, and show says the log went and after how many days', withEnv({}, (e) => {
  const { card } = sentBack(e);
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'picture');
  e.ok(['exhibit', String(card), shot]);
  const state = e.thing('B1').state;
  testClock.shift(15 * DAY);
  const run = e.ok(['show', 'R1']);
  assert.match(run, /^its log went after 14 days$/m);
  assert.doesNotMatch(run, /^log:$/m);
  assert.match(e.ok(['show', 'B1']), /^log gone after 14 days: .*R1/m);
  assert.match(e.run(['log', 'R1']).err, /its log went after 14 days/);
  assert.equal(e.thing('B1').state, state);
  assert.match(e.ok(['show', String(card)]), /^exhibit: \d+\/shot\.png$/m);
  assert.ok(fs.existsSync(path.join(e.dir, '.minions', 'local', 'exhibits', String(card), 'shot.png')));
  const days = path.join(e.dir, '.minions', 'local', 'log');
  assert.deepEqual(fs.readdirSync(days).filter((n) => n !== 'swept'), []);
}));
