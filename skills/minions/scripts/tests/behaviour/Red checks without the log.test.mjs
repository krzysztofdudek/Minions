import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf } from '../board.mjs';
import { unfiledReds } from '../../lib/backing.mjs';
import { actsIn, boardOf, differences, numberedApart, namesInShared, onAnotherMachine, readFiles, withoutLog, writeBoard } from '../Board on files kit.mjs';

const CHECK = 'fast';

// a check that lists what cases.txt holds and ends as how.sh does
function shop(e) {
  const words = ['--words', 'yes'];
  e.board('a shop', ['--check', `${CHECK}=sh ./how.sh`]);
  e.ok(['set', `checks.${CHECK}.outcomes`, 'command cat cases.txt', ...words]);
}
const ends = (dir, exit, ...cases) => {
  commitFile(dir, 'cases.txt', `${cases.join('\n')}\n`, cases.join(', '));
  if (!fs.existsSync(path.join(dir, 'how.sh')) || fs.readFileSync(path.join(dir, 'how.sh'), 'utf8') !== `exit ${exit}\n`) commitFile(dir, 'how.sh', `exit ${exit}\n`, `it ends with ${exit}`);
};
const naming = (e, no, test, criterion) => e.run(['probe', String(no), '--test', test, '--check', CHECK, '--criterion', String(criterion)]);
const lands = (e, no, change) => {
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  change(wt);
  return e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt }).all;
};

// what a board says of the check: how it stands on the target and by which run, what it is known red for, and what no defect holds yet
const said = (board) => {
  const now = board.verdictOnTarget(CHECK, null);
  return {
    now: now && [now.id, now.exit, now.commit, now.tests],
    known: board.knownRed(null).map((k) => [k.key, k.card.no]),
    unfiled: unfiledReds(board).map(({ check, run, names, owed }) => [check, run.id, names, owed]),
  };
};

// the acts of a board whose check went red with a test no criterion names, was cut off, was mended by a landing, and lost a named test
function played(e) {
  shop(e);
  ends(e.dir, 0, 'passed menu', 'passed till', 'passed bell');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the till opens']);
  naming(e, pages, 'menu', 1);
  naming(e, pages, 'till', 2);
  e.ok(['run', CHECK]);
  ends(e.dir, 1, 'failed menu', 'passed till', 'failed bell');
  e.run(['run', CHECK]);
  const [defect] = e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect');
  ends(e.dir, 124, 'failed menu');
  e.run(['run', CHECK]);
  ends(e.dir, 1, 'failed menu', 'passed till', 'failed bell');
  assert.match(lands(e, e.card('another page', '[see] ok'), (wt) => commitFile(wt, 'other.txt', 'x\n', 'other')), /landed at/);
  assert.match(lands(e, defect.no, (wt) => ends(wt, 0, 'passed menu', 'passed till', 'passed bell')), /landed at/);
  ends(e.dir, 1, 'passed menu', 'passed counter', 'passed bell');
  e.run(['run', CHECK]);
  return actsIn(e);
}
// every test here only reads them, so the board is played once
let acts = null;
const redAndMended = (e) => (acts ??= Object.freeze(played(e)));

test('how a check stands on the target, what it is known red for and what no defect holds yet read the same after any act once the log of the machine is gone, and go on the same', withEnv({}, (e) => {
  const acts = redAndMended(e);
  const seen = new Set();
  acts.forEach((_, i) => {
    const board = boardOf(acts.slice(0, i + 1));
    const files = writeBoard(board);
    const after = `after act ${i + 1}, ${acts[i].do}`;
    assert.deepEqual(differences(readFiles(files), board).found, [], after);
    const want = said(board);
    const bare = readFiles(withoutLog(files));
    assert.deepEqual(said(bare), want, after);
    for (const [name, held] of Object.entries(want)) if (held?.length) seen.add(name);
    if (i % 5) return;
    for (const one of [board, bare]) one.more(structuredClone(acts.slice(i + 1)));
    assert.deepEqual(said(bare), said(board), `gone on ${after}`);
  });
  assert.deepEqual([...seen].sort(), ['known', 'now', 'unfiled']);
  const runs = boardOf(acts).runs.size;
  const kept = [...writeBoard(boardOf(acts)).own.keys()].filter((name) => /^work\/R\d+\.json$/.test(name)).length;
  assert.ok(kept > 0 && kept <= 5 && kept < runs, `${kept} of ${runs} runs lie with the work`);
}));

// a red run of the code before a mend, made again after that mend landed with no run of its own and its defect was put away
function redAgainBeforeTheMend(acts) {
  const mend = acts.findLastIndex((x) => x.do === 'batch.land');
  const line = acts.slice(0, mend + 1).filter((x) => x.do !== 'run' || x.batch !== acts[mend].batch);
  const { id, no, ...red } = line.findLast((x) => x.do === 'run' && x.exit === 1);
  const n = acts[mend].n + 2;
  const [card] = Object.keys(acts[mend].commits);
  const away = { do: 'card.mark', cards: [card], state: 'dropped', id: 'attic.0', n: n - 1, at: acts[mend].at, by: 'lead' };
  return [...line, away, { ...red, id: 'attic.said.1', no: no + 100, n, began: n }];
}

test('a red run of the code before a mend says nothing of the mended result, also once the log with the landing of the mend is gone', withEnv({}, (e) => {
  const board = boardOf(redAgainBeforeTheMend(redAndMended(e)));
  const want = said(board);
  assert.equal(want.now[0], 'attic.said.1');
  assert.deepEqual(want.unfiled, [[CHECK, 'attic.said.1', ['bell'], []]]);
  assert.deepEqual(said(readFiles(withoutLog(writeBoard(board)))), want);
}));

test('what every machine gets of a red check and of the defects it filed names no run of the machine that ran it, and another machine writes it back as it came', withEnv({}, (e) => {
  const acts = numberedApart(redAndMended(e));
  acts.forEach((_, i) => {
    const board = boardOf(acts.slice(0, i + 1));
    const files = writeBoard(board);
    assert.deepEqual(namesInShared(board, files), [], `after act ${i + 1}, ${acts[i].do}`);
    assert.deepEqual(writeBoard(onAnotherMachine(files)).shared, files.shared, `after act ${i + 1}, ${acts[i].do}`);
  });
  assert.ok(acts.some((x) => x.do === 'card.add' && x.red_test));
}));
