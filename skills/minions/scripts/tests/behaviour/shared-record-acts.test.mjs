import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedAct } from '../../lib/record/use-cases/shared-act.mjs';
import { memoryPlace } from '../sim/record/remote.mjs';
import { cardFile, deedOf, redo } from '../Record acts.mjs';

const GIVEN = { old: { lock: 10_000, write: 600_000 }, limit: 30_000 };

// one machine: its clock moves when an act pauses, and aside holds what was put aside
function machine(place) {
  const clone = place.clone();
  const aside = [];
  let ms = 0;
  let onPause = () => {};
  const hands = () => ({
    store: clone.open(), remote: clone.remote(), redo, putAside: (write) => aside.push(write), now: () => ms, chance: () => 1,
    pause(more) {
      ms += more;
      clone.pass(more);
      onPause(ms);
    },
  });
  const run = (deed, more, wrap = (given) => given) => sharedAct(wrap(hands()), deed, more);
  return {
    ...clone,
    aside,
    run,
    does: (person, does, more, wrap) => run(deedOf(does, person), more, wrap),
    look: () => run(null),
    waited: () => ms,
    pausing(call) {
      onPause = call;
    },
    card: (no) => JSON.parse(clone.open().read().files.get(cardFile(no)) ?? 'null'),
    titles: () => [...clone.open().read().files].filter(([file]) => file.startsWith('cards/')).map(([, text]) => JSON.parse(text)).map(({ no, title }) => `${no} ${title}`),
    acts: () => clone.open().lines().map(({ person, act }) => `${person} ${act}`),
    tip: () => clone.open().read().tip,
  };
}

// a shared board with one card on it, which both machines have seen
function shared() {
  const place = memoryPlace(GIVEN);
  const [mine, theirs] = [machine(place), machine(place)];
  assert.equal(mine.does('Iga', { do: 'file', title: 'one' }).tries, 1);
  theirs.look();
  return { place, mine, theirs };
}

const same = (...machines) => {
  const [first, ...rest] = machines.map((one) => { one.look(); return one.open().read(); });
  for (const one of rest) assert.deepEqual(one, first);
};

test('shared act: an act stands at the place and on its own machine when it answers, and on another after a look there', () => {
  const { mine, theirs } = shared();
  const { tip, tries } = mine.does('Iga', { do: 'file', title: 'two' });
  assert.equal(tries, 1);
  assert.equal(mine.tip(), tip);
  assert.deepEqual(theirs.titles(), ['1 one']);
  assert.deepEqual(theirs.look(), { tip, tries: 1 });
  assert.deepEqual(theirs.titles(), ['1 one', '2 two']);
});

test('shared act: the first look of a board that was kept on one machine puts all of it at the place, write by write, and a new machine takes it in', () => {
  const place = memoryPlace(GIVEN);
  const mine = machine(place);
  place.away(true);
  for (const title of ['one', 'two']) mine.does('Iga', { do: 'file', title });
  place.away(false);
  const tip = mine.tip();
  assert.deepEqual(mine.look(), { tip, tries: 1 });
  const theirs = machine(place);
  assert.deepEqual(theirs.look(), { tip, tries: 1 });
  assert.deepEqual(theirs.acts(), ['Iga files 1', 'Iga files 2']);
});

test('shared act: when another machine is first the act is made again on the newest state, with the next number', () => {
  const { place, mine, theirs } = shared();
  place.first(() => theirs.does('Olek', { do: 'file', title: 'theirs' }));
  assert.equal(mine.does('Iga', { do: 'file', title: 'mine' }).tries, 2);
  assert.deepEqual(mine.titles(), ['1 one', '2 theirs', '3 mine']);
  same(mine, theirs);
});

test('shared act: of two machines that take one card at the same moment one holds it, and the other is refused with who holds it and leaves nothing behind', () => {
  const { place, mine, theirs } = shared();
  place.first(() => theirs.does('Olek', { do: 'take', no: 1 }));
  assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }), { refused: 'card 1 is held by Olek', tries: 2 });
  assert.equal(mine.card(1).by, 'Olek');
  assert.deepEqual(mine.acts(), ['Iga files 1', 'Olek takes 1']);
  same(mine, theirs);
});

test('shared act: without the network an act that must happen once is refused with the reason and writes nothing, and any other waits on its machine', () => {
  const { place, mine } = shared();
  place.away(true);
  const before = mine.tip();
  assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }), { away: 'the place is not there', tries: 1 });
  assert.equal(mine.tip(), before);
  const waits = mine.does('Iga', { do: 'file', title: 'two' });
  assert.deepEqual(waits, { tip: mine.tip(), waits: 'the place is not there', tries: 1 });
  assert.deepEqual(mine.titles(), ['1 one', '2 two']);
  assert.deepEqual(mine.look(), { away: 'the place is not there', tries: 1 });
});

