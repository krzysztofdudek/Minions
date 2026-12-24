import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, withEnv, wtOf } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { backReason } from '../../lib/moves.mjs';
import { begunAgain, board as shop, mend, opened, sentBack } from '../Mended findings kit.mjs';
import { ACTS, passText } from '../../lib/record/domain/gate.mjs';
import { namesOf } from '../../lib/record/domain/names.mjs';
import { firstUnwritten, standingFor } from '../Every act written kit.mjs';
import { writeBoard as writeAsItStands } from '../../lib/record/domain/board.mjs';
import { actsIn, boardOf, differences, longer, lookedAtInReview, namesInShared, numberedApart, onAnotherMachine, readFiles, saidByHim, unlistedActs, withAgents, withoutLog, writeBoard } from '../Board on files kit.mjs';

// a batch with two reports that a review sent back, one begun again for the same card and sent back too, and its landing after several runs
function playedBy(e) {
  shop(e, { auto: true });
  const x = sentBack(e, 'result');
  mend(x, 'open', 'still open\n');
  begunAgain(x);
  Object.assign(x, { label: 'B2', wt: wtOf(e.ok(['dispatch', String(x.card)])) });
  mend(x, 'open', 'open again\n');
  const back = actsIn(e).length;
  mend(x, 'closed');
  if (e.thing('B2').state === 'reported') opened(x)([]);
  assert.equal(e.thing('B2').state, 'landed');
  return { acts: actsIn(e), back };
}
// its acts, which every test here only reads, so the board is played once
let played = null;
const worked = (e) => (played ??= Object.freeze(playedBy(e)));

const OPEN = ['open', 'reported', 'back'];
const openOf = (board) => [...board.batches.values()].filter((x) => OPEN.includes(x.state));

// what every machine gets after so many of these acts names nothing of one machine, and is written back by another as it came
function namesNothing(apart, upTo) {
  const board = boardOf(apart.slice(0, upTo));
  const files = writeBoard(board);
  const after = `after ${upTo} acts, the last ${apart[upTo - 1].do}`;
  assert.deepEqual(namesInShared(board, files), [], after);
  const there = onAnotherMachine(files);
  assert.equal(there.batches.size + there.runs.size + there.reviews.size + there.agents.size, 0);
  assert.deepEqual(writeBoard(there).shared, files.shared, after);
  return { board, files, there };
}

test('what every machine of a board gets names no batch, run, review or agent of another machine, no process and no thread, after any act, and another machine writes it back as it came', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const batch = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  for (const line of [acts, withAgents(acts.slice(0, back), batch), lookedAtInReview()]) {
    const apart = numberedApart(line);
    apart.forEach((_, i) => namesNothing(apart, i + 1));
  }
}));

test('a review that met a criterion, a merge put off, an agent started again, a rule for one worker and an answer handed on are told to every machine with no name of this one, and are read back here as they were', () => {
  const apart = numberedApart(lookedAtInReview());
  const { board, files, there } = namesNothing(apart, apart.length);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  // the merge that was put off is told while its batch has not landed, and goes with the file of its card
  const laters = (b) => [...b.laters.keys()];
  const waiting = namesNothing(apart, apart.findIndex((act) => act.do === 'batch.landing'));
  assert.deepEqual([laters(readFiles(waiting.files)), laters(waiting.there)], [['merge:m.5'], ['merge:batch of 2026-12-20T10:00:00Z, act 5']]);
  assert.deepEqual([laters(readFiles(files)), laters(there)], [[], []]);
  const [here, away] = [board, there].map((b) => ({
    looks: b.cards.get('m.3').standing.now[0].looks, rule: [...b.decisions.values()][0].accepts, asker: [...b.questions.values()][0].by, taken: [...b.questions.values()][0].answer.taken,
    resumed: b.ownerActs.find((x) => x.do === 'agent.resume'),
  }));
  assert.equal(here.looks.length, 1);
  assert.equal(here.looks[0].review, 'm.16');
  assert.deepEqual([here.rule, here.asker], ['by:w7000001', 'A7000001']);
  assert.deepEqual([away.looks[0].review, away.looks[0].by], [null, 'reviewer of 2026-12-20T10:00:00Z, act 16']);
  assert.deepEqual([away.rule, away.asker], [
    'by:worker of 2026-12-20T10:00:00Z, act 5', 'agent name of 2026-12-20T10:00:00Z, act 8',
  ]);
  for (const { taken, resumed } of [here, away]) assert.deepEqual([taken, resumed], [{ at: '2026-12-20T10:00:00Z' }, { id: 'm.9', n: 9, at: '2026-12-20T10:00:00Z', do: 'agent.resume', by: 'owner', words: 'yes', via: 'lead' }]);
});

