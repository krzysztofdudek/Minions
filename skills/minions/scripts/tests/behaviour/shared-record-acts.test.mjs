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
  for (const does of [{ do: 'take', no: 1 }, { do: 'file', title: 'two' }]) assert.deepEqual(mine.does('Iga', does), { hostRefused: 'every change needs a pull request', tries: 3 });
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
    if (met) assert.deepEqual(said, { hostRefused: 'not today', tries: 4 });
    else assert.deepEqual([said.words, said.unanswered.ids.length, said.tries], ['not today', 1, 4]);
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

test('shared act: a taking sent beside a waiting write, whose answer never came, stands only when its own line is at the place, also when another command of the machine has sent the waiting write between two tries', () => {
  for (const met of [false, true]) {
    const { place, mine, theirs } = shared();
    place.away(true);
    mine.does('Iga', { do: 'file', title: 'waits' });
    place.away(false);
    place.lose('before');
    mine.pausing(() => place.away(true));
    const { unanswered } = mine.does('Iga', { do: 'take', no: 1 });
    assert.equal(unanswered.ids.length, 1, 'the ids of the taking alone');
    mine.pausing(() => {});
    place.away(false);
    mine.look();
    assert.deepEqual(mine.titles(), ['1 one', '2 waits']);
    if (met) theirs.does('Olek', { do: 'take', no: 1 });
    const said = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered });
    if (met) assert.deepEqual(said, { refused: 'card 1 is held by Olek', tries: 1 });
    else assert.ok(mine.open().lines().some(({ tip, act }) => tip === said.tip && act === 'takes 1'), JSON.stringify(said));
    assert.equal(mine.card(1).by, met ? 'Olek' : 'Iga');
    same(mine, theirs);
  }
});

test('shared act: the same inside one act, when another command of the machine sends the waiting write in the pause', () => {
  for (const when of ['before', 'after']) {
    const { place, mine, theirs } = shared();
    place.away(true);
    mine.does('Iga', { do: 'file', title: 'waits' });
    place.away(false);
    place.lose(when);
    mine.pausing(() => {
      mine.pausing(() => {});
      mine.look();
      theirs.does('Olek', { do: 'file', title: 'theirs' });
    });
    const said = mine.does('Iga', { do: 'take', no: 1 });
    assert.ok(mine.open().lines().some(({ tip, act }) => tip === said.tip && act === 'takes 1'), JSON.stringify(said));
    same(mine, theirs);
    assert.equal(theirs.card(1).by, 'Iga');
    assert.deepEqual([...theirs.titles()].sort(), ['1 one', '2 waits', '3 theirs']);
  }
});

test('shared act: a waiting write that was to be put aside beside an act with a lost answer is judged again on the newest state', () => {
  const { place, mine, theirs } = shared();
  place.away(true);
  mine.does('Iga', { do: 'set', no: 1, field: 'title', was: 'one', to: 'mine' });
  place.away(false);
  theirs.does('Olek', { do: 'set', no: 1, field: 'title', was: 'one', to: 'theirs' });
  place.lose('after');
  mine.pausing(() => {
    mine.pausing(() => {});
    theirs.does('Olek', { do: 'set', no: 1, field: 'title', was: 'theirs', to: 'one' });
  });
  const said = mine.does('Iga', { do: 'take', no: 1 });
  assert.ok(said.tip);
  assert.equal(said.aside, undefined);
  assert.deepEqual(mine.aside, []);
  same(mine, theirs);
  assert.deepEqual(theirs.card(1), { no: 1, title: 'mine', by: 'Iga' });
});

test('shared act: an act that may wait, whose answer never came and which its own machine cannot write, is told as unanswered, never as refused or given up', () => {
  for (const held of [false, true]) {
    const { place, mine, theirs } = shared();
    theirs.does('Olek', { do: 'file', title: 'two' });
    place.lose('after');
    mine.pausing(() => place.away(true));
    const does = { do: 'add', no: held ? 1 : 2, list: 'tags', item: 'mine' };
    const locked = (given) => ({ ...given, store: { ...given.store, move: () => 'locked' } });
    const said = mine.does('Iga', does, {}, held ? locked : undefined);
    assert.deepEqual([Object.keys(said).sort(), said.words], [['tries', 'unanswered', 'words'], 'the place is not there'], JSON.stringify(said));
    mine.pausing(() => {});
    place.away(false);
    const later = mine.does('Iga', does, { asked: said.unanswered });
    assert.equal(later.tip, said.unanswered.to);
    same(mine, theirs);
    assert.deepEqual(theirs.card(does.no).tags, ['mine']);
  }
});

