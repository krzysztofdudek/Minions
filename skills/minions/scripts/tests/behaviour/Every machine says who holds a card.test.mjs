import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { checkoutOf, heldNow, shopsWithCard } from '../Two shops kit.mjs';

const CARRIED = ['--carrier', 'the thread of one', '--progress', 'progress.md'];

test('a card that a machine carries with no batch is refused on another machine to a batch, to a second carrier and to whoever takes it from there without the words of a person, each told who holds it, and with the words it is free on both', withEnv(ON_TRIAL, (e) => {
  const { one, two, there, card } = shopsWithCard(e);
  one.ok('carry', String(card), ...CARRIED);
  two.ok('sync');
  const was = there();
  const held = `card ${card} is ${heldNow(one, card)}, carried outside a batch by the thread of one`;
  assert.ok(two.refused('dispatch', String(card)).includes(`${held}: no batch here takes it`));
  assert.ok(two.refused('carry', String(card), '--carrier', 'the thread of two', '--progress', 'mine.md').includes(`${held}: nobody here carries it; nothing is recorded`));
  assert.ok(two.refused('carry', String(card), '--off', '--why', 'it stands').includes(`${held}: the work there will not be used`));
  assert.ok(two.refused('cancel', String(card), '--why', 'it stands').includes(held));
  assert.equal(there(), was);
  one.ok('carry', String(card), '--carrier', 'another thread of one', '--progress', 'progress.md');

  two.ok('sync');
  two.ok('carry', String(card), '--off', '--why', 'it stands', '--words', 'take it over');
  two.ok('carry', String(card), '--carrier', 'the thread of two', '--progress', 'mine.md');
  one.ok('sync');
  for (const m of [one, two]) assert.match(m.ok('show', String(card)), /^freed by two on \S+ at \S+, in the words "take it over"$/m);
  assert.match(one.refused('carry', String(card), ...CARRIED), /is held by two on \S+ since \S+, carried outside a batch by the thread of two: nobody here carries it/);
  two.ok('carry', String(card), '--off', '--why', 'not today');
  one.ok('sync');
  one.ok('dispatch', String(card));
}));

test('show, the list of cards and next name for every card in work the person, the machine and since when on every machine, and its pull request once it has one', withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = shopsWithCard(e);
  const [locks, rings] = ['The door locks', 'The door rings'].map((title) => e.card(title, '[see] it does', [], { cwd: one.dir }));
  one.ok('set', 'deliver.shop', 'pr', ...WORDS);
  one.ok('dispatch', String(card));
  one.ok('carry', String(locks), ...CARRIED);
  two.ok('sync');
  two.ok('dispatch', String(rings), '--force');
  one.ok('sync');

  const everywhere = (no, person, pr = null) => {
    for (const m of [one, two]) {
      const { held, title } = m.card(no);
      const mine = m.name === person;
      assert.match(held.since, /^\d{4}-\d\d-\d\dT\d\d:\d\d/);
      assert.deepEqual([held.person, held.here, held.pr], [person, mine, pr], m.name);
      assert.ok(held.machine);
      const who = `held by ${person} on ${held.machine} since ${held.since}`;
      const lineOf = (said, starts) => said.split('\n').filter((line) => line.startsWith(starts) && line.includes(title));
      const show = m.ok('show', String(no)).split('\n').filter((line) => line.startsWith('in work: '));
      for (const [where, lines] of [['show', show], ['list', lineOf(m.ok('list', 'cards'), `${no} · `)], ['next', lineOf(m.ok('next'), 'in work')]]) {
        assert.equal(lines.length, 1, `${m.name} ${where}`);
        assert.ok(lines[0].includes(who), `${m.name} ${where}: ${lines[0]}`);
        assert.equal(lines[0].includes('https://'), !!pr, lines[0]);
        if (pr) assert.ok(lines[0].includes(pr), lines[0]);
      }
      assert.deepEqual(m.json('list', 'cards').cards.find((c) => c.no === no).held, held);
      assert.deepEqual(m.json('next').held.find((c) => c.no === no), { no, title, ...held });
    }
  };
  everywhere(card, 'one');
  everywhere(locks, 'one');
  everywhere(rings, 'two');

  const wt = checkoutOf(one, 1);
  commitFile(wt, 'opens.txt', 'it does\n', 'the door shuts');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const url = 'https://example.com/shop/pull/7';
  one.ok('pr', 'B1', url);
  two.ok('sync');
  everywhere(card, 'one', url);
}));

test('a card carried on a board before it was shared is held by the machine that carried it, and another machine frees it only with the words of a person', withEnv(ON_TRIAL, (e) => {
  let card;
  const { machines: [one, two] } = sharedBoard(e, undefined, (m) => {
    card = m.files('sweep the floor');
    m.ok('carry', String(card), '--carrier', 'x', '--progress', 'progress.md');
  });
  assert.deepEqual([one, two].map((m) => m.card(card).held.here), [true, false]);
  assert.match(two.refused('carry', String(card), '--off', '--why', 'it stands'), /only the words of a person free it; nothing is recorded/);
  two.ok('cancel', String(card), '--why', 'it stands', ...WORDS);
  one.ok('sync');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['ready', 'ready']);
}));
