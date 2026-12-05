import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, SCRIPT } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { makeHub } from '../lib/hub.mjs';

const TOPIC = ['Topics', '2026.12.05 - Shared topic'];
const ENV = { MINIONS_WORKTREES: undefined };

function at(e, dir) {
  return {
    dir,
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

function world(e, clones = ['one', 'two']) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  commit(seed, 'notes.md', 'notes\n', 'notes');
  commit(seed, [...TOPIC, 'plan.md'].join('/'), 'plan\n', 'plan');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const w = { origin };
  for (const name of clones) {
    const dir = clone(origin, path.join(e.base, name, 'Workspace'));
    w[name] = { dir, m: at(e, path.join(dir, ...TOPIC)) };
  }
  const [first, ...rest] = clones.map((n) => w[n]);
  first.m.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  git(first.dir, 'add', '--', TOPIC.join('/'));
  git(first.dir, 'commit', '-q', '-m', 'the board');
  git(first.dir, 'push', '-q');
  for (const c of rest) git(c.dir, 'pull', '-q', '--no-rebase');
  w.line = `minions-record/${first.m.json(['board']).board.loop}`;
  return w;
}

function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.name === '.git' || (ent.name === 'local' && path.basename(d) === '.minions')) continue;
      if (ent.isDirectory()) walk(p);
      else out[path.relative(dir, p).split(path.sep).join('/')] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

function snapshot(dir) {
  return {
    head: git(dir, 'rev-parse', 'HEAD'),
    branches: git(dir, 'for-each-ref', 'refs/heads'),
    status: git(dir, 'status', '--porcelain', '--untracked-files=all'),
    staged: git(dir, 'diff', '--cached'),
    unstaged: git(dir, 'diff'),
    files: tree(dir),
  };
}

const remoteTip = (origin, line) => {
  try {
    return git(origin, 'rev-parse', '--verify', '-q', `refs/heads/${line}`);
  } catch {
    return null;
  }
};
const lineFiles = (dir, ref) => git(dir, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean);

function sameBoard(...ms) {
  const [x, ...ys] = ms.map((m) => {
    const s = m.json(['board']);
    delete s.at;
    delete s.board.root;
    for (const c of s.columns.doing) delete c.secs;
    delete s.health.side_work;
    return s;
  });
  for (const y of ys) assert.deepEqual(y, x);
}

