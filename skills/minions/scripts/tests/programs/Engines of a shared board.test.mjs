import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeRepo, withEnv } from '../board.mjs';
import { POSIX } from '../Say kit.mjs';
import { ON_TRIAL, WORDS, beaten, sharedBoard } from '../Shared present kit.mjs';

test('two machines whose engines open a card for one criterion at the same moment hold one card, and the second engine says who filed it', POSIX, withEnv(ON_TRIAL, (e) => {
  const shop = makeRepo(path.join(e.base, 'shop'));
  const { origin, machines: [one, two], there } = sharedBoard(e, ['one', 'two'], (m) => {
    m.ok('repo', 'add', 'shop', shop);
    m.ok('set', 'product', 'shop', ...WORDS);
    m.ok('tag', 'feature:work', '--title', 'The work', ...WORDS);
    e.leaf('The door shuts', '[run] it shuts', ['--tag', 'feature:work'], { cwd: m.dir });
  });
  two.ok('repo', 'add', 'shop', shop);
  for (const m of [one, two]) {
    for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', 'node -e 0 {prompt}'], ['wip', '0']]) m.ok('set', name, value, ...WORDS);
    m.ok('engine', 'on', ...WORDS);
  }
  const theirs = beaten(e, origin, two, ['_engine', '--once']);
  const mine = one.ok('_engine', '--once');
  assert.match(theirs(), /1 card opened for criteria the target does not meet: 3$/m);
  assert.match(mine, /no card is opened for requirement 2: card 3 \(.*\) was filed first for that criterion, by two on \S+ at \S+; nothing is written$/m);
  assert.doesNotMatch(mine, /label/);
  assert.equal(there(), two.tip());
  one.ok('sync');
  for (const m of [one, two]) {
    const cards = m.json('list', 'cards').cards.filter((c) => c.kind !== 'requirement');
    assert.deepEqual(cards.map((c) => [c.no, c.column]), [[3, 'ready']]);
  }
}));
