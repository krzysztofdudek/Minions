import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { board, card, leaf, land, owner, forgetful, prove } from '../Criteria kit.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { clockMs } from '../../lib/clock.mjs';
import { paceJson } from '../../lib/pace.mjs';
import { health, stats } from '../../lib/health.mjs';
import { digest } from '../../lib/views.mjs';

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const matter = (e, title) => e.matter(title, ['--c', '[owner] it works', '--words', 'yes']);
const finish = (e, no) => {
  owner(e, 'tick', String(no));
  owner(e, 'done', String(no), '--note', 'checked by hand');
};

// the commands' answer, which has to be the same once every past entry is gone
const context = (e) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });

function counted(e) {
  const { done, filed } = e.json(['pace']);
  const finished = e.json(['stats']).cards.columns.done ?? 0;
  const ctx = context(e);
  ctx.board = () => forgetful(e);
  const alone = paceJson(ctx.board(), { now: clockMs() });
  assert.deepEqual([alone.done, alone.filed, stats(ctx).cards.columns.done ?? 0], [done, filed, finished]);
  return { done: Object.values(done), filed: Object.values(filed), finished };
}

test('with the past thrown away, matters done on the owner\'s word and cards filed are counted as before by pace and stats', withEnv({}, (e) => {
  e.board('the goal');
  const again = matter(e, 'done, sent back and done again');
  const away = matter(e, 'put away');
  const gone = matter(e, 'filed and dropped');
  finish(e, again);
  e.clock.shift(13 * HOUR);
  assert.deepEqual(counted(e), { done: [0, 0, 1], filed: [0, 0, 3], finished: 1 });

  owner(e, 'return', String(again));
  assert.deepEqual(counted(e), { done: [0, 0, 0], filed: [0, 0, 3], finished: 0 });
  finish(e, again);
  owner(e, 'defer', String(away), '--why', 'later');
  owner(e, 'drop', String(gone), '--why', 'not wanted');
  // a card that was dropped still counts as filed
  assert.deepEqual(counted(e), { done: [1, 1, 1], filed: [0, 0, 3], finished: 1 });

  const late = matter(e, 'filed and dropped at once');
  owner(e, 'drop', String(late), '--why', 'not wanted');
  assert.deepEqual(counted(e), { done: [1, 1, 1], filed: [1, 1, 4], finished: 1 });

  owner(e, 'drop', String(again), '--why', 'not wanted after all');
  assert.deepEqual(counted(e), { done: [0, 0, 0], filed: [1, 1, 4], finished: 0 });
}));

test('a card is counted as done and as filed until 3, 12 and 24 hours have passed, and no longer', withEnv({}, (e) => {
  e.board('the goal');
  finish(e, matter(e, 'one'));
  let passed = 0;
  for (const [i, hours] of [3, 12, 24].entries()) {
    const at = (ms) => {
      e.clock.shift(ms - passed);
      passed = ms;
      return counted(e);
    };
    const before = at(hours * HOUR - MINUTE);
    const after = at(hours * HOUR + MINUTE);
    assert.deepEqual([before.done[i], before.filed[i]], [1, 1], `${hours} h`);
    assert.deepEqual([after.done[i], after.filed[i]], [0, 0], `${hours} h`);
  }
}));

test('a landing counts its card as done until it is reverted, and the next landing counts it at its own time', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list opens', '[see] the list opens');
  const no = card(e, `${req}.1`);
  land(e, no, 'open.txt');
  owner(e, 'see', String(no), '--note', 'it opens', '--by', 'tester');
  e.clock.shift(5 * HOUR);
  assert.deepEqual(counted(e).done, [0, 1, 1]);
  owner(e, 'revert', 'B1', '--why', 'not this way');
  assert.deepEqual(counted(e).done, [0, 0, 0]);
  land(e, no, 'open-2.txt');
  owner(e, 'see', String(no), '--note', 'it opens', '--by', 'tester');
  assert.deepEqual(counted(e).done, [1, 1, 1]);
}));

// every count a command gives, asked of the board as read and again with the list of past entries gone
function everyCount(e, emptied) {
  const ctx = context(e);
  const b = ctx.board();
  if (emptied) {
    b.events.length = 0;
    b.byId.clear();
    ctx.board = () => b;
  }
  const page = digest(ctx);
  const { requirements, debt } = health(ctx);
  return {
    pace: paceJson(b, { now: clockMs() }).text,
    stats: stats(ctx).cards,
    next: page.counts,
    lines: page.lines.filter((l) => /^(cards|tags|in work outside)\b/.test(l)),
    health: { requirements: requirements?.text, debt: debt.text },
  };
}

test('with the list of past entries gone, every count of cards reads as before, also of a card a run of a check made done', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list exports', '[run:slow] the export passes');
  e.ok(['probe', String(req), '--test', 'export', '--criterion', '1']);
  land(e, card(e, `${req}.1`), 'export.txt');
  prove(e);
  const waits = leaf(e, 'the list prints', '[see] the list prints');
  card(e, `${waits}.1`);
  const whole = everyCount(e, false);
  assert.match(whole.pace, /last 3 h: 1 done, 2 filed/);
  assert.deepEqual(everyCount(e, true), whole);
}));
