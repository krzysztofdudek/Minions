import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play, doubled } from '../Random orders of the board kit.mjs';
import { memoryRecord } from '../sim/record/store.mjs';
import { speller } from '../../lib/record/domain/spelling.mjs';
import { begunAgain, board as shop, mend, opened, sentBack, verdict, finding } from '../Mended findings kit.mjs';
import { actsIn, afterEach, amongOtherClones, boardOf, differences, goneOnFrom, longer, metAnotherClone, readFiles, throughStore, writeBoard, writtenAndRead } from '../Board on files kit.mjs';

// orders in which a landing, a return, a revert, a change and a version follow one another
const SEEDS = [3, 139, 365];
const MOVES = 30;
// an order that fills every part that only other clones, items that go out and his words over a release leave on a board
const SIDE_SEED = 18;
const SIDE_PARTS = ['machinesOf', 'endedRuns', 'dutyAt', 'letOut', 'commitsLetOut'];
const hands = (record) => ({ store: record.open(), now: () => 0, pause: () => {}, chance: () => 1 });

const small = (fn) => withEnv({}, (e) => {
  e.board();
  e.matter('sweep the yard', ['--tag', 'spring']);
  e.matter('paint the fence');
  fn(e);
});

for (const seed of SEEDS) {
  test(`a board written down and read back after any act of a random order, and gone on from, is in every part the board that went on without it (seed ${seed})`, withEnv({}, (e) => {
    const roll = dice(seed);
    const { order, events } = play(e, roll, MOVES);
    assert.deepEqual(goneOnFrom(events, afterEach(events)), [], order.join(', '));
    const twice = doubled(events, roll);
    assert.deepEqual(goneOnFrom(twice, afterEach(twice)), [], `an entry written twice, ${order.join(', ')}`);
  }));
}

test(`what other clones wrote, what goes out from a matter and his words over what holds a release are read back as they were after any act of a random order (seed ${SIDE_SEED})`, withEnv({}, (e) => {
  const roll = dice(SIDE_SEED);
  const { order, events } = play(e, roll, MOVES, { side: true });
  const among = amongOtherClones(events, roll);
  const filled = new Set(among.flatMap((_, i) => {
    const board = boardOf(among.slice(0, i + 1));
    return SIDE_PARTS.filter((part) => board[part].size > 0);
  }));
  assert.deepEqual(SIDE_PARTS.filter((part) => !filled.has(part)), [], `no act of the order fills these: ${order.join(', ')}`);
  assert.deepEqual(goneOnFrom(among, afterEach(among)), [], order.join(', '));
  const twice = doubled(among, roll);
  assert.deepEqual(goneOnFrom(twice, afterEach(twice)), [], `an entry written twice, ${order.join(', ')}`);
}));

for (const by of ['result', 'command', 'text']) {
  test(`a batch that a review sent back, that began again and that was mended and landed can be gone on from after any of its acts (a finding shown by a ${by})`, withEnv({}, (e) => {
    shop(e, { auto: true });
    const x = sentBack(e, by);
    // the batch of a finding that is only described ends as the review left it, so that two batches stand sent back at one time
    if (by !== 'text') mend(x, 'open', 'still open\n');
    begunAgain(x);
    const out = e.ok(['dispatch', String(x.card)]);
    Object.assign(x, { label: 'B2', wt: wtOf(out) });
    // what shows a finding by itself keeps the work out until it passes; one only described needs the review to give it again
    if (by === 'text') {
      mend(x, 'open');
      verdict(x, [finding(x, by)]);
    }
    mend(x, 'closed');
    if (e.thing('B2').state === 'reported') opened(x)([]);
    if (e.thing('B2').state === 'reported') e.ok(['land', 'B2', '--words', 'yes']);
    assert.equal(e.thing('B2').state, 'landed');
    const acts = actsIn(e);
    assert.deepEqual(goneOnFrom(acts, afterEach(acts)), []);
    // what a review leaves on every batch it sends back is no part that two batches share
    const probed = acts.flatMap((_, i) => [...writeBoard(boardOf(acts.slice(0, i + 1))).own].filter(([name]) => name.startsWith('work/batches/')).map(([, text]) => JSON.parse(text).tally.probed));
    assert.deepEqual(probed.filter((one) => one?.['~']), []);
  }));
}

test('a long record cut anywhere, written down and gone on from gives the board that was never written down', withEnv({}, (e) => {
  e.board();
  longer(e, 9000);
  const acts = actsIn(e);
  const roll = dice(11);
  const cuts = Array.from({ length: 12 }, () => 1 + roll(acts.length - 1)).sort((a, b) => a - b);
  assert.deepEqual(goneOnFrom(acts, cuts), [], `cut at ${cuts.join(', ')}`);
}));

