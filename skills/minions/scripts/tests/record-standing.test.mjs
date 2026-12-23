import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git } from './helpers.mjs';
import { recordText } from './record.mjs';
import { PRESENT, at, clone, numbered, letPush } from './sync-kit.mjs';

function workspace(e, name, { remote = true } = {}) {
  const dir = makeRepo(path.join(e.base, name));
  const topic = path.join(dir, 'Topics', 'A topic');
  fs.mkdirSync(topic, { recursive: true });
  let origin = null;
  if (remote) {
    origin = path.join(e.base, `${name}.git`);
    git(e.base, 'init', '-q', '--bare', origin);
    git(dir, 'remote', 'add', 'origin', origin);
    git(dir, 'push', '-q', 'origin', 'main');
  }
  return { dir, origin, m: at(e, topic) };
}

test('init in a folder of a git repository that has a remote makes a shared board, and says so; --local keeps the record on this machine; a repository with no remote starts a local board', withEnv({ git: false }, (e) => {
  const shared = workspace(e, 'shared');
  const said = shared.m.ok(['init', 'a topic', '--words', 'go']);
  assert.match(said, /^record at .* \(shared\) · loop [0-9a-z]{6}$/m);
  assert.match(said, /^shared because .* has the remote origin: a board whose record stays on this machine alone is started with --local; if .* is a code repository the board changes, remove .*\.minions and start it again with --local, or start it in a workspace$/m);
  // the helper of this file takes entries off a new board by a write of its own, which no act sends
  if (PRESENT) shared.m.ok(['sync']);
  assert.equal(shared.m.json(['health']).record.kind, PRESENT ? 'shared' : 'unsynced');
  assert.equal(fs.readFileSync(path.join(shared.m.dir, '.minions', '.gitignore'), 'utf8'), `local/\n/${PRESENT ? 'record' : 'events'}/\n`);
  assert.ok(fs.existsSync(path.join(shared.m.dir, '.minions', 'loop')), 'the loop file other clones read the board from');

  const kept = workspace(e, 'kept');
  const out = kept.m.ok(['init', 'a topic', '--words', 'go', '--local']);
  assert.match(out, /^record at .* \(local\) · loop/m);
  assert.match(out, /^the record is local: .* share --words /m);
  assert.equal(kept.m.json(['health']).record.kind, 'local');
  assert.equal(fs.readFileSync(path.join(kept.m.dir, '.minions', '.gitignore'), 'utf8'), '*\n!people.json\n');

  const lone = workspace(e, 'lone', { remote: false });
  assert.match(lone.m.ok(['init', 'a topic', '--words', 'go']), /\(local\)/);
  assert.equal(lone.m.json(['health']).record.kind, 'local');

  const both = workspace(e, 'both');
  assert.match(both.m.run(['init', 'a topic', '--words', 'go', '--shared', '--local']).all, /--shared and --local contradict each other; nothing is written/);
  assert.equal(fs.existsSync(path.join(both.m.dir, '.minions')), false);
}));

test('init in a code repository with a remote makes no shared board there, writes nothing the repository tracks, and names the Workspace topic as where a shared board belongs', withEnv({ git: false }, (e) => {
  const code = workspace(e, 'code');
  const m = at(e, code.dir);
  const said = m.ok(['init', 'the product', '--words', 'go']);
  assert.match(said, /^record at .* \(local\) · loop [0-9a-z]{6}$/m);
  assert.match(said, /^local, though .* has the remote origin: a board at the top of a repository works on that repository, and a board never becomes shared inside a code repository; a shared board lies in the Workspace topic of its product \(a folder such as Topics\/<product> in the workspace repository\), started there with minions init and pointed at this repository with minions repo add <name> .*$/m);
  assert.doesNotMatch(said, /^shared because/m);
  assert.equal(m.json(['health']).record.kind, 'local');
  assert.equal(fs.readFileSync(path.join(code.dir, '.minions', '.gitignore'), 'utf8'), '*\n!people.json\n');
  assert.equal(fs.existsSync(path.join(code.dir, '.minions', 'loop')), false, 'no loop file for other clones to read the board from');
  assert.equal(git(code.dir, 'status', '--porcelain', '--untracked-files=all'), '', 'the repository sees nothing new');
}));