// the things only this machine has, in every form a field of an act may name them: whole, in a key, in a list, as a key, deeper inside
const everyWay = (id) => ({ alone: id, made: `merge:${id}`, listed: ['m.2', id], json: JSON.stringify(['a page', id]), keyed: { [id]: 1 }, deep: [{ held: { [`batch:${id}`]: [id] } }] });

test('every act the tool knows can be said by the owner, and whatever field of it names something of this machine, every machine gets the facts of that and this one has its own back', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const batch = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  assert.deepEqual(unlistedActs(), []);
  const small = withAgents(lookedAtInReview(), 'm.5');
  const told = [];
  for (const line of [withAgents(acts.slice(0, back), batch), small]) {
    for (const [kind, ofWork] of ACTS) {
      const said = numberedApart(saidByHim(line, kind, ofWork));
      const { board, files } = namesNothing(said, said.length);
      const alone = ['engine', 'config'].includes(kind) && board.ownerActsHere.at(-1)?.do === kind;
      const his = (alone ? board.ownerActsHere : board.ownerActs).at(-1);
      assert.equal(his.do, kind);
      assert.deepEqual(differences(readFiles(files), board).found, [], kind);
      if (!ofWork && !alone && line === small) told.push(structuredClone(his));
    }
  }
  const board = boardOf(numberedApart(small));
  const things = ['batches', 'runs', 'reviews', 'agents'].flatMap((part) => [...board[part].keys()].slice(-1));
  assert.equal(things.length, 4);
  // every field of each act but its own name, moment and author, and one that nobody has written yet
  const HIS = ['id', 'n', 'at', 'do', 'by', 'via', 'words'];
  for (const his of told) for (const field of [...Object.keys(his).filter((key) => !HIS.includes(key)), 'newField']) his[field] = things.map(everyWay);
  board.ownerActs.push(...told);
  const files = writeBoard(board);
  assert.deepEqual(namesInShared(board, files), []);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  const there = onAnotherMachine(files);
  assert.deepEqual(writeBoard(there).shared, files.shared);
  assert.match(there.ownerActs.at(-1).newField[0].alone, /^batch of 2026-12-20T10:00:00Z, act 5, commit b{40}$/);
}));

test('the owner lands a repair himself, and what every machine gets of the command it retires says which batch mended it by facts', withEnv({}, (e) => {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'land.auto', 'false', '--words', 'yes']);
  const page = e.leaf('the page', '[see] it is there');
  const defect = e.ok(['add', '--kind', 'defect', '--under', `${page}.1`, '--again', '--probe', 'test -f page.txt', '--words', 'mend it']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', defect]));
  commitFile(wt, 'page.txt', 'x\n', 'the page');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [defect]: { state: 'done', proof: 'it is there', no_test: 'the shop has no tests' } } }) });
  e.ok(['land', 'B1', '--words', 'land it']);
  const apart = numberedApart(actsIn(e));
  const { board, files, there } = namesNothing(apart, apart.length);
  const [here, away] = [board, there].map((b) => b.ownerActs.find((x) => x.do === 'probe.retire'));
  const [batch] = board.batches.values();
  assert.deepEqual([here.mended, away.mended], [batch.id, `batch of ${batch.at}, act ${batch.n}, commit ${batch.landed.commit}`]);
  assert.deepEqual(differences(readFiles(files), board).found, []);
}));

test('an id in a sentence or the name of an agent in a field that is not listed fails the test whose board holds it, and goes out as it was typed', () => {
  const acts = lookedAtInReview();
  const { at } = acts[0];
  const after = (title) => firstUnwritten([...structuredClone(acts), { id: 'm.90', n: 90, at, by: 'lead', do: 'tag', tag: 'spring', title, criteria: [] }]);
  assert.equal(after('r2 said so'), null);
  assert.equal(after('mended in m.5 at last'), 'after act 90, tag: tags/spring.json holds m.5, the id of something only one machine has');
  assert.equal(after('w1'), 'after act 90, tag: tags/spring.json holds w1, the name of an agent of one machine, in a field that names.mjs does not list');
  const board = boardOf(acts);
  board.cards.get('m.3').why = 'mended in m.5 at last';
  assert.equal(onAnotherMachine(writeBoard(board)).cards.get('m.3').why, 'mended in m.5 at last');
});

