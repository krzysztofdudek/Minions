import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';
const order = (e) => e.json(['board']).order;

// 1 and 2 ready, 3 and 4 ideas, 5 requirement agreed, 6 the owner's own, 7 put away, 8 idea
function mixed(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'first ready', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'second ready', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'looked at', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'a requirement', '--kind', 'requirement', '--words', 'w']);
  e.ok(['add', 'his own', '--for', 'owner', '--words', 'w']);
  e.ok(['add', 'put away', '--c', '[see] ok', '--words', 'w']);
  e.ok(['defer', '7', '--why', 'later', '--words', 'w']);
  e.ok(['add', 'last idea', '--kind', 'idea', '--plain', PLAIN]);
}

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
