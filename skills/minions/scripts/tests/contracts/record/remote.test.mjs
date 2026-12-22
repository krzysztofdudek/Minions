// What a side gives: a function that takes { old, limit }, the ages a store is given and how long a remote waits for an answer, in
// milliseconds, and returns one new place with nothing in it as an object:
//   clone()      one more machine that meets the others there, with an empty record of its own, as an object:
//                  open()     the store of one command on that record.
//                  remote()   the remote of one command beside that store, with the operations of the port and no others.
//                  pass(ms)   the clock of that machine's record goes on by so much.
//                  force(tip) somebody puts the line of the place at that tip of this machine by force, or takes it away with null.
//                  cutLook()  a look of that machine was killed while it remembered what it saw.
//   byHand(person, changes)   that person changes files on the line of the place without the tool; the tip of that write.
//   unreached(is)  the next hand-over does not reach the place, and all that comes after it does; false ends it.
//   first(run)   run runs once, in the next hand-over that reaches the place, when it is on its way and has not arrived.
//   refuse(said) the host says no to every hand-over in these words, for a reason of its own; null ends it.
//   away(is)     whether the place can be reached.
//   deny(said)   the host lets nobody look or hand over, in these words; null ends it.
//   lose(when)   the answer to the next hand-over is lost: 'before' the place took the writes, or 'after' it.
//   slow(ms)     how long an answer takes from now on.
//   trips()      how many times a machine went to the place so far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REMOTE } from '../../../lib/record/ports/remote.mjs';
import { gitRemote } from '../../../lib/record/adapters/remote/git.mjs';
import { gitStore, newRecord } from '../../../lib/record/adapters/store/git.mjs';
import { placeOnDisk } from '../../Git record kit.mjs';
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

