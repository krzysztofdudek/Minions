import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, markRunnable } from './helpers.mjs';

// What git can be made unable to read of a repository, and what the places of the work in it then say: the columns of the table of
// behaviour/places-recorded.test.mjs, whose rows are the ways the work got there.

// git on the PATH answers a call whose words match one of the patterns of `case` with the shell lines given, and every other call as it does. What the board
// asks of its own record is no reading of the code, so it is answered.
export function withGit(patterns, lines, act) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'other-git-'));
  const was = process.env.PATH;
  fs.writeFileSync(path.join(dir, 'git'), `#!/bin/sh\ncase " $* " in\n  *" --git-dir="*"/.minions/record "*) ;;\n  ${patterns.map((p) => `*" ${p} "*`).join('|')}) ${lines} ;;\nesac\nexport PATH="$MINIONS_TEST_GIT_PATH"\nexec git "$@"\n`);
  markRunnable(path.join(dir, 'git'));
  process.env.MINIONS_TEST_GIT_PATH = was;
  process.env.PATH = `${dir}${path.delimiter}${was}`;
  try {
    return act();
  } finally {
    process.env.PATH = was;
    delete process.env.MINIONS_TEST_GIT_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const KILLED = 'kill -9 $$';

const REMOTE = 'refs/remotes/origin/main';
const KEPT = new Set(['refs/heads/main', REMOTE]);
const hasRemote = (dir) => git(dir, 'for-each-ref', '--format=%(refname)').split('\n').includes(REMOTE);

// what neither main nor the remote's main holds goes out of the repository
function prune(dir) {
  git(dir, 'worktree', 'prune');
  for (const ref of git(dir, 'for-each-ref', '--format=%(refname)').split('\n')) if (!KEPT.has(ref)) git(dir, 'update-ref', '--no-deref', '-d', ref);
  fs.rmSync(path.join(dir, '.git', 'ORIG_HEAD'), { force: true });
  git(dir, 'reflog', 'expire', '--expire=now', '--all');
  git(dir, 'gc', '-q', '--prune=now');
}

// the clone holds the last commit of the target and nothing below it
export function cutShallow(dir) {
  const remote = hasRemote(dir);
  if (remote) git(dir, 'reset', '-q', '--hard', REMOTE);
  fs.writeFileSync(path.join(dir, 'later.mjs'), '1\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Later work');
  if (remote) git(dir, 'update-ref', REMOTE, 'HEAD');
  fs.writeFileSync(path.join(dir, '.git', 'shallow'), `${git(dir, 'rev-parse', 'HEAD')}\n`);
  prune(dir);
}

// the repository is put back after each
const CANNOT_READ = {
  'a commit gone': { reason: /fatal: |the record kept no commits/, during: (w, act) => { git(w.shop, 'reset', '-q', '--hard', w.before); if (hasRemote(w.shop)) git(w.shop, 'update-ref', REMOTE, w.before); prune(w.shop); act(); } },
  'below the edge of a shallow clone': { reason: /shallow|fatal: bad object/, during: (w, act) => { cutShallow(w.shop); act(); } },
  'no checkout of the named repository': { reason: /there is no checkout of shop on this machine/, during: (w, act) => { fs.rmSync(w.shop, { recursive: true }); act(); } },
  'git killed': { reason: /git [a-z-]+ gave no answer: it was stopped or could not start|the record kept no commits/, posix: true, during: (w, act) => withGit(['log', 'rev-list'], KILLED, act) },
};

// `w` is { e, shop, before, leaf, card, files }: the board, the repository, its commit before the work, the requirement, the card that delivered it, and the files
// its commits changed; `subjects` says that the record kept no commits and only a subject names the card, which impact never reads
function readsAll(w, { subjects = false } = {}) {
  const { e, leaf, card, files } = w;
  assert.deepEqual(e.json(['show', String(leaf)]).places, { files, cards: [card] });
  if (subjects) return;
  for (const no of [leaf, card]) {
    const { places, unread } = e.json(['impact', String(no)]).asItIs;
    assert.deepEqual({ places, unread }, { places: files, unread: undefined }, `impact ${no}`);
  }
  for (const f of files) assert.ok(e.json(['impact', `file:${f}`, '--repo', 'shop']).served.some((x) => x.requirement === leaf), f);
  assert.equal(typeof e.json(['outside', '--repo', 'shop']).totals.code, 'number');
}

function saysUnread(w, name, reason, { subjects = false } = {}) {
  const { e, leaf, card, files } = w;
  const has = (text, line, why = reason) => {
    const found = text.split('\n').find((l) => l.startsWith(line));
    assert.ok(found, `${name}: no line "${line}" in\n${text}`);
    assert.match(found, why, name);
  };
  const recorded = subjects ? /the record kept no commits of the landing of B1/ : reason;
  const shown = e.ok(['show', String(leaf)]);
  has(shown, 'places: unread, ');
  assert.doesNotMatch(shown, /^places: none yet$/m, name);
  for (const no of [leaf, card]) {
    const text = e.ok(['impact', String(no)]);
    has(text, '  places: unread, ', recorded);
    assert.doesNotMatch(text, /places: none/, name);
  }
  has(e.ok(['impact', `file:${files[0]}`, '--repo', 'shop']), 'requirements that have it among their places: unread, ', recorded);
  const outside = e.ok(['outside', '--repo', 'shop']);
  has(outside, 'code: not measured, ');
  assert.match(outside, /^not in the tree.* · files no requirement claims not measured$/m, name);
}

// asks once with everything there, then once for each thing git cannot read
export function readTable(w, opts = {}) {
  readsAll(w, opts);
  const kept = path.join(w.e.base, 'shop as it was');
  fs.cpSync(w.shop, kept, { recursive: true, verbatimSymlinks: true });
  for (const [name, { reason, during, posix }] of Object.entries(CANNOT_READ)) {
    if (posix && process.platform === 'win32') continue;
    during(w, () => saysUnread(w, name, reason, opts));
    fs.rmSync(w.shop, { recursive: true, force: true });
    fs.cpSync(kept, w.shop, { recursive: true, verbatimSymlinks: true });
  }
}
