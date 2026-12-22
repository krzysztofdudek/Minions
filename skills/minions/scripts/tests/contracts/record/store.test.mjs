// What a side gives, as one object for one new and empty record:
//   open(second)      the store of one command on that record, with the operations of the port and no others. second runs once,
//                     inside the first write, as late as the side can put it before the tip moves.
//   cut(step, write)  that write by a process killed after its step number step, or false when it ended before that step. What
//                     is opened afterwards is the next command, at a time when nothing the killed one left counts as in use.
//   left()            how many things killed writes left lying in the record.
//   starts()          how many times git was started on that record so far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORE } from '../../../lib/record/ports/store.mjs';
import { memoryRecord } from '../../sim/record/store.mjs';

// what a command may cost in starts of git, which a side in memory hides: reading the state, and an act with its reading
const MOST_STARTS = { read: 2, act: 4 };

const files = (object) => new Map(Object.entries(object));
const stateOf = (store, tip) => Object.fromEntries(store.read(tip).files);

let acts = 0;
const line = (act, more = {}) => ({ id: `k3f9-${++acts}`, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act, words: null, ...more });

function put(store, changes, ...lines) {
  const result = store.write({ from: store.read().tip, changes: files(changes), lines: lines.length ? lines : [line('writes')] });
  assert.equal(result.written, true);
  return result.tip;
}

// every point at which a write of three files can be cut off, each on a record of its own
function* cuts(make) {
  const before = { 'board.json': '1', 'questions/0/7.json': 'which?', 'cards/00/1.json': 'one' };
  const after = { 'board.json': '2', 'rules/0/1.json': 'this one', 'cards/00/1.json': 'one' };
  for (let step = 1; ; step++) {
    assert.ok(step < 1000, 'a write has no end');
    const record = make();
    const from = put(record.open(), before);
    const answer = line('answers Q7');
    if (!record.cut(step, { from, changes: files({ 'board.json': '2', 'questions/0/7.json': null, 'rules/0/1.json': 'this one' }), lines: [answer] })) {
      assert.ok(step > 1, 'a write that cannot be cut off anywhere shows nothing');
      return;
    }
    yield { record, step, from, before, after, answer };
  }
}