// a thing of a kind whose file tells whatever it holds, for a field that nobody has written yet
function anyThing(board) {
  const thing = { ref: 'the brief', copies: [] };
  board.sources.set(thing.ref, thing);
  return thing;
}

test('no test goes on with a board that holds what the gate to every machine does not know: an act, a copy of a review with its number, and a process or a thread wherever it stands', () => {
  const written = (change) => () => {
    const board = boardOf(lookedAtInReview());
    change(board, anyThing(board));
    writeBoard(board);
  };
  const refused = (change, what) => assert.throws(written(change), { message: `the board cannot be written: ${what}` });
  assert.doesNotThrow(written(() => {}));
  refused((b) => b.ownerActs.push({ id: 'm.90', n: 90, at: b.at, do: 'agent.moved', by: 'owner' }), 'ownerActs > 8 holds an act agent.moved, and the list of acts does not say whether it is about the work of one machine');
  refused((b) => b.ownerActs.push({ id: 'm.90', n: 90, at: b.at, do: 'agent.resume', by: 'owner', agent: 'm.8' }), 'ownerActs > 8 holds agent of an act agent.resume, which is about the work of one machine');
  refused((b, thing) => { thing.seenIn = { kind_: 'review', id: 'm.16', no: 1 }; }, 'sources > the brief > seenIn holds a copy of a review with no, which only its machine knows');
  refused((b, thing) => { thing.seenOn = { kind_: 'agent', id: 'm.8' }; }, 'sources > the brief > seenOn holds a copy of the agent that only one machine has');
  refused((b, thing) => { thing.asked = [{ thread: 'first' }]; }, 'sources > the brief > asked > 0 holds a thread, which only one machine has');
  refused((b, thing) => { thing.asked = { batch: 1 }; }, 'sources > the brief > asked holds the number of a batch, which only its machine knows');
});

test('a name is an agent of this machine only where the tool writes who did something, and a word that looks like one is told to every machine as it was typed', () => {
  const board = boardOf(numberedApart(lookedAtInReview()));
  const thing = anyThing(board);
  const [worker, reviewer] = ['w7000001', 'r7000001'];
  const [w, r] = ['worker of 2026-12-20T10:00:00Z, act 5', 'reviewer of 2026-12-20T10:00:00Z, act 16'];
  const last = [...board.decisions.values()].at(-1);
  Object.assign(thing, { seen: [{ by: reviewer }, { by: 'Iga' }], carried: { carrier: worker, worker, reviewer }, markBy: reviewer, parkedBy: worker });
  Object.assign(last, { accepts: `tag:${worker} by:${worker} bug` });
  const files = writeBoard(board);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  const there = onAnotherMachine(files);
  assert.deepEqual(writeBoard(there).shared, files.shared);
  const away = there.sources.get(thing.ref);
  assert.deepEqual([away.seen, away.carried, away.markBy, away.parkedBy], [[{ by: r }, { by: 'Iga' }], { carrier: w, worker: w, reviewer: r }, r, w]);
  assert.equal([...there.decisions.values()].at(-1).accepts, `tag:${worker} by:${w} bug`);

  const typed = { tags: [reviewer], why: `${worker} built it`, file: `films/${worker}/page.mp4`, title: worker, version: reviewer, scope: [`tag:${worker}`, worker], marksOf: new Map([[worker, 1]]), told: { [reviewer]: worker }, look: `look:${reviewer}:2`, choices: [{ text: worker, short: reviewer }] };
  Object.assign(thing, typed);
  const chosen = onAnotherMachine(writeBoard(board)).sources.get(thing.ref);
  for (const [field, value] of Object.entries(typed)) assert.deepEqual(chosen[field], value, field);
});

