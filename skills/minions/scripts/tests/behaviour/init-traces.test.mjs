import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const words = ['--words', 'tak'];
const column = (e, no) => e.json(['show', String(no)]).column;

test('a fresh board traces from init with no question asked: a card with no words and no agreed requirement behind it waits in Ideas, and his words do not take it in', withEnv({}, (e) => {
  const started = e.board('a shop that sells', words);
  assert.match(started, /a board that builds no product is taken out of tracing with .* trace out --words "<his exact words>"/);
  assert.match(e.ok(['next']), /a board that builds no product is taken out of tracing with .* trace out --words "<his exact words>"/);
  assert.equal(e.json(['trace']).state, 'on');
  assert.equal(e.json(['trace']).from, 'owner');
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', ...words]);
  e.ok(['add', 'a till', '--kind', 'requirement', '--from', '1', '--plain', 'Kasa.', '--c', '[see] a till']);
  e.ok(['add', '--under', '2.1']);
  assert.equal(column(e, 3), 'ideas', 'a card with no agreed requirement behind it waits in Ideas');
  assert.equal(e.json(['owner']).trace, null, 'the board asks no first question, even with work held');
  const refused = e.run(['accept', '3']);
  assert.notEqual(refused.code, 0, 'the console cannot accept it');
  assert.match(refused.all, /card 3 has no agreed requirement behind it/);
  assert.equal(column(e, 3), 'ideas', 'nothing is accepted without his words');
  const word = e.run(['accept', '3', ...words]);
  assert.notEqual(word.code, 0, 'his words do not take it in either');
  assert.match(word.all, /card 3 has no agreed requirement behind it/);
  assert.equal(column(e, 3), 'ideas');
}));

test('a fresh board traces from init, so his trace start is refused, and his own words do not take a card in with no requirement behind it', withEnv({}, (e) => {
  e.board('a shop that sells', words);
  assert.match(e.run(['trace', 'start', ...words]).all, /^minions: this board traces its work already, since \d{4}-\d{2}-\d{2}; nothing is recorded$/m);
  const word = e.run(['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.', ...words]);
  assert.match(word.all, /a card that changes the product holds no text of its own: .* names none; nothing is recorded/);
  assert.notEqual(e.run(['show', '1']).code, 0, 'nothing is recorded');
}));
