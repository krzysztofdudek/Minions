import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, parts } from './helpers.mjs';

const column = (e, no) => e.json(['show', String(no)]).column;

test('next proposes batches by area and respects after, wip, batch.max, unshaped and parked cards; next --check', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.run(['next', '--check']).code, 3);
  e.ok(['set', 'batch.max', '2']);
  e.ok(['set', 'wip', '2']);
  const cards = [
    { plain: 'The owner would lose time.', title: 'ui 1', area: 'ui', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'ui 2', area: 'ui', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'ui 3', area: 'ui', c: ['[see] a'] },
    { plain: 'The owner would lose time.', title: 'api 1', area: 'api', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'api 2', area: 'api', c: ['[see] a'], after: [4] },
    { plain: 'The owner would lose time.', title: 'no shape', area: 'db' }, { plain: 'The owner would lose time.', title: 'deferred', area: 'db', c: ['[see] a'] },
    { plain: 'The owner would lose time.', title: 'loose 1', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'crit', area: 'ui', c: ['[see] a'], class: 'critical' }, { plain: 'The owner would lose time.', title: 'crit sec', area: 'sec', c: ['[see] a'], class: 'critical' }, { plain: 'The owner would lose time.', title: 'sec plain', area: 'sec', c: ['[see] a'] },
  ];
  const f = path.join(e.base, 'c.json');
  fs.writeFileSync(f, JSON.stringify(cards.map((c) => ({ ...c, tags: ['work'] }))));
  e.ok(['add', '--file', f, '--words', 'all of them']);
  e.ok(['set', 'engine.tags', 'work', '--words', 'the work is on']);
  e.ok(['defer', '7', '--why', 'later', '--words', 'later']);
  const out = e.ok(['next']);
  assert.match(out, /1 ready card has no criterion and waits for the lead, who writes what done means: 6/);
  assert.match(out, /2 ready cards in area ui +→ minions dispatch 1 2$/m);
  assert.match(out, /1 ready card in area api +→ minions dispatch 4$/m);
  assert.doesNotMatch(out, /dispatch 3\b/);
  assert.doesNotMatch(out, /dispatch 8\b/);
  assert.equal(e.run(['next', '--check']).code, 0);
  e.ok(['set', 'wip', '9']);
  const out2 = e.ok(['next']);
  assert.match(out2, /1 ready card in area api +→ minions dispatch 4$/m);
  assert.doesNotMatch(out2, /dispatch [^\n]*\b5\b/);
  assert.doesNotMatch(out2, /dispatch 3\b/);
  assert.doesNotMatch(out2, /dispatch 9\b/);
  assert.match(out2, /1 ready card \(critical\) in area sec +→ minions dispatch 10$/m);
  assert.match(out2, /no area: collisions are not checked +→ minions dispatch 8$/m);
}));

test('a plain folder: cards, decisions, questions, done, see, tick work; dispatch without --here works a card in the folder and its report finishes it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'plain goal', '--words', 'go']);
  e.ok(['add', 'write notes', '--c', '[see] readable', '--c', '[owner] I like them', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--words', 'w']);
  e.ok(['decide', 'keep it short', '--scope', 'all', '--words', 'his word']);
  e.ok(['ask', '--scope', 'once', 'which tone?', ...parts({ meanwhile: 'plain' })]);
  assert.match(e.ok(['done', '1', '--note', 'written']), /1 checking \(\[see\] needs someone else to look, \[owner\] tick 2\)/);
  e.ok(['see', '1', '--note', 'read it', '--by', 'r1']);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  assert.match(e.ok(['next']), /^\d\. card 1 waits for the owner's tick on 1 criterion: settle it, or write it up for the owner → minions ask .* --blocks 1 \[--look <card>\/<exhibit>\]$/m);
  assert.match(e.ok(['tick', '1', '--words', 'nice']), /1 done/);
  assert.equal(column(e, 1), 'done');
  const d = e.ok(['dispatch', '2']);
  assert.ok(d.includes(`B1 open: cards 2 · worker w1 · ${fs.realpathSync(e.dir)}`), d);
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'see the file']), /^B1 finished by its report in .*: nothing lands · cards 2 done$/m);
}));
