import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const PLAIN = 'You would see the list in order.';
const OLD = '# Sorting\n\nThe list is sorted by hand.\n';
const NEW = '# Sorting\n\nThe list is sorted by date, as decided.\n';
const text = (no) => `card ${no} has 1 decision since its document last changed: rewrite the card on its current state, or turn it into a requirement`;
const move = (no) => new RegExp(`^\\d+\\. ${text(no)} → .*show ${no}$`, 'm');

function files(e) {
  const old = path.join(e.base, 'old.md');
  const next = path.join(e.base, 'new.md');
  fs.writeFileSync(old, OLD);
  fs.writeFileSync(next, NEW);
  return { old, next };
}

test('next offers a card whose decisions are newer than its document: the offer goes once the card is rewritten, and comes back for a decision after it', withEnv({ git: false }, (e) => {
  e.board('g');
  const { old, next } = files(e);
  const no = e.matter('sorted list', ['--doc', old, '--plain', PLAIN, '--c', '[see] it is in order']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', `card:${no}`, '--words', 'sort by date']);
  assert.match(e.ok(['next']), move(no));
  e.ok(['edit', String(no), '--doc', next, '--words', 'rewrite it']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
  e.ok(['decide', 'Ties keep the order of entry.', '--scope', `card:${no}`, '--words', 'ties']);
  assert.match(e.ok(['next']), move(no));
}));

test('a decision older than the document, and a card with no document, are not offered', withEnv({ git: false }, (e) => {
  e.board('g');
  const { old, next } = files(e);
  const no = e.matter('sorted list', ['--doc', old, '--plain', PLAIN, '--c', '[see] it is in order']);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', `card:${no}`, '--words', 'sort by date']);
  e.ok(['edit', String(no), '--doc', next, '--words', 'rewrite it']);
  const bare = e.matter('no document', ['--plain', PLAIN, '--c', '[see] ok']);
  e.ok(['decide', 'Dates are in UTC.', '--scope', `card:${bare}`, '--words', 'utc']);
  assert.doesNotMatch(e.ok(['next']), /since its document last changed/);
}));

test('dispatch names the same move before a worker starts on such a card, and starts it; once the card is in work the offer waits', withEnv({}, (e) => {
  e.board('g');
  const { old } = files(e);
  const no = e.matter('sorted list', ['--doc', old, '--plain', PLAIN, '--c', '[see] it is in order']);
  e.ok(['decide', 'Sort by date, not by hand.', '--scope', `card:${no}`, '--words', 'sort by date']);
  const out = e.ok(['dispatch', String(no), '--here']);
  assert.match(out, new RegExp(`^${text(no)} · .*show ${no}$`, 'm'));
  assert.equal(e.thing(no).column, 'doing');
  assert.doesNotMatch(e.ok(['next']), new RegExp(`card ${no} has`));
}));