test('sync carries the record on a line of its own and never touches the working copy: committed and fetched always, pushed only with the owner\'s words, pushed again when another clone pushed first', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two', 'three']);
  const { one, two, three, origin, line } = w;
  one.m.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const plan = [...TOPIC, 'plan.md'].join('/');
  write(one.dir, plan, 'plan\nstaged line\n');
  git(one.dir, 'add', '--', plan);
  write(one.dir, plan, 'plan\nstaged line\nunstaged line\n');
  write(one.dir, 'notes.md', 'notes\nunstaged\n');
  write(one.dir, [...TOPIC, 'draft.md'].join('/'), 'not tracked\n');
  commit(one.dir, 'mine.md', 'a commit of my own, not pushed\n', 'mine');
  commit(two.dir, 'notes.md', 'notes\nfrom two\n', 'two writes the notes');
  git(two.dir, 'push', '-q');
  const before = snapshot(one.dir);

  const first = one.m.ok(['sync']);
  assert.match(first, new RegExp(`^sync: record committed on ${line} at [0-9a-f]{7} · nothing new from origin$`, 'm'));
  assert.match(first, new RegExp(`^1 record commit on ${line} waits to be pushed to origin: pushing the record is the owner's \\(.*set sync\\.push true --words`, 'm'));
  assert.deepEqual(snapshot(one.dir), before);
  assert.equal(remoteTip(origin, line), null);
  const writerOne = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  assert.deepEqual(lineFiles(one.dir, `refs/${line}`), [`events/${writerOne}.jsonl`]);

  assert.match(one.m.run(['set', 'sync.push', 'true']).all, /owner's: it needs his exact words/);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  const second = one.m.ok(['sync']);
  assert.match(second, /· nothing new from origin · pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(one.dir, 'rev-parse', `refs/${line}`));
  assert.equal(git(origin, 'rev-parse', 'main'), git(two.dir, 'rev-parse', 'HEAD'));
  const before2 = snapshot(one.dir);

  const hook = path.join(two.dir, '.git', 'hooks', 'pre-push');
  const mark = path.join(e.base, 'raced');
  const slash = (p) => p.split(path.sep).join('/');
  three.m.ok(['add', 'from three', '--c', '[run] there', '--area', 'c', '--words', 'w']);
  fs.writeFileSync(hook, `#!/bin/sh\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\nif [ ! -f "${slash(mark)}" ]; then : > "${slash(mark)}"; cd "${slash(three.m.dir)}" && "${slash(process.execPath)}" "${slash(SCRIPT)}" sync >/dev/null; fi\n`, { mode: 0o755 });
  two.m.ok(['add', 'from two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  const twoBefore = snapshot(two.dir);
  const raced = two.m.ok(['sync']);
  assert.ok(fs.existsSync(mark), 'three pushed while two was pushing');
  assert.match(raced, /took in \d+ commits? from origin · pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(two.dir, 'rev-parse', `refs/${line}`));
  assert.equal(lineFiles(two.dir, `refs/${line}`).length, 3);
  const writerTwo = fs.readFileSync(path.join(two.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const own = [...TOPIC, '.minions', 'events', `${writerTwo}.jsonl`].join('/');
  assert.match(raced, /^renumbered: /m);
  const twoAfter = snapshot(two.dir);
  assert.ok(twoAfter.files[own].startsWith(twoBefore.files[own]), 'sync only appends its renumbering to the clone\'s own event file');
  delete twoAfter.files[own];
  delete twoBefore.files[own];
  assert.deepEqual(twoAfter, twoBefore);

  assert.match(one.m.ok(['sync']), /took in \d+ commits? from origin · in step with origin$/m);
  three.m.ok(['sync']);
  assert.deepEqual(snapshot(one.dir), before2);
  sameBoard(one.m, two.m, three.m);
  assert.deepEqual(one.m.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['from one', 'from three', 'from two']);
}));

test('two clones that filed a card under one number read as one board after a sync, each card with a number of its own and the same on both', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  one.m.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  two.m.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.equal(one.m.json(['show', '1']).title, 'card of one');
  assert.equal(two.m.json(['show', '1']).title, 'card of two');

  one.m.ok(['sync']);
  assert.match(two.m.ok(['sync']), /^renumbered: 1 → 2$/m);
  one.m.ok(['sync']);
  sameBoard(one.m, two.m);
  for (const m of [one.m, two.m]) {
    assert.deepEqual(m.json(['list', 'cards']).cards.map((c) => c.no).sort(), [1, 2]);
    assert.doesNotMatch(m.ok(['next']), /renumber/);
  }
  assert.deepEqual(one.m.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['card of one', 'card of two']);
  assert.match(one.m.ok(['sync']), /^sync: nothing new in the record · nothing new from origin · in step with origin$/m);
}));

test('two clones that wrote one file differently stop the sync loudly with the file named; the digests and the page say the record stands unsynced and since when', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  fs.copyFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), path.join(two.m.dir, '.minions', 'local', 'writer'));
  const writer = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  one.m.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  two.m.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  one.m.ok(['sync']);
  const before = snapshot(two.dir);
  const stopped = two.m.run(['sync']);
  assert.notEqual(stopped.code, 0);
  const file = `events/${writer}.jsonl`;
  assert.match(stopped.all, new RegExp(`sync stopped: two clones wrote ${file} differently; the working copy of .* is untouched`));
  assert.match(stopped.all, /two clones of the record share one writer id/);
  assert.deepEqual(snapshot(two.dir), before);

  const state = () => JSON.parse(fs.readFileSync(path.join(two.m.dir, '.minions', 'local', 'sync.json'), 'utf8'));
  const since = state().since;
  assert.match(since, /^\d{4}-\d\d-\d\dT/);
  const why = `two clones wrote ${file} differently`;
  assert.match(two.m.ok(['next']), new RegExp(`^record unsynced since ${since}: ${why} +→ .*sync$`, 'm'));
  assert.match(two.m.ok(['owner']), new RegExp(`^the record stands unsynced since ${since}: ${why}`, 'm'));
  assert.equal(two.m.json(['owner']).unsynced.since, since);
  await served(two.m.dir, async (get) => {
    const s = JSON.parse((await get('state')).text);
    assert.deepEqual(s.board.unsynced, { since, why, file, at: s.board.unsynced.at });
  });
  assert.match(two.m.run(['sync']).all, /sync stopped/);
  assert.equal(state().since, since);
}));

