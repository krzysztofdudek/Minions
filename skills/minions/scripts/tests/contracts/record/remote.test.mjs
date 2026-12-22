// What a side gives: a function that takes { old, limit }, the ages a store is given and how long a remote waits for an answer, in
// milliseconds, and returns one new place with nothing in it as an object:
//   clone()      one more machine that meets the others there, with an empty record of its own, as an object:
//                  open()     the store of one command on that record.
//                  remote()   the remote of one command beside that store, with the operations of the port and no others.
//                  pass(ms)   the clock of that machine's record goes on by so much.
//   first(run)   run runs once, in the next hand-over that reaches the place, when it is on its way and has not arrived.
//   refuse(said) the host says no to every hand-over in these words, for a reason of its own; null ends it.
//   away(is)     whether the place can be reached.
//   lose(when)   the answer to the next hand-over is lost: 'before' the place took the writes, or 'after' it.
//   slow(ms)     how long an answer takes from now on.
//   trips()      how many times a machine went to the place so far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REMOTE } from '../../../lib/record/ports/remote.mjs';
import { memoryPlace } from '../../sim/record/remote.mjs';

const GIVEN = { old: { lock: 10_000, write: 600_000 }, limit: 30_000 };
// how far from an age the contract looks: git keeps times in seconds
const NEAR = 5_000;
// each trip costs a person one to two seconds: an act is one that brings and one that hands over, and a no costs one more look
const MOST_TRIPS = { bring: 1, taken: 1, no: 2 };

let acts = 0;
const line = (act, more = {}) => ({ id: `k3f9-${++acts}`, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act, words: null, ...more });
const made = (clone, from, changes, ...lines) => clone.open().make({ from, changes: new Map(Object.entries(changes)), lines });

const stateOf = (clone) => Object.fromEntries(clone.open().read().files);
const idsOf = (clone, after) => clone.open().lines(after).map((one) => one.id);

// brings what is new and moves the machine's own tip to it
function look(clone) {
  const { answer, tip } = clone.remote().bring();
  assert.equal(answer, 'brought');
  const { tip: own } = clone.open().read();
  if (tip !== own) assert.equal(clone.open().move(own, tip), 'moved', 'what was brought is held');
  return tip;
}

// a whole act of one machine that nobody meets
function act(clone, changes, ...lines) {
  const from = look(clone);
  const to = made(clone, from, changes, ...(lines.length ? lines : [line('writes')]));
  assert.deepEqual(clone.remote().handOver(from, to), { answer: 'taken' });
  assert.equal(clone.open().move(from, to), 'moved');
  return to;
}

// a place with that state in it, or with nothing, and two machines that have both seen it
function meeting(make, start = { 'board.json': '1' }) {
  const place = make(GIVEN);
  const [mine, theirs] = [place.clone(), place.clone()];
  if (start) act(theirs, start);
  const from = look(mine);
  look(theirs);
  return { place, mine, theirs, from };
}

// a side whose remotes answer some operations wrongly
const wrong = (make, change) => (given) => {
  const place = make(given);
  const clone = () => {
    const one = place.clone();
    return { ...one, remote: () => { const remote = one.remote(); return { ...remote, ...change(remote, one) }; } };
  };
  return { ...place, clone };
};
const says = (change) => (make) => wrong(make, (remote) => ({ handOver: (from, to) => change(remote.handOver(from, to)) }));

