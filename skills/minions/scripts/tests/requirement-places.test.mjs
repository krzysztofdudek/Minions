import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, beforeTracing } from './helpers.mjs';

test('a requirement lists the files changed by the commits of the cards that delivered it, and no others', withEnv({}, (e) => {
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', '2: the tax line');
  commitFile(e.dir, 'docs/notes.md', 'a note\n', '3: the tax note');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', '4: the total; 5: the tax check');
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  for (const title of ['the tax line', 'the tax note', 'the total', 'the tax check']) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(e.json(['show', '1']).places, { files: [], cards: [] });
  assert.match(e.ok(['show', '1']), /^places: none yet$/m);
  for (const no of ['2', '5']) {
    e.ok(['done', no, '--note', 'built', '--by', 'w1']);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
  assert.deepEqual(e.json(['show', '1']).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [2, 5] });
  const text = e.ok(['show', '1']);
  assert.match(text, /^places: 2 files, changed by the commits of cards 2 5$/m);
  assert.match(text, /^  src\/tax\.mjs$/m);
  assert.match(text, /^  src\/total\.mjs$/m);
  assert.doesNotMatch(text, /docs\/notes\.md/);
}));