test('shared act: what waited is sent by the next act that reaches the place, done again on the newest state when others wrote meanwhile, each once and in its order', () => {
  for (const others of [false, true]) {
    const { place, mine, theirs } = shared();
    place.away(true);
    mine.does('Iga', { do: 'file', title: 'two' });
    mine.does('Iga', { do: 'add', no: 1, list: 'tags', item: 'mine' });
    place.away(false);
    if (others) {
      theirs.does('Olek', { do: 'file', title: 'theirs' });
      theirs.does('Olek', { do: 'add', no: 1, list: 'tags', item: 'theirs' });
    }
    assert.equal(mine.does('Iga', { do: 'take', no: 1 }).tries, 1);
    assert.deepEqual(mine.titles(), others ? ['1 one', '2 theirs', '3 two'] : ['1 one', '2 two']);
    assert.deepEqual(mine.card(1), { no: 1, title: 'one', tags: others ? ['theirs', 'mine'] : ['mine'], by: 'Iga' });
    assert.deepEqual(mine.acts().slice(others ? 3 : 1), [`Iga files ${others ? 3 : 2}`, 'Iga adds to the tags of 1', 'Iga takes 1']);
    same(mine, theirs);
    assert.deepEqual(mine.aside, []);
  }
});

test('shared act: a write that waited and no longer fits is put aside with both texts before it leaves the board, and the others go in', () => {
  const { place, mine, theirs } = shared();
  place.away(true);
  mine.does('Iga', { do: 'set', no: 1, field: 'title', was: 'one', to: 'my title' });
  mine.does('Iga', { do: 'file', title: 'two' });
  place.away(false);
  theirs.does('Olek', { do: 'set', no: 1, field: 'title', was: 'one', to: 'their title' });
  const waiting = mine.tip();
  const kept = [];
  const said = mine.run(null, {}, (given) => ({ ...given, putAside: (write) => kept.push({ ...write, own: mine.tip() }) }));
  assert.equal(kept.length, 1);
  const [{ lines, why, own }] = kept;
  assert.equal(why, 'the title of card 1 reads "their title" now, and this act writes "my title"');
  assert.equal(own, waiting, 'the board still held it');
  assert.deepEqual(said.aside, [{ lines, why }]);
  assert.deepEqual(mine.titles(), ['1 their title', '2 two']);
  same(mine, theirs);
});

test('shared act: when the answer never comes the next look tells by the id whether the act went in, and it is in the record once', () => {
  for (const when of ['before', 'after']) {
    for (const met of [false, true]) {
      const { place, mine, theirs } = shared();
      mine.pausing(() => {
        mine.pausing(() => {});
        if (met) theirs.does('Olek', { do: 'file', title: 'theirs' });
      });
      place.lose(when);
      const said = mine.does('Iga', { do: 'file', title: 'mine' });
      assert.ok(said.tip, JSON.stringify(said));
      assert.equal(said.waits, undefined);
      assert.equal(mine.titles().filter((one) => one.endsWith(' mine')).length, 1, `lost ${when} it was taken`);
      assert.equal(mine.titles().length, met ? 3 : 2);
      same(mine, theirs);
    }
  }
});

test('shared act: a taking whose answer never came, with the place away since, is neither made nor refused, and the same taking later finds out or makes it', () => {
  for (const when of ['before', 'after']) {
    for (const met of [false, true]) {
      const { place, mine, theirs } = shared();
      const before = mine.tip();
      place.lose(when);
      mine.pausing(() => place.away(true));
      const { unanswered, words, tries } = mine.does('Iga', { do: 'take', no: 1 });
      assert.deepEqual([words, tries], ['the place is not there', 2]);
      assert.equal(mine.tip(), before, 'the board does not say that the card is held');
      assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered }), { unanswered, words, tries: 1 }, 'asked once more, nothing is known yet');
      mine.pausing(() => {});
      place.away(false);
      const other = met ? theirs.does('Olek', { do: 'take', no: 1 }) : null;
      const said = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered });
      if (when === 'before' && met) {
        assert.ok(other.tip);
        assert.deepEqual(said, { refused: 'card 1 is held by Olek', tries: 1 });
      } else {
        assert.deepEqual(said, { tip: unanswered.to, tries: 1 });
        if (met) assert.equal(other.refused, 'card 1 is held by Iga');
      }
      assert.equal(mine.acts().filter((one) => one.endsWith('takes 1')).length, 1);
      same(mine, theirs);
    }
  }
});

