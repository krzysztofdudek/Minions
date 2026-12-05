import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

const TOPIC = ['Topics', '2026.12.05 - Shared topic'];
const REL = [...TOPIC, '.minions'].join('/');
const ENV = { MINIONS_WORKTREES: undefined };

function at(e, dir) {
  return {
    run: (args) => e.run(args, { cwd: dir, env: ENV }),
    ok: (args) => e.ok(args, { cwd: dir, env: ENV }),
    json: (args) => e.json(args, { cwd: dir, env: ENV }),
  };
}

function identify(dir) {
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
}

function clone(origin, to) {
  git(path.dirname(origin), 'clone', '-q', origin, to);
  identify(to);
  return to;
}

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

function commit(dir, file, text, msg) {
  write(dir, file, text);
  git(dir, 'add', '--', file);
  git(dir, 'commit', '-q', '-m', msg, '--', file);
}

function world(e) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  commit(seed, 'notes.md', 'notes\n', 'notes');
  commit(seed, [...TOPIC, 'plan.md'].join('/'), 'plan\n', 'plan');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const one = clone(origin, path.join(e.base, 'one', 'Workspace'));
  const two = clone(origin, path.join(e.base, 'two', 'Workspace'));
  return { origin, one, two, a: at(e, path.join(one, ...TOPIC)), b: at(e, path.join(two, ...TOPIC)) };
}

function snapshot(dir, files) {
  const beside = ['--', '.', `:(exclude)${REL}`];
  return {
    status: git(dir, 'status', '--porcelain', '--untracked-files=all', ...beside),
    staged: git(dir, 'diff', '--cached', ...beside),
    unstaged: git(dir, 'diff', ...beside),
    files: Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])),
  };
}

const pathsOf = (dir, range) => git(dir, 'log', '--name-only', '--format=', range).split('\n').filter(Boolean);
const outside = (paths) => paths.filter((p) => !p.startsWith(REL + '/'));
const tipOf = (origin) => git(origin, 'rev-parse', 'main');

function sameBoard(a, b) {
  const [x, y] = [a, b].map((m) => {
    const s = m.json(['board']);
    delete s.at;
    delete s.board.root;
    for (const c of s.columns.doing) delete c.secs;
    return s;
  });
  assert.deepEqual(y, x);
}

