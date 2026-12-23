import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { WORKER, SLOW, REVIEWER, runner, setup, settle, go } from '../engine-kit.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { cardWaits, holderLine } from '../../lib/waits.mjs';
import { proposals } from '../../lib/moves.mjs';
import { windowOpen } from '../../lib/windows.mjs';
import { clockMs } from '../../lib/clock.mjs';

const PLAIN = 'The owner would lose time.';
const NIGHTS = '23:00-07:00';

// a time zone in which the local hour is now the one given: the board reads a window in the machine's local time
function zoneAt(hour) {
  let o = (((hour - new Date().getUTCHours()) % 24) + 24) % 24;
  if (o > 14) o -= 24;
  return { TZ: o === 0 ? 'Etc/GMT' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}` };
}

function inZone(zone, fn) {
  const was = process.env.TZ;
  process.env.TZ = zone.TZ;
  try {
    return fn();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));
// a card that brings the code to the criteria given with --c, in feature:work
function add(e, title, ...more) {
  const criteria = more.filter((_, i) => more[i - 1] === '--c');
  const flags = more.filter((x, i) => x !== '--c' && more[i - 1] !== '--c');
  return e.card(title, criteria, ['--tag', 'feature:work', '--words', 'w', ...flags]);
}
const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);
const ticks = (e, zone) => e.ok(['_engine', '--once'], { env: zone });
const agents = (e) => e.json(['list', 'agents']).agents;
const batchCards = (e, label) => e.json(['show', label]).cards.map((c) => (typeof c === 'object' ? c.no : c));

test('add --window and edit --window record a window, none clears it, two equal times are refused, and a requirement and a card landed, done or dropped refuse it', withEnv({}, async (e) => {
  setup(e);
  const trial = add(e, 'trial at night', '--c', '[see] ok', '--window', '23:00-7:00', '--area', 'a');
  assert.equal(e.thing(trial).window, NIGHTS);
  assert.match(e.ok(['show', String(trial)]), /^window 23:00-07:00 \(its own\)$/m);
  e.ok(['edit', String(trial), '--window', '01:30-05:00']);
  assert.equal(e.thing(trial).window, '01:30-05:00');
  e.ok(['edit', String(trial), '--window', 'none']);
  assert.equal(e.thing(trial).window, undefined);
  assert.doesNotMatch(e.ok(['show', String(trial)]), /^window /m);
  let same;
  assert.equal(e.wrote(() => {
    same = e.run(['edit', String(trial), '--window', '07:00-07:00']);
  }), false);
  assert.equal(same.code, 2);
  assert.match(same.err, /a window from 07:00 to the same time is no window/);
  assert.equal(e.wrote(() => assert.match(e.run(['edit', String(trial), '--window', 'at night']).err, /a window is two times of the day, such as 23:00-07:00/)), false);
  const listed = e.leaf('by the list');
  assert.match(e.run(['add', '--under', `${listed}.1`, '--window', '3:00-03:00', '--words', 'w']).err, /to the same time is no window/);
  const byList = numberOf(e.ok(['add', '-'], { input: JSON.stringify([{ under: `${listed}.1`, window: '22:00-06:00' }]) }));
  assert.equal(e.thing(byList).window, '22:00-06:00');
  assert.match(e.run(['add', 'a requirement', '--kind', 'requirement', '--plain', PLAIN, '--window', NIGHTS, '--words', 'w']).err, /a requirement takes no window/);
  const requirement = numberOf(e.ok(['add', 'a requirement', '--kind', 'requirement', '--plain', PLAIN, '--words', 'w']));
  assert.equal(e.wrote(() => assert.match(e.run(['edit', String(requirement), '--window', NIGHTS]).err, new RegExp(`card ${requirement} is a requirement: nobody works one, so it takes no window`))), false);
  const filed = e.leaf('filed done');
  assert.match(e.run(['add', '--under', `${filed}.1`, '--done', '--window', NIGHTS, '--words', 'w']).err, /a card filed done takes no window/);
  const byHand = add(e, 'done by hand', '--c', '[see] ok');
  e.ok(['done', String(byHand), '--words', 'w']);
  assert.equal(e.wrote(() => assert.match(e.run(['edit', String(byHand), '--window', NIGHTS]).err, new RegExp(`card ${byHand} is done: no work on it starts any more, so it takes no window`))), false);
  const gone = add(e, 'dropped', '--c', '[see] ok');
  e.ok(['drop', String(gone), '--why', 'no', '--words', 'w']);
  assert.equal(e.wrote(() => assert.match(e.run(['edit', String(gone), '--window', NIGHTS]).err, new RegExp(`card ${gone} is dropped`))), false);
  ticks(e);
  await settle(e);
  ticks(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.wrote(() => assert.match(e.run(['edit', String(trial), '--window', NIGHTS]).err, new RegExp(`card ${trial} has landed: no work on it starts any more, so it takes no window`))), false);
}));

test('a card with the window 23:00-07:00 is open at 23:00, at 23:30 and at 06:59, and shut at 07:00 and at 12:00, in the machine\'s local time', withEnv({ git: false }, (e) => {
  const at = (h, m) => new Date(2026, 11, 14, h, m);
  for (const [h, m] of [[23, 0], [23, 30], [6, 59]]) assert.equal(windowOpen(NIGHTS, at(h, m)), true, `${h}:${m}`);
  for (const [h, m] of [[7, 0], [12, 0]]) assert.equal(windowOpen(NIGHTS, at(h, m)), false, `${h}:${m}`);
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'w']);
  const trial = String(add(e, 'trial at night', '--c', '[see] ok', '--window', NIGHTS));
  assert.match(e.ok(['show', trial], { env: zoneAt(12) }), /^held by: its window, which opens at 23:00$/m);
  assert.doesNotMatch(e.ok(['show', trial], { env: zoneAt(23) }), /held by: its window/);
  assert.equal(e.json(['show', trial], { env: zoneAt(12) }).shut.opens, '23:00');
  assert.equal(e.json(['show', trial], { env: zoneAt(23) }).shut, null);
}));

test('while a card is shut the engine does not dispatch it and dispatches the next Ready cards, starts no reviewer on its batch and no worker on it when it came back with something new, and starts them once the window opens', withEnv({}, async (e) => {
  setup(e, { worker: WORKER });
  const safety = e.leaf('secure it at night', ['[see] it is safe', '[see] the fix is in']);
  const secure = numberOf(e.ok(['add', '--under', `${safety}.1`, '--tag', 'feature:work', '--class', 'critical', '--area', 'auth', '--window', NIGHTS, '--words', 'w']));
  const day = add(e, 'in the same area by day', '--c', '[see] ok', '--area', 'auth');
  const reviewer = REVIEWER.replace('card: 1,', `card: ${secure},`).replace('about: 1 ', `about: ${secure} `);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', reviewer), '--words', 'use the script']);
  const noon = zoneAt(12);
  const night = zoneAt(23);
  assert.match(ticks(e, noon), /B1 dispatched: 1 card/);
  assert.deepEqual(batchCards(e, 'B1'), [day]);
  await settle(e);
  ticks(e, noon);
  await settle(e);
  ticks(e, noon);
  assert.equal(e.thing(secure).column, 'ready');
  assert.match(ticks(e, night), /B2 dispatched: 1 card/);
  assert.deepEqual(batchCards(e, 'B2'), [secure]);
  await settle(e);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
  const starts = agents(e).length;
  assert.doesNotMatch(ticks(e, noon), /opened on B2|reviewer/);
  assert.equal(agents(e).length, starts);
  assert.match(e.ok(['next'], { env: noon }), /B2 is reported and needs a review; it waits for its cards' window, which opens at 23:00/);
  assert.match(e.ok(['show', String(secure)], { env: noon }), /^held by: its cards' window, which opens at 23:00$/m);
  assert.match(ticks(e, night), /opened on B2[\s\S]*reviewer r\d+ started/);
  await settle(e);
  assert.equal(e.json(['show', 'B2']).state, 'back');
  const back = agents(e).length;
  assert.doesNotMatch(ticks(e, noon), /worker w\d+ started on B2/);
  assert.doesNotMatch(ticks(e, night), /worker w\d+ started on B2/, 'nothing new came since its worker, which keeps no thread to be told the finding in');
  assert.equal(agents(e).length, back);
  e.ok(['edit', String(secure), '--under', `${safety}.1`, '--under', `${safety}.2`]);
  assert.doesNotMatch(ticks(e, noon), /worker w\d+ started on B2/);
  assert.equal(agents(e).length, back);
  assert.match(e.ok(['next'], { env: noon }), /^\d+\. B2 came back: .*; it waits for its cards' window, which opens at 23:00/m);
  assert.match(ticks(e, night), /worker w\d+ started on B2/);
  await settle(e);
}));

test('an agent already at work on a card is not stopped when its window shuts', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  add(e, 'trial at night', '--c', '[see] ok', '--area', 'a', '--window', NIGHTS);
  assert.match(ticks(e, zoneAt(23)), /worker w1 started on B1/);
  ticks(e, zoneAt(12));
  assert.equal(e.thing('A1').state, 'running', 'the worker still works');
  go(e, 'B1');
  await settle(e);
  ticks(e, zoneAt(12));
  assert.equal(e.thing('A1').state, 'done');
  assert.equal(e.json(['show', 'B1']).state === 'reported' || e.json(['show', 'B1']).state === 'landed', true);
}));

test('a card with a window and a card without one, or two cards with different windows, never share a batch', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'w']);
  e.ok(['set', 'batch.max', '5', '--words', 'w']);
  const one = add(e, 'night one', '--c', '[see] ok', '--area', 'a', '--window', NIGHTS);
  const byDay = add(e, 'by day', '--c', '[see] ok', '--area', 'a');
  const early = add(e, 'early', '--c', '[see] ok', '--area', 'a', '--window', '04:00-06:00');
  const two = add(e, 'night two', '--c', '[see] ok', '--area', 'a', '--window', '23:00-07:00');
  const groups = inZone(zoneAt(12), () => proposals(libCtx(e).board(), { every: true }).map((p) => p.cards.map((c) => c.no)));
  assert.deepEqual(groups.map((g) => [...g].sort()), [[one, two], [byDay], [early]]);
  const mixed = e.run(['dispatch', String(one), String(byDay), '--here']);
  assert.equal(mixed.code, 1);
  assert.match(mixed.err, new RegExp(`a batch never mixes cards of different windows: window 23:00-07:00 for ${one}, no window for ${byDay}`));
  assert.match(e.run(['dispatch', String(one), String(early), '--here']).err, new RegExp(`window 23:00-07:00 for ${one}, window 04:00-06:00 for ${early}`));
}));

test('when the window opens the engine starts the card in the board\'s order, priority first, in the next free place', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  const byDay = add(e, 'by day', '--c', '[see] ok', '--area', 'a');
  const night = add(e, 'at night first', '--c', '[see] ok', '--area', 'b', '--window', NIGHTS, '--priority', '1');
  const too = add(e, 'by day too', '--c', '[see] ok', '--area', 'c');
  const order = (zone) => inZone(zone, () => proposals(libCtx(e).board(), { every: true }).filter((p) => !p.shut).map((p) => p.cards[0].no));
  assert.deepEqual(order(zoneAt(12)), [byDay, too]);
  assert.deepEqual(order(zoneAt(23)), [night, byDay, too]);
  assert.match(ticks(e, zoneAt(23)), /B1 dispatched: 1 card/);
  assert.deepEqual(batchCards(e, 'B1'), [night]);
  go(e, 'B1');
  await settle(e);
}));

test('next and show say that a shut card waits for its window and when it opens, and the engine raises no lead call for that wait', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  const trial = add(e, 'trial at night', '--c', '[see] ok', '--area', 'a', '--window', NIGHTS);
  const vpn = add(e, 'behind the vpn', '--c', '[see] ok', '--area', 'b', '--needs', 'vpn');
  const noon = zoneAt(12);
  const next = e.ok(['next'], { env: noon });
  assert.match(next, new RegExp(`^\\d+\\. card ${trial} stays in Ready until 23:00: its window is 23:00-07:00 +→ .* show ${trial}$`, 'm'));
  assert.doesNotMatch(next, new RegExp(`dispatch ${trial}\\b`));
  assert.match(e.ok(['show', String(trial)], { env: noon }), /^held by: its window, which opens at 23:00$/m);
  const ctx = libCtx(e);
  const later = clockMs() + 2 * 86400000;
  inZone(noon, () => {
    assert.deepEqual(holderLine(ctx, cardOf(ctx.board(), trial), later), { held: true, text: 'its window, which opens at 23:00' });
    assert.deepEqual(cardWaits(ctx, later).flatMap((w) => w.cards.map((id) => ctx.board().cards.get(id).no)), [vpn]);
  });
  ticks(e, noon);
  assert.equal(e.run(['show', 'L1']).code, 1);
}));

test('a dispatch by hand of a shut card dispatches it and says it is shut and when it opens, while next offers no such dispatch', withEnv({}, (e) => {
  e.board('g');
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'w']);
  const trial = add(e, 'trial at night', '--c', '[see] ok', '--area', 'a', '--window', NIGHTS);
  const noon = zoneAt(12);
  assert.doesNotMatch(e.ok(['next'], { env: noon }), new RegExp(`→ .*dispatch ${trial}`));
  assert.match(e.ok(['next'], { env: zoneAt(23) }), new RegExp(`→ .*dispatch ${trial}`));
  const out = e.ok(['dispatch', String(trial)], { env: noon });
  assert.match(out, new RegExp(`^B1 open: cards ${trial}`, 'm'));
  assert.match(out, new RegExp(`^card ${trial} is shut until 23:00 \\(window 23:00-07:00\\): B1 starts now on your word$`, 'm'));
}));

test('the engine starts no worker and no reviewer on a card outside a window set on it or on a tag above it, starts the other Ready cards meanwhile, and a card without a window as before', withEnv({}, async (e) => {
  setup(e);
  e.ok(['tag', 'feature:trials', '--title', 'Trials', '--words', 'w']);
  e.ok(['tag', 'feature:trials', '--parent', 'feature:work', '--words', 'w']);
  e.ok(['tag', 'feature:work', '--window', NIGHTS, '--words', 'w']);
  e.ok(['tag', 'feature:day', '--title', 'By day', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work feature:day', '--words', 'w']);
  const trial = e.card('a trial', '[see] ok', ['--tag', 'feature:trials', '--area', 'a', '--words', 'w']);
  const byDay = e.card('by day', '[see] ok', ['--tag', 'feature:day', '--area', 'b', '--words', 'w']);
  assert.match(e.ok(['show', String(trial)], { env: zoneAt(12) }), /^window 23:00-07:00 \(tag feature:work\)$/m);
  const t = ticks(e, zoneAt(12));
  assert.match(t, /B1 dispatched: 1 card/);
  assert.deepEqual(batchCards(e, 'B1'), [byDay]);
  assert.doesNotMatch(t, /B2 dispatched/);
  await settle(e);
  assert.match(ticks(e, zoneAt(23)), /B\d dispatched: 1 card/);
  assert.equal(e.thing(trial).column, 'doing');
  await settle(e);
}));
