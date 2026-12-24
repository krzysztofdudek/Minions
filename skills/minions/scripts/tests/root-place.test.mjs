import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, git, commitFile } from './helpers.mjs';
import { locateRoot } from '../lib/root.mjs';
import { currentBranch, forgetAnswers, head, place, git as toolGit, revParse, writeRootPointer } from '../lib/git.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

function record(dir) {
  fs.mkdirSync(path.join(dir, '.minions', 'record'), { recursive: true });
  return fs.realpathSync.native(dir);
}

function sharedRecord(repo, dir) {
  fs.mkdirSync(path.join(dir, '.minions'), { recursive: true });
  commitFile(repo, path.relative(repo, path.join(dir, '.minions', 'loop')), 'loop\n', 'a record');
  return fs.realpathSync.native(dir);
}

function found(cwd, env = {}) {
  const r = locateRoot({ cwd, env });
  return r && { root: r.root, how: r.how };
}

function separately(dir) {
  const ask = (...args) => spawnSync('git', ['rev-parse', ...args], { cwd: dir, encoding: 'utf8' });
  const gd = ask('--absolute-git-dir');
  if (gd.status !== 0) return null;
  const top = ask('--show-toplevel');
  return {
    gitDir: gd.stdout.trim(),
    commonDir: fs.realpathSync.native(path.resolve(dir, ask('--git-common-dir').stdout.trim())),
    top: top.status === 0 ? fs.realpathSync.native(top.stdout.trim()) : null,
  };
}

function lookups(e, cwd, args) {
  const trace = path.join(e.base, 'trace');
  fs.rmSync(trace, { force: true });
  e.run(args, { cwd, env: { GIT_TRACE: trace } });
  const calls = (fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : '').split('\n').filter((l) => /built-in: git rev-parse/.test(l));
  return {
    together: calls.filter((l) => /--absolute-git-dir --git-common-dir --show-toplevel/.test(l)).length,
    alone: calls.filter((l) => /--absolute-git-dir|--git-common-dir|--show-toplevel/.test(l) && !/--absolute-git-dir --git-common-dir --show-toplevel/.test(l)).length,
  };
}

test('the record is found as before from a checkout, its folders, a linked checkout and a topic folder outside git, with spaces and Polish letters in the names', withEnv({ name: 'mój projekt' }, (e) => {
  const repo = e.dir;
  const root = record(repo);
  const deep = path.join(repo, 'zadania na dziś', 'źródła');
  fs.mkdirSync(deep, { recursive: true });
  assert.deepEqual(found(repo), { root, how: 'parent' });
  assert.deepEqual(found(deep), { root, how: 'parent' });
  assert.deepEqual(found(path.join(repo, '.git')), { root, how: 'parent' });

  const linked = path.join(e.base, 'gałąź robocza');
  git(repo, 'worktree', 'add', '-q', linked, '-b', 'side');
  fs.mkdirSync(path.join(linked, 'pod folder'));
  assert.deepEqual(found(linked), { root, how: 'main checkout' });
  assert.deepEqual(found(path.join(linked, 'pod folder')), { root, how: 'main checkout' });

  const pointed = path.join(e.base, 'wskazany');
  git(repo, 'worktree', 'add', '-q', pointed, '-b', 'pointed');
  const elsewhere = record(path.join(e.base, 'inna tablica'));
  writeRootPointer(pointed, elsewhere);
  assert.deepEqual(found(pointed), { root: elsewhere, how: 'minions-root' });
  writeRootPointer(repo, elsewhere);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'minions-root')), false);
  assert.deepEqual(found(repo), { root, how: 'parent' });

  const topic = path.join(e.base, 'Topics', '2026.12.05 - Łódź i Kraków');
  const topicRoot = record(topic);
  fs.mkdirSync(path.join(topic, 'notatki ż'));
  assert.deepEqual(found(path.join(topic, 'notatki ż')), { root: topicRoot, how: 'parent' });
  assert.equal(found(path.join(e.base, 'Topics')), null);

  for (const dir of [repo, deep, path.join(repo, '.git'), linked, pointed, topic, e.base]) assert.deepEqual(place(dir), separately(dir), dir);
}));

test('a record kept in git is found in the main checkout from the same folder of a linked checkout', withEnv({ name: 'Workspace z ąę' }, (e) => {
  const topic = sharedRecord(e.dir, path.join(e.dir, 'Topics', 'temat ó'));
  const linked = path.join(e.base, 'kopia robocza');
  git(e.dir, 'worktree', 'add', '-q', linked, '-b', 'side');
  assert.deepEqual(found(path.join(linked, 'Topics', 'temat ó')), { root: topic, how: 'main checkout' });
  assert.deepEqual(found(path.join(e.dir, 'Topics', 'temat ó')), { root: topic, how: 'parent' });
}));

