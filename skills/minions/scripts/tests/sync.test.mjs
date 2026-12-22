import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, git, SCRIPT, boardOf } from './helpers.mjs';
import { TOPIC, at, clone, write, commit, world, snapshot, remoteTip, lineFiles, sameBoard, numbered, served } from './sync-kit.mjs';

test('sync carries the record on a line of its own and never touches the working copy: committed and fetched always, pushed only with the owner\'s words, pushed again when another clone pushed first', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two', 'three'], { join: false });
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
  two.m.ok(['sync']);
  three.m.ok(['sync']);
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
  assert.doesNotMatch(raced, /^(re)?numbered: /m);
  assert.deepEqual(snapshot(two.dir), twoBefore);

  const ownOne = [...TOPIC, '.minions', 'events', `${writerOne}.jsonl`].join('/');
  const back = one.m.ok(['sync']);
  assert.match(back, /took in \d+ commits? from origin · pushed to origin$/m);
  assert.match(back, /^numbered: (.+)-1 → 2, \1-1001 → 3$/m);
  const oneAfter = snapshot(one.dir);
  assert.ok(oneAfter.files[ownOne].startsWith(before2.files[ownOne]), 'sync only appends the numbers it gives to the clone\'s own event file');
  for (const s of [oneAfter, before2]) {
    delete s.files[ownOne];
    s.unstaged = git(one.dir, 'diff', '--name-only').split('\n').filter((f) => f !== ownOne);
  }
  assert.deepEqual(oneAfter, before2);
  two.m.ok(['sync']);
  three.m.ok(['sync']);
  sameBoard(one.m, two.m, three.m);
  const cards = one.m.json(['list', 'cards']).cards;
  assert.deepEqual(cards.map((c) => c.title).sort(), ['from one', 'from three', 'from two']);
  assert.equal(cards.find((c) => c.title === 'from one').no, 1);
  assert.deepEqual(cards.map((c) => c.no).sort(), [1, 2, 3]);
}));

test('a tag or series named like a card label (phase-2) is still a tag where no card carries that label', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'a card', '--c', '[see] it shows', '--area', 'a', '--tag', 'phase-2', '--words', 'w']);
  e.ok(['tag', 'phase-2', '--title', 'the second phase', '--c', '[owner] the owner likes it', '--words', 'w']);
  e.ok(['tick', 'phase-2', '--words', 'it is fine']);
  e.ok(['decide', 'hold the old style until the second phase is done', '--scope', 'area:a', '--until', 'phase-2', '--words', 'w']);
  assert.match(e.run(['show', 'phase-2']).all, /there is no card phase-2/);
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
    const s = await boardOf(async () => JSON.parse((await get('state')).text));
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

test('a git failure the sync did not expect stops it as unsynced, says what git said, and the next sync goes through', withEnv({ git: false }, (e) => {
  const { one, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const lock = path.join(one.dir, '.git', 'refs', ...line.split('/')) + '.lock';
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, '');
  const r = one.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /sync stopped: git failed: .*lock/);
  assert.doesNotMatch(r.all, /internal error/);
  assert.match(one.m.ok(['next']), /^record unsynced since .*git failed/m);
  fs.rmSync(lock);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
}));

test('syncs of one clone started at the same moment run one after another and all go through', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const env = e.env({});
  delete env.MINIONS_WORKTREES;
  const sync = (dir) => new Promise((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, 'sync'], { cwd: dir, env });
    let all = '';
    c.stdout.on('data', (d) => (all += d));
    c.stderr.on('data', (d) => (all += d));
    c.on('close', (code) => resolve({ code, all }));
  });
  for (let round = 0; round < 3; round++) {
    one.m.ok(['add', `one ${round}`, '--c', '[run] there', '--area', 'a', '--words', 'w']);
    two.m.ok(['add', `two ${round}`, '--c', '[run] there', '--area', 'b', '--words', 'w']);
    const rs = await Promise.all([sync(one.m.dir), sync(one.m.dir), sync(two.m.dir), sync(two.m.dir)]);
    for (const r of rs) assert.equal(r.code, 0, r.all);
  }
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  sameBoard(one.m, two.m);
  assert.equal(one.m.json(['list', 'cards']).cards.length, 6);
}));

test('a sync leaves the repository\'s record of its last fetch as another session\'s fetch left it', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['sync']);
  git(two.dir, 'fetch', '-q', 'origin', 'main');
  const file = path.join(two.dir, '.git', 'FETCH_HEAD');
  const before = fs.readFileSync(file, 'utf8');
  assert.match(two.m.ok(['sync']), /took in/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
}));

