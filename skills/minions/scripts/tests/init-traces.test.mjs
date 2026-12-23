import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.json(['show', String(no)]).column;

// a board written before tracing began: its init carries no tracing record
const W = 'cccccccc';
function writeBeforeTracing(dir) {
  const rec = path.join(dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  const init = { id: `${W}.1`, n: 1, at: '2026-01-01T00:00:00Z', by: 'owner', via: 'cli', words: 'start it', do: 'init', goal: 'A shop written before tracing began', target: 'main', mode: 'local', loop: 'old789', commit: null };
  const product = { id: `${W}.2`, n: 2, at: '2026-01-01T00:00:00Z', by: 'owner', via: 'cli', words: 'start it', do: 'config', key: 'product', value: 'repo' };
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), [init, product].map((x) => JSON.stringify(x) + '\n').join(''));
}

test('a fresh board traces from init with no question asked: a card with no words and no agreed requirement behind it waits in Ideas, and his words do not take it in', withEnv({ traces: true }, (e) => {
  const started = e.ok(['init', 'a shop that sells', ...words]);
  assert.match(started, /a board that builds no product is taken out of tracing with .* trace out --words "<his exact words>"/);
  assert.match(e.ok(['next']), /a board that builds no product is taken out of tracing with .* trace out --words "<his exact words>"/);
  assert.equal(e.json(['trace']).state, 'on');
  assert.equal(e.json(['trace']).from, 'owner');
  e.older(['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  assert.equal(column(e, 1), 'ideas', 'a card with no agreed requirement behind it waits in Ideas');
  assert.equal(e.json(['owner']).trace, null, 'the board asks no first question, even with work held');
  const refused = e.run(['accept', '1']);
  assert.notEqual(refused.code, 0, 'the console cannot accept it');
  assert.match(refused.all, /card 1 has no agreed requirement behind it/);
  assert.equal(column(e, 1), 'ideas', 'nothing is accepted without his words');
  const word = e.run(['accept', '1', ...words]);
  assert.notEqual(word.code, 0, 'his words do not take it in either');
  assert.match(word.all, /card 1 has no agreed requirement behind it/);
  assert.equal(column(e, 1), 'ideas');
}));

test('a fresh board traces from init, so his trace start is refused, and his own words do not take a card in with no requirement behind it', withEnv({ traces: true }, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  assert.match(e.run(['trace', 'start', ...words]).all, /^minions: this board traces its work already, since \d{4}-\d{2}-\d{2}; nothing is recorded$/m);
  const word = e.run(['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.', ...words]);
  assert.match(word.all, /a card that changes the product holds no text of its own: .* names none; nothing is recorded/);
  assert.notEqual(e.run(['show', '1']).code, 0, 'nothing is recorded');
}));

test('a board written before tracing began asks its first question once it holds open work, and holds nothing until he answers', withEnv({}, (e) => {
  writeBeforeTracing(e.dir);
  assert.equal(e.json(['trace']).state, 'waits');
  assert.equal(e.json(['owner']).trace, null, 'a board with no work asks nothing');
  e.ok(['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  e.ok(['accept', '1']);
  assert.equal(column(e, 1), 'ready', 'nothing is refused before he answers');
  assert.ok(e.json(['owner']).trace, 'the first question appears once the board holds work');
  assert.match(e.ok(['next']), /^this board's work cannot be traced: it has no requirement tree/m);
  owner(e, ['trace', 'start']);
  assert.equal(e.json(['trace']).state, 'on');
}));
