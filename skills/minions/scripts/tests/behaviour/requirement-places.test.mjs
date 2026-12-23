import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from '../board.mjs';

test('a requirement lists the files changed by the commits of the cards that delivered it, and no others', withEnv({}, (e) => {
  e.board('g');
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const cards = [1, 2, 3, 4].map(() => Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'w', '--again']).match(/^(\d+) /m)[1]));
  const of = () => e.json(['show', String(leaf)]);
  assert.deepEqual(of().places, { files: [], cards: [] });
  assert.match(e.ok(['show', String(leaf)]), /^places: none yet$/m);
  for (const [no, file, subject] of [[String(cards[0]), 'src/tax.mjs', 'The tax line'], [String(cards[3]), 'src/total.mjs', 'The total']]) {
    const since = git(e.dir, 'rev-parse', 'HEAD');
    commitFile(e.dir, file, 'export const rate = 0.23;\n', subject);
    e.ok(['land', '--here', no, '--since', since]);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
  // no card brought it, whatever its subject says
  commitFile(e.dir, 'docs/notes.md', 'a note\n', `${cards[0]}: the tax note`);
  assert.deepEqual(of().places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [cards[0], cards[3]] });
  const text = e.ok(['show', String(leaf)]);
  assert.match(text, new RegExp(`^places: 2 files, changed by the commits of cards ${cards[0]} ${cards[3]}$`, 'm'));
  assert.match(text, /^  src\/tax\.mjs$/m);
  assert.match(text, /^  src\/total\.mjs$/m);
  assert.doesNotMatch(text, /docs\/notes\.md/);
}));
