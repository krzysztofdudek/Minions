import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { actsIn, afterEach, boardOf, differences, goneOnFrom, lookedAtInReview, namesInShared, numberedApart, readFiles, writeBoard, writtenAndRead } from '../Board on files kit.mjs';
import { begunAgain, board as shop, mend, sentBack } from '../Mended findings kit.mjs';
import { metOf } from '../../lib/proofs.mjs';
import { changesBetween } from '../../lib/record/domain/board.mjs';

const PROVEN = /^(checks|ci|debt|flags|known|probes|releases|sources|target\.json|released-over\.json)(\/|$)/;
const OF_A_CRITERION = /^"(standing|named)": /;

// what the shared files say of what is proven, each line with its file: whole files, and of a card what it holds of its criteria
const provenLines = ({ shared }) => [...shared].flatMap(([name, text]) => text.split('\n').filter((line) => PROVEN.test(name) || (/^(cards|requirements)\//.test(name) && OF_A_CRITERION.test(line))).map((line) => ({ name, line })));

// the lines that name a run, a review or a batch of the board, by its id or by its number, or an agent by the name made of such a number
function namingOwn(board) {
  const things = [['R', board.runs], ['V', board.reviews], ['B', board.batches]];
  const names = things.flatMap(([letter, map]) => [...map.values()].flatMap(({ id, no }) => [`"${id}"`, `"${id}:`, `"${letter}${no}"`]));
  const people = [...board.batches.values()].flatMap((x) => x.workers).concat([...board.reviews.values()].map((x) => x.reviewer), [...board.agents.values()].map((x) => `A${x.no}`));
  names.push(...people.filter((name) => /^[wrA]\d/.test(name)).map((name) => `"${name}"`));
  return provenLines(writeBoard(board)).filter(({ line }) => names.some((name) => line.includes(name)));
}

// the board of a machine that got the shared files and has none of its own yet
const elsewhere = (board) => readFiles({ shared: writeBoard(board).shared, own: writeBoard(boardOf([])).own });

const readings = (board) => board.proofs.requirements.filter((req) => req.standing && req.mark !== 'dropped')
  .map((req) => [req.no, metOf(board, req).map((x) => ({ met: x.met, at: x.metAt, lost: x.lostAt, since: x.since && [x.since.at, x.since.commit], items: x.items }))])
  .sort(([a], [b]) => a - b);

// the acts one after another, given the board after each
const eachBoard = (acts, look) => acts.forEach((_, i) => look(boardOf(acts.slice(0, i + 1)), i + 1));

// a landing that takes lines out of a test, with a check that lists results, seen by no review yet
function trimmed(e) {
  e.board('a shop', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\nfour\n', 'tests');
  const card = e.card('trim the test', 'works', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', 'trim the test');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /landed at/);
}

// acts of the kinds that these boards make none of: a red gate and what it filed, a red CI, a check known red at a landing, two copies of a source, a version
function withTheRest(acts) {
  const board = boardOf(acts);
  const { n, at } = acts.at(-1);
  const batch = [...board.batches.values()].find((x) => x.landed);
  const card = batch.active[0];
  const run = [...board.runs.values()].at(-1);
  const more = [
    { do: 'gate', gate: 'nightly', commit: batch.landed.commit, state: 'red', runs: [run.id], red: ['the shop opens'], broke: [batch.id], filed: [{ part: 'nightly', card, broke: [batch.id] }], landings: 1 },
    { do: 'gate', gate: 'nightly', commit: batch.landed.commit, state: 'red', runs: [run.id], red: ['the shop opens'] },
    { do: 'ci', branch: 'main', commit: batch.landed.commit, state: 'red', tests: ['the shop opens'], card, about: ['the shop opens'], about_jobs: ['unit'] },
    { do: 'batch.fail', batch: batch.id, kind: 'known', check: 'fast', card, run: run.id, commit: batch.landed.commit },
    { do: 'source.copy', ref: 'PLAN-1 the first plan', day: '2026-01-02', lines: ['one', 'two'] },
    { do: 'source.copy', ref: 'PLAN-1 the first plan', day: '2026-01-03', lines: ['one', 'two', 'three'] },
    { do: 'release', version: '1.0.0', date: '2026-01-04', cards: [card], batch: batch.id },
  ];
  return [...acts, ...more.map((x, i) => ({ id: `rest.${i + 1}`, n: n + 1 + i, at, by: 'lead', ...x }))];
}

for (const seed of [139, 18]) {
  test(`after any act of a random order no shared file names a run, a review or a batch in what is proven, and a second machine reads every criterion as the first one does (seed ${seed})`, withEnv({}, (e) => {
    const { order, events } = play(e, dice(seed), 30, { side: seed === 18 });
    let met = 0;
    eachBoard(events, (board, n) => {
      assert.deepEqual(namingOwn(board), [], `after ${n} acts: ${order.join(', ')}`);
      // his acts are kept whole, those that name a run with it, and lie with what he said and not here
      board.ownerActs = [];
      const other = elsewhere(board);
      assert.deepEqual(readings(other), readings(board), `after ${n} acts: ${order.join(', ')}`);
      assert.deepEqual([...changesBetween(writeBoard(board).shared, writeBoard(other).shared).keys()], [], `after ${n} acts the second machine writes other files: ${order.join(', ')}`);
      met += readings(board).flatMap(([, list]) => list).filter((x) => x.met).length;
    });
    assert.ok(met > 0, 'the order met no criterion');
  }));
}

test('a review that sent work back and a finding with a probe leave no name of theirs in what is proven', withEnv({}, (e) => {
  shop(e, { auto: true });
  const x = sentBack(e, 'command');
  mend(x, 'open', 'still open\n');
  begunAgain(x);
  eachBoard(actsIn(e), (board, n) => {
    assert.deepEqual(namingOwn(board), [], `after ${n} acts`);
    assert.deepEqual(readings(elsewhere(board)), readings(board), `after ${n} acts`);
  });
}));

test('after a review looked at landed work, a worker named the test of a criterion, and a command that a reviewer filed was retired, no shared file holds the name of a worker or a reviewer, and this machine reads each of them back', () => {
  const played = lookedAtInReview();
  const { at } = played[0];
  const more = [
    { by: 'w1', do: 'criterion.tests', card: 'm.3', criterion: 0, check: 'fast', tests: ['the page opens'] },
    { by: 'r1', do: 'card.see', cards: ['m.3'], note: 'it reads well' },
    { by: 'r1', do: 'probe.add', no: 1, card: 'm.4', cmd: 'exit 1', review: 'm.16' },
    { by: 'w1', do: 'probe.retire', probe: 'more.3', why: 'mended', mended: 'm.5' },
  ];
  const acts = numberedApart([...played, ...more.map((x, i) => ({ id: `more.${i + 1}`, n: played.length + 1 + i, at, ...x }))]);
  eachBoard(acts, (board, n) => {
    assert.deepEqual(namesInShared(board, writeBoard(board)), [], `after ${n} acts`);
    assert.deepEqual(differences(writtenAndRead(board), board).found, [], `after ${n} acts`);
  });
  const board = boardOf(acts);
  const [probe] = board.probes.values();
  const page = board.cards.get('m.3');
  assert.deepEqual([page.standing.now[0].looks.map((x) => x.by), page.sees.map((x) => x.by), page.named[0].by, probe.by, probe.retired.by].flat(), ['r7000001', 'r7000001', 'w7000001', 'r7000001', 'w7000001']);
});

test('a gate, the CI, a source, a version and what waits for a look after a landing have files of their own that name no batch, and the machine they came from has its own back', withEnv({}, (e) => {
  trimmed(e);
  const acts = withTheRest(actsIn(e));
  const board = boardOf(acts);
  const { shared } = writeBoard(board);
  const { commit, at, lines } = [...board.batches.values()][0].landed;
  const [card] = [...board.batches.values()][0].active;
  const file = (name) => JSON.parse(shared.get(name));
  assert.deepEqual(namingOwn(board), []);
  assert.deepEqual(file(`flags/${commit}.json`), { repo: '', at, cards: [card], items: ['deleted test lines: tests/a.test.mjs (-3 +0)'], doubt: null });
  assert.deepEqual(file('debt/no name.json'), { owed: [{ commit, at, cards: [card], lines, taken: null }] });
  assert.deepEqual(file('checks/no name/nightly.json').gate.map(({ state, red, filed, since }) => ({ state, red, filed, since })), [
    { state: 'red', red: ['the shop opens'], filed: [{ part: 'nightly', card }], since: undefined },
    { state: 'red', red: ['the shop opens'], filed: [], since: acts.length - 6 },
  ]);
  assert.deepEqual(file('ci/no name.json').last.tests, ['the shop opens']);
  assert.deepEqual(file('sources/PLAN-1%20the%20first%20plan.json').copies.map(({ day, held, lines: text }) => ({ day, held, text })), [{ day: '2026-01-02', held: 2, text: undefined }, { day: '2026-01-03', held: undefined, text: ['one', 'two', 'three'] }]);
  assert.equal(file('releases/no name/1.0.0.json').batch, null);
  assert.deepEqual(differences(writtenAndRead(board), board).found, []);
}));

test('what a landing of another machine left to judge stays in the record while this one writes, and goes with the act of the machine that landed it', withEnv({}, (e) => {
  trimmed(e);
  const board = boardOf(actsIn(e));
  const there = elsewhere(board);
  const names = (one) => [...writeBoard(one).shared.keys()].filter((name) => /^(flags|debt)\//.test(name));
  assert.equal(there.batches.size, 0);
  assert.equal(names(board).length, 2);
  assert.deepEqual(names(there), names(board));
  e.ok(['review', '--debt']);
  const taken = JSON.parse(writeBoard(boardOf(actsIn(e))).shared.get('debt/no name.json')).owed[0].taken;
  assert.ok(taken.at);
  e.ok(['fine', 'B1', '--words', 'it is right']);
  assert.deepEqual(names(boardOf(actsIn(e))), ['debt/no name.json']);
}));

test('a run that says again what the one before it said changes the file of its check and no requirement', withEnv({}, (e) => {
  const suite = script(e, 'suite.mjs', 'process.exit(0)\n');
  const lists = script(e, 'lists.mjs', "console.log('passed the list opens');\n");
  e.board('a shop', ['--check', 'fast=exit 0', '--check', `slow=${suite}`]);
  e.ok(['set', 'checks.slow.outcomes', `command ${lists}`, '--words', 'yes']);
  const req = e.leaf('the list opens', '[run:slow] it opens');
  e.ok(['probe', String(req), '--test', 'the list opens', '--criterion', '1']);
  e.ok(['run', 'slow']);
  const once = writeBoard(boardOf(actsIn(e))).shared;
  e.ok(['run', 'slow']);
  const board = boardOf(actsIn(e));
  assert.deepEqual(readings(board).filter(([no]) => no === req).map(([, [x]]) => x.met), [true]);
  const changed = [...changesBetween(once, writeBoard(board).shared).keys()];
  assert.deepEqual(changed.filter((name) => PROVEN.test(name) || name.startsWith('cards/')), ['checks/no name/slow.json']);
}));

test('an act on a card asks nothing of the defects that wait beside it, and an act on a requirement only those that name a criterion', withEnv({}, (e) => {
  e.board('a shop');
  const req = e.leaf('the list opens', 'it opens');
  e.card('a wish', 'works');
  const acts = actsIn(e);
  // a defect as older records hold them: it names no criterion
  const { brings, ...text } = acts.findLast((act) => act.do === 'card.add');
  const filed = { ...text, kind: 'defect', from_cards: [], criteria: [{ text: 'it is quick', by: 'see' }] };
  // how many cards the board looks up for an edit of a card of each kind, beside this many more defects
  const asked = (more) => {
    const others = Array.from({ length: 1 + more }, (_, i) => ({ ...filed, id: `attic.${i + 1}`, n: acts.at(-1).n + i + 1, no: filed.no + i + 1 }));
    return ['task', 'defect', 'requirement'].map((kind) => {
      const board = boardOf([...acts, ...others]);
      const { id } = [...board.cards.values()].find((card) => (kind === 'requirement' ? card.no === req : card.kind === kind));
      const get = board.cards.get.bind(board.cards);
      let times = 0;
      board.cards.get = (key) => {
        times++;
        return get(key);
      };
      board.more([{ id: 'garret.1', n: board.n + 1, at: board.at, do: 'card.edit', card: id, by: 'owner', words: 'yes', set: { why: 'seen twice' } }]);
      return times;
    });
  };
  assert.deepEqual(asked(200), asked(0));
}));

// a requirement met by one result of a check, with an open defect that another result of it shows; the check ran on this machine only
function mendedOnce(e) {
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nconsole.log(`passed the list opens\\n${fs.readFileSync('app.txt', 'utf8').trim() === 'mended' ? 'passed' : 'failed'} the list closes`);\n");
  commitFile(e.dir, 'app.txt', 'broken\n', 'the app');
  e.board('a shop', ['--check', 'fast=exit 0', '--check', `slow=${script(e, 'ok.mjs', '')}`]);
  e.ok(['set', 'checks.slow.outcomes', `command ${lists}`, '--words', 'yes']);
  const req = e.leaf('the list works', '[run:slow] it works');
  e.ok(['probe', String(req), '--test', 'the list opens', '--criterion', '1']);
  e.ok(['run', 'slow']);
  e.ok(['add', '--kind', 'defect', '--under', `${req}.1`, '--test', 'the list closes', '--again', '--words', 'mend it']);
  const state = (text) => {
    commitFile(e.dir, 'app.txt', `${text}\n`, text);
    e.ok(['run', 'slow']);
    const board = boardOf(actsIn(e));
    board.ownerActs = [];
    return board;
  };
  return { req, state };
}

test('while an open defect is shown by a result that passes on the target, a machine that never ran the check reads its criterion as met, and what it writes of the requirement takes nothing away', withEnv({}, (e) => {
  const { req, state } = mendedOnce(e);
  const met = (board) => readings(board).find(([no]) => no === req)[1].map((x) => x.met);
  assert.deepEqual(met(boardOf(actsIn(e))), [false]);
  const here = state('mended');
  const { id } = [...here.cards.values()].find((card) => card.no === req);
  const { id: defect, passed } = [...here.cards.values()].find((card) => card.kind === 'defect');
  assert.equal(passed.commit, here.runs.get([...here.runs.keys()].at(-1)).commit);
  const edit = (card, set) => ({ do: 'card.edit', card, by: 'owner', words: 'yes', set });
  const acts = [edit(id, { plain: 'It lists, please.' }), edit(defect, { why: 'seen twice' }), edit(id, { rank: 7 })];
  acts.forEach((act, i) => {
    const [there, again] = [elsewhere(here), writtenAndRead(here)];
    for (const board of [there, again]) board.more([{ id: `garret.${i + 1}`, n: here.n + 1, at: here.at, ...structuredClone(act) }]);
    assert.deepEqual(met(there), [true]);
    assert.deepEqual(readings(there), readings(again));
    assert.deepEqual([...changesBetween(writeBoard(again).shared, writeBoard(there).shared).keys()], []);
  });
  const broken = state('broken');
  assert.deepEqual([broken, elsewhere(broken)].map(met), [[false], [false]]);
}));

test('a criterion a person judges is given back by what he says of the repaired work alone, on a board gone on from after any act and on a second machine', withEnv({}, (e) => {
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', '')}`]);
  const leaf = String(e.leaf('the menu', ['[see] it reads well', '[owner] he likes it']));
  e.ok(['see', leaf, '--note', 'read']);
  e.ok(['tick', leaf, '2', '--words', 'good']);
  const card = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--under', `${leaf}.2`, '--again', '--seen', 'the menu is cut off', '--words', 'mend it']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'menu.txt', 'soup and bread\n', 'the whole menu');
  e.ok(['see', card, '--note', 'looked before the repair landed']);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', no_test: 'a person judges it' } } }) });
  const landed = actsIn(e);
  const board = boardOf(landed);
  const named = (no) => [...board.cards.values()].find((x) => x.no === Number(no)).id;
  const [req, defect] = [named(leaf), named(card)];
  const standing = (one) => one.cards.get(req).standing.now;
  const { n } = landed.findLast((x) => x.do === 'batch.land');
  assert.deepEqual(standing(board).map((x) => [x.judged, x.repairs]), [[n, [defect]], [n, [defect]]]);

  const { n: last, at } = landed.at(-1);
  const his = { by: 'owner', words: 'yes' };
  const more = [
    { do: 'card.edit', card: req, set: { plain: 'The menu, whole.' }, ...his },
    { do: 'card.see', cards: [defect], by: 'r9', note: 'the whole menu shows' },
    { do: 'tick', card: defect, index: null, ...his },
    { do: 'card.edit', card: defect, set: { why: 'seen by a guest' } },
  ].map((x, i) => ({ id: `rest.${i + 1}`, n: last + 1 + i, at, by: 'lead', ...x }));
  const there = elsewhere(board);
  const met = more.map((act) => {
    for (const one of [board, there]) one.more([structuredClone(act)]);
    assert.deepEqual(readings(there), readings(board), `after ${act.do}`);
    return standing(board).map((x) => x.met);
  });
  assert.deepEqual(met, [[false, false], [true, false], [true, true], [true, true]]);
  assert.deepEqual(goneOnFrom([...landed, ...more], afterEach([...landed, ...more])), []);
}));

test('a look that the review of one machine gave still meets its criterion on another machine after an act on the card, until the work is taken back', () => {
  const acts = lookedAtInReview();
  const board = boardOf(acts);
  const there = elsewhere(board);
  const met = () => [board, there].map((one) => metOf(one, one.cards.get('m.3')).map((x) => x.met));
  assert.deepEqual(met(), [[true], [true]]);
  const say = (no, act) => [board, there].forEach((one) => one.more([{ id: `more.${no}`, n: acts.length + no, at: acts.at(-1).at, by: 'owner', words: 'yes', ...act }]));
  say(1, { do: 'card.edit', card: 'm.4', set: { area: 'pages' } });
  assert.deepEqual(met(), [[true], [true]]);
  say(2, { do: 'card.return', card: 'm.4', why: 'the page is cut off' });
  assert.deepEqual(met(), [[false], [false]]);
});
