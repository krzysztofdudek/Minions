import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile } from './helpers.mjs';
import { engineLockDir } from '../lib/engine.mjs';

const board = (e) => e.json(['board']);
const started = (e, args) => e.ok(['dispatch', ...args]).match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  fs.writeFileSync(path.join(e.base, 'ok.mjs'), 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=node "${path.join(e.base, 'ok.mjs')}"`]);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
}

function report(e, no, wt, card) {
  commitFile(wt, `f${card}.txt`, 'x\n', `${card}: done`);
  e.ok(['report', `B${no}`, '--done', 'all'], { cwd: wt });
}

// a live engine of a hub holds the board
function driven(dir) {
  const lock = engineLockDir(dir);
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n`);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: null, parent: process.pid }));
}

test('handed out: a batch a session dispatched is running, led by that session, in board --json and in next, and never waits for the engine', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.deepEqual(board(e).board.lead, { who: 'nobody', sessions: [] });
  assert.deepEqual(board(e).next.map((x) => x.waits), ['the engine to be on', 'the engine to be on']);
  started(e, ['1']);
  const s = board(e);
  assert.deepEqual(s.handed.map((x) => [x.batch, x.session, x.worker, x.cards]), [['B1', 'lead', 'w1', [1]]]);
  assert.equal(s.columns.doing[0].session, 'lead');
  assert.equal(s.handed[0].line, 'at work, led by the session lead');
  assert.deepEqual(s.board.lead, { who: 'session', sessions: ['lead'] });
  assert.deepEqual(s.next.map((x) => [x.kind, x.hand ?? false]), [['worker', true], ['dispatch', false]]);
  assert.equal(s.next[1].waits, 'the session to hand it out');
  assert.doesNotMatch(s.next.map((x) => x.waits).join('\n'), /engine/);
  assert.match(e.ok(['next']), /^running: B1 · cards 1 · worker w1 · led by the session lead, which handed it out$/m);
  assert.deepEqual(e.json(['next']).handed.map((x) => x.batch), ['B1']);
}));

test('handed out: reported work leaves running and shows as finished, started by a session', withEnv({}, async (e) => {
  setup(e);
  const wt = started(e, ['1']);
  report(e, 1, wt, 1);
  const s = board(e);
  assert.deepEqual(s.handed, []);
  assert.deepEqual(s.finished.map((x) => [x.label, x.by, x.session, x.cards, x.outcome]), [['B1', 'session', 'lead', [1], 'landed']]);
  assert.deepEqual(s.landings.map((x) => [x.batch, x.by]), [['B1', 'session']]);
  assert.deepEqual(s.board.lead, { who: 'nobody', sessions: [] });
  assert.doesNotMatch(e.ok(['next']), /^running:/m);
}));

test('handed out: a cancelled batch and a stale one are not running', withEnv({}, async (e) => {
  setup(e);
  started(e, ['1']);
  e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.deepEqual(board(e).handed, []);
  assert.deepEqual(board(e).finished.map((x) => [x.label, x.by, x.outcome]), [['B1', 'session', 'cancelled']]);
  started(e, ['2']);
  assert.deepEqual(board(e).handed.map((x) => x.batch), ['B2']);
  e.ok(['set', 'stale', '0']);
  const s = board(e);
  assert.deepEqual(s.handed, []);
  assert.equal(s.columns.doing[0].session, null);
  assert.deepEqual(s.board.lead, { who: 'nobody', sessions: [] });
}));

test('handed out: a dispatch in the owner\'s words is led by the session that relayed them', withEnv({}, async (e) => {
  setup(e);
  e.ok(['dispatch', '1', '--words', 'do it', '--by', 'console-a']);
  assert.deepEqual(board(e).handed.map((x) => x.session), ['console-a']);
}));

test('handed out: the engine leads when it is on and a hub runs it, and a session\'s batch stays named as its own', withEnv({}, async (e) => {
  setup(e);
  started(e, ['1']);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a stand-in']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.equal(board(e).board.lead.who, 'session');
  driven(e.dir);
  const s = board(e);
  assert.deepEqual(s.board.lead, { who: 'engine', sessions: [] });
  assert.deepEqual(s.handed.map((x) => x.batch), ['B1']);
}));