test('init in a working copy whose main checkout has the board at the same place is refused, writes nothing and names the board in force', withEnv({ name: 'repo z ą' }, (e) => {
  const init = (...more) => ['init', 'a trial', '--words', 'go', ...more];
  const copy = (name) => {
    const dir = path.join(e.base, name);
    git(e.dir, 'worktree', 'add', '-q', dir, '-b', name);
    return fs.realpathSync.native(dir);
  };
  const refused = (r, dir, board) => {
    assert.equal(r.code, 1, r.all);
    assert.ok(r.err.includes(`the board in force here is ${board}; nothing is written\n`), r.err);
    assert.match(r.err, /^do: .*throwaway board.*temporary folder.*--root <folder>$/m);
    assert.ok(!fs.existsSync(path.join(dir, '.minions')), dir);
  };

  const free = copy('free');
  e.ok(init(), { cwd: free });
  assert.deepEqual(found(free), { root: free, how: 'parent' });

  const root = fs.realpathSync.native(e.dir);
  e.ok(['init', 'the board', '--words', 'go']);
  const linked = copy('linked');
  refused(e.run(init(), { cwd: linked }), linked, root);
  refused(e.run(init('--root', linked), { cwd: e.base }), linked, root);
  refused(e.run(init('--shared'), { cwd: linked }), linked, root);

  const topic = path.join('Topics', 'temat ó');
  fs.mkdirSync(path.join(e.dir, topic), { recursive: true });
  e.ok(init(), { cwd: path.join(e.dir, topic) });
  refused(e.run(init('--root', path.join(linked, topic)), { cwd: e.base }), path.join(linked, topic), path.join(root, topic));
  fs.mkdirSync(path.join(linked, 'another topic'));
  e.ok(init(), { cwd: path.join(linked, 'another topic') });

  const pointed = copy('pointed');
  const elsewhere = record(path.join(e.base, 'elsewhere'));
  writeRootPointer(pointed, elsewhere);
  refused(e.run(init(), { cwd: pointed }), pointed, elsewhere);

  const again = e.run(init());
  assert.ok(again.err.includes(`a record exists at ${path.join(root, '.minions')}`), again.err);
}));

test('a command finds its place with no start of git in a checkout, in a linked checkout and in a folder outside git, and with one where only git can tell', withEnv({ name: 'repo z ą' }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const linked = path.join(e.base, 'linked ż');
  git(e.dir, 'worktree', 'add', '-q', linked, '-b', 'side');
  fs.mkdirSync(path.join(e.dir, 'sub dir'));
  const outside = path.join(e.base, 'outside git');
  fs.mkdirSync(outside);
  e.ok(['init', 'g', '--words', 'go'], { cwd: outside });
  for (const cwd of [e.dir, path.join(e.dir, 'sub dir'), linked, outside]) {
    assert.deepEqual(lookups(e, cwd, ['list']), { together: 0, alone: 0 }, cwd);
  }
  assert.deepEqual(lookups(e, path.join(e.dir, '.git'), ['list']), { together: 1, alone: 0 });
}));

test('HEAD, its branch and the commit of a branch are the ones git names, with branches in files of their own, packed, in a linked checkout, detached and not there', withEnv({}, (e) => {
  const linked = path.join(e.base, 'linked');
  const more = (dir) => git(dir, 'commit', '-q', '--allow-empty', '-m', 'more');
  const asGit = (dir) => {
    forgetAnswers();
    const named = (ref) => git(dir, 'for-each-ref', '--format=%(objectname)', ref) || null;
    assert.deepEqual([head(dir), currentBranch(dir) ?? 'HEAD'], git(dir, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD').split('\n'));
    for (const ref of ['refs/heads/main', 'refs/heads/side/a', 'refs/heads/gone']) assert.equal(revParse(dir, ref), named(ref), ref);
  };
  more(e.dir);
  git(e.dir, 'branch', 'gone');
  git(e.dir, 'worktree', 'add', '-q', linked, '-b', 'side/a', 'HEAD~1');
  asGit(e.dir);
  asGit(linked);
  git(e.dir, 'pack-refs', '--all');
  more(linked);
  asGit(e.dir);
  asGit(linked);
  git(e.dir, 'checkout', '-q', '--detach', 'HEAD~1');
  git(e.dir, 'branch', '-q', '-D', 'gone');
  asGit(e.dir);
}));

test('a checkout made in a folder, by this process or another, is seen at once', withEnv({}, (e) => {
  const inner = path.join(e.dir, 'inner');
  fs.mkdirSync(inner);
  assert.equal(place(inner).top, e.dir);
  toolGit(e.dir, ['worktree', 'add', '-q', inner, '-b', 'inner']);
  assert.equal(place(inner).top, inner);

  const later = path.join(e.dir, 'later');
  assert.equal(place(later), null);
  fs.mkdirSync(later);
  assert.equal(place(later).top, e.dir);

  const plain = path.join(e.base, 'plain');
  fs.mkdirSync(plain);
  assert.equal(place(plain), null);
  git(plain, 'init', '-q');
  new Ctx({ args: parseArgs([]), cwd: plain, env: {}, stdin: () => '', command: 'list' });
  assert.equal(place(plain).top, fs.realpathSync.native(plain));
}));