test('a sync that cannot reach the remote stands unsynced until one goes through', withEnv({ git: false }, (e) => {
  const { one, origin } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  fs.renameSync(origin, origin + '.away');
  assert.match(one.m.run(['sync']).all, /sync stopped: fetching minions-record\/\w+ from origin failed/);
  assert.match(one.m.ok(['next']), /^record unsynced since /m);
  fs.renameSync(origin + '.away', origin);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
  assert.equal(one.m.json(['owner']).unsynced, null);
}));

test('another session that stashes its own work rolls the clone\'s event file back: the board keeps every event, new events take fresh ids, and sync goes on', withEnv({ git: false }, (e) => {
  const { one, two, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'filed before the stash', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['sync']);
  write(one.dir, 'notes.md', 'another session\'s half-done note\n');
  git(one.dir, 'add', 'notes.md');
  git(one.dir, 'stash', 'push', '-q', '-m', 'another session puts its work aside');
  const writer = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const folder = path.join(one.m.dir, '.minions', 'events', `${writer}.jsonl`);
  assert.doesNotMatch(fs.readFileSync(folder, 'utf8'), /filed before the stash/);
  const titles = () => one.m.json(['list', 'cards']).cards.map((c) => c.title).sort();
  assert.deepEqual(titles(), ['filed before the stash']);
  one.m.ok(['add', 'filed after the stash', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  const onLine = git(one.dir, 'show', `refs/${line}:events/${writer}.jsonl`).split('\n').map((l) => JSON.parse(l).id);
  assert.equal(new Set(onLine).size, onLine.length, 'no id is used twice');
  assert.deepEqual(titles(), ['filed after the stash', 'filed before the stash']);
  two.m.ok(['sync']);
  assert.deepEqual(two.m.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['filed after the stash', 'filed before the stash']);
  git(one.dir, 'checkout', '-q', '--', '.');
  git(one.dir, 'stash', 'pop', '-q');
  assert.equal(fs.readFileSync(path.join(one.dir, 'notes.md'), 'utf8'), 'another session\'s half-done note\n');
}));

test('the hub runs sync for the shared boards it holds, on the period it is given, so a clone sees what another one filed', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  e.ok(['hub', 'find', 'add', path.join(e.base, 'two', 'Workspace', 'Topics', '*')], { cwd: e.base, env: ENV });
  const { server } = makeHub({ env: e.env(ENV), syncEvery: 300 });
  try {
    one.m.ok(['add', 'filed on one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
    one.m.ok(['sync']);
    const seen = () => two.m.json(['list', 'cards']).cards.map((c) => c.title);
    const until = Date.now() + 20000;
    while (!seen().includes('filed on one') && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(seen(), ['filed on one']);
    assert.equal(git(two.dir, 'status', '--porcelain'), '');
  } finally {
    server.close();
  }
}));

test('sync refuses a local record and a repository with no remote', withEnv({ git: true }, (e) => {
  e.ok(['init', 'local board', '--words', 'go']);
  assert.match(e.run(['sync']).all, /the record is local: only a shared record travels through git/);
  const other = makeRepo(path.join(e.base, 'other'));
  const m = at(e, other);
  m.ok(['init', 'shared, no remote', '--shared', '--words', 'go']);
  assert.match(m.run(['sync']).all, /has no remote to carry the record through/);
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
