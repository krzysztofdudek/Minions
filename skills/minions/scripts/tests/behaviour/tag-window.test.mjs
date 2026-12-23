import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { proposals } from '../../lib/moves.mjs';

const PLAIN = 'The owner would lose time.';
const NIGHTS = '23:00-07:00';
const MORNING = '06:00-12:00';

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

const add = (e, tag, title, ...more) => String(e.card(title, '[see] ok', ['--tag', tag, '--words', 'w', ...more]));
const history = (e) => e.json(['show', 'tag:feature:work']).history;
function setup(e) {
  e.board('g');
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}
const openCards = (e) => proposals(engineCtx(e.dir, e.env()).board(), { every: true }).filter((p) => !p.shut).flatMap((p) => p.cards.map((c) => c.no)).sort((x, y) => x - y);

test('tag with a window records it with his words, none clears it, and without his words it is refused', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  const before = history(e);
  const wrote = e.wrote(() => e.run(['tag', 'feature:work', '--window', NIGHTS]));
  assert.equal(wrote, false);
  const refused = e.run(['tag', 'feature:work', '--window', NIGHTS]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /setting the window of the tag feature:work is the owner's: it needs his exact words/);
  assert.deepEqual(history(e), before);
  assert.match(e.run(['tag', 'feature:work', '--window', '07:00-07:00', '--words', 'w']).err, /a window from 07:00 to the same time is no window/);
  assert.match(e.run(['tag', 'feature:none', '--window', NIGHTS, '--words', 'w']).err, /there is no tag feature:none/);
  assert.match(e.run(['tag', 'feature:work', '--window', NIGHTS, '--title', 'The nights', '--words', 'w']).err, /--window sets the window of tag feature:work on its own: give it without --title/);
  assert.deepEqual(history(e), before);
  e.ok(['tag', 'feature:work', '--window', '23:00-7:00', '--words', 'the nights are his']);
  const set = history(e).at(-1);
  assert.deepEqual([set.by, set.words], ['owner', 'the nights are his']);
  assert.match(e.ok(['tag', 'feature:work']), /^window 23:00-07:00$/m);
  assert.match(e.ok(['tag', 'feature:work', '--window', NIGHTS, '--words', 'the nights are his']), /tag feature:work has the window 23:00-07:00 already: nothing is recorded/);
  assert.match(e.ok(['tag', 'feature:work']), /^window 23:00-07:00$/m);
  e.ok(['tag', 'feature:work', '--window', 'none', '--words', 'the days are his too']);
  const cleared = history(e).at(-1);
  assert.deepEqual([cleared.by, cleared.words], ['owner', 'the days are his too']);
  assert.doesNotMatch(e.ok(['tag', 'feature:work']), /^window /m);
}));

test('a card under a tag, under a tag below it, or filed after the window was set, starts only inside the window of the tag', withEnv({}, (e) => {
  setup(e);
  e.ok(['tag', 'feature:trials', '--title', 'Trials', '--words', 'w']);
  e.ok(['tag', 'feature:trials', '--parent', 'feature:work', '--words', 'w']);
  const filedBefore = add(e, 'feature:trials', 'a trial filed before', '--area', 'a');
  e.ok(['tag', 'feature:work', '--window', NIGHTS, '--words', 'the nights are his']);
  const belowAfter = add(e, 'feature:trials', 'a trial filed after', '--area', 'b');
  const underAfter = add(e, 'feature:work', 'a card under the tag', '--area', 'c');
  const noon = zoneAt(12);
  const night = zoneAt(23);
  for (const no of [filedBefore, belowAfter, underAfter]) {
    assert.match(e.ok(['show', no], { env: noon }), /^window 23:00-07:00 \(tag feature:work\)$/m, `card ${no} shows the window of its tag`);
    assert.match(e.ok(['show', no], { env: noon }), /^held by: its window, which opens at 23:00$/m, `card ${no} is shut at noon`);
    assert.doesNotMatch(e.ok(['show', no], { env: night }), /^held by: its window/m, `card ${no} is open at night`);
  }
  assert.match(e.ok(['next'], { env: noon }), /window is 23:00-07:00 \(tag feature:work\)/);
  assert.deepEqual(inZone(noon, () => openCards(e)), []);
  assert.deepEqual(inZone(night, () => openCards(e)), [Number(filedBefore), Number(belowAfter), Number(underAfter)].sort((x, y) => x - y));
}));

test('a card that several windows reach starts only while all of them are open, and clearing its own window names the tag windows still reaching it', withEnv({}, (e) => {
  setup(e);
  e.ok(['tag', 'feature:work', '--window', NIGHTS, '--words', 'the nights are his']);
  const no = add(e, 'feature:work', 'a morning trial', '--area', 'a', '--window', MORNING);
  assert.deepEqual(inZone(zoneAt(6), () => openCards(e)), [Number(no)]);
  assert.match(e.ok(['show', no], { env: zoneAt(8) }), /^held by: its window, which opens at 06:00$/m);
  assert.match(e.ok(['show', no], { env: zoneAt(23) }), /^held by: its window, which opens at 06:00$/m);
  assert.match(e.ok(['show', no], { env: zoneAt(12) }), /^held by: its windows, which opens at 06:00$/m);
  assert.match(e.ok(['edit', no, '--window', 'none']), new RegExp(`^card ${no} has no window of its own; the tag feature:work still holds it to 23:00-07:00$`, 'm'));
  assert.match(e.ok(['show', no], { env: zoneAt(12) }), /^held by: its window, which opens at 23:00$/m);
  assert.match(e.ok(['edit', no, '--window', MORNING]), new RegExp(`^card ${no} has window 06:00-12:00 of its own; the tag feature:work also holds it to 23:00-07:00$`, 'm'));
  assert.match(e.ok(['show', no], { env: zoneAt(12) }), /^held by: its windows, which opens at 06:00$/m);
}));
