import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const PLAIN = 'You would see the list in order.';
const OLD = '# Sorting\n\nThe list is sorted by hand.\n';
const NEW = '# Sorting\n\nThe list is sorted by date, as decided.\n';
const TEXT = 'card 1 has 1 decision since its document last changed: rewrite the card on its current state, or turn it into a requirement';
const MOVE = new RegExp(`^\\d+\\. ${TEXT} → .*show 1$`, 'm');

function files(e) {
  const old = path.join(e.base, 'old.md');
  const next = path.join(e.base, 'new.md');
  fs.writeFileSync(old, OLD);
  fs.writeFileSync(next, NEW);
  return { old, next };
}

test('next offers a card whose decisions are newer than its document: the offer goes once the card is rewritten, and comes back for a decision after it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const { old, next } = files(e);
  e.ok(['add', 'sorted list', '--doc', old, '--plain', PLAIN, '--c', '[see] it is in order']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', 'card:1', '--words', 'sort by date']);
  assert.match(e.ok(['next']), MOVE);
  e.ok(['edit', '1', '--doc', next, '--words', 'rewrite it']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
  e.ok(['decide', 'Ties keep the order of entry.', '--scope', 'card:1', '--words', 'ties']);
  assert.match(e.ok(['next']), MOVE);
}));

test('a decision older than the document, and a card with no document, are not offered', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const { old, next } = files(e);
  e.ok(['add', 'sorted list', '--doc', old, '--plain', PLAIN, '--c', '[see] it is in order']);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', 'card:1', '--words', 'sort by date']);
  e.ok(['edit', '1', '--doc', next, '--words', 'rewrite it']);
  e.ok(['add', 'no document', '--plain', PLAIN, '--c', '[see] ok']);
  e.ok(['decide', 'Dates are in UTC.', '--scope', 'card:2', '--words', 'utc']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
}));

test('dispatch names the same move before a worker starts on such a card, and starts it; once the card is in work the offer waits', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const { old } = files(e);
  e.ok(['add', 'sorted list', '--doc', old, '--plain', PLAIN, '--c', '[see] it is in order', '--words', 'go']);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', 'card:1', '--words', 'sort by date']);
  const out = e.ok(['dispatch', '1', '--here']);
  assert.match(out, new RegExp(`^${TEXT} · .*show 1$`, 'm'));
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.doesNotMatch(e.ok(['next']), /card 1 has/);
}));