test('two cards with one number, one that waits for its number and what the decision model read come back as they were, before and after the numbers are put right', small((e) => {
  const acts = metAnotherClone(actsIn(e));
  assert.deepEqual(goneOnFrom(acts, afterEach(acts)), []);
  const files = [...writeBoard(boardOf(acts.slice(0, -3))).shared.keys()].filter((name) => name.startsWith('cards/'));
  assert.deepEqual(files, ['cards/0/1.json', 'cards/0/2.json', 'cards/unnumbered/attic.1.json', 'cards/unnumbered/garret.1.json']);
}));

test('a defect with words of its own that is given the criterion it breaks later holds that criterion from the same act on, written down or not', withEnv({}, (e) => {
  e.board();
  e.leaf('the yard is swept', '[see] it is clean');
  const acts = actsIn(e);
  const { n, at } = acts.at(-1);
  const { id: leaf, criteria } = acts.findLast((x) => x.do === 'card.add' && x.kind === 'requirement');
  const more = [
    { do: 'card.add', no: 90, kind: 'defect', title: 'the yard is dirty', criteria: [{ by: 'see', text: 'it is swept' }], from: null },
    { do: 'card.accept', cards: ['old.1'], by: 'owner', words: 'yes' },
    { do: 'card.under', card: 'old.1', on: leaf, criterion: 1, quote: criteria[0].text },
    { do: 'card.edit', card: 'old.1', set: { brings: [{ ref: leaf, criteria: [1] }], from_cards: [leaf] } },
  ];
  const all = [...acts, ...more.map((x, i) => ({ id: `old.${i + 1}`, n: n + 1 + i, at, by: 'lead', ...x }))];
  assert.deepEqual([...boardOf(all).proofs.defects], [['old.1', [leaf]]]);
  assert.deepEqual(goneOnFrom(all, afterEach(all)), []);
}));

for (const [how, names] of [['quotes', (ref, text) => ({ breaks: { ref, quote: text } })], ['is given', (ref) => ({ brings: [{ ref, criteria: [1] }] })]]) {
  test(`a criterion taken out of its requirement is let go by the open defect that ${how} it and held by it again once it is back, on a board that went on and on one read back in between`, withEnv({}, (e) => {
    e.board();
    e.leaf('the yard is swept', ['[see] it is clean', '[see] it is dry']);
    const acts = actsIn(e);
    const { n, at } = acts.at(-1);
    const { id: leaf, criteria } = acts.findLast((x) => x.do === 'card.add' && x.kind === 'requirement');
    const texts = (list) => ({ do: 'card.edit', card: leaf, by: 'owner', words: 'yes', tests: 'own', set: { criteria: list } });
    const more = [
      { do: 'card.add', no: 90, kind: 'defect', title: 'the yard is dirty', criteria: [], from: null, from_cards: [leaf], ...names(leaf, criteria[0].text) },
      { do: 'card.accept', cards: ['old.1'], by: 'owner', words: 'yes' },
      texts([criteria[1]]),
      texts(criteria),
      { do: 'card.see', cards: [leaf], by: 'r9', note: 'both are so' },
      { do: 'card.mark', cards: ['old.1'], state: 'dropped', why: 'told twice', by: 'owner', words: 'yes' },
    ].map((x, i) => ({ id: `old.${i + 1}`, n: n + 1 + i, at, by: 'lead', ...x }));
    const all = [...acts, ...more];
    const after = more.map((_, i) => boardOf(all.slice(0, acts.length + i + 1)));
    assert.deepEqual(after.map((board) => board.proofs.defects.get('old.1')), [[], [leaf], [], [leaf], [leaf], undefined]);
    assert.equal(after[4].cards.get(leaf).standing.now[0].met, false);
    for (const cut of afterEach(more)) assert.deepEqual(goneOnFrom(all, [acts.length + cut]), [], `written down after ${cut}`);
  }));
}

