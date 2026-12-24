import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, probeScript } from './helpers.mjs';
import { TOPIC, at, clone, write, commit, world } from './sync-kit.mjs';

test('log prints a run on the machine that made it and no other clone knows the run, and a picture lies on the machine that attached it: the other says so, also when both attached one of the same name to one card', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['add', 'the card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(42 * 1000 + 17)"']);
  write(e.base, 'from one/shot.txt', 'the picture of one');
  write(e.base, 'from two/shot.txt', 'the picture of two');
  one.m.ok(['exhibit', '1', path.join(e.base, 'from one', 'shot.txt'), '--caption', 'one']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.run(['log', 'R1']).err, /there is no run R1/);
  assert.match(one.m.ok(['log', 'R1']), /^42017$/m);
  two.m.ok(['exhibit', '1', path.join(e.base, 'from two', 'shot.txt'), '--caption', 'two']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  for (const [m, mine, other] of [[one.m, 'one', 'two'], [two.m, 'two', 'one']]) {
    const said = new Map([...m.ok(['show', '1']).matchAll(/^exhibit: \S+ \((\w+)\) · (.+)$/gm)].map(([, caption, where]) => [caption, where]));
    assert.equal(fs.readFileSync(said.get(mine).replace(/^at /, ''), 'utf8'), `the picture of ${mine}`);
    assert.equal(said.get(other), 'not on this machine');
  }
  assert.match(one.m.ok(['show', 'R1']), /^log:\n(.*\n)*?42017$/m);
  assert.doesNotMatch(two.m.run(['show', 'R1']).all, /42017/);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all', '--', TOPIC.join('/')).split('\n').filter(Boolean).length, 0);
}));

test('a command that shows a fault travels whole in the record: one registered on one clone runs on the other after a sync', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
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

test('a shared record leaves the working copy clean after sync, and a clone made from it reads the board after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one']);
  const { one, origin } = w;
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const synced = one.m.ok(['sync']);
  assert.doesNotMatch(synced, /still tracks/);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
  assert.equal(git(one.dir, 'ls-files', '--', [...TOPIC, '.minions', 'record'].join('/')), '');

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
  const { one, two, origin, line } = world(e, ['one', 'two'], { join: false });
  // a board is there from its first act on, unless somebody took its branch away
  git(origin, 'update-ref', '-d', `refs/heads/${line}`);
  const r = two.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /origin holds no minions-board\/\w+ yet: the clone that started the board has to send it/);
  assert.match(two.m.run(['next']).all, /this clone has not synced the record yet/);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.equal(two.m.state().board.goal, 'shared topic');
}));
