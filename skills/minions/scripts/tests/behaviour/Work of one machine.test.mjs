import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { backReason } from '../../lib/moves.mjs';
import { begunAgain, board as shop, mend, opened, sentBack } from '../Mended findings kit.mjs';
import { ACTS, passText } from '../../lib/record/domain/gate.mjs';
import { namesOf } from '../../lib/record/domain/names.mjs';
import { actsIn, boardOf, differences, lookedAtInReview, namesInShared, numberedApart, onAnotherMachine, readFiles, saidByHim, unlistedActs, withAgents, withoutLog, writeBoard } from '../Board on files kit.mjs';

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
  assert.equal(there.batches.size + there.runs.size + there.reviews.size + there.agents.size + there.leads.size, 0);
  assert.deepEqual(writeBoard(there).shared, files.shared, after);
  return { board, files, there };
}

test('what every machine of a board gets names no batch, run, review, agent or call of a lead of another machine, no process and no thread, after any act, and another machine writes it back as it came', withEnv({}, (e) => {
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
  const [here, away] = [board, there].map((b) => ({
    looks: b.cards.get('m.3').standing.now[0].looks, later: [...b.laters.keys()], rule: [...b.decisions.values()][0].accepts, asker: [...b.questions.values()][0].by, taken: [...b.questions.values()][0].answer.taken,
    resumed: b.ownerActs.find((x) => x.do === 'agent.resume'),
  }));
  assert.equal(here.looks.length, 1);
  assert.equal(here.looks[0].review, 'm.16');
  assert.deepEqual([here.later, here.rule, here.asker], [['merge:m.5'], 'by:w7000001', 'A7000001']);
  assert.deepEqual([away.looks[0].review, away.looks[0].by], [null, 'reviewer of 2026-12-20T10:00:00Z, act 16']);
  assert.deepEqual([away.later, away.rule, away.asker], [
    [`merge:batch of 2026-12-20T10:00:00Z, act 5, commit ${'b'.repeat(40)}`], 'by:worker of 2026-12-20T10:00:00Z, act 5', 'agent name of 2026-12-20T10:00:00Z, act 8',
  ]);
  for (const { taken, resumed } of [here, away]) assert.deepEqual([taken, resumed], [{ at: '2026-12-20T10:00:00Z' }, { id: 'm.9', n: 9, at: '2026-12-20T10:00:00Z', do: 'agent.resume', by: 'owner', words: 'yes', via: 'lead' }]);
});

test('every act the tool knows can be said by the owner, and what every machine gets of it names nothing of one machine', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const batch = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  assert.deepEqual(unlistedActs(), []);
  for (const line of [withAgents(acts.slice(0, back), batch), withAgents(lookedAtInReview(), 'm.5')]) {
    for (const [kind, ofWork] of ACTS) {
      const said = numberedApart(saidByHim(line, kind, ofWork));
      const { board, files } = namesNothing(said, said.length);
      assert.equal(board.ownerActs.at(-1).do, kind);
      assert.deepEqual(differences(readFiles(files), board).found, [], kind);
    }
  }
}));

test('the gate to what every machine gets refuses an act it does not know, a copy of a review with its number, and a process or a thread wherever it stands', () => {
  const written = (change) => () => {
    const board = boardOf(lookedAtInReview());
    change(board, board.cards.get('m.3'));
    writeBoard(board);
  };
  const refused = (change, what) => assert.throws(written(change), { message: `the board cannot be written: ${what}` });
  assert.doesNotThrow(written(() => {}));
  refused((b) => b.ownerActs.push({ id: 'm.90', n: 90, at: b.at, do: 'agent.moved', by: 'owner' }), 'ownerActs > 8 holds an act agent.moved, and the list of acts does not say whether it is about the work of one machine');
  refused((b) => b.ownerActs.push({ id: 'm.90', n: 90, at: b.at, do: 'agent.resume', by: 'owner', agent: 'm.8' }), 'ownerActs > 8 holds agent of an act agent.resume, which is about the work of one machine');
  refused((b, page) => { page.seenIn = { kind_: 'review', id: 'm.16', no: 1 }; }, 'cards > m.3 > seenIn holds a copy of a review with no, which only its machine knows');
  refused((b, page) => { page.seenOn = { kind_: 'agent', id: 'm.8' }; }, 'cards > m.3 > seenOn holds a copy of the agent that only one machine has');
  refused((b, page) => { page.asked = [{ thread: 'first' }]; }, 'cards > m.3 > asked > 0 holds a thread, which only one machine has');
  refused((b, page) => { page.asked = { batch: 1 }; }, 'cards > m.3 > asked holds the number of a batch, which only its machine knows');
});