test('a board goes through the store and back; with nothing new it changes no file, and an act on one card changes the file of no other card', small((e) => {
  const before = boardOf(actsIn(e));
  const record = memoryRecord({ lock: 10_000, write: 600_000 });
  const { own, back } = throughStore(hands(record), before);
  assert.deepEqual(differences(back(), before).found, []);
  const { tip } = record.open().read();
  const here = new Map(own);
  throughStore(hands(record), back(), own);
  const changed = () => record.open().changedBetween(tip, record.open().read().tip);
  assert.deepEqual(changed(), []);
  assert.deepEqual(own, here);
  e.ok(['edit', '2', '--why', 'the wood is old']);
  const after = boardOf(actsIn(e));
  const again = throughStore(hands(record), after, own);
  assert.deepEqual(changed().filter((name) => name.startsWith('cards/')), ['cards/0/2.json']);
  assert.deepEqual(differences(again.back(), after).found, []);
}));

// the shortest orders in which a board that goes on from what the record keeps once wrote or knew something else than one that kept everything
const BY_LEAD = { by: 'lead', via: undefined, words: undefined };
const PAGE = { do: 'card.add', no: 90, kind: 'requirement', title: 'the gate is swept', plain: 'The gate is swept.', criteria: [{ text: 'it is swept', by: 'see' }], tests: 'own' };
const WORK = { do: 'card.add', no: 91, kind: 'task', title: 'buy a broom', criteria: [{ text: 'it is there', by: 'see' }] };
const LOOK_AWAY = { do: 'card.add', no: 92, kind: 'task', title: 'count the brooms', criteria: [], ...BY_LEAD };
const COMMIT = 'c'.repeat(40);
const TWO = [{ text: 'it is clean', by: 'see' }, { text: 'it is dry', by: 'see' }];
const onItsWay = (leaf) => [
  { ...PAGE, from_cards: [leaf] },
  { ...WORK, from_cards: [leaf] },
  { do: 'change', no: 1, what: 'edit', on: leaf, set: { title: 'the yard is swept daily' }, baseParts: { title: 'the yard is swept', plain: 'the yard is swept.', criteria: TWO, doc: null }, cards: ['old.2'], held: true },
];
const landedAs = (batch, card) => [
  { do: 'batch.open', no: 1, cards: [card], worker: 'lead', branch: 'main', base: COMMIT, here: true, ...BY_LEAD },
  { do: 'batch.report', batch, tip: COMMIT, cards: { [card]: { state: 'done' } }, ...BY_LEAD },
  { do: 'batch.land', batch, commit: COMMIT, depth: 2, commits: { [card]: [COMMIT] }, ...BY_LEAD },
];
const SHORT = {
  'a change whose new requirement was dropped keeps the yes it is held by, and waits for its card as before': (leaf) => [
    ...onItsWay(leaf),
    { do: 'change.part', change: 'old.3', part: { what: 'new', on: 'old.1' } },
    { do: 'card.mark', cards: ['old.1'], state: 'dropped', why: 'so' },
    LOOK_AWAY,
    { do: 'change.agree', change: 'old.3' },
  ],
  'a change that retires a requirement which was dropped before retires it all the same': (leaf) => [
    ...onItsWay(leaf),
    { do: 'card.mark', cards: ['old.1'], state: 'dropped', why: 'so' },
    LOOK_AWAY,
    { do: 'change.part', change: 'old.3', part: { what: 'retire', on: 'old.1', into: [leaf] } },
    { do: 'change.agree', change: 'old.3' },
  ],
  'a card whose requirement a change retires was joined to the one in its place by whoever joined it to the old one': (leaf) => [
    ...onItsWay(leaf),
    { ...LOOK_AWAY, from_cards: ['old.1'] },
    { do: 'change.part', change: 'old.3', part: { what: 'retire', on: 'old.1', into: [leaf] } },
    { do: 'change.agree', change: 'old.3' },
    { do: 'card.done', cards: ['old.2'], note: 'there', ...BY_LEAD },
  ],
  'a card with words of its own that is sent back takes what it met from a requirement that was dropped since': (leaf) => [
    { ...PAGE, from_cards: [leaf] },
    { ...WORK, from_cards: ['old.1'] },
    { do: 'card.done', cards: ['old.2'], note: 'there', ...BY_LEAD },
    { do: 'card.see', cards: ['old.2'], note: 'so', ...BY_LEAD, by: 'r9' },
    { do: 'card.mark', cards: ['old.1'], state: 'dropped', why: 'so' },
    { do: 'card.return', card: 'old.2', why: 'it is lost' },
    { do: 'card.mark', cards: ['old.1'], state: 'open', why: 'so' },
  ],
  'a landing is taken back from the requirement it brought the code to, though its card was returned and names another one by now, and that one was dropped': (leaf) => [
    { ...PAGE, from_cards: [leaf] },
    { do: 'card.add', no: 91, kind: 'task', brings: [{ ref: 'old.1', criteria: [1] }], from_cards: ['old.1'] },
    ...landedAs('old.3', 'old.2'),
    { do: 'card.return', card: 'old.2', why: 'it is still dusty' },
    { do: 'card.edit', card: 'old.2', set: { brings: [{ ref: leaf, criteria: [1] }], from_cards: [leaf] } },
    { do: 'card.mark', cards: ['old.1'], state: 'dropped', why: 'so' },
    { do: 'batch.revert', batch: 'old.3', commit: COMMIT, depth: 3, why: 'so' },
  ],
  'a card sent back takes back what it met of the requirement in the place of a retired one, though that one was dropped since': (leaf) => [
    { ...PAGE, from_cards: [leaf] },
    { ...PAGE, no: 91, title: 'the gate is kept', plain: 'The gate is kept.', from_cards: [leaf] },
    { do: 'card.add', no: 92, kind: 'task', brings: [{ ref: 'old.1', criteria: [1] }], from_cards: ['old.1'] },
    ...landedAs('old.4', 'old.3'),
    { ...WORK, no: 93, from_cards: ['old.2'] },
    { do: 'change', no: 1, what: 'edit', on: 'old.2', set: { title: 'the gate is kept daily' }, baseParts: { title: 'the gate is kept', plain: 'The gate is kept.', criteria: PAGE.criteria, doc: null }, cards: ['old.7'], held: true },
    { do: 'change.part', change: 'old.8', part: { what: 'retire', on: 'old.1', into: ['old.2'] } },
    { do: 'change.agree', change: 'old.8' },
    { do: 'card.done', cards: ['old.7'], note: 'there', ...BY_LEAD },
    { do: 'card.mark', cards: ['old.2'], state: 'dropped', why: 'so' },
    { do: 'card.return', card: 'old.3', why: 'it is still dusty' },
    { do: 'card.mark', cards: ['old.2'], state: 'open', why: 'so' },
  ],
  'a rule that a tag and a requirement end is back once neither does, whichever of them ended it first': (leaf) => [
    { do: 'tag', tag: 'web', title: 'web', criteria: [], state: 'open', declare: true },
    { do: 'decision', no: 1, text: 'the yard stays shut', scope: ['tag:web'], until: leaf, meets: 'card' },
    { do: 'tag', tag: 'web', state: 'closed', why: 'so' },
    { do: 'card.see', cards: [leaf], note: 'there', ...BY_LEAD, by: 'tester' },
    { do: 'tag', tag: 'web', state: 'open', why: 'so' },
    { do: 'card.edit', card: leaf, set: { criteria: [{ text: 'it is wet', by: 'see' }] }, tests: 'own' },
  ],
  'a question about a tag that was closed is open again with a card of that tag': (leaf) => [
    { do: 'tag', tag: 'web', title: 'web', criteria: [], state: 'open', declare: true },
    { ...WORK, from_cards: [leaf], tags: ['web'] },
    { do: 'question', no: 1, text: 'which broom?', options: [{ choice: 'the old' }, { choice: 'the new' }], recommend: 1, because: 'it is there', waits: 'held', tags: ['web'], to: 'owner', ...BY_LEAD },
    { do: 'card.done', cards: ['old.2'], note: 'there', ...BY_LEAD },
    { do: 'card.see', cards: ['old.2'], note: 'so', ...BY_LEAD, by: 'r9' },
    { do: 'tag', tag: 'web', state: 'closed', why: 'so' },
    { do: 'card.return', card: 'old.2', why: 'it is lost' },
  ],
  'a requirement whose title changes after it was dropped is read again, though its criteria are still told for the earlier text': (leaf) => [
    { do: 'card.mark', cards: [leaf], state: 'dropped', why: 'so' },
    { do: 'card.edit', card: leaf, set: { title: 'the yard is swept daily' }, tests: 'own' },
    { do: 'card.edit', card: leaf, set: { tags: ['later'] }, tests: 'own' },
  ],
  'a requirement agreed under a text that changed stays to be read again after the one above it was dropped': (leaf) => [
    { do: 'card.add', no: 90, kind: 'requirement', title: 'the gate is swept', plain: 'The gate is swept.', criteria: [], from_cards: [leaf] },
    { do: 'card.edit', card: leaf, set: { title: 'the yard is swept daily' }, tests: 'own' },
    { do: 'card.mark', cards: [leaf], state: 'dropped', why: 'so' },
    { do: 'card.edit', card: 'old.1', set: { tags: ['later'] }, tests: 'own' },
  ],
  'a card that ended is known to have named a requirement, though the criterion it named was gone by then': (leaf) => [
    { do: 'card.add', no: 90, kind: 'task', brings: [{ ref: leaf, criteria: [2] }], from_cards: [leaf] },
    { do: 'card.edit', card: leaf, set: { criteria: [{ text: 'it is clean', by: 'see' }] }, tests: 'own' },
    { do: 'card.done', cards: ['old.1'], note: 'there' },
  ],
};
for (const [name, said] of Object.entries(SHORT)) {
  test(name, withEnv({}, (e) => {
    e.board();
    e.leaf('the yard is swept', ['[see] it is clean', '[see] it is dry']);
    const acts = actsIn(e);
    const { n, at } = acts.at(-1);
    const more = said(acts.findLast((x) => x.do === 'card.add' && x.kind === 'requirement').id).map((x, i) => ({ id: `old.${i + 1}`, n: n + 1 + i, at, by: 'owner', via: 'lead', words: 'yes', ...x }));
    const all = [...acts, ...more];
    assert.deepEqual(goneOnFrom(all, afterEach(all)), []);
  }));
}

