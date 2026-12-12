import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('the landing summary counts his words as acts, the way Health does', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--area', 'billing', '--words', 'first sentence']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--area', 'billing', '--words', 'second sentence']);
  e.ok(['add', 'invoices go out by e-mail', '--kind', 'requirement', '--area', 'billing', '--words', 'first sentence']);
  e.ok(['add', 'invoices carry a number', '--kind', 'requirement', '--area', 'billing', '--words', 'third sentence']);
  e.ok(['add', 'invoices carry a date', '--kind', 'requirement', '--area', 'billing', '--words', 'third sentence']);

  const health = e.json(['health']).words.value;
  assert.equal(e.json(['board']).since.words, health, 'the summary and Health count the same acts');
  assert.equal(health, e.events().filter((x) => x.by === 'owner' && x.words).length);
}));
