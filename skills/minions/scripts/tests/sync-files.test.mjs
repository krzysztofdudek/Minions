import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withEnv, git, probeScript } from './helpers.mjs';
import { TOPIC, at, clone, write, commit, world, lineFiles } from './sync-kit.mjs';

test('pictures travel with sync and a run log stays on the machine that made it: the other clone shows the picture and no log, also when both clones attached a picture of one name to one card', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'the card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(42 * 1000 + 17)"']);
  write(e.base, 'from one/shot.txt', 'the picture of one');
  write(e.base, 'from two/shot.txt', 'the picture of two');
  one.m.ok(['exhibit', '1', path.join(e.base, 'from one', 'shot.txt'), '--caption', 'one']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.run(['log', 'R1']).err, /no log for R1 on this machine: it is on .+ until \d{4}-\d\d-\d\d/);
  assert.match(one.m.ok(['log', 'R1']), /^42017$/m);
  two.m.ok(['exhibit', '1', path.join(e.base, 'from two', 'shot.txt'), '--caption', 'two']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  for (const m of [one.m, two.m]) {
    const shown = {};
    for (const [, caption, at] of m.ok(['show', '1']).matchAll(/^exhibit: \S+ \((\w+)\) · at (.+)$/gm)) shown[caption] = fs.readFileSync(at, 'utf8');
    assert.deepEqual(shown, { one: 'the picture of one', two: 'the picture of two' });
    if (m === one.m) assert.match(m.ok(['show', 'R1']), /^log:\n(.*\n)*?42017$/m);
    else assert.match(m.ok(['show', 'R1']), /^its log is on .+ until \d{4}-\d\d-\d\d$/m);
  }
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all', '--', TOPIC.join('/')).split('\n').filter((l) => !/\.minions\/events\//.test(l) && l).length, 0);
}));

test('a command that shows a fault travels whole in the record: one registered on one clone runs on the other after a sync', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  const hasA = probeScript(e, 'has-a.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  assert.match(one.m.ok(['probe', '1', hasA]), /P1 guards card 1: red now/);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.equal(two.m.json(['show', 'P1']).cmd, hasA);
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'b.txt', 'b\n', '1: wrong file');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} back to you: P1 still fails`));
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} finished by its report in .* · probes 1/1`));
}));

test('a card added on a clone that does not drive answers with its label, and its state is asked for by that label', withEnv({ git: false }, async (e) => {
  const { two } = world(e);
  two.m.ok(['sync']);
  const said = two.m.ok(['add', 'added on the clone', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  const label = said.match(/^([a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+)\b/im)?.[1];
  assert.match(String(label), /^[a-z][a-z0-9-]*-1$/, said);
  assert.equal(two.m.json(['show', label]).title, 'added on the clone');
}));

test('the line drops the pictures of finished cards once they are older than sync.keep, and keeps what is still live', withEnv({ git: false }, async (e) => {
  const { one, two, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'finished card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['add', 'open card', '--c', '[see] there', '--area', 'b', '--words', 'w']);
  write(e.base, 'old.txt', 'picture of the finished card');
  write(e.base, 'new.txt', 'picture of the open card');
  one.m.ok(['exhibit', '1', path.join(e.base, 'old.txt')]);
  one.m.ok(['exhibit', '2', path.join(e.base, 'new.txt')]);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(1)"']);
  one.m.ok(['sync']);
  const files = () => lineFiles(one.dir, `refs/${line}`).filter((f) => f.startsWith('files/'));
  const sha = (text) => `files/${crypto.createHash('sha256').update(text).digest('hex')}`;
  const finished = sha('picture of the finished card');
  const open = sha('picture of the open card');
  const before = files();
  assert.ok([finished, open].every((f) => before.includes(f)));
  assert.equal(before.length, 2, 'no run log travels');

  one.m.ok(['done', '1', '--note', 'built', '--words', 'w']);
  one.m.ok(['see', '1', '--note', 'looked', '--by', 'someone']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), before, 'younger than sync.keep, everything stays');

  one.m.ok(['set', 'sync.keep', '0', '--words', 'nothing old']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open]);
  const tip = git(one.dir, 'rev-parse', `refs/${line}`);
  one.m.ok(['sync']);
  assert.equal(git(one.dir, 'rev-parse', `refs/${line}`), tip, 'a dropped file is not carried again');

  two.m.ok(['sync']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open]);
  assert.deepEqual(lineFiles(two.dir, `refs/${line}`).filter((f) => f.startsWith('files/')).sort(), [open]);

  one.m.ok(['drop', '2', '--why', 'not needed', '--words', 'w']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), []);
  assert.equal(fs.readFileSync(one.m.ok(['show', '1']).match(/^exhibit: .* · at (.+)$/m)[1], 'utf8'), 'picture of the finished card', 'the clone that made it keeps its own copy');
}));

test('a shared record leaves the working copy clean after sync, and a clone made from it reads the board after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one']);
  const { one, origin } = w;
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const synced = one.m.ok(['sync']);
  assert.doesNotMatch(synced, /still tracks/);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
  assert.equal(git(one.dir, 'ls-files', '--', [...TOPIC, '.minions', 'events'].join('/')), '');

  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  for (const args of [['next'], ['add', 'too early', '--c', '[run] there', '--area', 'b', '--words', 'w']]) {
    const r = late.run(args);
    assert.notEqual(r.code, 0);
    assert.match(r.all, /this clone has not synced the record yet[\s\S]*do: minions sync/);
  }
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['a card']);
  late.ok(['add', 'filed on the new clone', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  late.ok(['sync']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
  one.m.ok(['sync']);
  assert.equal(one.m.json(['list', 'cards']).cards.length, 2);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));

test('a first sync before anyone pushed the record says what is missing and records nothing', withEnv({ git: false }, (e) => {
  const { one, two } = world(e, ['one', 'two'], { join: false });
  const r = two.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /origin holds no minions-record\/\w+ yet: the clone that started the board has to push it/);
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'events')));
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.equal(two.m.state().board.goal, 'shared topic');
}));

test('a shared record whose events git still tracks is told how to stop tracking them', withEnv({ git: false }, (e) => {
  const { one, line } = world(e, ['one'], { tracked: true });
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  assert.match(one.m.ok(['sync']), new RegExp(`^the repository still tracks this record's events, .*write ${line.split('/')[1]} to `, 'm'));
}));

test('a board whose events git tracked keeps every clone\'s events when they stop being tracked: a new clone reads them all after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two'], { tracked: true });
  const { one, two, origin, line } = w;
  two.m.ok(['add', 'filed on two, never synced there', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  git(two.dir, 'add', '--', TOPIC.join('/'));
  git(two.dir, 'commit', '-q', '-m', 'two writes the board');
  git(two.dir, 'push', '-q');
  git(one.dir, 'pull', '-q', '--no-rebase');
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  const rec = path.join(one.m.dir, '.minions');
  fs.writeFileSync(path.join(rec, 'loop'), `${line.split('/')[1]}\n`);
  fs.writeFileSync(path.join(rec, '.gitignore'), 'local/\n/events/\n');
  git(rec, 'rm', '-r', '-q', '--cached', 'events');
  git(one.dir, 'add', '--', TOPIC.join('/'));
  git(one.dir, 'commit', '-q', '-m', 'events leave git');
  git(one.dir, 'push', '-q');
  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['filed on two, never synced there']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));
