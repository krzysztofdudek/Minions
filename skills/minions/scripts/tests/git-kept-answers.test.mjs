import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile } from './helpers.mjs';
import { revParse, head, currentBranch, isAncestor, worktreeList, git as toolGit } from '../lib/git.mjs';

// how many times git was asked for the ref, from the trace git writes for each of its calls
function asked(trace, ref) {
  if (!fs.existsSync(trace)) return 0;
  return fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes('built-in: git ') && l.includes(ref)).length;
}

test('a command that moves a branch and then reads it sees the new tip', withEnv({ name: 'kept answers' }, (e) => {
  const repo = e.dir;
  const first = commitFile(repo, 'a.txt', 'a\n', 'first');
  const second = commitFile(repo, 'b.txt', 'b\n', 'second');
  git(repo, 'branch', 'side', first);
  const trace = path.join(e.base, 'git trace');
  process.env.GIT_TRACE = trace;
  try {
    assert.equal(revParse(repo, 'refs/heads/side'), first);
    assert.equal(asked(trace, 'refs/heads/side'), 0, 'the commit of a branch is read from the files of the repository');
    assert.equal(isAncestor(repo, second, 'refs/heads/side'), false);
    assert.equal(isAncestor(repo, second, 'refs/heads/side'), false);
    assert.equal(asked(trace, 'refs/heads/side'), 1, 'a second read of a ref in the same command is kept, not asked of git again');

    toolGit(repo, ['update-ref', 'refs/heads/side', second]);
    assert.equal(revParse(repo, 'refs/heads/side'), second);
    assert.equal(isAncestor(repo, second, 'refs/heads/side'), true);

    toolGit(repo, ['update-ref', 'refs/heads/side', first]);
    assert.equal(isAncestor(repo, second, 'refs/heads/side'), false);

    assert.equal(head(repo), second);
    toolGit(repo, ['checkout', '-q', '--detach', first]);
    assert.equal(head(repo), first);
    toolGit(repo, ['checkout', '-q', 'side']);
    assert.equal(currentBranch(repo), 'side');

    const linked = path.join(e.base, 'linked checkout');
    const before = worktreeList(repo).length;
    toolGit(repo, ['worktree', 'add', '-q', linked, '-b', 'linked']);
    const after = worktreeList(repo);
    assert.equal(after.length, before + 1);
    assert.ok(after.some((w) => w.path === fs.realpathSync.native(linked)));
  } finally {
    delete process.env.GIT_TRACE;
  }
}));
