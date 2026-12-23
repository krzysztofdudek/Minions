import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, makeRepo } from './helpers.mjs';
import { readTable } from './places-kit.mjs';

test('a requirement lists the files changed by the commits of the cards that delivered it, and no others', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  for (const title of ['the tax line', 'the tax note', 'the total', 'the tax check']) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(e.json(['show', '1']).places, { files: [], cards: [] });
  assert.match(e.ok(['show', '1']), /^places: none yet$/m);
  for (const [no, file, subject] of [['2', 'src/tax.mjs', 'The tax line'], ['5', 'src/total.mjs', 'The total']]) {
    const since = git(e.dir, 'rev-parse', 'HEAD');
    commitFile(e.dir, file, 'export const rate = 0.23;\n', subject);
    e.ok(['land', '--here', no, '--since', since]);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
  // no card brought it, whatever its subject says
  commitFile(e.dir, 'docs/notes.md', 'a note\n', '2: the tax note');
  assert.deepEqual(e.json(['show', '1']).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [2, 5] });
  const text = e.ok(['show', '1']);
  assert.match(text, /^places: 2 files, changed by the commits of cards 2 5$/m);
  assert.match(text, /^  src\/tax\.mjs$/m);
  assert.match(text, /^  src\/total\.mjs$/m);
  assert.doesNotMatch(text, /docs\/notes\.md/);
}));