test('shared act: an act that fits what was seen at the place and not the older state here is away, not refused, when it could not be sent, and one that does not fit there is refused', () => {
  const { place, mine, theirs } = shared();
  theirs.does('Olek', { do: 'file', title: 'two' });
  theirs.does('Olek', { do: 'set', no: 1, field: 'title', was: 'one', to: 'theirs' });
  const waits = { do: 'file', title: 'waits' };
  place.unreached();
  assert.deepEqual(mine.does('Iga', { do: 'add', no: 2, list: 'tags', item: 'mine' }), { away: 'the connection broke', tries: 1 });
  const before = mine.tip();
  place.away(true);
  mine.does('Iga', waits);
  place.away(false);
  place.unreached();
  assert.deepEqual(mine.does('Iga', { do: 'set', no: 1, field: 'title', was: 'one', to: 'mine' }), { refused: 'the title of card 1 reads "theirs" now, and this act writes "mine"', tries: 1 });
  assert.notEqual(mine.tip(), before, 'only the waiting card was written here');
  assert.deepEqual(mine.titles(), ['1 one', '2 waits']);
  same(mine, theirs);
  assert.deepEqual(mine.titles(), ['1 theirs', '2 two', '3 waits']);
});

test('shared act: a taking whose answer never came is found on the own line when another look of the machine brought it, also with the place away', () => {
  const { place, mine } = shared();
  place.lose('after');
  mine.pausing(() => place.away(true));
  const { unanswered } = mine.does('Iga', { do: 'take', no: 1 });
  mine.pausing(() => {});
  place.away(false);
  mine.look();
  place.away(true);
  assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered }), { tip: unanswered.to, tries: 1 });
});

test('shared act: a connection that broke before the writes left lets an act wait, and is no refusal of the host', () => {
  const { place, mine, theirs } = shared();
  place.unreached();
  assert.deepEqual(mine.does('Iga', { do: 'file', title: 'two' }), { tip: mine.tip(), waits: 'the connection broke', tries: 1 });
  same(mine, theirs);
  assert.deepEqual(theirs.titles(), ['1 one', '2 two']);
});

test('shared act: a no of the host while the writes of another machine are going in is not believed, and the act is made again on the newest state', () => {
  const { place, mine, theirs } = shared();
  place.refuse('the branch is held');
  mine.pausing(() => {
    mine.pausing(() => {});
    place.refuse(null);
    theirs.does('Olek', { do: 'file', title: 'theirs' });
  });
  assert.equal(mine.does('Iga', { do: 'file', title: 'mine' }).tries, 2);
  assert.deepEqual(mine.titles(), ['1 one', '2 theirs', '3 mine']);
  same(mine, theirs);
});

test('shared act: after a look that was killed while it remembered what it saw, a line moved back still stops the next act and the next look, and nothing is sent', () => {
  const { place, mine, theirs } = shared();
  const first = mine.tip();
  mine.cutLook();
  const known = theirs.does('Olek', { do: 'file', title: 'two' }).tip;
  assert.equal(mine.look().tip, known);
  assert.ok(mine.waited() > GIVEN.old.lock && mine.waited() < GIVEN.old.lock + 1_000, `it waited ${mine.waited()} ms`);
  theirs.force(first);
  for (const said of [mine.does('Iga', { do: 'take', no: 1 }), mine.look()]) assert.deepEqual(said, { moved: { tip: first, known }, tries: 1 });
  assert.equal(place.clone().remote().bring().tip, first);

  const given = mine.run(null, { longest: 0 }, (hands) => ({ ...hands, remote: { ...hands.remote, bring: () => ({ answer: 'locked' }) } }));
  assert.equal(given.gaveUp, 'another command of this machine was looking there for 0 seconds, 1 times: nothing is written');
});