// each line with the fault it is there for; a fault works on any side
const LINES = [
  {
    name: 'brings what another machine handed over, with the same tips, texts and lines, and leaves the own tip of the machine where it was',
    holds(make) {
      const place = make(GIVEN);
      const [mine, theirs] = [place.clone(), place.clone()];
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: null });
      const said = line('answers Q7', { person: 'Olek', machine: 'garden shed', words: 'the "left" one,\r\nand then\n\n  \u017b\u00f3\u0142w' });
      const first = act(theirs, { 'board.json': '1', 'questions/0/7.json': 'which?\r\n' }, line('asks Q7'));
      const second = act(theirs, { 'board.json': '2', 'questions/0/7.json': null }, said);
      assert.deepEqual(mine.open().read(), { tip: null, files: new Map() }, 'nothing comes by itself');
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: second });
      assert.deepEqual(mine.open().read(), { tip: null, files: new Map() }, 'the own tip has not moved');
      assert.deepEqual(mine.open().read(first), theirs.open().read(first), 'the writes under the tip are there too');
      assert.equal(mine.open().move(null, second), 'moved');
      assert.deepEqual(mine.open().read(), theirs.open().read());
      assert.deepEqual(mine.open().lines(), theirs.open().lines());
      assert.deepEqual(mine.open().lines(first), [{ ...said, tip: second }]);
      assert.deepEqual(mine.open().versions('questions/0/7.json'), theirs.open().versions('questions/0/7.json'));
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: second }, 'with nothing new');
      made(theirs, second, { 'board.json': '3' }, line('is not handed over'));
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: second }, 'what was not handed over is not there');
    },
    fault: (make) => wrong(make, (remote, clone) => ({ bring: () => { const brought = remote.bring(); const store = clone.open(); store.move(store.read().tip, brought.tip); return brought; } })),
  },
  {
    name: 'of two machines that write on one tip at the same moment one is taken and the other is late, with nothing of it there until it writes again on the new tip',
    holds(make) {
      for (const start of [null, { 'board.json': '1' }]) {
        const { place, mine, theirs, from } = meeting(make, start);
        const [took, tried] = [line('takes 1', { person: 'Olek' }), line('takes 1')];
        const other = made(theirs, from, { 'cards/00/1.json': 'held by Olek' }, took);
        const own = made(mine, from, { 'cards/00/1.json': 'held by Iga', 'cards/00/2.json': 'mine' }, tried);
        let answer;
        place.first(() => { answer = theirs.remote().handOver(from, other); });
        assert.deepEqual(mine.remote().handOver(from, own), { answer: 'late' });
        assert.deepEqual(answer, { answer: 'taken' });
        assert.deepEqual(mine.remote().handOver(from, own), { answer: 'late' }, 'nor does it go in later');
        assert.equal(look(mine), other);
        assert.deepEqual(stateOf(mine), { ...start, 'cards/00/1.json': 'held by Olek' });
        assert.deepEqual(idsOf(mine, from), [took.id]);
        const again = made(mine, other, { 'cards/00/2.json': 'mine' }, tried);
        assert.deepEqual(mine.remote().handOver(other, again), { answer: 'taken' });
        assert.equal(look(mine), again);
        assert.equal(look(theirs), again);
        assert.deepEqual(theirs.open().read(), mine.open().read());
        assert.deepEqual(idsOf(theirs, from), [took.id, tried.id]);
      }
    },
    fault: says((said) => (said?.answer === 'late' ? { answer: 'taken' } : said)),
  },
  {
    name: 'a host that says no is told from a machine that was first by the tip there, whatever the words are, and its words come back as they are',
    holds(make) {
      for (const words of ['[rejected] (fetch first)', '[rejected] (stale info)', '[remote rejected] (incorrect old value provided)', 'the disk is full:\n  \u017b\u00f3\u0142w']) {
        const { place, mine, theirs, from } = meeting(make);
        const own = made(mine, from, { 'board.json': 'mine' }, line('writes'));
        place.refuse(words);
        assert.deepEqual(mine.remote().handOver(from, own), { answer: 'refused', words });
        assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: from }, 'nothing went in');
        place.refuse(null);
        const other = act(theirs, { 'board.json': 'theirs' });
        place.refuse(words);
        assert.deepEqual(mine.remote().handOver(from, own), { answer: 'late' }, 'somebody was first, and the host says no as well');
        place.refuse(null);
        assert.equal(look(mine), other);
        assert.deepEqual(mine.remote().handOver(other, made(mine, other, { 'board.json': 'mine' }, line('writes again'))), { answer: 'taken' });
      }
    },
    fault: says((said) => (/fetch first|stale info/.test(said?.words) ? { answer: 'late' } : said)),
  },
  {
    name: 'a place that is away takes and brings nothing and says so, and the same writes go in when it is back',
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      const own = made(mine, from, { 'board.json': 'mine' }, line('writes'));
      place.away(true);
      assert.deepEqual(mine.remote().bring(), { answer: 'away' });
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'away' });
      assert.deepEqual(stateOf(mine), { 'board.json': '1' }, 'the record is read without the place');
      place.away(false);
      assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: from }, 'nothing went in');
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'taken' });
      assert.equal(look(theirs), own);
    },
    fault: says((said) => (said?.answer === 'away' ? { answer: 'unanswered' } : said)),
  },
  {
    name: 'when the answer is lost, before or after the writes were taken, the ids of the lines tell at the next look whether they went in, and handing them over again never puts them there twice',
    holds(make) {
      for (const when of ['before', 'after']) {
        for (const met of [false, true]) {
          const { place, mine, theirs, from } = meeting(make);
          const sent = line('files 2');
          const own = made(mine, from, { 'cards/00/2.json': 'mine' }, sent);
          place.lose(when);
          assert.deepEqual(mine.remote().handOver(from, own), { answer: 'unanswered' });
          if (met) act(theirs, { 'cards/00/3.json': 'theirs' });
          const again = mine.remote().handOver(from, own);
          assert.deepEqual(again, { answer: when === 'before' && !met ? 'taken' : 'late' });
          look(mine);
          const there = when === 'after' || !met;
          assert.equal(idsOf(mine, from).filter((id) => id === sent.id).length, there ? 1 : 0, `lost ${when} it was taken`);
          assert.equal(stateOf(mine)['cards/00/2.json'], there ? 'mine' : undefined);
          assert.equal(stateOf(mine)['cards/00/3.json'], met ? 'theirs' : undefined);
        }
      }
    },
    fault: says((said) => (said?.answer === 'unanswered' ? { answer: 'taken' } : said)),
  },
  {
    name: 'a look alone, with nothing handed over again, tells whether writes with a lost answer went in',
    holds(make) {
      for (const [when, there] of [['before', []], ['after', ['mine']]]) {
        const { place, mine, from } = meeting(make);
        const sent = line('files 2');
        const own = made(mine, from, { 'cards/00/2.json': 'mine' }, sent);
        place.lose(when);
        assert.deepEqual(mine.remote().handOver(from, own), { answer: 'unanswered' });
        assert.equal(mine.open().read().tip, from, 'the own tip has not moved');
        look(mine);
        assert.deepEqual(idsOf(mine, from), there.map(() => sent.id), `lost ${when} it was taken`);
      }
    },
    fault: (make) => wrong(make, (remote, clone) => ({ bring: () => { const { tip } = clone.open().read(); return tip === null ? remote.bring() : { answer: 'brought', tip }; } })),
  },
  {
    name: 'several writes handed over at once go in together, each with its own lines, in the order they were made',
    holds(make) {
      const { mine, theirs, from } = meeting(make);
      const lines = [line('files 2'), line('tags 2'), line('closes 2')];
      const first = made(mine, from, { 'cards/00/2.json': 'two' }, lines[0]);
      const second = made(mine, first, { 'cards/00/2.json': 'two, tagged' }, lines[1]);
      const third = made(mine, second, { 'cards/00/2.json': null }, lines[2]);
      assert.equal(mine.open().move(from, third), 'moved', 'writes of a time without the place stand on the own line already');
      assert.deepEqual(mine.remote().handOver(from, third), { answer: 'taken' });
      assert.equal(look(theirs), third);
      assert.deepEqual(theirs.open().lines(from), [first, second, third].map((tip, i) => ({ ...lines[i], tip })));
      assert.deepEqual(theirs.open().versions('cards/00/2.json').map((one) => one.text), [null, 'two, tagged', 'two']);
    },
    fault: (make) => wrong(make, (remote, clone) => ({ handOver: (from, to) => remote.handOver(from, clone.open().lines(from)[0]?.tip ?? to) })),
  },
  {
    name: 'sends nothing that was not made on the tip it names, or that the store does not hold',
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      const newest = act(theirs, { 'board.json': '2' });
      look(mine);
      const aside = made(mine, from, { 'board.json': 'aside' }, line('writes aside'));
      const unknown = made(theirs, newest, { 'board.json': '3' }, line('stays on its machine'));
      const before = place.trips();
      for (const [on, to] of [[newest, aside], [newest, from], [newest, newest], [newest, null], [newest, unknown], [unknown, newest]]) assert.equal(mine.remote().handOver(on, to), null);
      assert.equal(place.trips(), before);
      assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: newest });
    },
    fault: says((said) => said ?? { answer: 'refused', words: '' }),
  },
  {
    name: 'a slow place gives its answers in time, and one slower than the limit is away for a bring and leaves a hand-over unanswered',
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      place.slow(GIVEN.limit - NEAR);
      const second = act(mine, { 'board.json': '2' });
      assert.equal(look(theirs), second);
      const sent = line('writes 3');
      const third = made(mine, second, { 'board.json': '3' }, sent);
      place.slow(GIVEN.limit + NEAR);
      assert.deepEqual(theirs.remote().bring(), { answer: 'away' });
      assert.deepEqual(mine.remote().handOver(second, third), { answer: 'unanswered' });
      place.slow(0);
      const tip = look(mine);
      assert.ok([second, third].includes(tip));
      assert.deepEqual(idsOf(mine, second), tip === third ? [sent.id] : [], 'the next look tells');
      assert.equal(idsOf(mine, from).length, tip === third ? 2 : 1);
    },
    fault: says((said) => (said?.answer === 'unanswered' ? { answer: 'away' } : said)),
  },
  {
    name: 'what was brought outlives a sweep until the store moves to it, however old it is, and is brought again when a sweep took it',
    holds(make) {
      const { mine, theirs, from } = meeting(make);
      const older = act(theirs, { 'board.json': '2' });
      const newest = act(theirs, { 'board.json': '3' });
      for (const clone of [mine, theirs]) clone.pass(2 * GIVEN.old.write);
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: newest });
      mine.open().sweep();
      mine.pass(GIVEN.old.write - NEAR);
      mine.open().sweep();
      for (const tip of [older, newest]) assert.deepEqual(mine.open().read(tip), theirs.open().read(tip));
      mine.pass(2 * NEAR);
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: newest }, 'brought once more, it is as young as the first time');
      mine.open().sweep();
      assert.deepEqual(mine.open().read(newest), theirs.open().read(newest));
      mine.pass(GIVEN.old.write + NEAR);
      mine.open().sweep();
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: newest });
      assert.equal(mine.open().move(from, newest), 'moved');
      assert.deepEqual(mine.open().lines(), theirs.open().lines());
    },
    fault: (make) => wrong(make, (remote, clone) => ({ bring: () => { const brought = remote.bring(); clone.pass(2 * NEAR); return brought; } })),
  },
  {
    name: `a bring goes to the place at most ${MOST_TRIPS.bring} time, a hand-over that is taken at most ${MOST_TRIPS.taken}, and one that is not at most ${MOST_TRIPS.no}`,
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      const within = (what, answer, work) => {
        const before = place.trips();
        assert.equal(work().answer, answer);
        const trips = place.trips() - before;
        assert.ok(trips <= MOST_TRIPS[what], `${answer} took ${trips} trips`);
      };
      const own = made(mine, from, { 'board.json': '2' }, line('writes'));
      const other = made(theirs, from, { 'board.json': 'theirs' }, line('writes'));
      place.refuse('not today');
      within('no', 'refused', () => mine.remote().handOver(from, own));
      place.refuse(null);
      within('taken', 'taken', () => mine.remote().handOver(from, own));
      within('no', 'late', () => theirs.remote().handOver(from, other));
      within('bring', 'brought', () => theirs.remote().bring());
    },
    fault: (make) => wrong(make, (remote) => ({ handOver: (from, to) => { remote.bring(); return remote.handOver(from, to); } })),
  },
];

function contract(side, make) {
  test(`${side} remote: offers the operations of the port and no others`, () => {
    assert.ok(Object.isFrozen(REMOTE));
    assert.deepEqual(Object.keys(make(GIVEN).clone().remote()).sort(), [...REMOTE].sort());
  });
  for (const { name, holds } of LINES) test(`${side} remote: ${name}`, () => holds(make));
  test(`${side} remote: each line of the contract fails on a remote with the fault it is there for`, () => {
    for (const { name, holds, fault } of LINES) assert.throws(() => holds(fault(make)), { name: 'AssertionError' }, `the line "${name}" passes with its fault`);
  });
}

contract('simulated', memoryPlace);
test.todo('real remote: the remote of git runs the same contract');
