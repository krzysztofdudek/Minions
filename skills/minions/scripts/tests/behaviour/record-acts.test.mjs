import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONGEST_ACT, act } from '../../lib/record/use-cases/act.mjs';
import { memoryRecord } from '../sim/record/store.mjs';
import { cardFile, fileCard } from '../Record acts.mjs';

const OLD = { lock: 10_000, write: 600_000 };

// a record in memory with a clock that moves only when an act pauses; onPause is told how long that has been
function given({ inside = null, onPause = () => {} } = {}) {
  const record = memoryRecord(OLD);
  let ms = 0;
  const made = [];
  const store = record.open(inside && (() => inside(record)));
  const pause = (more) => {
    ms += more;
    record.pass(more);
    onPause(ms, record);
  };
  return {
    record,
    made,
    waited: () => ms,
    hands: { store: { ...store, make: (write) => { const tip = store.make(write); made.push(tip); return tip; } }, now: () => ms, pause, chance: () => 1 },
  };
}

const handsOn = (record) => ({ store: record.open(), now: () => 0, pause: () => {}, chance: () => 1 });
const titles = (record) => [...record.open().read().files].filter(([file]) => file.startsWith('cards/')).map(([, text]) => JSON.parse(text)).map(({ no, title }) => `${no} ${title}`);

test('act: when another act is written while this one makes its write, both are in the record, each with a number of its own', () => {
  const { record, hands } = given({ inside: (its) => act(handsOn(its), fileCard('theirs', 'Olek')) });
  const { tip, tries } = act(hands, fileCard('mine', 'Iga'));
  assert.equal(tries, 2);
  assert.equal(record.open().read().tip, tip);
  assert.deepEqual(titles(record), ['1 theirs', '2 mine']);
  assert.deepEqual(record.open().lines().map(({ person, act: did }) => `${person} ${did}`), ['Olek files 1', 'Iga files 2']);
});

test('act: a live write that holds the tip is waited for, and the write that was made goes in as it is', () => {
  let release = null;
  const { record, made, hands, waited } = given({ onPause: (ms) => { if (ms >= 5_000) release?.(); } });
  release = record.hold();
  assert.equal(act(hands, fileCard('mine', 'Iga')).tries, 1);
  assert.equal(made.length, 1);
  assert.ok(waited() >= 5_000 && waited() < OLD.lock, `it waited ${waited()} ms`);
  assert.deepEqual(titles(record), ['1 mine']);
});

test('act: a lock whose writer was killed holds an act up for ten seconds and no longer', () => {
  const { record, hands, waited } = given();
  record.hold();
  assert.equal(act(hands, fileCard('mine', 'Iga')).tries, 1);
  assert.ok(waited() > OLD.lock && waited() <= OLD.lock + 500, `it waited ${waited()} ms`);
  assert.deepEqual(titles(record), ['1 mine']);
});

test('act: when other writes always come first the act gives up after two minutes, says so and has written nothing', () => {
  const { record, hands, waited } = given();
  const { move } = hands.store;
  let others = 0;
  hands.store.move = (from, to) => {
    act(handsOn(record), fileCard(`theirs ${++others}`, 'Olek'));
    return move(from, to);
  };
  const answer = act(hands, fileCard('mine', 'Iga'));
  assert.deepEqual(answer, { gaveUp: `other writes came first for 120 seconds, ${others} times: nothing is written`, tries: others });
  assert.ok(waited() >= LONGEST_ACT && waited() <= LONGEST_ACT + 500, `it waited ${waited()} ms`);
  assert.equal(titles(record).length, others);
  assert.ok(titles(record).every((one) => one.includes('theirs')));
});

test('act: when other writes always hold the tip the act gives up after two minutes, says so and has written nothing', () => {
  let release = null;
  const renew = (_, record) => { release?.(); release = record.hold(); };
  const { record, made, hands } = given({ onPause: renew });
  renew(0, record);
  assert.deepEqual(act(hands, fileCard('mine', 'Iga')), { gaveUp: 'another write held the record for 120 seconds: nothing is written', tries: 1 });
  release();
  assert.deepEqual(record.open().read(), { tip: null, files: new Map() });
  assert.equal(record.open().move(null, made[0]), 'moved', 'what it made lies beside the record until a sweep');
});

test('act: an act that does not fit the state writes nothing and says why, also when it fitted before another act came first', () => {
  const take = (person) => (files) => {
    const card = JSON.parse(files.get(cardFile(1)));
    if (card.by) return { refused: `card 1 is held by ${card.by}` };
    return { changes: new Map([[cardFile(1), JSON.stringify({ ...card, by: person })]]), lines: [{ id: `take-${person}`, person, machine: 'attic', at: '2031-03-10T09:00:00.000Z', act: 'takes 1', words: null }] };
  };
  const { record, hands } = given({ inside: (its) => act(handsOn(its), take('Olek')) });
  act(handsOn(record), fileCard('one', 'Iga'));
  assert.deepEqual(act(hands, take('Iga')), { refused: 'card 1 is held by Olek', tries: 2 });
  const { tip } = record.open().read();
  assert.deepEqual(act(handsOn(record), take('Iga')), { refused: 'card 1 is held by Olek', tries: 1 });
  assert.equal(record.open().read().tip, tip);
});