const LINES = {
  'gives back what was written, the newest state and each earlier one'(make) {
    const store = make().open();
    assert.deepEqual(store.read(), { tip: null, files: new Map() });
    const first = put(store, { 'board.json': '{\n "next": 2\n}\n', 'cards/00/1.json': '  no line end', 'empty.json': '' });
    const second = put(store, { 'board.json': '{\n "next": 3\n}\n', 'empty.json': null });
    assert.notEqual(first, second);
    assert.equal(store.read().tip, second);
    assert.deepEqual(stateOf(store), { 'board.json': '{\n "next": 3\n}\n', 'cards/00/1.json': '  no line end' });
    assert.deepEqual(stateOf(store, first), { 'board.json': '{\n "next": 2\n}\n', 'cards/00/1.json': '  no line end', 'empty.json': '' });
    store.read().files.set('board.json', 'changed by the reader');
    assert.equal(stateOf(store)['board.json'], '{\n "next": 3\n}\n');
  },

  'of two writes from one tip one is told, also when the second writer does its whole act between the reading and the writing of the first'(make) {
    for (const start of [null, { 'board.json': '1' }]) {
      const record = make();
      if (start) put(record.open(), start);
      let theirs;
      const late = record.open(() => { theirs = put(record.open(), { 'cards/00/2.json': 'theirs' }, line('files 2', { person: 'Olek' })); });
      const seen = late.read();
      const mine = { changes: files({ 'cards/00/2.json': 'mine', 'cards/00/3.json': 'mine' }), lines: [line('files 2 and 3')] };
      assert.deepEqual(late.write({ from: seen.tip, ...mine }), { written: false });
      assert.equal(late.read().tip, theirs);
      assert.deepEqual(stateOf(late), { ...start, 'cards/00/2.json': 'theirs' });
      assert.deepEqual(late.lines(seen.tip).map((one) => one.person), ['Olek']);
      assert.deepEqual(record.open().write({ from: seen.tip, ...mine }), { written: false }, 'a write from a tip that moved long ago');
      assert.equal(late.write({ from: theirs, ...mine }).written, true, 'the second try, from the new tip');
      assert.equal(stateOf(record.open())['cards/00/2.json'], 'mine');
    }
  },

  'three files of one write are changed whole or not at all, wherever the write is cut off'(make) {
    for (const { record, step, from, before, after, answer } of cuts(make)) {
      const store = record.open();
      const { tip } = store.read();
      assert.deepEqual(stateOf(store), tip === from ? before : after, `cut off at step ${step}`);
      assert.deepEqual(store.lines(from), tip === from ? [] : [{ ...answer, tip }], `the line of a write cut off at step ${step}`);
    }
  },

  'one line for each act, in the order of the writes, with the person, the machine and the words'(make) {
    const store = make().open();
    const said = line('answers Q7', { words: 'the "left" one,\r\nand then\n\n  [the other] \u2013 \u017b\u00f3\u0142w' });
    const slow = line('takes 1', { person: 'Zo\u00eb N.', machine: 'garden shed', at: '2031-03-09T23:59:59.000Z' });
    const [filed, tagged] = [line('files 2'), line('tags 2')];
    assert.deepEqual(store.lines(), []);
    const first = put(store, { a: '1' }, said);
    const second = put(store, { a: '2' }, slow);
    const third = put(store, { a: '3' }, filed, tagged);
    const all = [{ ...said, tip: first }, { ...slow, tip: second }, { ...filed, tip: third }, { ...tagged, tip: third }];
    assert.deepEqual(store.lines(), all);
    assert.deepEqual(store.lines(first), all.slice(1));
    assert.deepEqual(store.lines(third), []);
  },

  'a thing that is gone is read back with who ended it'(make) {
    const store = make().open();
    const [early, late] = [line('answers Q7', { person: 'Olek', words: 'left' }), line('answers Q7 again', { words: 'right' })];
    put(store, { 'questions/0/7.json': 'which?', 'questions/0/8.json': 'when?' });
    put(store, { 'questions/0/7.json': 'which one?' });
    put(store, { 'questions/0/7.json': null }, early);
    put(store, { 'questions/0/8.json': 'when then?' });
    assert.deepEqual(store.lastVersion('questions/0/7.json'), { text: 'which one?', lines: [early] });
    put(store, { 'questions/0/7.json': 'asked again' });
    assert.equal(store.lastVersion('questions/0/7.json'), null, 'it stands again');
    put(store, { 'questions/0/7.json': null }, late);
    put(store, { 'questions/0/9.json': 'who?' });
    assert.deepEqual(store.lastVersion('questions/0/7.json'), { text: 'asked again', lines: [late] });
    assert.equal(store.lastVersion('questions/0/8.json'), null, 'it stands');
    assert.equal(store.lastVersion('questions/0/99.json'), null, 'it never was');
  },

  'names what changed between two tips'(make) {
    const store = make().open();
    const first = put(store, { stays: 's', changes: '1', goes: 'g', moves: 'a text long enough to be known again\n'.repeat(5), 'comes back': 'b' });
    put(store, { changes: '2', 'comes back': 'c' });
    const last = put(store, { goes: null, comes: 'n', moves: null, 'moved here': 'a text long enough to be known again\n'.repeat(5), 'comes back': 'b' });
    assert.deepEqual([...store.changedBetween(first, last)].sort(), ['changes', 'comes', 'goes', 'moved here', 'moves']);
    assert.deepEqual([...store.changedBetween(last, last)], []);
  },

  'keeps names with spaces and letters outside ASCII, and line ends as they are'(make) {
    const store = make().open();
    const name = 'tags/caf\u00e9 \u017b\u00f3\u0142w \u{1f9ed}.json';
    const text = 'one\r\ntwo\nthree\r\n\r\n\u017b\u00f3\u0142w \u{1f9ed}';
    const first = put(store, { plain: 'p' });
    const second = put(store, { [name]: text });
    assert.deepEqual(stateOf(store), { plain: 'p', [name]: text });
    assert.deepEqual([...store.changedBetween(first, second)], [name]);
    put(store, { [name]: null });
    assert.equal(store.lastVersion(name)?.text, text);
  },

  'the next act passes after every kind of stop, and the sweep leaves nothing of the write that was cut off'(make) {
    for (const { record, step } of cuts(make)) {
      put(record.open(), { 'cards/00/2.json': 'two' });
      const store = record.open();
      const seen = store.read();
      assert.equal(seen.files.get('cards/00/2.json'), 'two', `after a stop at step ${step}`);
      const lines = store.lines();
      store.sweep();
      assert.equal(record.left(), 0, `left after a stop at step ${step}`);
      assert.deepEqual(store.read(), seen);
      assert.deepEqual(store.lines(), lines);
      put(store, { 'cards/00/3.json': 'three' });
    }
  },

  [`a read starts git at most ${MOST_STARTS.read} times, and an act with its reading at most ${MOST_STARTS.act}`](make) {
    const record = make();
    put(record.open(), Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`cards/00/${i}.json`, `card ${i}`])));
    const counted = (work) => {
      const before = record.starts();
      work();
      return record.starts() - before;
    };
    const read = counted(() => record.open().read());
    assert.ok(read <= MOST_STARTS.read, `a read started git ${read} times`);
    const act = counted(() => put(record.open(), { 'cards/00/1.json': 'changed', 'cards/00/2.json': null, 'cards/01/100.json': 'new' }));
    assert.ok(act <= MOST_STARTS.act, `an act started git ${act} times`);
  },
};

