import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { proposals } from '../lib/moves.mjs';

// cards 3 and 6 are Ready inside the engine's tag, card 3 cut from requirement 1 through requirement 2; card 5 is outside the engine's tag
// the board is taken out of tracing, so a card with no agreed requirement behind it is accepted as before: the prunings are under test here
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['tag', 'feature:x', '--title', 'The invoices', '--words', 'the invoices are on']);
  e.ok(['tag', 'feature:y', '--title', 'The credit notes', '--words', 'the credit notes are on']);
  e.ok(['set', 'engine.tags', 'feature:x', '--words', 'drive']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  e.ok(['add', 'the tax line on screen', '--from', '2', '--tag', 'feature:x', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '4', '--tag', 'feature:y', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'the date on every page', '--tag', 'feature:x', '--c', '[see] shown', '--words', 'w']);
}

const offered = (e) => proposals(engineCtx(e.dir, e.env()).board(), { every: true }).flatMap((p) => p.cards.map((c) => c.no));

test('a card cut from a pruned requirement is held: dispatch refuses it naming the pruning, next does not offer it, and the engine starts nothing of it', withEnv({ git: false }, (e) => {
  tree(e);
  assert.deepEqual(offered(e), [3, 6]);
  e.ok(['prune', '--branch', '1', 'invoices show the tax', '--why', 'the client drops it', '--words', 'tnij']);
  const d = e.run(['dispatch', '3', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /card 3 is blocked by requirement 1, pruned by X1/);
  assert.match(e.ok(['show', '3']), /^blocked by: requirement 1, pruned by X1$/m);
  assert.doesNotMatch(e.ok(['next']), /dispatch 3\b/);
  assert.deepEqual(offered(e), [6], 'the engine starts the card outside the pruning and not the one under it');
}));

test('lifting the pruning lets a held card go to work again', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '--branch', '1', 'invoices show the tax', '--why', 'the client drops it', '--words', 'tnij']);
  assert.equal(e.run(['dispatch', '3', '--here']).code, 1);
  e.ok(['prune', 'lift', 'X1', '--why', 'the client wants it back', '--words', 'wracamy']);
  assert.deepEqual(offered(e), [3, 6]);
  assert.match(e.ok(['dispatch', '3', '--here']), /B1 open/);
}));

test('a batch already open on a card cut from a pruned requirement is not held by the pruning', withEnv({ git: false }, (e) => {
  tree(e);
  assert.match(e.ok(['dispatch', '3', '--here']), /B1 open/);
  e.ok(['prune', '--branch', '1', 'invoices show the tax', '--why', 'the client drops it', '--words', 'tnij']);
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
}));

test('a pruning on a tag holds the cards under the tag, and a card outside it is dispatched as before', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '--branch', 'tag:feature:x', 'the invoices', '--why', 'the shop sells at home', '--words', 'tylko kraj']);
  assert.match(e.run(['dispatch', '6', '--here']).err, /card 6 is blocked by tag feature:x, pruned by X1/);
  assert.match(e.ok(['dispatch', '5', '--here']), /B1 open/);
}));
