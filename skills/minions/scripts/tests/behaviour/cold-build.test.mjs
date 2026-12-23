import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { planChanges } from '../../lib/planchanges.mjs';

const DAY = 86400000;
const build = (e) => planChanges(engineCtx(e.dir, e.env()).board());
const of = (ch, no) => ch.cards.find((c) => c.no === no);

test('each build after a change compares with the board as it stood at the moment, also when the moment moves', withEnv({}, (e) => {
  e.board('g');
  e.matter('Print the invoice', ['--c', '[see] it prints', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.', '--result', 'record']);
  e.clock.shift(DAY);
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
  e.clock.shift(DAY);
  assert.deepEqual(build(e).cards, [], 'once the edits lie before the moment, the board they made is the one compared with');
  e.ok(['edit', '1', '--title', 'Print it', '--words', 'just print it']);
  assert.equal(of(build(e), 1).was.title, 'Print the invoice twice');
}));