// the landing of a batch that brings a second criterion of a requirement into force, and its revert
function changeTakenOut() {
  const acts = lookedAtInReview().slice(0, 4);
  const { at } = acts[0];
  const [base, tip, reverted] = ['a', 'b', 'd'].map((x) => x.repeat(40));
  const owner = { by: 'owner', via: 'lead', words: 'yes' };
  const criteria = [{ text: 'reads well', by: 'see' }];
  const more = [
    { ...owner, do: 'change', no: 1, what: 'edit', on: 'm.3', set: { criteria: [...criteria, { text: 'prints well', by: 'see' }] }, base: 'title: the page', baseParts: { title: 'the page', plain: 'It shows the shop.', criteria, doc: null }, summary: 'the criteria of requirement 2', cards: ['m.4'] },
    { by: 'lead', do: 'card.edit', card: 'm.4', set: { brings: [{ ref: 'm.3', criteria: [2] }], from_cards: ['m.3'] } },
    { by: 'lead', do: 'batch.open', no: 1, cards: ['m.4'], worker: 'w1', repo: 'shop', branch: 'page', base, worktree: '/w/page' },
    { by: 'w1', do: 'batch.report', batch: 'm.7', carrier: 'w1', tip, cards: { 'm.4': { state: 'done' } }, commits: { 'm.4': [tip] } },
    { by: 'w1', do: 'batch.land', batch: 'm.7', commit: tip, depth: 2, commits: { 'm.4': [tip] } },
    { ...owner, do: 'batch.revert', batch: 'm.7', commit: reverted, depth: 3, why: 'not this way' },
  ];
  return [...acts, ...more.map((e, i) => ({ id: `m.${i + 5}`, n: i + 5, at, ...e }))];
}

test('a landing that brought a change into force and was taken back is told to every machine with the act that took it back, and names no batch of this one', () => {
  const acts = numberedApart(changeTakenOut());
  acts.forEach((_, i) => {
    const { board, files } = namesNothing(acts, i + 1);
    assert.deepEqual(differences(readFiles(files), board).found, [], acts[i].do);
  });
  const { board, there } = namesNothing(acts, acts.length);
  const [[here], [away]] = [board, there].map((b) => b.changes.get('m.5').outs);
  assert.deepEqual([here.batch, here.by, here.out.batch, here.out.n], ['m.7', 'w7000001', 'm.7', 10]);
  const batch = `batch of 2026-12-20T10:00:00Z, act 7, commit ${'b'.repeat(40)}`;
  assert.deepEqual([away.batch, away.by, away.out.batch, away.out.n], [batch, 'worker of 2026-12-20T10:00:00Z, act 7', batch, 10]);
});

test('what the gate does not know is told to whoever writes the board, and the board is written with it and read back', () => {
  const board = boardOf(lookedAtInReview());
  board.ownerActs.push({ id: 'm.90', n: 90, at: board.at, do: 'agent.moved', by: 'owner', to: 'attic' });
  anyThing(board).asked = [{ thread: 'first' }];
  board.cards.get('m.3').mood = 'good';
  board.batches.get('m.5').mood = 'good';
  const told = [];
  const files = writeAsItStands(board, (what) => told.push(what));
  assert.deepEqual(told.map((what) => what.split(' holds ')[0].split(',')[0]).sort(), ['batches > m.5 has mood', 'cards > m.3 has mood', 'ownerActs > 8', 'sources > the brief > asked > 0', 'sources/the%20brief.json']);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  assert.deepEqual(writeAsItStands(board), files);
});

test('every board of a test is written after each of its acts, and the first act whose board the gate does not know fails the test', () => {
  const acts = changeTakenOut();
  assert.equal(firstUnwritten(structuredClone(acts)), null);
  const said = [
    ...acts,
    { id: 'm.11', n: 11, at: acts[0].at, do: 'tag', by: 'owner', tag: 'spring', title: 'spring', criteria: [{ text: 'it blooms', by: 'owner', thread: 'first' }] },
    { id: 'm.12', n: 12, at: acts[0].at, do: 'tag', by: 'owner', tag: 'summer', title: 'summer', criteria: [] },
  ];
  assert.match(firstUnwritten(said), /^after act 11, tag: .* holds a thread, which only one machine has$/);
});

test('a board planted with thousands of acts is looked at through the acts its commands made and the things those name, and a fault in one of them is found', withEnv({}, (e) => {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  longer(e, 3000);
  const planted = actsIn(e);
  const [card, batch] = ['card.add', 'batch.open'].map((kind) => planted.find((x, i) => i > 200 && x.do === kind).id);
  const { at } = planted.at(-1);
  const looked = (...more) => {
    const { acts, same } = standingFor([...planted, ...more.map((act, i) => ({ id: `older.${3001 + i}`, n: 3001 + i, at, by: 'lead', ...act }))].map((act) => JSON.stringify(act)));
    assert.ok(acts.length < 600);
    return firstUnwritten(acts, { same });
  };
  const [bad, good] = [{ criteria: [{ text: 'it blooms', by: 'owner', thread: 'first' }] }, { criteria: [] }].map((more) => ({ by: 'owner', do: 'tag', tag: 'spring', title: 'spring', ...more }));
  assert.match(looked(bad, good), /^after act 3001, tag: .* holds a thread, which only one machine has$/);
  // a fault that is gone at the end of the record, on a card and about a batch planted long before
  assert.match(looked({ do: 'card.edit', card, set: { title: `after ${batch} was cancelled` } }, { do: 'card.edit', card, set: { title: 'the page' } }), /^after act 3001, card\.edit: .* the id of something only one machine has$/);
  assert.equal(looked({ do: 'card.edit', card, set: { title: 'the page' } }), null);
}));