test('a name the tool gave its agent goes out as a fact in any field, a list, a key and a text put together, and is a plain word in what somebody chose', () => {
  const board = boardOf(numberedApart(lookedAtInReview()));
  const page = board.cards.get('m.3');
  const [worker, reviewer] = ['w7000001', 'r7000001'];
  Object.assign(page, { builtBy: worker, seenBy: [reviewer, 'Iga'], marksOf: new Map([[worker, 1]]), told: { [reviewer]: true }, lastLook: `look:${reviewer}:2`, asJson: JSON.stringify({ by: worker, of: ['m.5'] }) });
  const files = writeBoard(board);
  assert.deepEqual(namesInShared(board, files), []);
  assert.deepEqual(differences(readFiles(files), board).found, []);
  const there = onAnotherMachine(files);
  assert.deepEqual(writeBoard(there).shared, files.shared);
  const [w, r] = ['worker of 2026-12-20T10:00:00Z, act 5', 'reviewer of 2026-12-20T10:00:00Z, act 16'];
  const away = there.cards.get('m.3');
  assert.deepEqual([away.builtBy, away.seenBy, [...away.marksOf], away.told, away.lastLook], [w, [r, 'Iga'], [[w, 1]], { [r]: true }, `look:${r}:2`]);
  assert.equal(JSON.parse(away.asJson).by, w);
  Object.assign(page, { tags: [reviewer], why: `${worker} built it`, file: `films/${worker}/page.mp4` });
  const chosen = onAnotherMachine(writeBoard(board)).cards.get('m.3');
  assert.deepEqual([chosen.tags, chosen.why, chosen.file], [[reviewer], `${worker} built it`, `films/${worker}/page.mp4`]);
});

test('a text of a shared file that was written round the speller does not pass the gate: a name, an id, a process, a thread or a number of one machine', () => {
  const board = boardOf(lookedAtInReview());
  const names = namesOf(Object.fromEntries(['batches', 'runs', 'reviews', 'agents', 'leads'].map((part) => [part, board[part]])));
  const passes = (value) => () => passText('cards/0/2.json', `{\n"looks": ${JSON.stringify(value)}\n}\n`, names);
  const refused = (value, what) => assert.throws(passes(value), { message: `the board cannot be written: cards/0/2.json holds ${what}, which was written round the gate` });
  refused([{ by: 'r1', note: null, n: 17 }], 'r1 as by');
  refused([{ seenBy: ['Iga', 'w1'] }], 'w1 as seenBy');
  refused(['w1'], 'w1 as looks');
  refused([{ by: 'A1' }], 'A1 as by');
  refused([{ of: 'merge:m.5' }], 'm.5');
  refused([{ thread: 'first' }], '"thread":');
  refused([{ review: 1 }], '"review":');
  for (const plain of [[{ by: 'Iga', tag: 'r1', tests: ['w1'] }], [{ by: 'r2' }], [{ note: 'r1 saw m.5 there' }], [{ note: 'it says "thread":"first"' }], [{ card: 'm.3', at: '2026-12-20T10:00:00Z' }]]) assert.doesNotThrow(passes(plain));
  for (const [name, text] of writeBoard(board).shared) assert.doesNotThrow(() => passText(name, text, names));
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
  assert.deepEqual(log.filter((name) => /^[BL]\d+\.json$/.test(name)), ['B1.json', 'L1.json']);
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
  assert.equal(bare.runs.size, 0);
}));

test("a field of a machine's work that the list of its kind does not name is an error at the first write", withEnv({}, (e) => {
  shop(e);
  sentBack(e, 'text');
  const board = boardOf(actsIn(e));
  const [batch] = board.batches.values();
  batch.mood = 'good';
  assert.throws(() => writeBoard(board), { message: `the board cannot be written: batches > ${batch.id} has mood, which the list of its fields does not name` });
}));