test('next and health say when the record is local, never synced or has record commits not pushed, each with the command that changes it, and say nothing once it is pushed', withEnv({ git: false }, (e) => {
  const w = workspace(e, 'ws', { remote: false });
  w.m.ok(['init', 'a topic', '--words', 'go']);
  const local = /^record: local, on this machine alone: no other machine sees this board {5}→ minions share --words "<the owner's exact words>"$/m;
  assert.match(w.m.ok(['next']), local);
  assert.match(w.m.ok(['health']), /^record: local, on this machine alone: no other machine sees this board {3}→ minions share --words "<the owner's exact words>"$/m);
  const kept = w.m.json(['health']).record;
  assert.equal(kept.kind, 'local');
  assert.match(kept.move, /share --words "<the owner's exact words>"$/);
  assert.match(kept.text, /^local, on this machine alone/);

  const origin = path.join(e.base, 'ws.git');
  git(e.base, 'init', '-q', '--bare', origin);
  git(w.dir, 'remote', 'add', 'origin', origin);
  w.m.ok(['share', '--words', 'share it']);
  if (PRESENT) {
    assert.doesNotMatch(w.m.ok(['next']), /^record:/m);
    fs.renameSync(origin, `${origin}.away`);
    w.m.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
    assert.match(w.m.ok(['next']), /^record: shared, with 1 act that waits on this machine for origin: other machines do not see it {5}→ minions sync$/m);
    assert.match(w.m.ok(['health']), /^record: shared, with 1 act that waits on this machine for origin: other machines do not see it {3}→ minions sync$/m);
  } else {
    assert.match(w.m.ok(['next']), /^record: shared, never synced on this machine: origin holds nothing of what was written here {5}→ minions sync, then minions set sync\.push true --words "<the owner's exact words>"$/m);
    git(w.dir, 'add', '--', 'Topics');
    git(w.dir, 'commit', '-q', '-m', 'the board');
    w.m.ok(['sync']);
    assert.match(w.m.ok(['next']), /^record: shared, with 1 record commit not pushed to origin: other machines do not see it {5}→ minions set sync\.push true --words "<the owner's exact words>"$/m);
    assert.match(w.m.ok(['health']), /^record: shared, with 1 record commit not pushed to origin: other machines do not see it {3}→ minions set sync\.push true/m);
  }
  const waiting = w.m.json(['health']).record;
  assert.equal(waiting.level, 'warn');
  assert.equal(waiting.kind, 'unpushed');
  assert.equal(waiting.value, 1);
  assert.match(waiting.move, PRESENT ? /sync$/ : /set sync\.push true --words "<the owner's exact words>"$/);
  if (PRESENT) fs.renameSync(`${origin}.away`, origin);

  letPush(w.m);
  w.m.ok(['sync']);
  assert.doesNotMatch(w.m.ok(['next']), /^record:/m);
  assert.match(w.m.ok(['health']), PRESENT ? /^record: shared through origin: every act is there {3}→ minions sync$/m : /^record: shared through origin: no record commit waits to be pushed {3}→ minions sync$/m);
  const pushed = w.m.json(['health']).record;
  assert.equal(pushed.level, 'ok');
  assert.equal(pushed.move, null);
}));