test('shared act: after somebody changed the line by hand an act and a look say in one sentence which write it is and whose, and write nothing, and go on once it is gone', () => {
  const { place, mine, theirs } = shared();
  const before = mine.tip();
  const write = place.byHand('Zoe', { 'board.json': '{"next":9}' });
  const words = `the write ${write} on the branch of the board was made by hand by Zoe, not by a command, so nothing goes on until it is taken off that branch; make its change with a command then`;
  for (const one of [mine, theirs]) {
    for (const said of [one.look(), one.does('Iga', { do: 'take', no: 1 }), one.does('Iga', { do: 'file', title: 'two' })]) assert.deepEqual(said, { byHand: words, tries: 1 });
    assert.equal(one.tip(), before);
  }
  theirs.force(before);
  assert.ok(mine.does('Iga', { do: 'file', title: 'two' }).tip);
  same(mine, theirs);
});

test('shared act: a line that was made again is told so also when the answer to that never came', () => {
  for (const when of ['before', 'after']) {
    const { place, mine, theirs } = shared();
    theirs.force(null);
    place.lose(when);
    const said = mine.look();
    assert.equal(said.madeAgain, true, `lost ${when} it was taken`);
    assert.equal(said.tip, mine.tip());
  }
});

test('shared act: a write with several lines counts as there only with all of them, and an act that loses its ids or has none is an error of its command', () => {
  const { place, mine, theirs } = shared();
  const two = (ids) => ({ once: false, decide: () => ({ changes: new Map([['board.json', '{"next":5}']]), lines: ids.map((id) => ({ id, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act: 'writes', words: null })) }) });
  assert.throws(() => mine.run(two([])), /keeps the ids of its lines: it had none became none/);
  place.away(true);
  mine.run(two(['a', 'b']));
  place.away(false);
  theirs.run(two(['b']));
  assert.throws(() => mine.run(null, {}, (given) => ({ ...given, redo: () => two(['a']).decide })), /keeps the ids of its lines: a, b became a/);
  mine.run(null, {}, (given) => ({ ...given, redo: (lines) => two(lines.map(({ id }) => id)).decide }));
  assert.deepEqual(mine.open().lines().slice(1).map(({ id }) => id), ['b', 'a', 'b']);
});

test('shared act: a taking found at the place is named by the write that brought it there, also when it is asked for by an earlier try', () => {
  const { place, mine, theirs, unanswered } = askedFor();
  theirs.does('Olek', { do: 'file', title: 'theirs' });
  place.lose('after');
  mine.pausing(() => place.away(true));
  const later = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered }).unanswered;
  mine.pausing(() => {});
  place.away(false);
  assert.notEqual(later.to, unanswered.to);
  assert.deepEqual(mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered }), { tip: later.to, tries: 1 });
});

test('shared act: a no of the host counts anew each time another machine wrote there', () => {
  const { place, mine, theirs } = shared();
  let others = 0;
  place.refuse('the branch is held');
  mine.pausing(() => {
    place.refuse(null);
    if (others === 3) return;
    others += 1;
    theirs.does('Olek', { do: 'file', title: `theirs ${others}` });
    place.refuse('the branch is held');
  });
  assert.equal(mine.does('Iga', { do: 'file', title: 'mine' }).tries, 5);
  same(mine, theirs);
  assert.equal(mine.titles().at(-1), '5 mine');
});

test('shared act: a taking whose answer never came stays open when somebody changed the line by hand since', () => {
  const { place, mine, unanswered } = askedFor();
  place.byHand('Zoe', { 'board.json': '{"next":9}' });
  const said = mine.does('Iga', { do: 'take', no: 1 }, { asked: unanswered });
  assert.match(said.byHand, /made by hand by Zoe/);
  assert.deepEqual(said.unanswered, unanswered);
});

// numbers that look random and are the same in each run
function numbers(seed) {
  let at = seed;
  return (below) => {
    at = (Math.imul(at, 1103515245) + 12345) >>> 0;
    return Math.floor((at / 2 ** 32) * below);
  };
}

