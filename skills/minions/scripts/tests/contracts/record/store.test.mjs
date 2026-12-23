// What a side gives: a function that takes the ages past which a lock and a write outside the line belong to nobody alive, in
// milliseconds as { lock, write }, and returns one new and empty record as an object:
//   open(inside)      the store of one command on that record, with the operations of the port and no others. inside runs once,
//                     in the store's first make, when what it writes lies in the record and make has not answered yet.
//   cut(step, write)  that write made and moved to by one process that is killed after its step number step, or false when the
//                     process ended before that step.
//   hold()            another write that is alive takes the lock on the tip now; what it returns lets the lock go.
//   begin(write)      that write made by another command, whose move stops while it holds the lock on the tip; what it returns lets the
//                     move go on and gives its answer.
//   spoil(way)        the tip or the newest write is damaged in the way of that number, from 1, or false when there is no such way.
//   spoilText(way, tip, path)   the text that write gave that path is damaged in the way of that number, or false when there is no such way.
//   back(ms)          the clock of the record is set back by so much.
//   pass(ms)          the clock of the record goes on by so much; it stands still otherwise, or goes on as the real one does.
//   left()            how many locks and how many writes outside the line lie in the record, with anything else of theirs.
//   starts()          how many times git was started on that record so far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORE } from '../../../lib/record/ports/store.mjs';
import { gitStore, newRecord } from '../../../lib/record/adapters/store/git.mjs';
import { recordOnDisk } from '../../Git record kit.mjs';
import { memoryRecord } from '../../sim/record/store.mjs';

// an act gives up after two minutes, so a write outside the line is nobody's after ten
const OLD = { lock: 10_000, write: 600_000 };
// how far from an age the contract looks: git keeps times in seconds
const NEAR = 5_000;
// what a command may cost in starts of git, which a side in memory hides: reading the state, an act with its reading, and the past of a path
const MOST_STARTS = { read: 2, tip: 0, act: 4, versions: 2 };

const files = (object) => new Map(Object.entries(object));
const stateOf = (store, tip) => Object.fromEntries(store.read(tip).files);

let acts = 0;
const line = (act, more = {}) => ({ id: `k3f9-${++acts}`, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act, words: null, ...more });

const made = (store, from, changes, ...lines) => store.make({ from, changes: files(changes), lines: lines.length ? lines : [line('writes')] });

function put(store, changes, ...lines) {
  const { tip: from } = store.read();
  const tip = made(store, from, changes, ...lines);
  assert.equal(store.move(from, tip), 'moved');
  return tip;
}

// every point at which a write of three files can be cut off, each on a record of its own
function* cuts(make) {
  const before = { 'board.json': '1', 'questions/0/7.json': 'which?', 'cards/00/1.json': 'one' };
  const after = { 'board.json': '2', 'rules/0/1.json': 'this one', 'cards/00/1.json': 'one' };
  for (let step = 1; ; step++) {
    assert.ok(step < 1000, 'a write has no end');
    const record = make(OLD);
    const from = put(record.open(), before);
    const answer = line('answers Q7');
    if (!record.cut(step, { from, changes: files({ 'board.json': '2', 'questions/0/7.json': null, 'rules/0/1.json': 'this one' }), lines: [answer] })) {
      assert.ok(step > 1, 'a write that cannot be cut off anywhere shows nothing');
      return;
    }
    yield { record, step, from, before, after, answer };
  }
}

// a side whose store answers some operations wrongly
const wrong = (make, change) => (old) => {
  const record = make(old);
  const open = (inside) => {
    const store = record.open(inside);
    return { ...store, ...change(store, record) };
  };
  return { ...record, open };
};