test('a thing whose home is a place the board has not is told whole, and whoever writes the board hears of it', small((e) => {
  const board = boardOf(actsIn(e));
  const names = { factOfThing: () => null, fact: () => null, isHere: () => false };
  const heard = [];
  const spelling = speller(names, ([part]) => part, (what) => heard.push(what), board);
  const held = { text: 'so' };
  assert.equal(spelling.spell(held, ['cards', 'k.1', 'madeFor', 'said']), '{"text":"so"}');
  assert.equal(spelling.spell(held, ['cards', 'k.2', 'said']), '{"text":"so"}');
  assert.deepEqual(heard, ['cards > k.2 > said is the same as cards > k.1 > madeFor > said, and the board has something else there']);
}));

test('what only this machine knows of a card is at home on that card: a verdict on two cards and a proof that a report has too come back as the one thing they are', small((e) => {
  const board = boardOf(actsIn(e));
  const [one, two] = [...board.cards.values()].filter((card) => card.kind !== 'requirement');
  const [verdict, proof] = [{ verdict: 'approve', findings: [] }, { text: 'it is swept' }];
  Object.assign(one, { verdicts: [verdict], proof });
  Object.assign(two, { verdicts: [verdict], proof });
  const back = writtenAndRead(board);
  assert.deepEqual(differences(back, board).found, []);
  assert.equal(back.cards.get(one.id).verdicts[0], back.cards.get(two.id).verdicts[0]);
}));