test('sync commits only the record, pulls with a rebase and leaves staged, unstaged and untracked work beside the record as it was; it pushes only with the owner\'s words, and tries again when another clone pushed first', withEnv({ git: false }, (e) => {
  const { origin, one, two, a, b } = world(e);
  a.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  a.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const plan = [...TOPIC, 'plan.md'].join('/');
  write(one, plan, 'plan\nstaged line\n');
  git(one, 'add', '--', plan);
  write(one, plan, 'plan\nstaged line\nunstaged line\n');
  write(one, 'notes.md', 'notes\nunstaged\n');
  write(one, [...TOPIC, 'draft.md'].join('/'), 'not tracked\n');
  const files = [plan, 'notes.md', [...TOPIC, 'draft.md'].join('/')];
  const before = snapshot(one, files);
  commit(two, 'elsewhere.md', 'from two\n', 'two writes elsewhere');
  git(two, 'push', '-q');
  const head0 = git(one, 'rev-parse', 'HEAD');

  const first = a.ok(['sync']);
  assert.match(first, /^sync: record committed at [0-9a-f]{7} · pulled 1 commit from origin/m);
  assert.match(first, /1 record commit waits to be pushed to origin: pushing the record is the owner's \(.*set sync\.push true --words/);
  assert.deepEqual(snapshot(one, files), before);
  assert.deepEqual(outside(pathsOf(one, `origin/main..HEAD`)), []);
  assert.ok(pathsOf(one, 'origin/main..HEAD').some((p) => p.startsWith(`${REL}/events/`)));
  assert.equal(git(one, 'rev-list', '--count', `${head0}..HEAD`), '2');
  assert.equal(fs.readFileSync(path.join(one, 'elsewhere.md'), 'utf8'), 'from two\n');
  assert.notEqual(tipOf(origin), git(one, 'rev-parse', 'HEAD'));

  assert.match(a.run(['set', 'sync.push', 'true']).all, /owner's: it needs his exact words/);
  a.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  assert.match(a.ok(['sync']), /^sync: record committed at [0-9a-f]{7} · nothing to pull from origin · pushed to origin$/m);
  assert.equal(tipOf(origin), git(one, 'rev-parse', 'HEAD'));
  assert.deepEqual(snapshot(one, files), before);
  assert.deepEqual(outside(pathsOf(origin, `${head0}..main`)), ['elsewhere.md']);

  git(two, 'pull', '-q', '--no-rebase');
  const three = clone(origin, path.join(e.base, 'three', 'Workspace'));
  commit(three, 'race.md', 'three got there first\n', 'three pushes during the push of two');
  const hook = path.join(two, '.git', 'hooks', 'pre-push');
  const mark = path.join(e.base, 'raced');
  fs.writeFileSync(hook, `#!/bin/sh\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\nif [ ! -f "${mark.split(path.sep).join('/')}" ]; then : > "${mark.split(path.sep).join('/')}"; git -C "${three.split(path.sep).join('/')}" push -q origin main; fi\n`, { mode: 0o755 });
  b.ok(['add', 'from two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  const raced = b.ok(['sync']);
  assert.ok(fs.existsSync(mark), 'the race was run');
  assert.match(raced, /pulled 1 commit from origin · pushed to origin/);
  assert.equal(tipOf(origin), git(two, 'rev-parse', 'HEAD'));
  assert.equal(fs.readFileSync(path.join(two, 'race.md'), 'utf8'), 'three got there first\n');
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'main~1'), 'three pushes during the push of two');

  assert.match(a.ok(['sync']), /pulled 2 commits from origin · in step with origin/);
  assert.deepEqual(snapshot(one, files), before);
  sameBoard(a, b);
}));

test('two clones that filed a card under one number each read as one board after a sync, the second card renumbered the same way on both', withEnv({ git: false }, (e) => {
  const { one, two, a, b } = world(e);
  a.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  a.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  a.ok(['sync']);
  git(two, 'pull', '-q', '--no-rebase');
  a.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  b.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.equal(a.json(['show', '1']).title, 'card of one');
  assert.equal(b.json(['show', '1']).title, 'card of two');

  a.ok(['sync']);
  const second = b.ok(['sync']);
  assert.match(second, /^renumbered: 1 → 2$/m);
  assert.match(a.ok(['sync']), /pulled 2 commits from origin · in step with origin/);
  assert.equal(git(one, 'rev-parse', 'HEAD'), git(two, 'rev-parse', 'HEAD'));
  sameBoard(a, b);
  for (const m of [a, b]) {
    const titles = m.json(['list', 'cards']).cards.map((c) => [c.no, c.title]).sort((x, y) => x[0] - y[0]);
    assert.deepEqual(titles.map((t) => t[0]), [1, 2]);
    assert.doesNotMatch(m.ok(['next']), /renumber/);
  }
  assert.deepEqual(a.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['card of one', 'card of two']);
  assert.match(a.ok(['sync']), /^sync: nothing new in the record · nothing to pull from origin · in step with origin$/m);
}));

test('a pull that meets a conflict outside the record stops, leaves the repository as it found it and names the file; the digests and the page say the record stands unsynced and since when', withEnv({ git: false }, async (e) => {
  const { one, two, a } = world(e);
  a.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  a.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  a.ok(['sync']);
  git(two, 'pull', '-q', '--no-rebase');
  commit(two, 'notes.md', 'notes\nfrom two\n', 'two changes the notes');
  git(two, 'push', '-q');

  commit(one, 'notes.md', 'notes\nfrom one\n', 'one changes the notes too');
  a.ok(['add', 'waits', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const files = ['notes.md'];
  const head0 = git(one, 'rev-parse', 'HEAD');
  const before = snapshot(one, files);
  const stopped = a.run(['sync']);
  assert.notEqual(stopped.code, 0);
  assert.match(stopped.all, /sync stopped: the pull meets a conflict in notes\.md; the repository is as sync found it/);
  assert.match(stopped.all, /settle notes\.md in /);
  assert.equal(git(one, 'rev-parse', 'HEAD'), head0);
  assert.deepEqual(snapshot(one, files), before);
  assert.ok(git(one, 'status', '--porcelain').includes('.minions/events/'));

  const since = JSON.parse(fs.readFileSync(path.join(one, ...TOPIC, '.minions', 'local', 'sync.json'), 'utf8')).since;
  assert.match(since, /^\d{4}-\d\d-\d\dT/);
  assert.match(a.ok(['next']), new RegExp(`^record unsynced since ${since}: the pull meets a conflict in notes\\.md +→ .*sync$`, 'm'));
  assert.match(a.ok(['owner']), new RegExp(`^the record stands unsynced since ${since}: the pull meets a conflict in notes\\.md`, 'm'));
  assert.equal(a.json(['owner']).unsynced.since, since);
  await served(path.join(one, ...TOPIC), async (get) => {
    const state = JSON.parse((await get('state')).text);
    assert.deepEqual(state.board.unsynced, { since, why: 'the pull meets a conflict in notes.md', file: 'notes.md', at: state.board.unsynced.at });
  });

  assert.match(a.run(['sync']).all, /sync stopped/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(one, ...TOPIC, '.minions', 'local', 'sync.json'), 'utf8')).since, since);

  git(one, 'reset', '-q', '--keep', 'HEAD~1');
  assert.match(a.ok(['sync']), /^sync: record committed at [0-9a-f]{7} · pulled 1 commit from origin · pushed to origin$/m);
  assert.equal(fs.readFileSync(path.join(one, 'notes.md'), 'utf8'), 'notes\nfrom two\n');
  assert.doesNotMatch(a.ok(['next']), /unsynced/);
  assert.equal(a.json(['owner']).unsynced, null);
}));

test('a pull that would change a file with uncommitted work stops and names it, leaving every file as it was', withEnv({ git: false }, (e) => {
  const { one, two, a } = world(e);
  a.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  a.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  a.ok(['sync']);
  git(two, 'pull', '-q', '--no-rebase');
  commit(two, 'notes.md', 'notes\nfrom two\n', 'two changes the notes');
  git(two, 'push', '-q');
  write(one, 'notes.md', 'notes\nmine, not committed\n');
  a.ok(['add', 'waits', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const head0 = git(one, 'rev-parse', 'HEAD');
  const before = snapshot(one, ['notes.md']);
  const r = a.run(['sync']);
  assert.match(r.all, /sync stopped: the pull would change notes\.md that hold uncommitted work; the repository is as sync found it/);
  assert.equal(git(one, 'rev-parse', 'HEAD'), head0);
  assert.deepEqual(snapshot(one, ['notes.md']), before);
}));

test('sync refuses a local record and a branch that follows no remote branch', withEnv({ git: true }, (e) => {
  e.ok(['init', 'local board', '--words', 'go']);
  assert.match(e.run(['sync']).all, /the record is local: only a shared record travels through git/);
  const other = makeRepo(path.join(e.base, 'other'));
  const m = at(e, other);
  m.ok(['init', 'shared, no remote', '--shared', '--words', 'go']);
  assert.match(m.run(['sync']).all, /main in .* follows no remote branch/);
}));

async function served(root, fn) {
  const { server } = makeServer(root);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  try {
    await fn(get);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}