// each line with the fault it is there for; a fault works on any side
const LINES = [
  {
    name: 'gives back what was written, the newest state and each earlier one',
    holds(make) {
      const store = make(OLD).open();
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
    fault: (make) => wrong(make, (store) => ({ read: (tip) => { const { tip: at, files: all } = store.read(tip); return { tip: at, files: new Map([...all].map(([path, text]) => [path, text.trim()])) }; } })),
  },
  {
    name: 'names the tip that a read gives, before the first write, after each move and after a sweep',
    holds(make) {
      const record = make(OLD);
      const store = record.open();
      const isRead = () => assert.equal(store.tip(), store.read().tip);
      assert.equal(store.tip(), null);
      const first = put(store, { a: '1' });
      assert.equal(record.open().tip(), first);
      const second = made(store, first, { a: '2' });
      assert.equal(store.tip(), first, 'a write that is only made');
      store.move(first, second);
      assert.equal(store.tip(), second);
      isRead();
      store.move(second, first);
      assert.equal(store.tip(), first, 'moved back');
      store.sweep();
      isRead();
    },
    fault: (make) => wrong(make, (store) => { let made = null; return { make: (write) => (made = store.make(write)), tip: () => made ?? store.tip() }; }),
  },
  {
    name: 'a write that is made changes nothing until the tip is moved to it',
    holds(make) {
      const record = make(OLD);
      const store = record.open();
      let before = null;
      for (const text of ['1', '2']) {
        const state = store.read();
        const lines = store.lines();
        const act = line(`writes ${text}`);
        const tip = made(store, before, { 'board.json': text, [`cards/00/${text}.json`]: 'new' }, act);
        for (const reader of [store, record.open()]) {
          assert.deepEqual(reader.read(), state);
          assert.deepEqual(reader.lines(), lines);
          assert.deepEqual(reader.versions(`cards/00/${text}.json`), []);
        }
        assert.equal(stateOf(store, tip)['board.json'], text, 'its own tip reads it');
        assert.equal(record.open().move(before, tip), 'moved', 'also by another command');
        assert.equal(store.read().tip, tip);
        assert.deepEqual(store.lines(before), [{ ...act, tip }]);
        before = tip;
      }
    },
    fault: (make) => wrong(make, (store) => ({ make: (write) => { const tip = store.make(write); store.move(write.from, tip); return tip; } })),
  },
  {
    name: 'of two writes from one tip one is told, also when the second writer does its whole act while the first makes its write',
    holds(make) {
      for (const start of [null, { 'board.json': '1' }]) {
        const record = make(OLD);
        if (start) put(record.open(), start);
        let theirs;
        const late = record.open(() => { theirs = put(record.open(), { 'cards/00/2.json': 'theirs' }, line('files 2', { person: 'Olek' })); });
        const { tip: seen } = late.read();
        const mine = { 'cards/00/2.json': 'mine', 'cards/00/3.json': 'mine' };
        const tip = made(late, seen, mine);
        assert.equal(late.move(seen, tip), 'late');
        assert.equal(late.read().tip, theirs);
        assert.deepEqual(stateOf(late), { ...start, 'cards/00/2.json': 'theirs' });
        assert.deepEqual(late.lines(seen).map((one) => one.person), ['Olek']);
        assert.equal(record.open().move(seen, tip), 'late', 'nor does it go in later');
        assert.equal(late.move(theirs, made(late, theirs, mine)), 'moved', 'the second try, from the new tip');
        assert.equal(stateOf(record.open())['cards/00/2.json'], 'mine');
      }
    },
    fault: (make) => wrong(make, (store) => ({ move: (from, to) => store.move(store.read().tip, to) })),
  },
  {
    name: 'three files of one write are changed whole or not at all, wherever the write is cut off',
    holds(make) {
      for (const { record, step, from, before, after, answer } of cuts(make)) {
        const store = record.open();
        const { tip } = store.read();
        assert.deepEqual(stateOf(store), tip === from ? before : after, `cut off at step ${step}`);
        assert.deepEqual(store.lines(from), tip === from ? [] : [{ ...answer, tip }], `the line of a write cut off at step ${step}`);
      }
    },
    fault: (make) => (old) => {
      const record = make(old);
      return { ...record, cut: (step, write) => { const cut = record.cut(step, write); const store = record.open(); if (cut && store.read().tip === write.from) { record.pass(OLD.lock + NEAR); store.move(write.from, store.make({ ...write, changes: new Map([...write.changes].slice(0, 1)) })); } return cut; } };
    },
  },
  {
    name: 'one line for each act, in the order of the writes, with the person, the machine and the words',
    holds(make) {
      const store = make(OLD).open();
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
    fault: (make) => wrong(make, (store) => ({ lines: (after) => store.lines(after).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) })),
  },
  {
    name: 'a thing that is gone is read back with its last text and who ended it',
    holds(make) {
      const store = make(OLD).open();
      const [early, late] = [line('answers Q7', { person: 'Olek', words: 'left' }), line('answers Q7 again', { words: 'right' })];
      const path = 'questions/0/7.json';
      put(store, { [path]: 'which?', 'questions/0/8.json': 'when?' });
      const asked = line('asks better');
      const second = put(store, { [path]: 'which one?' }, asked);
      const third = put(store, { [path]: null }, early);
      put(store, { 'questions/0/8.json': 'when then?' });
      assert.deepEqual(store.versions(path, 2), [{ tip: third, text: null, lines: [early] }, { tip: second, text: 'which one?', lines: [asked] }]);
      put(store, { [path]: 'asked again' });
      const last = put(store, { [path]: null }, late);
      put(store, { 'questions/0/9.json': 'who?' });
      assert.deepEqual(store.versions(path, 1), [{ tip: last, text: null, lines: [late] }]);
      assert.deepEqual(store.versions(path).map((one) => one.text), [null, 'asked again', null, 'which one?', 'which?']);
      assert.deepEqual(store.versions('questions/0/99.json'), [], 'it never was');
    },
    fault: (make) => wrong(make, (store) => ({ versions: (path, most) => store.versions(path, most).map((one) => (one.text === null ? { ...one, lines: store.lines().slice(-1).map(({ tip, ...rest }) => rest) } : one)) })),
  },
  {
    name: 'a thing that stands gives its earlier texts with the lines of the writes that made them, the newest first',
    holds(make) {
      const store = make(OLD).open();
      const [added, renamed, closed] = [line('adds the tag'), line('names it anew', { person: 'Olek' }), line('closes it', { words: 'done' })];
      const path = 'tags/one.json';
      const first = put(store, { [path]: '{"title":"one"}', 'tags/one.json.old': 'another path' }, added);
      put(store, { 'board.json': '2' });
      const second = put(store, { [path]: '{"title":' }, renamed);
      put(store, { [path]: '{"title":', 'board.json': '3' }, line('writes the same text'));
      const third = put(store, { [path]: '{"title":"two"}', 'board.json': '4' }, closed);
      put(store, { 'tags/two.json': '{"title":"two"}' });
      const all = [{ tip: third, text: '{"title":"two"}', lines: [closed] }, { tip: second, text: '{"title":', lines: [renamed] }, { tip: first, text: '{"title":"one"}', lines: [added] }];
      assert.deepEqual(store.versions(path), all);
      assert.deepEqual(store.versions(path, 2), all.slice(0, 2));
    },
    fault: (make) => wrong(make, (store) => ({ versions: (path, most) => store.versions(path).reverse().slice(0, most) })),
  },
  {
    name: 'gives the past of a file as it was at a tip, whatever the line holds after it',
    holds(make) {
      const store = make(OLD).open();
      const [met, broken, aside] = [line('meets it'), line('breaks it'), line('meets it here', { person: 'Olek' })];
      const path = 'requirements/0/7.json';
      const before = put(store, { 'board.json': '1' });
      const first = put(store, { [path]: 'met' }, met);
      const second = put(store, { 'board.json': '2' });
      const third = put(store, { [path]: 'not met' }, broken);
      const outside = store.make({ from: second, changes: new Map([[path, 'met there']]), lines: [aside] });
      const was = { tip: first, text: 'met', lines: [met] };
      assert.deepEqual(store.versions(path, 1, second), [was]);
      assert.deepEqual(store.versions(path, undefined, third), [{ tip: third, text: 'not met', lines: [broken] }, was]);
      assert.deepEqual(store.versions(path, undefined, outside), [{ tip: outside, text: 'met there', lines: [aside] }, was], 'a write outside the line has a past too');
      assert.deepEqual(store.versions(path, 1, outside).map((one) => one.text), ['met there']);
      assert.deepEqual([store.versions(path, 1, before), store.versions(path, 1, null), store.versions(path, 1, 'f'.repeat(40))], [[], [], null]);
    },
    fault: (make) => wrong(make, (store) => ({ versions: (path, most) => store.versions(path, most) })),
  },
  {
    name: 'gives the versions of a thing as far as a write that the line does not hold',
    holds(make) {
      const store = make(OLD).open();
      const path = 'cards/00/1.json';
      const [filed, here, there] = [line('files it'), line('names it here'), line('names it there', { person: 'Olek' })];
      const first = put(store, { [path]: 'one' }, filed);
      const outside = store.make({ from: first, changes: new Map([[path, 'there']]), lines: [there] });
      const second = put(store, { [path]: 'here' }, here);
      const [one, mine, theirs] = [{ tip: first, text: 'one', lines: [filed] }, { tip: second, text: 'here', lines: [here] }, { tip: outside, text: 'there', lines: [there] }];
      assert.deepEqual(store.versions(path), [mine, one]);
      assert.deepEqual(store.versions(path, Infinity, outside), [theirs, one]);
      assert.deepEqual(store.versions(path, 1, outside), [theirs]);
      assert.deepEqual(store.versions(path, Infinity, first), [one]);
      assert.deepEqual(store.versions(path, Infinity, null), []);
      assert.equal(store.versions(path, Infinity, 'f'.repeat(40)), null);
    },
    fault: (make) => wrong(make, (store) => ({ versions: (path, most) => store.versions(path, most) })),
  },
  {
    name: 'names what changed between two tips',
    holds(make) {
      const store = make(OLD).open();
      const long = 'a text long enough to be known again\n'.repeat(5);
      const first = put(store, { stays: 's', changes: '1', goes: 'g', moves: long, 'comes back': 'b' });
      put(store, { changes: '2', 'comes back': 'c' });
      const last = put(store, { goes: null, comes: 'n', moves: null, 'moved here': long, 'comes back': 'b' });
      assert.deepEqual([...store.changedBetween(first, last)].sort(), ['changes', 'comes', 'goes', 'moved here', 'moves']);
      assert.deepEqual([...store.changedBetween(last, first)].sort(), ['changes', 'comes', 'goes', 'moved here', 'moves']);
      assert.deepEqual([...store.changedBetween(last, last)], []);
    },
    fault: (make) => wrong(make, (store) => ({ changedBetween: (a, b) => [...store.changedBetween(a, b)].filter((path) => store.read(b).files.has(path)) })),
  },
  {
    name: 'keeps names with spaces and letters outside ASCII, and line ends as they are',
    holds(make) {
      const store = make(OLD).open();
      const name = 'tags/caf\u00e9 \u017b\u00f3\u0142w \u{1f9ed}.json';
      const text = 'one\r\ntwo\nthree\r\n\r\n\u017b\u00f3\u0142w \u{1f9ed}';
      const first = put(store, { plain: 'p' });
      const second = put(store, { [name]: text });
      assert.deepEqual(stateOf(store), { plain: 'p', [name]: text });
      assert.deepEqual([...store.changedBetween(first, second)], [name]);
      put(store, { [name]: null });
      assert.deepEqual(store.versions(name).map((one) => one.text), [null, text]);
    },
    fault: (make) => wrong(make, (store) => ({ make: (write) => store.make({ ...write, changes: new Map([...write.changes].map(([path, text]) => [path, text?.replaceAll('\r\n', '\n') ?? null])) }) })),
  },
  {
    name: 'the next act passes after every kind of stop, at once or when the lock left behind is old, and a later sweep leaves nothing of the write that was cut off',
    holds(make) {
      for (const { record, step } of cuts(make)) {
        const next = record.open();
        const { tip: from } = next.read();
        const tip = made(next, from, { 'cards/00/2.json': 'two' });
        const answer = next.move(from, tip);
        if (answer !== 'moved') {
          assert.equal(answer, 'locked', `after a stop at step ${step}`);
          record.pass(OLD.lock + NEAR);
          assert.equal(next.move(from, tip), 'moved', `after a stop at step ${step}, with an old lock`);
        }
        const store = record.open();
        const seen = store.read();
        assert.equal(seen.files.get('cards/00/2.json'), 'two');
        const lines = store.lines();
        record.pass(OLD.write + NEAR);
        store.sweep();
        assert.equal(record.left(), 0, `left after a stop at step ${step}`);
        assert.deepEqual(store.read(), seen);
        assert.deepEqual(store.lines(), lines);
        put(store, { 'cards/00/3.json': 'three' });
      }
    },
    fault: (make) => (old) => {
      const record = make(old);
      let locked = false;
      const open = (inside) => { const store = record.open(inside); return { ...store, move: (from, to) => (locked ? 'locked' : store.move(from, to)) }; };
      return { ...record, open, cut: (step, write) => (locked = record.cut(step, write)) };
    },
  },
  {
    name: 'a sweep in the middle of the write of another command leaves that write whole',
    holds(make) {
      const record = make(OLD);
      put(record.open(), { 'board.json': '1' });
      const writer = record.open(() => record.open().sweep());
      const { tip: from } = writer.read();
      const act = line('files 1');
      const tip = made(writer, from, { 'board.json': '2', 'cards/00/1.json': 'one' }, act);
      // the write waits for something outside before it moves the tip, as long as an act may take
      for (const ms of [0, OLD.lock + NEAR, OLD.write - OLD.lock - 3 * NEAR]) {
        record.pass(ms);
        record.open().sweep();
      }
      assert.equal(writer.move(from, tip), 'moved');
      record.open().sweep();
      assert.deepEqual(stateOf(record.open()), { 'board.json': '2', 'cards/00/1.json': 'one' });
      assert.deepEqual(record.open().lines(from), [{ ...act, tip }]);
    },
    fault: (make) => wrong(make, (store, record) => ({ sweep: () => { record.pass(OLD.write + NEAR); store.sweep(); } })),
  },
  {
    name: 'a lock that a live write holds is taken away by no other move and by no sweep, and an old one by either',
    holds(make) {
      for (const swept of [false, true]) {
        const record = make(OLD);
        const store = record.open();
        const from = put(store, { 'board.json': '1' });
        const tip = made(store, from, { 'board.json': '2' });
        const release = record.hold();
        for (const ms of [0, OLD.lock - NEAR]) {
          record.pass(ms);
          store.sweep();
          assert.equal(store.move(from, tip), 'locked');
          assert.equal(record.open().read().tip, from, 'reading needs no lock');
        }
        release();
        assert.equal(store.move(from, tip), 'moved', 'the same move, tried again');
        const next = made(store, tip, { 'board.json': '3' });
        const { left } = record;
        const before = left();
        record.hold();
        assert.equal(left(), before + 1);
        record.pass(OLD.lock + NEAR);
        if (swept) {
          store.sweep();
          assert.equal(left(), before, 'the sweep took the old lock and no more');
        }
        assert.equal(store.move(tip, next), 'moved');
        assert.equal(left(), 0);
      }
    },
    fault: (make) => wrong(make, (store, record) => ({ move: (from, to) => { const answer = store.move(from, to); if (answer !== 'locked') return answer; record.pass(OLD.lock + NEAR); return store.move(from, to); } })),
  },
  {
    name: 'a write whose lock was taken for an old one while it was at work is told that it went in only when it did, and each write is in once',
    holds(make) {
      const record = make(OLD);
      const from = put(record.open(), { 'board.json': '1' });
      const [slow, quick] = [line('files 1'), line('files 1', { person: 'Olek' })];
      const first = record.begin({ from, changes: files({ 'cards/00/1.json': 'slow' }), lines: [slow] });
      record.pass(OLD.lock + NEAR);
      const second = record.begin({ from, changes: files({ 'cards/00/1.json': 'quick' }), lines: [quick] });
      const told = [first(), second()];
      const store = record.open();
      const state = store.read();
      assert.deepEqual(told.map((answer) => answer === 'moved'), [slow, quick].map(({ id }) => store.lines(from).some((one) => one.id === id)));
      assert.equal(told.filter((answer) => answer === 'moved').length, 1);
      assert.equal(state.files.get('cards/00/1.json'), told[0] === 'moved' ? 'slow' : 'quick');
      assert.equal(store.move(state.tip, made(store, state.tip, { 'cards/00/2.json': 'the other' })), 'moved', 'the one that was late, made again');
      assert.equal(store.lines(from).length, 2);
      record.pass(OLD.write + NEAR);
      store.sweep();
      assert.equal(record.left(), 0);
    },
    fault: (make) => (old) => {
      const record = make(old);
      return { ...record, begin: (write) => { const goOn = record.begin(write); return () => { goOn(); return 'moved'; }; } };
    },
  },
  {
    name: 'a write that is in the record is told so again, also when others came after it, and a move back is not',
    holds(make) {
      const store = make(OLD).open();
      const first = put(store, { a: '1' });
      const second = made(store, first, { a: '2' });
      assert.equal(store.move(first, second), 'moved');
      assert.equal(store.move(first, second), 'moved', 'asked once more');
      const third = put(store, { b: '3' });
      assert.equal(store.move(first, second), 'moved', 'with another write on it');
      assert.equal(store.move(second, first), 'late', 'back from a tip that is not the newest');
      assert.equal(store.read().tip, third);
      assert.equal(store.move(third, second), 'moved');
      assert.equal(store.move(third, second), 'moved', 'back, asked once more');
      assert.equal(store.read().tip, second);
    },
    fault: (make) => wrong(make, (store) => ({ move: (from, to) => (store.read().tip === from ? store.move(from, to) : 'late') })),
  },
  {
    name: 'a lock left before the clock was set back is taken away as an old one, by a move and by a sweep',
    holds(make) {
      for (const swept of [false, true]) {
        const record = make(OLD);
        const store = record.open();
        const from = put(store, { 'board.json': '1' });
        const tip = made(store, from, { 'board.json': '2' });
        record.hold();
        record.back(3_600_000);
        if (swept) {
          const before = record.left();
          store.sweep();
          assert.equal(record.left(), before - 1);
        }
        assert.equal(store.move(from, tip), 'moved');
        assert.equal(record.left(), 0);
      }
    },
    fault: (make) => (old) => {
      const record = make(old);
      let back = false;
      const open = (inside) => { const store = record.open(inside); return { ...store, move: (from, to) => (back ? 'locked' : store.move(from, to)) }; };
      return { ...record, open, back: (ms) => { back = true; record.back(ms); } };
    },
  },
  {
    name: 'a record whose tip or newest write is damaged says so to who reads it or sweeps it, and is not taken for an empty one',
    holds(make) {
      for (let way = 1; ; way++) {
        const record = make(OLD);
        put(record.open(), { 'cards/00/1.json': 'one' });
        put(record.open(), { 'cards/00/2.json': 'two' });
        if (!record.spoil(way)) {
          assert.ok(way > 1, 'a record that cannot be damaged shows nothing');
          return;
        }
        const store = record.open();
        for (const [what, ask] of Object.entries({ read: () => store.read(), lines: () => store.lines(), versions: () => store.versions('cards/00/1.json'), sweep: () => store.sweep() })) {
          assert.throws(ask, /cannot be read/, `${what}, damaged in way ${way}`);
        }
      }
    },
    fault: (make) => wrong(make, (store) => ({ read: (tip) => { try { return store.read(tip); } catch { return { tip: null, files: new Map() }; } } })),
  },
  {
    name: 'the past of a file tells a version whose text cannot be read from one where the file was taken away, and gives the others',
    holds(make) {
      for (let way = 1; ; way++) {
        const record = make(OLD);
        const store = record.open();
        const path = 'questions/0/7.json';
        const lines = ['asks', 'asks better', 'takes it back', 'asks again'].map((did) => line(did));
        const texts = ['which?', 'which one of them?', null, 'which one, then?'];
        const tips = texts.map((text, i) => put(store, { [path]: text, 'board.json': `${i}` }, lines[i]));
        if (!record.spoilText(way, tips[1], path)) {
          assert.ok(way > 1, 'a text that cannot be damaged shows nothing');
          return;
        }
        const version = (i) => ({ tip: tips[i], ...(i === 1 ? { damaged: true } : { text: texts[i] }), lines: [lines[i]] });
        assert.deepEqual(record.open().versions(path), [3, 2, 1, 0].map(version), `damaged in way ${way}`);
        assert.deepEqual(record.open().versions(path, 2), [3, 2].map(version));
      }
    },
    fault: (make) => wrong(make, (store) => ({ versions: (path, most) => store.versions(path, most).map(({ tip, text = null, lines }) => ({ tip, text, lines })) })),
  },
  {
    name: 'gives the lines of the writes up to a tip outside the line, from where it parts from another',
    holds(make) {
      const store = make(OLD).open();
      const [both, own, aside, further] = [line('files 1'), line('files 2'), line('files 2', { person: 'Olek' }), line('files 3', { person: 'Olek' })];
      const first = put(store, { a: '1' }, both);
      const newest = put(store, { b: '2' }, own);
      const other = made(store, first, { c: '2' }, aside);
      const last = made(store, other, { c: '3' }, further);
      assert.deepEqual(store.lines(newest, last), [{ ...aside, tip: other }, { ...further, tip: last }]);
      assert.deepEqual(store.lines(last, newest), [{ ...own, tip: newest }]);
      assert.deepEqual(store.lines(null, last), [{ ...both, tip: first }, { ...aside, tip: other }, { ...further, tip: last }]);
      assert.deepEqual(store.lines(last, other), []);
      assert.deepEqual(store.lines(first, null), []);
      assert.deepEqual(store.lines(null, null), []);
      assert.equal(store.read().tip, newest);
      const unknown = made(make(OLD).open(), null, { z: 'z' }, line('writes elsewhere'), line('and more'));
      if (store.read(unknown) === null) for (const [after, to] of [[unknown, last], [last, unknown], [unknown, null]]) assert.equal(store.lines(after, to), null);
    },
    fault: (make) => wrong(make, (store) => ({ lines: (after) => store.lines(after) })),
  },
  {
    name: 'a move back or aside takes writes off the line, and their tips are read as any other until a sweep takes them, when they are old',
    holds(make) {
      const record = make(OLD);
      const store = record.open();
      const [sent, unsent, theirs, again] = [line('files 1'), line('files 2'), line('files 3', { person: 'Olek' }), line('files 2 once more')];
      const first = put(store, { a: '1' }, sent);
      const own = put(store, { a: '2', b: 'b' }, unsent);
      record.pass(2 * OLD.write);
      assert.equal(store.move(own, first), 'moved', 'back');
      assert.deepEqual(store.read(), { tip: first, files: files({ a: '1' }) });
      assert.deepEqual(store.lines(), [{ ...sent, tip: first }]);
      assert.deepEqual(store.versions('b'), []);
      const other = put(store, { c: 'c' }, theirs);
      const aside = made(store, first, { d: 'd' }, again);
      assert.equal(store.move(other, aside), 'moved', 'aside');
      assert.deepEqual(store.lines(), [{ ...sent, tip: first }, { ...again, tip: aside }]);

      const late = made(store, own, { e: 'e' });
      const held = () => {
        assert.deepEqual(stateOf(store, own), { a: '2', b: 'b' });
        assert.deepEqual(store.lines(own), [{ ...again, tip: aside }], 'from where the two part');
        assert.deepEqual(store.lines(first), store.lines(own));
        assert.deepEqual([...store.changedBetween(own, aside)].sort(), ['a', 'b', 'd']);
        assert.deepEqual([...store.changedBetween(aside, own)].sort(), ['a', 'b', 'd']);
      };
      held();
      store.sweep();
      held();
      record.pass(OLD.write - NEAR);
      store.sweep();
      held();
      const child = made(store, own, { f: 'f' });
      record.pass(2 * NEAR);
      store.sweep();
      held();
      assert.equal(store.read(late), null, 'nothing was made on it, and it is old');
      assert.deepEqual(stateOf(store, child), { a: '2', b: 'b', f: 'f' }, 'a younger write keeps what it was made on');

      record.pass(OLD.write);
      store.sweep();
      for (const tip of [own, other, child]) {
        assert.equal(store.read(tip), null);
        assert.equal(store.lines(tip), null);
        assert.equal(store.changedBetween(tip, aside), null);
        assert.equal(store.changedBetween(aside, tip), null);
        assert.equal(made(store, tip, { g: 'g' }), null);
        assert.equal(store.move(aside, tip), 'late');
      }
      assert.equal(record.left(), 0);
      assert.deepEqual(store.read(), { tip: aside, files: files({ a: '1', d: 'd' }) });
    },
    fault: (make) => wrong(make, (store) => ({ lines: (after = null) => (after === null || store.lines().some((one) => one.tip === after) ? store.lines(after) : []) })),
  },
  {
    name: `a read starts git at most ${MOST_STARTS.read} times, an act with its reading at most ${MOST_STARTS.act}, and the past of a path at most ${MOST_STARTS.versions}, however long it is`,
    holds(make) {
      const record = make(OLD);
      put(record.open(), Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`cards/00/${i}.json`, `card ${i}`])));
      const counted = (work) => {
        const before = record.starts();
        work();
        return record.starts() - before;
      };
      const within = (what, work) => {
        const starts = counted(work);
        assert.ok(starts <= MOST_STARTS[what], `${what} started git ${starts} times`);
      };
      within('read', () => record.open().read());
      within('tip', () => record.open().tip());
      within('act', () => put(record.open(), { 'cards/00/1.json': 'changed', 'cards/00/2.json': null, 'cards/01/100.json': 'new' }));
      for (let i = 0; i < 12; i++) put(record.open(), { 'cards/00/3.json': `text ${i}` });
      within('versions', () => assert.equal(record.open().versions('cards/00/3.json').length, 13));
      within('versions', () => assert.equal(record.open().versions('cards/00/2.json').length, 2));
    },
    fault: (make) => (old) => {
      const record = make(old);
      let more = 0;
      const open = (inside) => { const store = record.open(inside); return { ...store, versions: (path, most) => { const all = store.versions(path, most); more += all.length; return all; } }; };
      return { ...record, open, starts: () => record.starts() + more };
    },
  },
];

function contract(side, make) {
  test(`${side} store: offers the operations of the port and no others`, () => {
    assert.ok(Object.isFrozen(STORE));
    assert.deepEqual(Object.keys(make(OLD).open()).sort(), [...STORE].sort());
  });
  for (const { name, holds } of LINES) test(`${side} store: ${name}`, () => holds(make));
  test(`${side} store: each line of the contract fails on a store with the fault it is there for`, () => {
    for (const { name, holds, fault } of LINES) assert.throws(() => holds(fault(make)), { name: 'AssertionError' }, `the line "${name}" passes with its fault`);
  });
}

contract('simulated', memoryRecord);
contract('real', recordOnDisk({ gitStore, newRecord }));
