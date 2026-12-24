// The checkout of a batch whose cards were taken before it was made. The act that takes the cards comes first, since another machine may be first there, so a
// batch can stand with no checkout yet: whoever took it was cut off, or nobody knew then whether the act went in. A note in the board's local folder, written
// before the act and taken away once the checkout is whole, tells such a batch from one whose checkout and branch were removed with the work in them.
import fs from 'node:fs';
import path from 'node:path';
import { git, readRootPointer, revParse, worktreeList, writeRootPointer } from './git.mjs';
import { dirLock, readJson, samePath, writeJson } from './util.mjs';

const noteOf = (ctx, worktree) => ctx.local('unmade', `${path.basename(worktree)}.json`);

// gives back what takes the note away
export function noteUnmade(ctx, { worktree, branch }) {
  const note = noteOf(ctx, worktree);
  writeJson(note, { worktree, branch });
  return () => fs.rmSync(note, { force: true });
}

export function isUnmade(ctx, batch) {
  if (batch.here || !batch.worktree || !batch.branch) return false;
  const note = readJson(noteOf(ctx, batch.worktree), null);
  return note?.worktree === batch.worktree && note.branch === batch.branch;
}

const stands = (repoDir, worktree) => worktreeList(repoDir).some((w) => samePath(w.path, worktree));

// what a cut left of the checkout. A branch that holds more than the start of the batch is somebody else's by now
function dropHalf(repoDir, { worktree, branch, base }) {
  if (stands(repoDir, worktree)) {
    // git keeps a checkout locked while it makes it
    git(repoDir, ['worktree', 'unlock', worktree], { allowFail: true });
    git(repoDir, ['worktree', 'remove', '--force', worktree], { allowFail: true });
    fs.rmSync(worktree, { recursive: true, force: true });
    git(repoDir, ['worktree', 'prune'], { allowFail: true });
  }
  if (revParse(repoDir, `refs/heads/${branch}`) === base) git(repoDir, ['branch', '-q', '-D', branch], { allowFail: true });
}

// false when another process of this machine was done with it first
function underNote(ctx, batch, fn) {
  const release = dirLock(`${noteOf(ctx, batch.worktree)}.lock`, { staleMs: null });
  try {
    if (!isUnmade(ctx, batch)) return false;
    fn();
    fs.rmSync(noteOf(ctx, batch.worktree), { force: true });
    return true;
  } finally {
    release();
  }
}

export function makeCheckout(ctx, batch, repoDir) {
  const { worktree, branch, base } = batch;
  return underNote(ctx, batch, () => {
    // it is whole once it names its board
    if (fs.existsSync(worktree) && stands(repoDir, worktree) && readRootPointer(worktree)) return;
    dropHalf(repoDir, batch);
    if (fs.existsSync(worktree)) throw new Error(`${worktree} exists already`);
    fs.mkdirSync(path.dirname(worktree), { recursive: true });
    const r = git(repoDir, ['worktree', 'add', '-q', '-b', branch, worktree, base], { allowFail: true });
    if (!r.ok) throw new Error(`git worktree add: ${(r.err || r.out).split('\n').filter(Boolean).at(-1) ?? `it ended with ${r.code}`}`);
    writeRootPointer(worktree, ctx.root);
  });
}

export function dropUnmade(ctx, batch, repoDir) {
  return underNote(ctx, batch, () => {
    if (repoDir) dropHalf(repoDir, batch);
  });
}
