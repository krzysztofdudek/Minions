import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from './helpers.mjs';


// requirement 1 is delivered by cards 2 and 3 once they are done; card 4 is one of its cards too, but not done, so its commit adds no place
function board(e) {
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', '2: the tax line');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', '3: the total');
  commitFile(e.dir, 'docs/notes.md', 'a note\n', '4: the tax note');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'feature:work', '--title', 'Work', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'invoices show the tax', '--kind', 'requirement', '--plain', 'An invoice shows its tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  for (const title of ['the tax line', 'the total', 'the tax note']) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--words', 'w']);
}

function deliver(e, nos) {
  for (const no of nos) {
    e.ok(['done', no, '--note', 'built', '--by', 'w1']);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
}

test('show of a requirement carries its places: the files changed by the commits of the cards that delivered it, and no others', withEnv({}, (e) => {
  board(e);
  const places = () => e.ok(['show', '1']).match(/^places: .*$/m)[0];
  assert.equal(places(), 'places: none yet');
  deliver(e, ['2', '3']);
  const files = e.ok(['show', '1']);
  assert.match(places(), /^places: 2 files, changed by the commits of cards 2 3/);
  assert.match(files, /src\/tax\.mjs/);
  assert.match(files, /src\/total\.mjs/);
  assert.doesNotMatch(files, /docs\/notes\.md/);
}));
