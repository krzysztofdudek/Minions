import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, oneLocalDay } from './helpers.mjs';

const TOPIC = ['Topics', '2026.12.14 - Notes'];

const branches = (dir) => git(dir, 'for-each-ref', '--format=%(refname)', 'refs/heads').split('\n').sort();
const worktrees = (dir) => git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree '));

function finishedByReport(e, folder, { place, before }) {
  const d = e.ok(['dispatch', '1'], { cwd: folder });
  assert.ok(d.includes(`B1 open: cards 1 · worker w1 · ${place}\n`), d);
  const prompt = d.split('\n').find((l) => l.startsWith('You are a Minions worker.'));
  const [, label, double, single, bare] = prompt.match(/ brief (B\d+)(?: --root (?:"([^"]+)"|'([^']+)'|(\S+)))?\. Do what it prints/);
  const root = double ?? single ?? bare;
  if (root) assert.equal(fs.realpathSync(root), fs.realpathSync(folder));
  const brief = e.ok(['brief', label, ...(root ? ['--root', root] : [])], { cwd: place });
  assert.match(brief, / as it stands: the board names no code repository, so nothing you do there lands anywhere, and your report finishes the cards/);
  assert.ok(!/changelog/i.test(brief), brief);
  fs.writeFileSync(path.join(folder, 'Note.md'), 'what we found\n');
  const input = JSON.stringify({ cards: { 1: { state: 'done', proof: 'Note.md holds what we found' } }, not_covered: 'nothing' });
  if (before) {
    const dirty = e.run(['report', 'B1', '-'], { cwd: folder, input });
    assert.equal(dirty.code, 1, dirty.all);
    assert.match(dirty.err, /B1 has uncommitted changes: .*Note\.md/);
    git(before.repo, 'add', '-A');
    git(before.repo, 'commit', '-q', '-m', 'note');
  }
  const r = e.ok(['report', 'B1', '-'], { cwd: folder, input });
  assert.match(r, /^B1 finished by its report in .*: nothing lands · cards 1 done$/m);
  assert.ok(!/landed|changelog|debt/.test(r), r);
  const card = e.json(['show', '1'], { cwd: folder });
  assert.equal(card.column, 'done');
  assert.match(e.ok(['show', '1'], { cwd: folder }), /finished by the report of w1: Note\.md holds what we found/);
  assert.match(e.ok(['show', 'B1'], { cwd: folder }), /^B1 finished by its report · cards 1 · worker w1$/m);
  const next = e.ok(['next'], { cwd: folder });
  assert.ok(next.includes(`this board names no code repository: its cards are worked in place, in ${place}, and finished by their reports`), next);
  assert.match(next, /debt 0 cards, 0 lines/);
  assert.ok(!/target|reference|go out under|set product|land --here/.test(next), next);
  if (before) {
    assert.deepEqual(branches(before.repo), before.branches);
    assert.deepEqual(worktrees(before.repo), before.worktrees);
  }
}

test('a board in a workspace that carries its record and names no code repository finishes a card in its own folder by the report: no branch, worktree, landing, changelog line or debt in lines, and next names no move about references or the target branch', oneLocalDay(withEnv({ git: false }, (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const folder = path.join(workspace, ...TOPIC);
  fs.mkdirSync(folder, { recursive: true });
  e.ok(['init', 'notes of a topic', '--words', 'go', '--shared'], { cwd: folder });
  git(workspace, 'add', '-A');
  git(workspace, 'commit', '-q', '-m', 'board');
  e.ok(['add', 'write what we found', '--c', '[see] the note says what we found', '--words', 'w'], { cwd: folder });
  e.ok(['add', 'one ticket', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w'], { cwd: folder });
  e.ok(['add', 'two tickets', '--c', '[see] ok', '--ref', 'jira:A-2', '--ref', 'jira:A-3', '--words', 'w'], { cwd: folder });
  git(workspace, 'checkout', '-q', '-b', 'elsewhere');
  const before = { repo: workspace, branches: branches(workspace), worktrees: worktrees(workspace) };
  finishedByReport(e, folder, { place: fs.realpathSync(workspace), before });
})));

test('a board in a plain folder finishes a card by its report, dispatched without --here', oneLocalDay(withEnv({ git: false }, (e) => {
  e.ok(['init', 'notes', '--words', 'go']);
  e.ok(['add', 'write what we found', '--c', '[see] the note says what we found', '--words', 'w']);
  finishedByReport(e, e.dir, { place: fs.realpathSync(e.dir) });
})));

test('a board on a code repository still works its cards in a worktree on a branch of their own', oneLocalDay(withEnv({}, (e) => {
  e.ok(['init', 'code', '--words', 'go']);
  e.ok(['add', 'change', '--c', '[see] ok', '--words', 'w']);
  const before = branches(e.dir).length;
  assert.match(e.ok(['dispatch', '1']), /^B1 open: cards 1 · worker w1 · .*worktrees/m);
  assert.equal(branches(e.dir).length, before + 1);
  assert.match(e.ok(['next']), /target main/);
})));
