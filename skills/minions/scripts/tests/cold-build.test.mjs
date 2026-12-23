import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, yesterday } from './helpers.mjs';
import { readEvents, damagedLines } from '../lib/store.mjs';
import { fold, Board } from '../lib/state.mjs';
import { planChanges } from '../lib/planchanges.mjs';

const build = (e) => planChanges(fold(readEvents(e.dir)));
const of = (ch, no) => ch.cards.find((c) => c.no === no);
const writerFile = (e) => path.join(e.dir, '.minions', 'events', `${fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim()}.jsonl`);

test('each build after a change compares with the board as it stood at the moment, also when the moment moves', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  yesterday(e);
  assert.deepEqual(build(e).cards, []);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'on paper']);
  assert.equal(of(build(e), 1).was.title, 'Print the invoice');
  e.ok(['edit', '1', '--title', 'Print the invoice twice', '--words', 'twice']);
  e.ok(['accept', '2', '--words', 'take it']);
  const ch = build(e);
  assert.equal(of(ch, 1).was.title, 'Print the invoice');
  assert.deepEqual(of(ch, 1).diff, ['- title: Print the invoice', '+ title: Print the invoice twice']);
  assert.deepEqual(of(ch, 2).states, ['accepted']);
  assert.equal(of(ch, 2).was.word, 'idea');
  yesterday(e);
  assert.deepEqual(build(e).cards, [], 'once the edits lie before the moment, the board they made is the one compared with');
  e.ok(['edit', '1', '--title', 'Print it', '--words', 'just print it']);
  assert.equal(of(build(e), 1).was.title, 'Print the invoice twice');
}));