test('a part of the board that the list of kinds does not name is an error at the first write, and so is a file no kind of the list has', small((e) => {
  const board = boardOf(actsIn(e));
  board.somethingNew = new Map();
  assert.throws(() => writeBoard(board), /the list of kinds has no line for somethingNew$/);
  delete board.somethingNew;
  board.proofs.newer = 1;
  assert.throws(() => writeBoard(board), /the list of kinds has no line for proofs\.newer$/);
  delete board.proofs.newer;
  const { paused } = board;
  delete board.paused;
  assert.throws(() => writeBoard(board), /the list of kinds has a line for paused, which no board has$/);
  board.paused = paused;
  const files = writeBoard(board);
  files.shared.set('something/1.json', '{}');
  assert.throws(() => readFiles(files), /no kind of the list has the file something\/1\.json$/);
}));

test('a value that JSON would lose is refused with its place, and one that only looks like a sign of the spelling comes back as it was', small((e) => {
  const board = boardOf(actsIn(e));
  const source = { ref: 'the brief', copies: [] };
  board.sources.set(source.ref, source);
  source.odd = { '~': ['same', 'cards'], none: undefined, minus: -0, '': [undefined, null], list: new Map([[1, 'number'], ['1', 'text'], [null, new Set([1, '1'])]]) };
  assert.deepEqual(differences(writtenAndRead(board), board).found, []);
  for (const [lost, name] of [[NaN, 'NaN'], [() => {}, 'a function'], [new Date(0), 'a Date that is no plain value'], [new Set([{}]), 'a set of something else than texts and numbers'], [new Map([[{}, 1]]), 'a map with a key that is no text and no number']]) {
    source.odd = { deep: [lost] };
    assert.throws(() => writeBoard(board), { message: `the board cannot be written: sources > ${source.ref} > odd > deep > 0 holds ${name}` });
  }
  delete source.odd;
  source['~'] = ['set'];
  assert.throws(() => writeBoard(board), { message: `the board cannot be written: sources > ${source.ref} holds a field named ~, which is the sign of the spelling` });
}));
