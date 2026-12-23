import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const words = ['--words', 'yes'];
const REFUSED = /a card that changes the product holds no text of its own: .*nothing is recorded/;

test('on a board that names a product repository add refuses every card with words of its own that is no matter, from init on and also with words of the owner', withEnv({}, (e) => {
  e.board('a shop that sells', words);
  assert.equal(e.json(['config']).product, 'repo', 'init at the top of a repository names it as the product');
  for (const card of [['a till', '--c', '[see] a till'], ['a fault', '--kind', 'defect', '--c', '[see] fixed'], ['a whim', '--kind', 'idea'], ['a merge', '--result', 'merge']]) {
    for (const said of [[], words]) assert.match(e.run(['add', ...card, '--plain', 'Plain.', ...said]).all, REFUSED);
  }
  assert.notEqual(e.run(['show', '1']).code, 0, 'nothing is recorded');
  for (const lift of [['trace', 'out', ...words], ['set', 'product', '', ...words]]) assert.notEqual(e.run(lift).code, 0, lift.join(' '));
  assert.match(e.run(['add', 'a till', '--plain', 'Plain.', ...words]).all, REFUSED);
  e.matter('ask the bank');
}));

const FIRST = /^this board changes the product repo.*, and no requirement of it is agreed yet: file the first with .* add "<what the product does>" --kind requirement --c "<criterion>" --plain "…"$/m;

test('init and next each say in one line that the board changes a product, and name the command that files its first requirement while none is agreed', withEnv({}, (e) => {
  assert.match(e.board('a shop that sells', words), FIRST);
  assert.match(e.ok(['next']), FIRST);
  e.leaf('a till', '[see] a till');
  assert.match(e.ok(['next']), /^this board changes the product repo$/m);
}));

test('init and next each say in one line that a board naming no product changes none', withEnv({ git: false }, (e) => {
  const none = /^this board names no product repository, so it holds matters, work that changes no product/m;
  assert.match(e.board('a plan', ['--local']), none);
  assert.match(e.ok(['next']), none);
}));