test('another session that stashes its own work rolls the clone\'s event file back: the board keeps every event, new events take fresh ids, and sync goes on', withEnv({ git: false }, (e) => {
  const { one, two, line } = world(e, ['one', 'two'], { tracked: true });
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

test('sync refuses a local record and a repository with no remote', withEnv({ git: true }, (e) => {
  e.ok(['init', 'local board', '--words', 'go']);
  assert.match(e.run(['sync']).all, /the record is local: only a shared record travels through git/);
  const other = makeRepo(path.join(e.base, 'other'));
  const topic = path.join(other, 'Topics', 'A topic');
  fs.mkdirSync(topic, { recursive: true });
  const m = at(e, topic);
  m.ok(['init', 'shared, no remote', '--shared', '--words', 'go']);
  assert.match(m.run(['sync']).all, /has no remote to carry the record through/);
}));

test('sync pushes nothing through a repository that holds no commit of the record folder, as a code repository the board lands in, and goes on once a workspace commits it', withEnv({ git: false }, (e) => {
  const dir = makeRepo(path.join(e.base, 'work'));
  const origin = path.join(e.base, 'work.git');
  git(e.base, 'clone', '-q', '--bare', dir, origin);
  git(dir, 'remote', 'add', 'origin', origin);
  const topic = path.join(dir, 'Topics', 'A topic');
  fs.mkdirSync(topic, { recursive: true });
  const m = at(e, topic);
  m.ok(['init', 'shared in a folder', '--shared', '--words', 'go']);
  m.ok(['set', 'sync.push', 'true', '--words', 'push']);
  const refused = m.run(['sync']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /holds no commit of the record folder .*a repository the board works on never carries its record/);
  assert.match(refused.all, /commit .* there once/);
  assert.equal(git(origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/minions-record'), '');
  git(dir, 'add', '--', 'Topics');
  git(dir, 'commit', '-q', '-m', 'the board');
  assert.match(m.ok(['sync']), /pushed to origin/);
  assert.notEqual(git(origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/minions-record'), '');
}));

test('init --shared at the top of a code repository with a remote is refused and writes nothing; a shared board already at the top never syncs through that repository, even once its folder is committed', withEnv({ git: false }, (e) => {
  const code = makeRepo(path.join(e.base, 'code'));
  const origin = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', code, origin);
  git(code, 'remote', 'add', 'origin', origin);
  const m = at(e, code);
  const r = m.run(['init', 'shared in the code', '--shared', '--words', 'go']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /is the top of a repository that has the remote origin: a board there works on that repository, and a board never becomes shared inside a code repository; nothing is written/);
  assert.match(r.all, /^do: start a shared board in the Workspace topic of its product \(a folder such as Topics\/<product> in the workspace repository\) and point it at this repository with minions repo add <name> /m);
  assert.equal(fs.existsSync(path.join(code, '.minions')), false);

  const before = makeRepo(path.join(e.base, 'before'));
  const b = at(e, before);
  b.ok(['init', 'shared before the remote', '--shared', '--words', 'go']);
  const beforeOrigin = path.join(e.base, 'before.git');
  git(e.base, 'init', '-q', '--bare', beforeOrigin);
  git(before, 'remote', 'add', 'origin', beforeOrigin);
  b.ok(['set', 'sync.push', 'true', '--words', 'push']);
  git(before, 'add', '--', '.minions');
  git(before, 'commit', '-q', '-m', 'the board');
  const stopped = b.run(['sync']);
  assert.notEqual(stopped.code, 0);
  assert.match(stopped.all, /the record is not synced: it sits in .*, the repository the board's cards land in when they name none, and a repository the board works on never carries its record/);
  assert.equal(git(beforeOrigin, 'for-each-ref', '--format=%(refname)'), '');
}));

test('a sync against a remote that never answers ends within its limit with a clear message and the record unchanged', { skip: process.platform === 'win32' && 'the stand-in for a remote that never answers is a shell command' }, withEnv({ git: false }, (e) => {
  const { one, line } = world(e, ['one']);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['set', 'remote.timeout', '0', '--words', 'w']);
  one.m.ok(['set', 'sync.timeout', '2', '--words', 'w']);
  one.m.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  one.m.ok(['sync']);
  git(one.dir, 'remote', 'set-url', 'origin', 'ssh://never-answers.invalid/origin.git');
  git(one.dir, 'config', 'core.sshCommand', 'sleep 3600 #');
  const events = () => fs.readdirSync(path.join(one.m.dir, '.minions', 'events')).sort().map((f) => fs.readFileSync(path.join(one.m.dir, '.minions', 'events', f), 'utf8')).join('\n');
  const before = { events: events(), line: git(one.dir, 'rev-parse', `refs/${line}`) };
  const start = Date.now();
  const r = one.m.run(['sync']);
  const took = Date.now() - start;
  assert.notEqual(r.code, 0);
  assert.match(r.all, /sync stopped: the sync gave no answer within 2 s and was stopped; the working copy of .+ is untouched/);
  assert.match(r.all, /see that origin answers/);
  assert.ok(took < 20000, `the sync ended after ${took} ms`);
  assert.deepEqual({ events: events(), line: git(one.dir, 'rev-parse', `refs/${line}`) }, before, 'the record is unchanged');
  assert.match(one.m.ok(['next']), /^record unsynced since /m);
}));
