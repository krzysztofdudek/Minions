import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('a batch opened on the card that the sync then drops as the later one does not land, and next shows the command that cancels it', withEnv({ git: false }, (e) => {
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
  for (const m of [one, two]) {
    m.ok(['_engine', '--once']);
    const card = m.json(['list']).cards.find((c) => c.kind !== 'requirement');
    m.ok(['dispatch', String(card.no), '--worker', 'w', '--force']);
  }
  for (const m of [one, two, one, two]) m.ok(['sync']);
  const [late] = [one, two];
  const told = late.ok(['next']).match(/name the same criteria, filed in two places: card (\d+) was dropped as the later of the two, so (B[\w-]+) cannot land: cancel it\s+→ .*cancel (B[\w-]+)/);
  assert.ok(told, 'next names the move');
  const [, card, held, cancel] = told;
  assert.equal(cancel, held);
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [card]: { state: 'done', proof: 'it works', tests: { [`${card}.1`]: ['it works'] } } }, not_covered: 'nothing' }));
  const checkout = late.json(['show', held]).worktree;
  const report = e.ok(['report', held, '--file', file, '--root', late.dir], { cwd: checkout, env: { MINIONS_HOME: path.join(e.base, 'home of Mac'), MINIONS_WORKTREES: undefined } });
  assert.match(report, new RegExp(`^${held} reported, held: cards `, 'm'));
  assert.match(late.run(['land', held]).all, new RegExp(`${held} cannot land`));
  late.ok(['cancel', held, '--why', 'the other card carries it']);
  assert.doesNotMatch(late.ok(['next']), /filed in two places/);
}));
