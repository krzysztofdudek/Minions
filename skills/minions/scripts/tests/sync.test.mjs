import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, git, SCRIPT } from './helpers.mjs';
import { recordText } from './record.mjs';
import { ALL_SENT, at, world, ownTip, sameBoard } from './sync-kit.mjs';

test('a tag with a number in its name (phase-2) is that tag wherever a tag is named, and show tells it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'a card', '--c', '[see] it shows', '--area', 'a', '--tag', 'phase-2', '--words', 'w']);
  e.ok(['tag', 'phase-2', '--title', 'the second phase', '--c', '[owner] the owner likes it', '--words', 'w']);
  e.ok(['tick', 'phase-2', '--words', 'it is fine']);
  e.ok(['decide', 'hold the old style until the second phase is done', '--scope', 'area:a', '--until', 'phase-2', '--words', 'w']);
  assert.match(e.ok(['show', 'phase-2']), /^phase-2 \(the second phase\) 0\/1 · open$/m);
}));

test('a sync that cannot reach the remote stands unsynced until one goes through', withEnv({ git: false }, (e) => {
  const { one, origin } = world(e);
  fs.renameSync(origin, origin + '.away');
  assert.match(one.m.run(['sync']).all, /sync stopped: fatal: .*origin\.git/);
  assert.match(one.m.ok(['next']), /^record unsynced since /m);
  fs.renameSync(origin + '.away', origin);
  assert.match(one.m.ok(['sync']), ALL_SENT);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
  assert.equal(one.m.owner().unsynced, null);
}));

test('a git failure the sync did not expect stops it as unsynced, says what git said, and the next sync goes through', withEnv({ git: false }, (e) => {
  const { one } = world(e);
  one.m.ok(['sync']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  // a file stands where the sync makes its own: the folder of what arrives
  const lock = path.join(one.m.dir, '.minions', 'record', 'refs', 'arrived');
  fs.rmSync(lock, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, '');
  const r = one.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /sync stopped: .*arrived/);
  assert.doesNotMatch(r.all, /internal error/);
  assert.match(one.m.ok(['next']), /^record unsynced since .*arrived/m);
  fs.rmSync(lock);
  assert.match(one.m.ok(['sync']), ALL_SENT);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
}));

test('syncs of one clone started at the same moment run one after another and all go through', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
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
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['sync']);
  git(two.dir, 'fetch', '-q', 'origin', 'main');
  const file = path.join(two.dir, '.git', 'FETCH_HEAD');
  const before = fs.readFileSync(file, 'utf8');
  assert.match(two.m.ok(['sync']), /took in/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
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
  git(before, 'add', '--', '.minions');
  git(before, 'commit', '-q', '-m', 'the board');
  const stopped = b.run(['sync']);
  assert.notEqual(stopped.code, 0);
  assert.match(stopped.all, /the record is not synced: it sits in .*, the repository before the board works on, and a repository the board works on never carries its record/);
  assert.equal(git(beforeOrigin, 'for-each-ref', '--format=%(refname)'), '');
}));

test('a sync against a remote that never answers ends within its limit with a clear message and the record unchanged', { skip: process.platform === 'win32' && 'the stand-in for a remote that never answers is a shell command' }, withEnv({ git: false }, (e) => {
  const { one } = world(e, ['one']);
  one.m.ok(['set', 'remote.timeout', '0', '--words', 'w']);
  one.m.ok(['set', 'sync.timeout', '2', '--words', 'w']);
  one.m.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  one.m.ok(['sync']);
  git(one.dir, 'remote', 'set-url', 'origin', 'ssh://never-answers.invalid/origin.git');
  git(one.dir, 'config', 'core.sshCommand', 'sleep 3600 #');
  const before = { record: recordText(one.m.dir), line: ownTip(one) };
  const start = Date.now();
  const r = one.m.run(['sync']);
  const took = Date.now() - start;
  assert.notEqual(r.code, 0);
  assert.match(r.all, /sync stopped: the sync gave no answer within 2 s and was stopped; the working copy of .+ is untouched/);
  assert.match(r.all, /see that origin answers/);
  assert.ok(took < 20000, `the sync ended after ${took} ms`);
  assert.deepEqual({ record: recordText(one.m.dir), line: ownTip(one) }, before, 'the record is unchanged');
  assert.match(one.m.ok(['next']), /^record unsynced since /m);
}));
