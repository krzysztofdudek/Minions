import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf } from '../board.mjs';

// What a finished batch left on the machine, by the state of the batch and by whether its commits stand on another branch ("held") or nowhere
// ("lone"). Left is the checkout git has a record of with its branch (record), the folder alone, the branch alone, or a folder without a record
// and the branch (both). After tidy and after an engine pass: what is left of the folder and of the branch (gone, stays, or - when there was none).
//
//   state     left    commits | tidy: folder branch | engine pass: folder branch
const TABLE = `
    landed    record  held    |       gone   gone    |              gone   gone
    landed    record  lone    |       gone   gone    |              gone   gone
    landed    folder  held    |       gone   -       |              gone   -
    landed    folder  lone    |       gone   -       |              gone   -
    landed    branch  held    |       -      gone    |              -      gone
    landed    branch  lone    |       -      gone    |              -      gone
    landed    both    held    |       gone   gone    |              gone   gone
    landed    both    lone    |       gone   gone    |              gone   gone
    open      record  held    |       gone   gone    |              gone   gone
    open      record  lone    |       gone   gone    |              stays  stays
    open      folder  held    |       gone   -       |              gone   -
    open      folder  lone    |       gone   -       |              gone   -
    open      branch  held    |       -      gone    |              -      gone
    open      branch  lone    |       -      gone    |              -      stays
    open      both    held    |       gone   gone    |              gone   gone
    open      both    lone    |       gone   gone    |              gone   stays
    finished  record  held    |       gone   gone    |              gone   gone
    finished  record  lone    |       gone   gone    |              gone   gone
    finished  folder  held    |       gone   -       |              gone   -
    finished  folder  lone    |       gone   -       |              gone   -
    finished  branch  held    |       -      gone    |              -      gone
    finished  branch  lone    |       -      gone    |              -      gone
    finished  both    held    |       gone   gone    |              gone   gone
    finished  both    lone    |       gone   gone    |              gone   gone
    taken     record  held    |       gone   stays   |              gone   stays
    taken     record  lone    |       gone   stays   |              stays  stays
    taken     folder  held    |       gone   stays   |              gone   stays
    taken     folder  lone    |       gone   stays   |              gone   stays
    taken     branch  held    |       -      stays   |              -      stays
    taken     branch  lone    |       -      stays   |              -      stays
    taken     both    held    |       gone   stays   |              gone   stays
    taken     both    lone    |       gone   stays   |              gone   stays
`;
// open and finished: cancelled, with its card open, or dropped. taken: cancelled, and a later cancelled batch has a branch of the same name
// checked out, which git refuses to delete; "record" there is a checkout without a branch of its own.
const rows = TABLE.trim().split('\n').map((line) => {
  const [state, left, commits, , tidyFolder, tidyBranch, , passFolder, passBranch] = line.trim().split(/\s+/);
  return { state, left, commits, tidy: { folder: tidyFolder, branch: tidyBranch }, pass: { folder: passFolder, branch: passBranch } };
});

const hasBranch = (e, name) => git(e.dir, 'branch', '--list', name, '--format=%(refname:short)') === name;
const holders = (e, sha) => git(e.dir, 'for-each-ref', '--contains', sha, '--format=%(refname)');

function leftOver(e, { state, left, commits }) {
  e.board('g');
  const card = String(e.card('one'));
  const wt = wtOf(e.ok(['dispatch', card]));
  const made = commitFile(wt, 'one.txt', '1\n', '1: one');
  const { branch, worktree } = e.thing('B1');
  if (state === 'landed') e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  else e.ok(['cancel', 'B1', '--why', 'not now']);
  if (state === 'finished') e.ok(['drop', card, '--why', 'not wanted', '--words', 'w']);
  if (state === 'taken') {
    const second = wtOf(e.ok(['dispatch', card]));
    assert.equal(e.thing('B2').branch, branch);
    commitFile(second, 'two.txt', '2\n', '1: two');
    fs.writeFileSync(path.join(second, 'scratch.txt'), 'so far\n');
    e.ok(['cancel', 'B2', '--why', 'not now']);
  }
  const tip = commits === 'held' && state === 'landed' ? made : git(e.dir, 'commit-tree', `${made}^{tree}`, '-p', made, '-m', 'left');
  if (commits === 'held' && tip !== made) git(e.dir, 'branch', 'holds-it', tip);
  if (state === 'taken') {
    if (left === 'record') git(e.dir, 'worktree', 'add', '-q', '--detach', worktree, tip);
  } else if (left === 'record') git(e.dir, 'worktree', 'add', '-q', '-b', branch, worktree, tip);
  else if (left !== 'folder') git(e.dir, 'branch', branch, tip);
  if (left === 'folder' || left === 'both') {
    fs.mkdirSync(worktree, { recursive: true });
    fs.writeFileSync(path.join(worktree, 'one.txt'), '1\n');
  }
  // the commits this row may lose: those the record or the left checkout held when the pass began
  const mine = state === 'taken' ? (left === 'record' ? tip : made) : left === 'folder' ? made : tip;
  return { branch, worktree, mine };
}

function judge(e, row, pass) {
  const { branch, worktree, mine } = leftOver(e, row);
  const had = { folder: fs.existsSync(worktree), branch: hasBranch(e, branch) };
  const out = pass === 'tidy' ? e.ok(['tidy']) : e.round();
  const after = (had, here) => (had ? (here ? 'stays' : 'gone') : '-');
  const at = `${row.state} ${row.left} ${row.commits} ${pass}\n${out}`;
  assert.deepEqual({ folder: after(had.folder, fs.existsSync(worktree)), branch: after(had.branch, hasBranch(e, branch)) }, row[pass], at);
  // a checkout that stays holds its commits itself
  const inCheckout = row.left === 'record' && row[pass].folder === 'stays';
  if (!inCheckout) assert.notEqual(holders(e, mine), '', `${at}\nno reference holds ${mine}`);
  const said = out.split('\n').filter((l) => /(?:^| )B1 /.test(l)).join('\n');
  // an engine pass counts what it removed, and names only what it kept or could not remove
  if (pass === 'tidy' && row[pass].branch === 'gone') assert.match(said, /removed (?:the worktree and )?the branch /, at);
  else if (row[pass].branch !== 'gone') assert.doesNotMatch(said, /removed (?:the worktree and )?the branch /, at);
  if (pass === 'tidy' && row[pass].folder === 'gone') assert.match(said, /removed the worktree/, at);
  if (row.state === 'taken' && row[pass].branch === 'stays') assert.match(said, /the branch \S+ stays: |kept (?:the worktree and )?the branch /, at);
  if (row.commits === 'lone' && row.state !== 'taken' && (row[pass].branch === 'gone' || (row.left === 'record' && row[pass].folder === 'gone'))) assert.match(said, /kept under refs\/keep\/[0-9a-f]{16}/, at);
}

for (const state of ['landed', 'open', 'finished', 'taken']) {
  for (const left of ['record', 'folder', 'branch', 'both']) {
    for (const row of rows.filter((r) => r.state === state && r.left === left)) {
      for (const pass of ['tidy', 'pass']) {
        test(`what a finished batch left goes as the table says: ${state} ${left} ${row.commits}, after ${pass === 'tidy' ? 'tidy' : 'an engine pass'}`, withEnv({}, (e) => judge(e, row, pass)));
      }
    }
  }
}
