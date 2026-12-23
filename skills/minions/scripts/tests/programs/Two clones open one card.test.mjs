import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, makeRepo, commitFile } from '../board.mjs';
import { world, sameBoard, onMachine } from '../sync-kit.mjs';

test('two clones whose engines open a card for the same criteria before either has heard of the other hold one card after their sync', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Mac');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  const shop = makeRepo(path.join(e.base, 'shop'));
  commitFile(shop, 'code.txt', 'code\n', 'code');
  one.ok(['repo', 'add', 'shop', shop]);
  two.ok(['repo', 'add', 'shop', shop]);
  one.ok(['set', 'product', 'shop', '--words', 'w']);
  one.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'w']);
  one.ok(['set', 'engine.tags', 'feature:work', '--words', 'w']);
  one.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a stand-in']);
  one.ok(['set', 'wip', '0', '--words', 'none at work']);
  const top = one.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'It works.', '--words', 'w']).match(/^(\d+) /m)[1];
  one.ok(['add', 'a leaf', '--kind', 'requirement', '--from', top, '--plain', 'It works.', '--c', '[run] it works', '--tag', 'feature:work', '--words', 'w']);
  one.ok(['engine', 'on', '--words', 'drive']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['_engine', '--once']);
  two.ok(['_engine', '--once']);
  for (const m of [one, two, one, two]) m.ok(['sync']);
  sameBoard(one, two);
  for (const m of [one, two]) {
    const cards = m.json(['list']).cards.filter((c) => c.kind !== 'requirement');
    assert.deepEqual(cards.map((c) => c.column).sort(), ['dropped', 'ready']);
  }
}));
