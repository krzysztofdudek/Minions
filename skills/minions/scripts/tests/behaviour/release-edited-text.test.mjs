import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];

// text: unchanged, edited after the work or edited before it; proof: on the present text, only on an earlier one, or none; came: the work since the last version
const TABLE = [
  { text: 'unchanged', proof: 'present', came: 'since', line: 'old' },
  { text: 'unchanged', proof: 'none', came: 'since', line: null },
  { text: 'unchanged', proof: 'present', came: 'before', line: null },
  { text: 'after', proof: 'present', came: 'since', line: 'new' },
  { text: 'after', proof: 'earlier', came: 'since', line: 'old' },
  { text: 'after', proof: 'none', came: 'since', line: 'old' },
  { text: 'after', proof: 'earlier', came: 'before', line: null },
  { text: 'before', proof: 'present', came: 'since', line: 'new' },
  { text: 'before', proof: 'earlier', came: 'since', line: 'old' },
  { text: 'before', proof: 'earlier', came: 'before', line: null },
  { text: 'before', proof: 'none', came: 'since', line: null },
];

test('a version names a requirement whose work came in since the last version with the words proven last, or with those the work was built to, and never twice', withEnv({}, (e) => {
  e.board('g');
  let batches = 0;
  const name = (i, words_) => `Thing ${'abcdefghijk'[i]} reads ${words_}`;
  const rows = TABLE.map((row, i) => ({ ...row, i, two: row.proof === 'none', leaf: e.leaf(name(i, 'old'), row.proof === 'none' && row.text !== 'before' ? ['[see] one', '[see] two'] : '[see] one') }));
  const work = (row, criterion) => {
    const card = e.ok(['add', '--under', `${row.leaf}.${criterion}`, '--again', ...words]).match(/^(\d+) /m)[1];
    const wt = wtOf(e.ok(['dispatch', card]));
    const file = `${row.leaf}-${criterion}-${batches}.txt`;
    commitFile(wt, file, `${file}\n`, file);
    e.ok(['report', `B${++batches}`, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: file } } }) });
  };
  const edit = (row, criteria) => e.ok(['edit', String(row.leaf), '--title', name(row.i, 'new'), ...criteria.flatMap((c, k) => [k ? '--add-c' : '--replace-c', c]), ...words]);
  const of = (text, came) => rows.filter((r) => r.text === text && r.came === came);

  for (const row of [...of('unchanged', 'before'), ...of('after', 'before'), ...of('before', 'before')]) work(row, 1);
  for (const row of rows.filter((r) => r.text === 'before' && r.came === 'since' && r.proof === 'present')) work(row, 1);
  e.ok(['release', '0.1.0', '--date', '2026-12-18', '--write', ...words]);

  for (const row of [...of('unchanged', 'since'), ...of('after', 'since')]) work(row, 1);
  for (const row of of('after', 'since')) {
    edit(row, ['[see] another']);
    if (row.proof === 'present') e.ok(['see', String(row.leaf), '--note', 'looked', '--by', 'tester']);
  }
  for (const row of of('after', 'before')) edit(row, ['[see] another']);
  for (const row of of('before', 'before')) edit(row, ['[see] another']);
  for (const row of of('before', 'since')) {
    if (row.proof === 'earlier') work(row, 1);
    edit(row, ['[see] another', '[see] more']);
    work(row, 1);
    if (row.proof === 'present') work(row, 2);
  }

  const lines = new Map(e.json(['release', '0.2.0', '--date', '2026-12-19']).leaves.map((x) => [x.no, x.line]));
  for (const row of rows) assert.equal(lines.get(row.leaf) ?? null, row.line && name(row.i, row.line), `${row.text} · ${row.proof} · ${row.came}`);
}));

test('a requirement about the form of the code whose text was edited after its work is still named among those left out', withEnv({}, (e) => {
  e.board('g');
  const leaf = e.leaf('Files are small');
  const card = e.ok(['add', '--under', `${leaf}.1`, ...words]).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'small.txt', 'small\n', 'small');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'small.txt' } } }) });
  e.ok(['form', String(leaf), ...words]);
  e.ok(['edit', String(leaf), '--title', 'Files are tiny', '--replace-c', '[see] another', ...words]);
  const next = e.json(['release', '0.1.0', '--date', '2026-12-19']);
  assert.deepEqual([next.leaves, next.left.map((r) => r.no)], [[], [leaf]]);
}));
