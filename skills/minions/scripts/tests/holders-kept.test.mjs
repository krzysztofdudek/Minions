import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { setup, openQuestions } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const atOnce = (e) => e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
const add = (e, title, ...more) => e.ok(['add', '--tag', 'feature:work', title, '--words', 'w', ...more]).match(/^(\d+)/m)[1];
const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));
const waitMatters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind === 'wait');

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