test('shared act: an act that may wait, whose answer never came before the place went away, waits on its machine and is never at the place twice', () => {
  for (const when of ['before', 'after']) {
    const { place, mine, theirs } = shared();
    place.lose(when);
    mine.pausing(() => place.away(true));
    assert.equal(mine.does('Iga', { do: 'file', title: 'mine' }).waits, 'the place is not there');
    assert.deepEqual(mine.titles(), ['1 one', '2 mine']);
    mine.pausing(() => {});
    place.away(false);
    theirs.does('Olek', { do: 'file', title: 'theirs' });
    mine.look();
    assert.deepEqual(mine.titles(), when === 'before' ? ['1 one', '2 theirs', '3 mine'] : ['1 one', '2 mine', '3 theirs']);
    same(mine, theirs);
  }
});

test('shared act: after the line of the board was moved back or written anew at the place, every act and every look stops with what it saw there, and sends and writes nothing', () => {
  for (const anew of [false, true]) {
    const { place, mine, theirs } = shared();
    const first = mine.tip();
    const known = theirs.does('Olek', { do: 'file', title: 'two' }).tip;
    mine.look();
    const elsewhere = machine(place);
    elsewhere.look();
    const { changes, lines } = deedOf({ do: 'file', title: 'anew' }, 'Zoe').decide(elsewhere.open().read(first).files);
    const tip = anew ? elsewhere.open().make({ from: first, changes, lines }) : first;
    elsewhere.force(tip);
    for (const one of [mine, theirs]) {
      for (const does of [null, { do: 'file', title: 'three' }, { do: 'take', no: 1 }]) {
        assert.deepEqual(does ? one.does('Iga', does) : one.look(), { moved: { tip, known }, tries: 1 });
      }
      assert.equal(one.tip(), known);
    }
    assert.equal(place.clone().remote().bring().tip, tip, 'nothing was sent');
    elsewhere.force(known);
    assert.ok(mine.does('Iga', { do: 'take', no: 1 }).tip, 'it goes on once the line is there again');
  }
});

test('shared act: a line that was taken away at the place is made again from what this machine has seen there, and the answer says so', () => {
  for (const does of [null, { do: 'take', no: 1 }]) {
    const { place, mine, theirs } = shared();
    place.away(true);
    mine.does('Iga', { do: 'file', title: 'waits' });
    place.away(false);
    theirs.force(null);
    const said = does ? mine.does('Iga', does) : mine.look();
    assert.deepEqual(said, { tip: mine.tip(), tries: 2, madeAgain: true });
    assert.deepEqual(mine.titles(), ['1 one', '2 waits']);
    same(mine, theirs);
    assert.equal(theirs.card(1).by, does ? 'Iga' : undefined);
  }
});

test('shared act: a host that takes no write for a reason of its own stops the act with its words, and nothing of it is written', () => {
  const { place, mine, theirs } = shared();
  const before = mine.tip();
  place.refuse('every change needs a pull request');
  for (const does of [{ do: 'take', no: 1 }, { do: 'file', title: 'two' }]) assert.deepEqual(mine.does('Iga', does), { hostRefused: 'every change needs a pull request', tries: 1 });
  assert.equal(mine.tip(), before);
  place.refuse(null);
  assert.deepEqual(theirs.look(), { tip: before, tries: 1 });
});

test('shared act: when other machines always come first the act gives up after two minutes, says so and has written nothing', () => {
  const { mine, theirs } = shared();
  let others = 0;
  const always = (given) => ({ ...given, remote: { ...given.remote, handOver: (from, to) => { theirs.does('Olek', { do: 'file', title: `theirs ${++others}` }); return given.remote.handOver(from, to); } } });
  const said = mine.does('Iga', { do: 'file', title: 'mine' }, {}, always);
  assert.deepEqual(said, { gaveUp: `other machines came first for 120 seconds, ${others} times: nothing is written`, tries: others });
  assert.ok(mine.waited() >= 120_000 && mine.waited() <= 120_500, `it waited ${mine.waited()} ms`);
  same(mine, theirs);
  assert.ok(mine.titles().every((one) => !one.endsWith(' mine')));
});

test('shared act: a write that another command of the machine leaves waiting while an act is on its way is neither lost nor taken off the board, and is sent too', () => {
  const { place, mine, theirs } = shared();
  place.first(() => {
    place.away(true);
    assert.ok(mine.does('Iga', { do: 'file', title: 'waits' }).waits);
    place.away(false);
  });
  const said = mine.does('Iga', { do: 'take', no: 1 });
  assert.equal(said.tries, 2);
  assert.ok(said.tip, JSON.stringify(said));
  assert.deepEqual(mine.titles(), ['1 one', '2 waits']);
  assert.equal(mine.card(1).by, 'Iga');
  assert.deepEqual(theirs.look(), { tip: mine.tip(), tries: 1 });
  assert.deepEqual(theirs.acts(), ['Iga files 1', 'Iga takes 1', 'Iga files 2']);
});