test('share makes an existing local board shared with the owner\'s words, keeping every card, event and number, and another clone reads the same board after a sync', withEnv({ git: false }, (e) => {
  const one = workspace(e, 'one');
  one.m.ok(['init', 'a topic', '--words', 'go', '--local']);
  one.m.ok(['add', 'first', '--c', 'it works', '--words', 'w']);
  one.m.ok(['add', 'second', '--c', 'it works', '--words', 'w']);
  one.m.ok(['decide', 'cards are short', '--scope', 'all', '--words', 'w']);
  one.m.ok(['drop', '1', '--why', 'not needed', '--words', 'w']);
  one.m.ok(['add', 'third', '--c', 'it works', '--words', 'w']);
  const before = one.m.json(['list', 'cards']).cards.map((c) => `${c.no} ${c.title} ${c.column}`);
  const lines = recordText(one.m.dir);

  assert.match(one.m.run(['sync']).all, /the record is local: only a shared record travels through git[\s\S]*share --words/);
  assert.match(one.m.run(['share']).all, /sharing the record is the owner's: it needs his exact words/);
  assert.equal(one.m.json(['health']).record.kind, 'local', 'nothing is written without his words');

  const said = one.m.ok(['share', '--words', 'share this board']);
  assert.match(said, /^record at .* is shared now · loop [0-9a-z]{6} · it keeps all \d+ events and every number \(3 cards, 0 batches, 1 decision\)$/m);
  assert.match(said, PRESENT ? /^it is on the branch minions-board\/[0-9a-z]{6} of origin now, and every act goes there when it is made/m : /commit .*\.minions there once/);
  assert.ok(recordText(one.m.dir).startsWith(lines), 'every event stays as it was, the share is added after them');
  assert.equal(one.m.json(['health']).record.kind, PRESENT ? 'shared' : 'unsynced');
  assert.deepEqual(one.m.json(['list', 'cards']).cards.map((c) => `${c.no} ${c.title} ${c.column}`), before);
  assert.match(one.m.run(['share', '--words', 'again']).all, /the record is shared already; nothing is written/);
  assert.match(one.m.ok(['filed', '--words', 'share this board']), /^"share this board" · [\s\S]*record shared: it travels to the other machines$/m);

  git(one.dir, 'add', '--', 'Topics');
  git(one.dir, 'commit', '-q', '-m', 'the board');
  git(one.dir, 'push', '-q', 'origin', 'main');
  letPush(one.m);
  one.m.ok(['sync']);
  const two = clone(one.origin, path.join(e.base, 'two'));
  const m2 = at(e, path.join(two, 'Topics', 'A topic'));
  m2.ok(['sync']);
  assert.deepEqual(numbered(m2), numbered(one.m));
  assert.equal(m2.json(['show', '2']).title, 'second');
  m2.ok(['add', 'fourth', '--c', 'it works', '--words', 'w']);
  m2.ok(['sync']);
  one.m.ok(['sync']);
  assert.ok(numbered(one.m).includes('4 fourth'), `the clone that shared the board still numbers the cards: ${numbered(one.m).join(', ')}`);
}));

test('share refuses a record in no repository, in a repository with no remote, and in a repository the board works on, and writes nothing', withEnv({ git: false }, (e) => {
  const loose = path.join(e.base, 'loose');
  fs.mkdirSync(loose);
  const m = at(e, loose);
  m.ok(['init', 'a topic', '--words', 'go']);
  assert.match(m.run(['share', '--words', 'share it']).all, /is in no git repository, and a shared record travels through the repository its folder is in; nothing is written/);
  assert.equal(m.json(['health']).record.kind, 'local');

  const w = workspace(e, 'ws', { remote: false });
  w.m.ok(['init', 'a topic', '--words', 'go']);
  assert.match(w.m.run(['share', '--words', 'share it']).all, /has no remote to carry the record through; nothing is written/);
  assert.equal(fs.existsSync(path.join(w.m.dir, '.minions', 'loop')), false);

  const code = workspace(e, 'code');
  code.m.ok(['init', 'a topic', '--words', 'go', '--local']);
  code.m.ok(['repo', 'add', 'shop', code.dir]);
  assert.match(code.m.run(['share', '--words', 'share it']).all, /the repository shop the board works on, and a repository the board works on never carries its record; nothing is written/);
  assert.equal(code.m.json(['health']).record.kind, 'local');

  const shop = workspace(e, 'shop');
  const own = at(e, shop.dir);
  assert.match(own.ok(['init', 'the shop', '--words', 'go', '--local']), /^the record is local: .* it stays local, because it sits in .*shop, the repository shop the board works on, and a repository the board works on never carries its record$/m);
  const clean = git(shop.dir, 'status', '--porcelain', '--untracked-files=all');
  assert.equal(clean, '', 'a local board leaves its code repository clean');
  assert.doesNotMatch(own.ok(['next']), /^record:/m, 'next offers no share for a board in the code repository its cards land in');
  const h = own.json(['health']).record;
  assert.equal(h.kind, 'local');
  assert.equal(h.move, null);
  assert.match(h.text, /^local, on this machine alone: it sits in .*shop, the repository shop the board works on, which never carries its record$/);
  assert.doesNotMatch(own.ok(['health']), /share --words/);
  assert.match(own.run(['share', '--words', 'share it']).all, /the record sits in .*shop, the repository shop the board works on, and a repository the board works on never carries its record; nothing is written/);
  assert.equal(git(shop.dir, 'status', '--porcelain', '--untracked-files=all'), clean, 'and share leaves it clean');
  assert.equal(own.json(['health']).record.kind, 'local');
}));
