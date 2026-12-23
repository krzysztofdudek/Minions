import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { backReason } from '../../lib/moves.mjs';
import { begunAgain, board as shop, mend, opened, sentBack } from '../Mended findings kit.mjs';
import { actsIn, boardOf, differences, namesInShared, numberedApart, onAnotherMachine, readFiles, withAgents, withoutLog, writeBoard } from '../Board on files kit.mjs';

// a batch with two reports that a review sent back, one begun again for the same card and sent back too, and its landing after several runs
function worked(e) {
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

const OPEN = ['open', 'reported', 'back'];
const openOf = (board) => [...board.batches.values()].filter((x) => OPEN.includes(x.state));

test('what every machine of a board gets names no batch, run, review, agent or call of a lead of another machine, after any act, and another machine writes it back as it came', withEnv({}, (e) => {
  const { acts, back } = worked(e);
  const batch = acts.filter((x) => x.do === 'batch.open').at(-1).id;
  const lines = [acts, withAgents(acts.slice(0, back), batch)];
  for (const line of lines) {
    const apart = numberedApart(line);
    apart.forEach((_, i) => {
      const board = boardOf(apart.slice(0, i + 1));
      const files = writeBoard(board);
      assert.deepEqual(namesInShared(board, files), [], `after ${i + 1} acts`);
      const there = onAnotherMachine(files);
      assert.equal(there.batches.size + there.runs.size + there.reviews.size + there.agents.size + there.leads.size, 0);
      assert.deepEqual(writeBoard(there).shared, files.shared, `after ${i + 1} acts`);
    });
  }
}));

for (const [seed, side] of [[3, false], [18, true]]) {
  test(`no random order of acts leaves a name of one machine's work in what every machine gets (seed ${seed})`, withEnv({}, (e) => {
    const { order, events } = play(e, dice(seed), 30, { side });
    const apart = numberedApart(events);
    for (let i = 10; i <= apart.length; i += 10) {
      const board = boardOf(apart.slice(0, i));
      const files = writeBoard(board);
      assert.deepEqual(namesInShared(board, files), [], `after ${i} acts of ${order.join(', ')}`);
      assert.deepEqual(writeBoard(onAnotherMachine(files)).shared, files.shared, `after ${i} acts of ${order.join(', ')}`);
    }
  }));
}

test('where its machine is not, a result still tells its check, its commit, its moment and how it ended', withEnv({}, (e) => {
  const board = boardOf(worked(e).acts);
  const there = onAnotherMachine(writeBoard(board));
  const [key, here] = [...board.lasts.ran][0];
  const said = there.lasts.ran.get(key);
  for (const field of ['check', 'commit', 'at', 'n', 'exit', 'state', 'where', 'cmd']) assert.deepEqual(said[field], here[field], field);
  assert.deepEqual([said.no, said.tests, said.tail], [null, null, '']);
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
