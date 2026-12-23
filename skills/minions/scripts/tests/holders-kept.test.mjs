import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { setup, openQuestions } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';
import { allWaits, holderLine } from '../lib/waits.mjs';
import { HELD_COLUMNS } from '../lib/holders.mjs';
import { clockMs } from '../lib/clock.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const DAYS = 2 * 86400000;

const atOnce = (e) => e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
const add = (e, title, ...more) => e.ok(['add', '--tag', 'feature:work', title, '--words', 'w', ...more]).match(/^(\d+)/m)[1];
const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));
const waitMatters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind === 'wait');

// every open card has a holder, or is in a wait past its limit, which is what gets a lead call
function everyCardAnswered(e, where) {
  const ctx = libCtx(e);
  const now = clockMs() + DAYS;
  const b = ctx.board();
  const over = new Set(allWaits(ctx, now).filter((w) => w.over).flatMap((w) => w.cards));
  for (const c of b.cards.values()) {
    if (!HELD_COLUMNS.includes(b.column(c))) continue;
    const h = holderLine(ctx, c, now);
    assert.ok(h.held ? h.text : over.has(c.id), `${where}: card ${c.no} in ${b.column(c)} has neither a holder nor a wait: ${h.text}`);
  }
}

test('holder in ideas: an idea about commissioned work: held for as long as it stands', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checks.slow.cmd', 'node -e 0', '--words', 'a slow one']);
  const first = add(e, 'the first card', '--done', '--note', 'in 0.9');
  const no = e.ok(['add', '--tag', 'feature:work', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', first, '--plain', 'You would find things sooner.']).match(/^(\d+)/m)[1];
  assert.equal(e.json(['show', no]).column, 'ideas');
  for (const [want, later] of [[/^the session that leads the board, whose word or the owner's lets it in$/, 0], [/^the session that leads the board/, DAYS]]) {
    const ctx = libCtx(e);
    const h = holderLine(ctx, cardOf(ctx.board(), no), clockMs() + later);
    assert.equal(h.held, true, h.text);
    assert.match(h.text, want);
  }
  everyCardAnswered(e, 'an idea about commissioned work');
  assert.match(e.ok(['show', no]), /^held by: ./m);
}));

test('a kind of wait the code does not know by name shows in health, in next and on the card, and goes to the lead', withEnv({}, async (e) => {
  setup(e);
  add(e, 'one', '--c', '[run] it works');
  const ctx = libCtx(e);
  const card = cardOf(ctx.board(), 1);
  ctx.append([{ do: 'card.edit', card: card.id, set: { criteria: [{ text: 'the weather is fine', by: 'weather' }] } }, { do: 'card.done', card: card.id, cards: [card.id], note: 'made by hand' }]);
  assert.equal(e.json(['show', '1']).column, 'checking');
  atOnce(e);
  const [w] = e.json(['health', 'waits']).items;
  assert.deepEqual([w.kind, w.label, w.over], ['unheld', '1', true]);
  assert.match(e.ok(['next']), /card 1 \(checking\) waits for .* and nobody brings it/);
  assert.match(e.ok(['show', '1']), /^held by: nobody since \S+: it waits for /m);
  assert.deepEqual(waitMatters(e).map((m) => m.cards.map((c) => c.no)), [[1]]);
  assert.deepEqual(openQuestions(e), [], 'the owner is asked nothing');
}));