test('a text of a shared file that was written round the speller is told by the gate: a name or an id at a place of the tool, a process, a thread or a number of one machine', () => {
  const board = boardOf(lookedAtInReview());
  const names = namesOf(Object.fromEntries(['batches', 'runs', 'reviews', 'agents'].map((part) => [part, board[part]])));
  const toldOf = (text) => {
    const told = [];
    passText('cards/0/2.json', text, names, (what) => told.push(what));
    return told;
  };
  const inFile = (value) => toldOf(`{\n"looks": ${JSON.stringify(value)}\n}\n`);
  const tells = (value, what) => assert.deepEqual(inFile(value), [`cards/0/2.json holds ${what}, which was written round the gate`]);
  tells([{ by: 'r1', note: null, n: 17 }], 'r1 as by');
  tells([{ reviewer: 'r1' }], 'r1 as reviewer');
  tells([{ by: 'A1' }], 'A1 as by');
  tells([{ batch: 'm.5' }], 'm.5');
  tells([{ anywhere: { 'm.5': 1 } }], 'm.5');
  tells([`batch\0m.5`], 'batch\0m.5');
  // read letter by letter from each of its letters, such a word would take hours
  assert.deepEqual(inFile([{ note: 'a'.repeat(1_000_000) }]), []);
  tells([{ items: ['m.3', 'merge:m.5'] }], 'merge:m.5');
  tells([{ accepts: 'tag:w1 by:w1' }], 'tag:w1 by:w1 as accepts');
  tells([{ thread: 'first' }], '"thread":');
  tells([{ review: 1 }], '"review":');
  for (const plain of [[{ by: 'Iga', tag: 'r1', tests: ['w1'] }], ['w1'], [{ scope: ['w1'], accepts: 'tag:w1' }], [{ by: 'r2' }], [{ note: 'r1 saw m.5 there' }], [{ note: 'it says "thread":"first" and "by":"r1"' }], [{ card: 'm.3', at: '2026-12-20T10:00:00Z' }]]) assert.deepEqual(inFile(plain), []);
  for (const [, text] of writeBoard(board).shared) assert.deepEqual(toldOf(text), []);
});

for (const [seed, side] of [[3, false], [18, true]]) {
  test(`no random order of acts leaves a name of one machine's work in what every machine gets (seed ${seed})`, withEnv({}, (e) => {
    const { order, events } = play(e, dice(seed), 30, { side });
    const apart = numberedApart(events);
    assert.ok(order.length > 0);
    for (let i = 10; i <= apart.length; i += 10) namesNothing(apart, i);
  }));
}

test('where its machine is not, a result still tells its check, its commit, its moment and how it ended', withEnv({}, (e) => {
  const board = boardOf(worked(e).acts);
  const there = onAnotherMachine(writeBoard(board));
  const [key, here] = [...board.proofs.last][0];
  const said = there.proofs.last.get(key);
  for (const field of ['check', 'commit', 'at', 'n', 'exit', 'state']) assert.deepEqual(said[field], here[field], field);
  // it counts for the target there, wherever it ran
  assert.deepEqual([said.no, said.where, said.tests, said.tail], [null, 'target', [], '']);
  const card = [...there.cards.values()].find((c) => c.landed);
  assert.match(card.landed.batch, new RegExp(`^batch of .*, commit ${card.landed.commit}$`));
}));

// what the worker and the reviewer of an open batch, and whoever counts its tries, are told
function needs(board, batch) {
  return {
    why: backReason(board, batch), last: batch.lastBack, tries: board.attemptsUsed(batch), rounds: board.roundsSpent(batch), findings: board.standingFindings(batch), report: batch.reports.at(-1), green: board.greenTip(batch),
    limits: [...board.agents.values()].filter((a) => a.ref === batch.id).map((a) => [a.no, a.state, a.limit ?? null]), branch: batch.branch, worktree: batch.worktree, takeovers: batch.takeovers,
  };
}

