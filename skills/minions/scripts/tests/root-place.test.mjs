import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, git, makeRepo, commitFile, SCRIPT } from './helpers.mjs';
import { locateRoot } from '../lib/root.mjs';
import { place, git as toolGit, writeRootPointer } from '../lib/git.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

function record(dir) {
  fs.mkdirSync(path.join(dir, '.minions', 'events'), { recursive: true });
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
  const calls = fs.readFileSync(trace, 'utf8').split('\n').filter((l) => /built-in: git rev-parse/.test(l));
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

test('a command finds its place with one git call in a checkout and in a linked checkout', withEnv({ name: 'repo z ą' }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const linked = path.join(e.base, 'linked ż');
  git(e.dir, 'worktree', 'add', '-q', linked, '-b', 'side');
  fs.mkdirSync(path.join(e.dir, 'sub dir'));
  for (const cwd of [e.dir, path.join(e.dir, 'sub dir'), linked]) {
    assert.deepEqual(lookups(e, cwd, ['list']), { together: 1, alone: 0 }, cwd);
  }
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
