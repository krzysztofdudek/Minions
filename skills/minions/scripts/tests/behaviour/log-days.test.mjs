import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { testClock } from '../../lib/clock.mjs';
import { readBoard } from '../../lib/boards.mjs';
import { failuresOf } from '../../lib/failures.mjs';
import { withEnv, commitFile, wtOf, script, PROCESSES } from '../board.mjs';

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

test('once log.days have passed the log of that day is gone, the open batch goes on, and show says the log went and after how many days', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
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

test('the failing tests a run named are still known after its log went', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'red.mjs', "console.log('not ok 1 - the sum adds up');\nfor (let i = 0; i < 60; i++) console.log('noise ' + i);\nprocess.exit(1);\n")}`]);
  const card = e.card('one', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  e.run(['run', 'fast'], { cwd: wt });
  testClock.shift(15 * DAY);
  assert.match(e.ok(['show', 'R1']), /^its log went after 14 days$/m);
  const run = [...readBoard(e.dir).runs.values()][0];
  assert.deepEqual([...failuresOf(e.dir, run)], ['not ok the sum adds up']);
}));

test('the log of a verdict goes by the day of the verdict, not of the review\'s opening', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  e.board('g', e.passing());
  const card = e.card('one', '[run] ok', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = /--code (\S+)/.exec(e.ok(['review', 'B1']))[1].replace(/[^a-z0-9]+$/i, '');
  testClock.shift(3 * DAY);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'all of it', not_covered: 'none' }));
  e.ok(['verdict', 'V1', '--code', code]);
  testClock.shift(12 * DAY);
  assert.match(e.ok(['show', 'V1']), /^log:$/m);
}));
