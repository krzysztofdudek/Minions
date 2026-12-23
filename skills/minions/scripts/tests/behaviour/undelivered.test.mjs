import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';

test('a command lists the agreed requirements no done card delivers', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--c', '[see] shown', '--words', 'agreed']);
  e.ok(['add', '--under', '2.1', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--c', '[owner] a credit note cancels', '--words', 'agreed']);
  e.ok(['add', 'a proposed requirement', '--kind', 'requirement', '--tag', 'feature:y', '--plain', PLAIN]);
  e.ok(['add', 'a delivered requirement', '--kind', 'requirement', '--c', '[owner] he takes it', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['tick', '6', '--words', 'delivered']);
  e.ok(['add', 'a pruned requirement', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['prune', '--branch', '7', 'all of it', '--why', 'not sold', '--words', 'tnij']);
  e.matter('a card of no requirement');
  assert.equal(e.json(['show', '6']).stage, 'delivered', e.ok(['show', '6']));

  const out = e.ok(['requirements', '--undelivered']);
  assert.equal(out.split('\n').slice(0, 4).join('\n'), [
    'agreed and not delivered: 3 requirements',
    '1 · invoices show the tax · under tag feature:x · 1 card cut, 0 done: 2 (agreed)',
    '2 · the tax per line · under requirement 1 (invoices show the tax) · 1 card cut, 0 done: 3 (ready)',
    '4 · credit notes · under tag feature:y · no card cut from it yet',
  ].join('\n'), 'proposed, delivered and pruned requirements are not listed, nor a card that is its own requirement');
  assert.match(out, /the session proposes the cards for what is missing/);
  assert.deepEqual(e.json(['requirements', '--undelivered']).undelivered.map((r) => r.card), [1, 2, 4]);
  assert.deepEqual(e.json(['requirements', '--undelivered', 'feature:y']).undelivered.map((r) => r.card), [4]);
  assert.deepEqual(e.json(['requirements', '--undelivered', '1']).undelivered.map((r) => [r.card, r.cut]), [[1, [{ card: 2, column: 'agreed' }]], [2, [{ card: 3, column: 'ready' }]]]);
  e.ok(['tick', '4', '--words', 'delivered']);
  assert.equal(e.ok(['requirements', '--undelivered', 'feature:y']), 'every agreed requirement under tag feature:y is delivered\n');
}));