test('an open batch goes on without the log: why it came back, its open findings, its tries and its limits stand with it, and it lands as it would have', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const id = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  let looked = 0;
  for (const line of [acts, withAgents(acts.slice(0, back), id)]) {
    line.forEach((_, i) => {
      const board = boardOf(line.slice(0, i + 1));
      const bare = readFiles(withoutLog(writeBoard(board)));
      assert.deepEqual([...bare.batches.keys()], openOf(board).map((x) => x.id));
      for (const batch of openOf(board)) {
        looked += 1;
        assert.deepEqual(needs(bare, bare.batches.get(batch.id)), needs(board, batch), `after ${i + 1} acts`);
      }
    });
  }
  assert.ok(looked > 20);
  const asks = needs(boardOf(acts.slice(0, back)), boardOf(acts.slice(0, back)).batches.get(id));
  assert.equal(asks.findings.length, 1);
  const bare = readFiles(withoutLog(writeBoard(boardOf(acts.slice(0, back)))));
  bare.more(structuredClone(acts.slice(back)));
  assert.equal(bare.batches.get(id).state, 'landed');
  assert.deepEqual([...bare.cards.values()].map((c) => [c.no, bare.column(c)]), [...boardOf(acts).cards.values()].map((c) => [c.no, boardOf(acts).column(c)]));
}));

test('each open batch is one file with its reviews and agents, and what is only history is a file for each run, report, verdict, agent and ended batch under its day', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const id = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  const line = withAgents(acts.slice(0, back), id);
  const board = boardOf(line);
  const { own } = writeBoard(board);
  const names = [...own.keys()];
  assert.deepEqual(names.filter((name) => /^work\/\d+\.json$/.test(name)), ['work/2.json']);
  const file = JSON.parse(own.get('work/2.json'));
  assert.equal(file.branch, board.batches.get(id).branch);
  assert.deepEqual(file['its agents'].map((a) => [a.no, a.state]), [[1, 'limit'], [2, 'running']]);
  const log = names.filter((name) => name.startsWith('log/2')).map((name) => name.replace(/^log\/\d{4}-\d\d-\d\d\//, ''));
  assert.deepEqual(log.filter((name) => name.startsWith('R')).length, board.runs.size);
  assert.deepEqual(log.filter((name) => /^B\d+\.json$/.test(name)), ['B1.json']);
  const ended = writeBoard(boardOf(acts)).own;
  assert.deepEqual([...ended.keys()].filter((name) => /^work\/([BVAL ]|\d)/.test(name)), []);
  assert.ok([...ended.keys()].some((name) => /^log\/[^/]+\/B2\.json$/.test(name)));
}));

test('a text of an earlier report and what a verdict did not look at lie in files of their own in the log, and are read back from there', withEnv({}, (e) => {
  shop(e);
  const x = sentBack(e, 'text');
  const acts = actsIn(e);
  const report = acts.find((a) => a.do === 'batch.report');
  Object.assign(report, { not_covered: 'the back door' });
  acts.find((a) => a.do === 'review.verdict').not_covered = 'the cellar';
  mend(x, 'closed');
  const line = [...acts, ...actsIn(e).slice(acts.length)];
  const board = boardOf(line);
  const files = writeBoard(board);
  const at = (end) => [...files.own].find(([name]) => name.endsWith(end))?.[1] ?? '';
  assert.match(at('/B1 report 1.json'), /the back door/);
  assert.match(at('/V1 verdict.json'), /the cellar/);
  assert.doesNotMatch(at('work/1.json'), /the back door|the cellar/);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  const [batch] = readFiles(withoutLog(files)).batches.values();
  assert.deepEqual([batch.reports.length, batch.reports[0].not_covered], [2, null]);
}));

test('the numbers a machine gives to its work go on after its log is gone', withEnv({}, (e) => {
  const board = boardOf(worked(e).acts);
  const bare = readFiles(withoutLog(writeBoard(board)));
  for (const kind of ['batch', 'run', 'review']) assert.equal(Math.max(...bare.nos[kind].keys()), Math.max(...board.nos[kind].keys()), kind);
  assert.deepEqual([...bare.runs.keys()], [bare.verdictOnTarget('fast', null).id]);
}));

test("a field of a machine's work that the list of its kind does not name fails the test that writes it", withEnv({}, (e) => {
  shop(e);
  sentBack(e, 'text');
  const board = boardOf(actsIn(e));
  const [batch] = board.batches.values();
  batch.mood = 'good';
  assert.throws(() => writeBoard(board), { message: `the board cannot be written: batches > ${batch.id} has mood, which the list of its fields does not name` });
}));