test('shared act: in three thousand acts of two machines, with lost answers, a place that goes away and other commands in the pauses, no answer says what the line there does not', () => {
  const seen = {};
  for (let seed = 1; seed <= 100; seed++) {
    const pick = numbers(seed);
    const place = memoryPlace(GIVEN);
    const machines = ['Iga', 'Olek'].map((person) => Object.assign(machine(place), { person, asked: [] }));
    const witness = machine(place);
    for (let no = 1; no <= 8; no++) machines[0].does('Iga', { do: 'file', title: `card ${no}` });
    const there = () => { const { tip } = witness.remote().bring(); witness.open().move(witness.tip(), tip); return witness.open().lines(); };
    let acts = 0;
    let deep = 0;
    const waiting = [];
    function trouble(one) {
      if (pick(3) === 0) place.lose(['before', 'after'][pick(2)]);
      if (pick(8) === 0) place.unreached();
      one.pausing(() => {
        if (deep > 0) return;
        deep += 1;
        if (pick(3) === 0) one.look();
        if (pick(3) === 0) step(machines[pick(2)]);
        if (pick(6) === 0) place.away(true);
        deep -= 1;
      });
    }
    function step(one) {
      const [does, asked] = one.asked.length > 0 && pick(2) === 0 ? one.asked.shift() : [[
        { do: 'take', no: 1 + pick(8), n: ++acts }, { do: 'file', title: `act ${++acts}` }, { do: 'add', no: 1 + pick(8), list: 'tags', item: ++acts },
      ][pick(3)], null];
      const id = `${one.person}-${JSON.stringify(does)}`;
      trouble(one);
      const said = one.does(one.person, does, { asked });
      place.lose(null);
      place.unreached(false);
      place.away(false);
      const lines = there().filter((line) => line.id === id);
      const kind = ['unanswered', 'waits', 'tip', 'refused', 'away', 'gaveUp', 'hostRefused'].find((name) => said[name] !== undefined);
      seen[kind] = (seen[kind] ?? 0) + 1;
      const told = `seed ${seed}, ${id}: ${JSON.stringify(said)}`;
      if (kind === 'tip') assert.deepEqual(lines.map(({ tip }) => tip), [said.tip], told);
      else if (kind === 'unanswered') one.asked.push([does, said.unanswered]);
      else if (kind === 'waits') waiting.push(id);
      else assert.deepEqual(lines, [], told);
    }
    for (let i = 0; i < 30; i++) step(machines[pick(2)]);
    for (const one of machines) {
      one.pausing(() => {});
      for (const [does, asked] of one.asked) assert.ok(one.does(one.person, does, { asked }).unanswered === undefined);
      one.look();
    }
    same(...machines, witness);
    const ids = witness.open().lines().map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length, `seed ${seed}: an act is there twice`);
    for (const id of waiting) assert.ok(ids.includes(id), `seed ${seed}: ${id} was to be sent later`);
    for (const one of machines) assert.deepEqual(one.aside, []);
  }
  for (const kind of ['unanswered', 'waits', 'tip', 'refused', 'away']) assert.ok(seen[kind] >= 20, JSON.stringify(seen));
});

const ENDS = { do: 'end', no: 1, words: 'done' };
const ended = ['Iga ends 1', 'Iga finishes the act before: ends 1'];

test('shared act: an act of two writes reaches another machine whole, and after a lost push or a lost answer it is named by its second write and stands once', () => {
  for (const when of [null, 'before', 'after']) {
    const { place, mine, theirs } = shared();
    if (when) place.lose(when);
    const said = mine.does('Iga', ENDS);
    assert.equal(said.tip, mine.tip(), `${when}`);
    theirs.look();
    assert.equal(theirs.card(1), null);
    assert.deepEqual(theirs.acts().slice(1), ended);
    same(mine, theirs);
  }
});

test('shared act: an act of two writes that waited is sent with both, done again with both on what others wrote meanwhile, or put aside with both left out', () => {
  for (const others of [null, { do: 'file', title: 'theirs' }, ENDS]) {
    const { place, mine, theirs } = shared();
    place.away(true);
    assert.ok(mine.does('Iga', ENDS).waits);
    assert.equal(mine.card(1), null);
    place.away(false);
    if (others) theirs.does('Olek', others);
    mine.look();
    same(mine, theirs);
    assert.equal(mine.card(1), null);
    assert.deepEqual(mine.aside.map(({ lines }) => lines.map(({ act }) => act)), others === ENDS ? [['ends 1']] : []);
    assert.equal(mine.acts().filter((one) => one.startsWith('Iga')).length, others === ENDS ? 1 : 3, mine.acts().join());
  }
});
