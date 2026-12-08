import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';
const order = (e) => e.json(['board']).order;
const column = (e, name) => e.json(['list', 'cards', '--column', name]).cards.map((c) => c.no);

// 1 and 2 ready, 3 idea, 4 in consideration, 5 requirement agreed, 6 the owner's own, 7 put away, 8 idea
function mixed(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'first ready', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'second ready', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'looked at', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['consider', '4']);
  e.ok(['add', 'a requirement', '--kind', 'requirement', '--words', 'w']);
  e.ok(['add', 'his own', '--for', 'owner', '--words', 'w']);
  e.ok(['add', 'put away', '--c', '[see] ok', '--words', 'w']);
  e.ok(['defer', '7', '--why', 'later', '--words', 'w']);
  e.ok(['add', 'last idea', '--kind', 'idea', '--plain', PLAIN]);
}

test('--before and --after take cards of any columns not started; the answer gives both places', withEnv({ git: false }, (e) => {
  mixed(e);
  assert.deepEqual(order(e), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.match(e.ok(['move', '8', '--before', '1']), /^8 is 1 of 2 in ideas · 1 of 8 in the whole order$/m);
  assert.deepEqual(order(e), [8, 1, 2, 3, 4, 5, 6, 7]);
  assert.match(e.ok(['move', '3', '--after', '1']), /^3 is 2 of 2 in ideas · 3 of 8 in the whole order$/m);
  assert.deepEqual(order(e), [8, 1, 3, 2, 4, 5, 6, 7]);
  assert.match(e.ok(['move', '4', '--before', '2']), /4 is 1 of 1 in considering · 4 of 8/);
  assert.match(e.ok(['move', '5', '--after', '8']), /5 is 1 of 1 in agreed · 2 of 8/);
  assert.match(e.ok(['move', '6', '--before', '7']), /6 is 1 of 1 in owner · 7 of 8/);
  assert.match(e.ok(['move', '7', '--before', '8']), /7 is 1 of 1 in parked · 1 of 8/);
  assert.deepEqual(order(e), [7, 8, 5, 1, 3, 4, 2, 6]);
  assert.match(e.ok(['move', '2', '--before', '3', '--words', 'before the idea']), /2 is 2 of 2 in ready · 5 of 8/);
  assert.deepEqual(order(e), [7, 8, 5, 1, 2, 3, 4, 6]);
}));

test('top and bottom stay inside the column and take the place beside its first or last card', withEnv({ git: false }, (e) => {
  mixed(e);
  assert.match(e.ok(['move', '8', '--top']), /8 is 1 of 2 in ideas · 3 of 8 in the whole order/);
  assert.deepEqual(order(e), [1, 2, 8, 3, 4, 5, 6, 7]);
  assert.match(e.ok(['move', '1', '--bottom']), /1 is 2 of 2 in ready · 2 of 8/);
  assert.match(e.ok(['move', '4', '--top']), /4 is 1 of 1 in considering · 5 of 8/);
  assert.deepEqual(order(e), [2, 1, 8, 3, 4, 5, 6, 7]);
}));

test('top and bottom keep the place of a card already first or last in its column', withEnv({ git: false }, (e) => {
  mixed(e);
  e.ok(['move', '3', '--after', '1']);
  e.ok(['move', '4', '--before', '2']);
  assert.deepEqual(order(e), [1, 3, 4, 2, 5, 6, 7, 8]);
  e.ok(['move', '1', '--top']);
  assert.deepEqual(order(e), [1, 3, 4, 2, 5, 6, 7, 8]);
  e.ok(['move', '2', '--bottom']);
  assert.deepEqual(order(e), [1, 3, 4, 2, 5, 6, 7, 8]);
}));

test('any caller places a card that is not accepted, and the order of Ready that next takes from stays', withEnv({ git: false }, (e) => {
  mixed(e);
  const taken = () => e.ok(['next']).split('\n').filter((l) => l.includes('dispatch'));
  const ready = column(e, 'ready');
  const proposed = taken();
  assert.ok(proposed.length);
  for (const args of [['move', '3', '--before', '1'], ['move', '4', '--before', '3'], ['move', '8', '--after', '1'], ['move', '3', '--after', '2'], ['move', '8', '--top'], ['move', '3', '--bottom']]) {
    e.ok([...args, '--by', 'w1']);
    assert.deepEqual(column(e, 'ready'), ready, args.join(' '));
    assert.deepEqual(taken(), proposed, args.join(' '));
  }
}));

test('every card not started carries its place in board --json, and a started one carries none', withEnv({ git: false }, (e) => {
  mixed(e);
  e.ok(['move', '3', '--before', '1']);
  e.ok(['done', '2', '--words', 'w']);
  const bj = e.json(['board']);
  assert.deepEqual(bj.order, [3, 1, 4, 5, 6, 7, 8]);
  const c = bj.columns;
  const listed = [...c.ideas, ...c.considering, ...c.ready, ...c.parked.latest, ...bj.requirements, ...bj.own];
  assert.deepEqual(listed.map((x) => x.no).sort(), [...bj.order].sort());
  for (const x of listed) assert.equal(x.place, bj.order.indexOf(x.no) + 1, `card ${x.no}`);
  assert.ok(c.checking.length);
  for (const x of c.checking) assert.ok(!('place' in x));
}));

test('before and after refuse a card in work, done or dropped, on either side, and itself', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const t of ['a', 'b', 'c', 'd']) e.ok(['add', t, '--c', '[see] ok', '--area', t, '--words', 'w']);
  e.ok(['dispatch', '1']);
  e.ok(['done', '2', '--words', 'w']);
  e.ok(['drop', '3', '--why', 'no', '--words', 'w']);
  const before = e.events().length;
  for (const [no, said] of [['1', /card 1 is in work/], ['2', /card 2 is done/], ['3', /card 3 is dropped/]]) {
    for (const args of [['move', '4', '--before', no], ['move', no, '--after', '4']]) {
      const r = e.run(args);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.err, said);
    }
  }
  assert.match(e.run(['move', '4', '--after', '4']).err, /card 4 cannot be placed after itself/);
  assert.equal(e.events().length, before);
}));

test('cards of one rank are told apart by a move, and keep their order among themselves', withEnv({ git: false }, (e) => {
  mixed(e);
  const events = path.join(e.dir, '.minions', 'events');
  const file = path.join(events, fs.readdirSync(events)[0]);
  const last = e.events().at(-1);
  const ids = new Map(e.events().filter((x) => x.do === 'card.add').map((x) => [x.no, x.id]));
  fs.appendFileSync(file, [1, 2, 3, 4].map((no, i) => `${JSON.stringify({ id: `zzzzzzzz.${i + 1}`, n: last.n + i + 1, at: last.at, by: 'lead', do: 'card.rank', card: ids.get(no), rank: 2 })}\n`).join(''));
  assert.deepEqual(order(e), [1, 2, 3, 4, 5, 6, 7, 8]);
  e.ok(['move', '8', '--after', '1']);
  assert.deepEqual(order(e), [1, 8, 2, 3, 4, 5, 6, 7]);
  e.ok(['move', '5', '--before', '4']);
  assert.deepEqual(order(e), [1, 8, 2, 3, 5, 4, 6, 7]);
}));
