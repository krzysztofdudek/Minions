import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo } from '../board.mjs';

const TAG = 'feature:work';

test('a leaf of a repository with no checkout on this machine gets no card, is told and ends no round: the other leaves get theirs and Ready work is handed out', withEnv({}, (e) => {
  e.board('the goal');
  const shop = makeRepo(path.join(e.base, 'shop'));
  e.ok(['repo', 'add', 'shop', shop]);
  e.ok(['tag', TAG, '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', TAG, '--words', 'w']);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a stand-in']);
  e.ok(['set', 'wip', '0', '--words', 'none at work']);
  const away = e.leaf('in the shop', '[run] it works', ['--tag', TAG, '--repo', 'shop']);
  const waiting = e.card('waiting already', '[run] it works', ['--tag', TAG]);
  const here = e.leaf('in the product', '[run] it works', ['--tag', TAG]);
  e.ok(['engine', 'on', '--words', 'drive']);
  fs.renameSync(shop, `${shop} moved`);
  e.ok(['set', 'wip', '1', '--words', 'one at work']);
  const first = e.round();
  assert.match(first, new RegExp(`no checkout of shop here: no card is opened for requirement ${away} `));
  assert.match(first, /1 card opened for criteria the target does not meet/);
  const list = e.json(['list']).cards.filter((c) => c.kind !== 'requirement');
  assert.equal(list.length, 2, `the card of ${here} is filed beside the one that waited, and none for ${away}`);
  assert.equal(e.json(['show', String(waiting)]).column, 'doing', 'the round went on and handed out the card that waited');
}));
