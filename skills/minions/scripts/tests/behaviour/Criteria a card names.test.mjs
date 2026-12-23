import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const WORDS = ['--words', 'w'];
const under = (...at) => at.flatMap((x) => ['--under', x]);
const cards = (e) => e.json(['list', 'cards', '--all']).cards.length;
const filed = (out) => Number(out.match(/^(\d+) /m)[1]);

function two(e) {
  e.board('g');
  const till = e.leaf('till', ['[see] one', '[see] two', '[see] three']);
  const door = e.leaf('door', '[see] shut');
  return { till, door };
}

test('a card that names more than two criteria across its leaves is refused when filed or edited, saying how to split it', withEnv({}, (e) => {
  const { till, door } = two(e);
  for (const at of [under(`${till}.1`, `${till}.2`, `${till}.3`), under(`${till}.1`, `${till}.2`, `${door}.1`)]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['add', ...at, ...WORDS]); }), false);
    assert.equal(r.code, 1);
    assert.match(r.err, new RegExp(`at most two criteria, and this one would name 3\\. Split it by criteria, into one card for ${till}\\.1 and ${till}\\.2, one for `));
  }
  const card = filed(e.ok(['add', ...under(`${till}.1`, `${door}.1`), ...WORDS]));
  let r;
  assert.equal(e.wrote(() => { r = e.run(['edit', String(card), ...under(`${till}.1`, `${till}.2`, `${door}.1`), ...WORDS]); }), false);
  assert.match(r.err, /at most two criteria/);
  e.ok(['edit', String(card), ...under(`${till}.2`, `${door}.1`), ...WORDS]);
}));

test('a second card for a criterion an unfinished card names is refused with the edit that carries the call, and filed with --again', withEnv({}, (e) => {
  const { till, door } = two(e);
  const first = filed(e.ok(['add', ...under(`${till}.1`), ...WORDS]));
  let r;
  assert.equal(e.wrote(() => { r = e.run(['add', ...under(`${till}.1`, `${door}.1`), ...WORDS]); }), false);
  assert.equal(r.code, 1);
  assert.match(r.err, new RegExp(`card ${first} \\(ready\\) names criterion ${till}\\.1 already`));
  assert.match(r.err.trimEnd().split('\n').at(-1), new RegExp(`^try: minions edit ${first} --under ${till}\\.1 --under ${door}\\.1 --words w$`));
  e.ok(['edit', String(first), ...under(`${till}.1`, `${door}.1`), ...WORDS]);
  e.ok(['add', ...under(`${till}.1`), '--again', ...WORDS]);
  e.ok(['add', ...under(`${till}.2`), ...WORDS]);
}));

test('a list with a criterion an unfinished card names, or with two cards naming one criterion, files nothing', withEnv({}, (e) => {
  const { till, door } = two(e);
  e.ok(['add', ...under(`${door}.1`), ...WORDS]);
  const write = (...list) => fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify(list.map((at) => ({ under: [at] }))));
  const had = cards(e);
  write(`${till}.1`, `${door}.1`);
  assert.match(e.run(['add', '--file', 'cards.json']).err, new RegExp(`names criterion ${door}\\.1 already`));
  write(`${till}.1`, `${till}.1`);
  assert.match(e.run(['add', '--file', 'cards.json']).err, new RegExp(`two cards of the list name criterion ${till}\\.1`));
  assert.equal(cards(e), had);
  e.ok(['add', '--file', 'cards.json', '--again']);
  assert.equal(cards(e), had + 2);
}));

test('a requirement named without a number counts every criterion the card would read as', withEnv({}, (e) => {
  const { till } = two(e);
  const card = filed(e.ok(['add', ...under(`${till}.1`), ...WORDS]));
  const lamp = filed(e.ok(['add', 'lamp', '--kind', 'requirement', '--from', '1', '--plain', 'The lamp works.', '--c', '[see] a', '--c', '[see] b', '--c', '[see] c', '--with', String(card), ...WORDS]));
  for (const at of [under(String(lamp)), under(`${till}.1`, `${till}.2`, String(lamp))]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['edit', String(card), ...at, ...WORDS]); }), false);
    assert.match(r.err, new RegExp(`at most two criteria, and this one would name \\d\\. Split it by criteria, into one card for .*${lamp}\\.`));
  }
  e.ok(['edit', String(card), ...under(`${lamp}.1`, `${till}.1`), ...WORDS]);
}));
