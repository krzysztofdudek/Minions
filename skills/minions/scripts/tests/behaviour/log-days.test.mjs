import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readBoard } from '../../lib/boards.mjs';
import { failuresOf } from '../../lib/failures.mjs';
import { engineCtx, engineTick } from '../../lib/engine.mjs';
import { makeReader } from '../../lib/reader.mjs';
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
  e.clock.shift(15 * DAY);
  const run = e.ok(['show', 'R1']);
  assert.match(run, /^its log went after 14 days$/m);
  assert.doesNotMatch(run, /^log:$/m);
  assert.match(e.ok(['show', 'B1']), /^log gone after 14 days: .*R1/m);
  assert.match(e.run(['log', 'R1']).err, /its log went after 14 days/);
  assert.equal(e.thing('B1').state, state);
  assert.match(e.ok(['show', String(card)]), /^exhibit: \d+\/shot\.png · at .+$/m);
  assert.ok(fs.existsSync(path.join(e.dir, '.minions', 'local', 'exhibits', String(card), 'shot.png')));
  const days = path.join(e.dir, '.minions', 'local', 'log');
  assert.deepEqual(fs.readdirSync(days).filter((n) => n !== 'swept'), []);
}));

// what lies on this machine of the days of its log: the folders of those days, and the runs it still keeps
const kept = (e) => ({ days: fs.readdirSync(path.join(e.dir, '.minions', 'local', 'log')).filter((n) => n !== 'swept'), runs: readBoard(e.dir).runs.size });

test('the log of a day over goes with the look of a hub while the engine is off, and with no command of anybody', withEnv({}, (e) => {
  sentBack(e);
  const hub = makeReader({ env: e.env() });
  hub.sweep(e.dir);
  assert.deepEqual([kept(e).days.length, kept(e).runs], [1, 1]);
  assert.equal(readBoard(e.dir).engine.on, false);
  e.clock.shift(15 * DAY);
  hub.sweep(e.dir);
  assert.deepEqual(kept(e).days, []);
  assert.match(e.ok(['show', 'R1']), /^its log went after 14 days$/m);
}));

test('the log of a day over goes with the round of an engine that no hub drives', withEnv({}, async (e) => {
  sentBack(e);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0);\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.equal(kept(e).days.length, 1);
  e.clock.shift(15 * DAY);
  await engineTick(engineCtx(e.dir, e.env()));
  assert.deepEqual(kept(e).days.filter((day) => day < new Date(Date.now() + DAY).toISOString().slice(0, 10)), []);
}));

test('a sweep of the logs that fails is told and stops no command', withEnv({}, (e) => {
  sentBack(e);
  const log = path.join(e.dir, '.minions', 'local', 'log');
  fs.rmSync(log, { recursive: true, force: true });
  fs.writeFileSync(log, 'no folder');
  const shown = e.run(['show', '1']);
  assert.equal(shown.code, 0, shown.all);
  assert.match(shown.err, /^the logs were not cleared: /m);
}));

test('the failing tests a run named are still known after its log went', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'red.mjs', "console.log('not ok 1 - the sum adds up');\nfor (let i = 0; i < 60; i++) console.log('noise ' + i);\nprocess.exit(1);\n")}`]);
  const card = e.card('one', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  e.run(['run', 'fast'], { cwd: wt });
  e.clock.shift(15 * DAY);
  assert.match(e.ok(['show', 'R1']), /^its log went after 14 days$/m);
  const run = [...readBoard(e.dir).runs.values()][0];
  assert.deepEqual([...failuresOf(e.dir, run)], ['not ok the sum adds up']);
}));

test('the log of a verdict goes by the day of the verdict, not of the review\'s opening', withEnv({}, (e) => {
  e.board('g', e.passing());
  const card = e.card('one', '[run] ok', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = /--code (\S+)/.exec(e.ok(['review', 'B1']))[1].replace(/[^a-z0-9]+$/i, '');
  e.clock.shift(3 * DAY);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'all of it', not_covered: 'none' }));
  e.ok(['verdict', 'V1', '--code', code]);
  e.clock.shift(12 * DAY);
  assert.match(e.ok(['show', 'V1']), /^log:$/m);
}));
