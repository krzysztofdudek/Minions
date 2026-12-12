import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('health lists each sentence of the owner once, and counts his acts by via', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--area', 'billing', '--words', 'first sentence']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--area', 'billing', '--words', 'second sentence']);
  e.ok(['add', 'invoices go out by e-mail', '--kind', 'requirement', '--area', 'billing', '--words', 'first sentence']);

  const acts = e.events().filter((x) => x.by === 'owner' && x.words);
  const detail = e.json(['health', 'words']);
  const words = detail.items.map((x) => x.words);
  assert.equal(words.filter((w) => w === 'first sentence').length, 1, 'a sentence recorded twice shows once');
  assert.equal(words.filter((w) => w === 'second sentence').length, 1);

  const count = e.json(['health']).words.value;
  assert.equal(count, acts.length, 'the count is his acts, not the sentences or the runs of one sentence');
}));
