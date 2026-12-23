import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { twoWriters } from '../Newer state kit.mjs';
import { isOnce, listOnNewest } from '../../lib/record/domain/clash.mjs';

const W = ['--words', 'do it'];
// the event files give each act whole, as a person's command writes it
const ASIDE = { env: { MINIONS_TEST_PRESENT: '' } };

// a board with a card in Ready (door) and one for each of two criteria, two questions, a rule and a setting
function start(e) {
  e.board('sell shoes');
  const door = String(e.matter('paint the door'));
  const lock = String(e.matter('oil the lock'));
  const leaf = String(e.leaf('The door shuts', ['[see] it shuts', '[see] it is quiet']));
  for (const text of ['Which red?', 'Which oil?']) e.ok(['ask', text, '--to', 'lead', '--blocks', door]);
  e.ok(['decide', 'doors are red', '--scope', 'all', ...W]);
  e.ok(['set', 'rounds', '4', ...W]);
  return { door, lock, leaf };
}

const CASES = {
  'fits: a rule beside a rule': (n) => [[['decide', 'locks are brass', '--scope', 'all', ...W]], [['decide', 'floors are oak', '--scope', 'all', ...W]]],
  'fits: another field of one card': ({ door }) => [[['edit', door, '--plain', 'Red.', ...W]], [['edit', door, '--title', 'paint it', ...W]]],
  'fits: the same text twice': ({ door }) => [[['edit', door, '--title', 'paint it', ...W]], [['edit', door, '--title', 'paint it', ...W]]],
  'fits: another setting': () => [[['set', 'wip', '3', ...W]], [['set', 'rounds', '5', ...W]]],
  'fits: a question about a card whose text changed': ({ door }) => [[['edit', door, '--plain', 'Red.', ...W]], [['ask', 'Which brush?', '--to', 'lead', '--blocks', door]]],
  'one field, two texts': ({ door }) => [[['edit', door, '--title', 'paint it green', ...W]], [['edit', door, '--title', 'paint it blue', ...W]],
    /^the title of card \d+ \(paint it green\) reads otherwise since you read it, by one on attic at noon: it was "paint the door" and is "paint it green"; this act writes "paint it blue"$/],
  'a card that was dropped': ({ door }) => [[['drop', door, '--why', 'a new door', ...W]], [['edit', door, '--title', 'paint it blue', ...W]], /^card \d+ \(paint the door\) is dropped since you read it, by one on attic at noon$/],
  'one card dropped twice': ({ door }) => [[['drop', door, '--why', 'a new door', ...W]], [['drop', door, '--why', 'no paint', ...W]], /is dropped since you read it/],
  'one setting, two values': () => [[['set', 'rounds', '6', ...W]], [['set', 'rounds', '5', ...W]], /^the setting rounds reads otherwise since you read it, by one on attic at noon: it was .*4.* and is .*6.*; this act writes .*5/],
  'one goal, two texts': () => [[['goal', 'sell hats', ...W]], [['goal', 'sell coats', ...W]], /^the goal reads otherwise since you read it.*: it was "sell shoes" and is "sell hats"; this act writes "sell coats"$/],
  'one question answered twice': () => [[['answer', 'Q1', 'dark']], [['answer', 'Q1', 'light']], /^Q1 \(Which red\?\) is answered since you read it, by one on attic at noon$/],
  'one card taken twice': ({ lock }) => [[['dispatch', lock, '--here']], [['dispatch', lock, '--here']], /^the batch of card \d+ \(oil the lock\) reads otherwise since you read it, by one on attic at noon/],
  'a card for a criterion that has one': ({ leaf }) => [[['add', '--under', `${leaf}.1`, ...W]], [['add', '--under', `${leaf}.1`, ...W]], /^card \d+ .*was filed first for that criterion, by one on attic at noon$/],
  'fits: a card for another criterion': ({ leaf }) => [[['add', '--under', `${leaf}.1`, ...W]], [['add', '--under', `${leaf}.2`, ...W]]],
  'a rule that ended': () => [[['decide', 'doors are green', '--scope', 'all', '--replaces', 'D1', ...W]], [['decide', 'doors are blue', '--scope', 'all', '--replaces', 'D1', ...W]], /^D1 \(doors are red\) is ended since you read it/],
};

test('an act made on an older state fits the newest one when what it writes and stands on reads as its writer saw it, and otherwise the clash names both texts, or what ended the thing, and who was first', withEnv(ASIDE, (e) => {
  const names = start(e);
  const writers = twoWriters(e);
  for (const [name, calls] of Object.entries(CASES)) {
    const [first, second, says] = calls(names);
    const { said, onNewest } = writers.met(first, second);
    if (says) assert.ok(said.some((one) => says.test(one)), `${name}: ${JSON.stringify(said)}`);
    else assert.deepEqual(said, [], name);
    assert.deepEqual(onNewest, [], `${name}: read on the newest state it fits`);
  }
  writers.end();
}));

test('taking a card, landing, answering, filing for a criterion and what the board does by itself happen once for all machines; a matter, a question, a rule and an edit do not', () => {
  const once = [{ do: 'batch.open' }, { do: 'batch.join' }, { do: 'batch.cancel' }, { do: 'batch.landing' }, { do: 'batch.land' }, { do: 'card.carry' }, { do: 'answer' }, { do: 'withdraw' }, { do: 'answer.act' }, { do: 'ci' },
    { do: 'duty.done' }, { do: 'duty.skip' }, { do: 'review.open', kind: 'debt' }, { do: 'card.add', brings: [{ ref: 'a.1', whole: true }] }, { do: 'card.add', breaks: { ref: 'a.1', criterion: 1 } }, { do: 'card.add', red_test: { test: 't' } }];
  const later = [{ do: 'card.add', title: 't' }, { do: 'card.add', brings: [] }, { do: 'card.edit' }, { do: 'card.mark' }, { do: 'question' }, { do: 'decision' }, { do: 'config' }, { do: 'tag' }, { do: 'answer.taken' }, { do: 'answer', rewritten: true }, { do: 'review.open', kind: 'batch' }];
  for (const act of once) assert.equal(isOnce([{ do: 'card.edit' }, act]), true, JSON.stringify(act));
  for (const act of later) assert.equal(isOnce([act]), false, JSON.stringify(act));
});

test('a list written whole is made again on the newest one: what the act added is there, what it took off is not, and an item it reworded keeps its place', () => {
  const of = (...texts) => texts.map((text) => ({ text, by: 'see' }));
  const rows = [
    [['a'], ['a', 'x'], ['a', 'b'], ['a', 'x', 'b']],
    [['a', 'b'], ['a', 'b', 'x'], ['b'], ['b', 'x']],
    [['a', 'b'], ['b'], ['b'], ['b']],
    [['a'], ['a', 'b'], ['a', 'b'], ['a', 'b']],
    [[], ['x'], ['a'], ['x', 'a']],
    [['a', 'b'], ['a', 'b', 'x'], ['c', 'b'], ['c', 'b', 'x']],
    [['a', 'b'], ['d', 'b'], ['c', 'b'], null],
  ];
  for (const [seen, now, wanted, stands] of rows) {
    const told = JSON.stringify([seen, now, wanted]);
    assert.deepEqual(listOnNewest(seen, now, wanted), stands, told);
    assert.deepEqual(listOnNewest(of(...seen), of(...now), of(...wanted)), stands && of(...stands), told);
  }
});