test('shared act: an act that is at the place says so also when the place goes away before what another command left waiting is sent', () => {
  const { place, mine } = shared();
  place.first(() => {
    place.away(true);
    assert.ok(mine.does('Iga', { do: 'file', title: 'waits' }).waits);
    place.away(false);
    mine.pausing(() => place.away(true));
  });
  const said = mine.does('Iga', { do: 'take', no: 1 });
  assert.ok(said.tip, JSON.stringify(said));
  mine.pausing(() => {});
  place.away(false);
  mine.look();
  assert.deepEqual(mine.acts(), ['Iga files 1', 'Iga takes 1', 'Iga files 2']);
});

test('shared act: a no of the host says nothing of an earlier try whose answer never came, and is told as it is once somebody else was first', () => {
  for (const met of [false, true]) {
    const { place, mine, theirs } = shared();
    place.lose('before');
    mine.pausing(() => {
      if (met) theirs.does('Olek', { do: 'file', title: 'theirs' });
      place.refuse('not today');
    });
    const said = mine.does('Iga', { do: 'take', no: 1 });
    if (met) assert.deepEqual(said, { hostRefused: 'not today', tries: 2 });
    else assert.deepEqual([said.words, said.unanswered.ids.length, said.tries], ['not today', 1, 2]);
  }
});

test('shared act: an act that does not fit is refused also when the answer to the waiting writes sent beside it never came', () => {
  const { place, mine, theirs } = shared();
  place.away(true);
  mine.does('Iga', { do: 'file', title: 'waits' });
  place.away(false);
  theirs.does('Olek', { do: 'take', no: 1 });
  place.lose('after');
  mine.pausing(() => place.away(true));
  assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }), { refused: 'card 1 is held by Olek', tries: 2 });
});

// a taking of card 1 whose answer never came, and that is on no line
function askedFor() {
  const { place, mine, theirs } = shared();
  place.lose('before');
  mine.pausing(() => place.away(true));
  const { unanswered } = mine.does('Iga', { do: 'take', no: 1 });
  mine.pausing(() => {});
  place.away(false);
  return { place, mine, theirs, unanswered };
}

test('shared act: a taking whose answer never came stays open when the line was moved since, and when the time for another try is over', () => {
  const back = askedFor();
  const known = back.mine.tip();
  back.theirs.force(null);
  const elsewhere = machine(back.place);
  const tip = elsewhere.does('Zoe', { do: 'file', title: 'anew' }).tip;
  assert.deepEqual(back.mine.does('Iga', { do: 'take', no: 1 }, { asked: back.unanswered }), { moved: { tip, known }, unanswered: back.unanswered, tries: 1 });

  const { place, mine, theirs, unanswered } = askedFor();
  place.first(() => theirs.does('Olek', { do: 'file', title: 'theirs' }));
  const said = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered, longest: 0 });
  assert.deepEqual(said, { unanswered, words: 'the writes were sent and no answer came', tries: 1 });
});

test('shared act: a taking whose answer never came is made anew when a sweep took what was sent', () => {
  const { mine, theirs, unanswered } = askedFor();
  mine.pass(2 * GIVEN.old.write);
  mine.open().sweep();
  assert.equal(mine.open().read(unanswered.to), null);
  const said = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered });
  assert.equal(said.tries, 2);
  assert.notEqual(said.tip, unanswered.to);
  assert.equal(mine.card(1).by, 'Iga');
  same(mine, theirs);
});

test('shared act: the time an act may take is one, at the place and on its own machine together', () => {
  const { place, mine, theirs } = shared();
  let others = 0;
  const late = ({ remote, store, ...given }) => ({
    ...given,
    store: { ...store, move: (from, to) => (others ? 'locked' : store.move(from, to)) },
    remote: {
      ...remote,
      handOver(from, to) {
        theirs.does('Olek', { do: 'file', title: `theirs ${++others}` });
        if (mine.waited() >= 60_000) place.away(true);
        return remote.handOver(from, to);
      },
    },
  });
  const said = mine.does('Iga', { do: 'file', title: 'mine' }, {}, late);
  assert.match(said.gaveUp, /^another write held the record for \d+ seconds: nothing is written$/);
  assert.ok(mine.waited() >= 119_000 && mine.waited() <= 121_500, `it waited ${mine.waited()} ms`);
});