// the answer, whose words hold each line of what was said
function answersWith(given, answer, said = '') {
  assert.deepEqual(Object.keys(given), ['answer', 'words'], JSON.stringify(given));
  assert.equal(given.answer, answer);
  assert.match(given.words, /\S/);
  for (const part of said.split('\n')) assert.ok(given.words.includes(part), `"${part}" is not in "${given.words}"`);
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
        answersWith(mine.remote().handOver(from, own), 'refused', words);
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
      answersWith(mine.remote().bring(), 'away');
      answersWith(mine.remote().handOver(from, own), 'away');
      assert.deepEqual(stateOf(mine), { 'board.json': '1' }, 'the record is read without the place');
      place.away(false);
      assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: from }, 'nothing went in');
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'taken' });
      assert.equal(look(theirs), own);
    },
    fault: says((said) => (said?.answer === 'away' ? { answer: 'unanswered' } : said)),
  },
  {
    name: 'a host that lets nobody in answers a look and a hand-over as a place that is away, with its own words, and nothing goes in',
    holds(make) {
      const words = 'the sign-in of Iga has ended:\n  \u017b\u00f3\u0142w';
      const { place, mine, theirs, from } = meeting(make);
      const own = made(mine, from, { 'board.json': 'mine' }, line('writes'));
      place.deny(words);
      answersWith(mine.remote().bring(), 'away', words);
      answersWith(mine.remote().handOver(from, own), 'away', words);
      place.deny(null);
      assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: from });
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'taken' });
    },
    fault: (make) => wrong(make, (remote) => {
      const dropped = (said) => (said?.answer === 'away' ? { answer: 'away' } : said);
      return { bring: () => dropped(remote.bring()), handOver: (from, to) => dropped(remote.handOver(from, to)) };
    }),
  },
  {
    name: 'a line that was moved back, written anew or taken away is told to each machine that saw more of it, at every look until it is there again, and a gone line is made again from what a machine has seen',
    holds(make) {
      for (const way of ['back', 'anew', 'away']) {
        const { place, mine, theirs, from: first } = meeting(make);
        const known = act(theirs, { 'board.json': '2' });
        look(mine);
        const other = made(theirs, first, { 'board.json': 'anew' }, line('writes anew'));
        const tip = { back: first, anew: other, away: null }[way];
        theirs.force(tip);
        for (const clone of [mine, theirs, mine]) assert.deepEqual(clone.remote().bring(), { answer: 'moved', tip, known }, `moved ${way}`);
        assert.equal(mine.open().read().tip, known, 'the own tip has not moved');
        assert.deepEqual(place.clone().remote().bring(), { answer: 'brought', tip }, 'a new machine has seen nothing else');
        if (tip === null) assert.deepEqual(mine.remote().handOver(null, known), { answer: 'taken' });
        else theirs.force(known);
        for (const clone of [mine, theirs]) assert.deepEqual(clone.remote().bring(), { answer: 'brought', tip: known }, 'it is there again');
      }
    },
    fault: (make) => wrong(make, (remote) => ({ bring: () => { const said = remote.bring(); return said.answer === 'moved' ? { answer: 'brought', tip: said.tip } : said; } })),
  },
  {
    name: 'nothing goes in over a line that was moved, also when the writes would only add to the older tip that is the newest there now',
    holds(make) {
      for (const way of ['back', 'anew', 'away']) {
        const { place, mine, theirs, from: first } = meeting(make);
        const known = act(theirs, { 'board.json': '2' });
        look(mine);
        const own = made(mine, known, { 'board.json': '3' }, line('writes'));
        const tip = { back: first, anew: made(theirs, first, { 'board.json': 'anew' }, line('writes anew')), away: null }[way];
        theirs.force(tip);
        assert.deepEqual(mine.remote().handOver(known, own), { answer: 'late' }, `moved ${way}`);
        assert.deepEqual(place.clone().remote().bring(), { answer: 'brought', tip }, 'nothing went in');
      }
    },
    fault: (make) => wrong(make, (remote) => ({
      handOver: (from, to) => {
        const said = remote.handOver(from, to);
        const seen = said?.answer === 'late' ? remote.bring() : null;
        return seen?.answer === 'moved' ? remote.handOver(seen.tip, to) ?? said : said;
      },
    })),
  },
  {
    name: 'a hand-over that did not reach the place is away with the reason, also when the place can be reached right after it',
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      const own = made(mine, from, { 'board.json': 'mine' }, line('writes'));
      place.unreached();
      answersWith(mine.remote().handOver(from, own), 'away');
      assert.deepEqual(theirs.remote().bring(), { answer: 'brought', tip: from }, 'nothing went in');
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'taken' });
    },
    fault: says((said) => (said?.answer === 'away' ? { ...said, answer: 'refused' } : said)),
  },
  {
    name: 'a machine whose look was killed while it remembered what it saw says so until it can remember again, and then tells a line that was moved back',
    holds(make) {
      const { mine, theirs, from } = meeting(make);
      mine.cutLook();
      const second = act(theirs, { 'board.json': '2' });
      assert.deepEqual(mine.remote().bring(), { answer: 'locked' });
      const own = made(mine, second, { 'board.json': '3' }, line('writes'));
      assert.deepEqual(mine.remote().handOver(second, own), { answer: 'unanswered' }, 'it is in, and nothing remembers it');
      assert.equal(look(theirs), own);
      mine.pass(GIVEN.old.lock + NEAR);
      assert.deepEqual(mine.remote().bring(), { answer: 'brought', tip: own });
      theirs.force(from);
      assert.deepEqual(mine.remote().bring(), { answer: 'moved', tip: from, known: own });
    },
    fault: (make) => wrong(make, (remote, clone) => ({ bring: () => { const said = remote.bring(); return said.answer === 'locked' ? { answer: 'brought', tip: clone.open().read().tip } : said; } })),
  },
  {
    name: 'a write made by hand is told with the person at every look, nothing goes in on the tip before it, and once it is taken off the line it goes on as before',
    holds(make) {
      const { place, mine, theirs, from } = meeting(make);
      const between = act(theirs, { 'board.json': '2' });
      const write = place.byHand('Zo\u00eb N.', { 'board.json': 'by hand' });
      place.byHand('Olek', { 'board.json': 'by hand too' });
      for (const clone of [mine, theirs, mine, place.clone()]) assert.deepEqual(clone.remote().bring(), { answer: 'foreign', write, by: 'Zo\u00eb N.' });
      const own = made(mine, from, { 'board.json': 'mine' }, line('writes'));
      assert.deepEqual(mine.remote().handOver(from, own), { answer: 'late' });
      theirs.force(between);
      for (const clone of [mine, theirs]) assert.deepEqual(clone.remote().bring(), { answer: 'brought', tip: between });
    },
    fault: (make) => wrong(make, (remote) => ({ bring: () => { const said = remote.bring(); return said.answer === 'foreign' ? { answer: 'brought', tip: said.write } : said; } })),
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
      answersWith(theirs.remote().bring(), 'away');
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
    // the store loses at a sweep what was brought and not moved to
    fault: (make) => (given) => {
      const place = make(given);
      const clone = () => {
        const one = place.clone();
        const lost = new Set();
        let brought = null;
        return {
          ...one,
          open() {
            const store = one.open();
            return { ...store, sweep: () => { store.sweep(); lost.add(brought); }, read: (tip) => (lost.has(tip) ? null : store.read(tip)) };
          },
          remote() {
            const remote = one.remote();
            return { ...remote, bring: () => { const said = remote.bring(); brought = said.tip; return said; } };
          },
        };
      };
      return { ...place, clone };
    },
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
contract('real', placeOnDisk({ gitStore, newRecord, gitRemote }));