// the store of a side with one operation answering wrongly
const wrong = (make, change) => () => {
  const record = make();
  const open = (second) => {
    const store = record.open(second);
    return { ...store, ...change(store, record) };
  };
  return { ...record, open };
};

// one fault for each line, in the order of the lines; each works on any side
const FAULTS = [
  (make) => wrong(make, (store) => ({ read: (tip) => { const { tip: at, files: all } = store.read(tip); return { tip: at, files: new Map([...all].map(([path, text]) => [path, text.trim()])) }; } })),
  (make) => wrong(make, (store) => ({ write: (write) => { const first = store.write(write); return first.written ? first : store.write({ ...write, from: store.read().tip }); } })),
  (make) => () => {
    const record = make();
    return { ...record, cut: (step, write) => { const cut = record.cut(step, write); if (cut && record.open().read().tip === write.from) record.open().write({ ...write, changes: new Map([...write.changes].slice(0, 1)) }); return cut; } };
  },
  (make) => wrong(make, (store) => ({ lines: (after) => store.lines(after).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) })),
  (make) => wrong(make, (store) => ({ lastVersion: (path) => { const last = store.lastVersion(path); return last && { ...last, lines: store.lines().slice(-1).map(({ tip, ...one }) => one) }; } })),
  (make) => wrong(make, (store) => ({ changedBetween: (a, b) => [...store.changedBetween(a, b)].filter((path) => store.read(b).files.has(path)) })),
  (make) => wrong(make, (store) => ({ write: (write) => store.write({ ...write, changes: new Map([...write.changes].map(([path, text]) => [path, text?.replaceAll('\r\n', '\n') ?? null])) }) })),
  (make) => () => {
    const record = make();
    let locked = false;
    const open = (second) => { const store = record.open(second); return { ...store, write: (write) => (locked ? { written: false } : store.write(write)) }; };
    return { ...record, open, cut: (step, write) => (locked = record.cut(step, write)) };
  },
  (make) => () => {
    const record = make();
    let more = 0;
    const open = (second) => { const store = record.open(second); return { ...store, read: (tip) => { more += MOST_STARTS.read + 1; return store.read(tip); } }; };
    return { ...record, open, starts: () => record.starts() + more };
  },
];

function contract(side, make) {
  test(`${side} store: offers the operations of the port and no others`, () => {
    assert.ok(Object.isFrozen(STORE));
    assert.deepEqual(Object.keys(make().open()).sort(), [...STORE].sort());
  });
  for (const [name, holds] of Object.entries(LINES)) test(`${side} store: ${name}`, () => holds(make));
  test(`${side} store: each line of the contract fails on a store with the fault it is there for`, () => {
    assert.equal(FAULTS.length, Object.keys(LINES).length);
    Object.entries(LINES).forEach(([name, holds], i) => assert.throws(() => holds(FAULTS[i](make)), { name: 'AssertionError' }, `the line "${name}" passes with its fault`));
  });
}

contract('simulated', memoryRecord);
test.todo('real store: the store on git runs the same contract');
