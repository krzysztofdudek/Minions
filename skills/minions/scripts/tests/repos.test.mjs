import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, makeRepo } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a card of another repository is dispatched onto a branch and worktree there, and lands there', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  const where = path.join(e.base, 'where.txt');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(where)}, process.cwd());\n`);
  e.ok(['init', 'two repositories', '--words', 'go', '--check', `fast=${check}`]);
  const home = git(e.dir, 'rev-parse', 'HEAD');
  assert.match(e.ok(['repo', 'add', 'other', other]), /^repository other at /m);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'repos.json'), 'utf8')), { other });
  e.ok(['add', 'other page', '--c', '[run] the page is in the repository', '--area', 'ui', '--repo', 'other', '--words', 'w']);
  assert.match(e.ok(['show', '1']), /· repo other · by owner$/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const loop = e.events().find((x) => x.do === 'init').loop;
  assert.match(git(other, 'branch', '--list', `minions/${loop}/B1-other-page`), /B1-other-page/);
  assert.equal(git(e.dir, 'branch', '--list', 'minions/*'), '');
  assert.ok(fs.existsSync(wt));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /# Worker brief · batch B1/);
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at [0-9a-f]{7} · fast green/m);
  const landed = git(other, 'rev-parse', 'main');
  assert.equal(git(other, 'rev-list', '--parents', '-n', '1', 'main').split(' ').length, 3);
  assert.match(git(other, 'log', '-1', '--format=%B', 'main'), /^Minions-Batch: B1$/m);
  assert.match(git(other, 'log', '-1', '--format=%B', 'main'), new RegExp(`^Minions-Loop: ${loop}$`, 'm'));
  assert.ok(fs.existsSync(path.join(other, 'page.txt')));
  assert.ok(!fs.existsSync(path.join(e.dir, 'page.txt')));
  assert.equal(git(e.dir, 'rev-parse', 'HEAD'), home);
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, landed);
  assert.equal(e.events().filter((x) => x.do === 'run').pop().repo, 'other');
  assert.equal(fs.readFileSync(where, 'utf8'), wt);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(other, 'branch', '--list', `minions/${loop}/B1-other-page`), '');
}));

test('a card names a repository that is not registered: refused with the move; a batch never spans two repositories', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['init', 'two repositories', '--words', 'go']);
  const unknown = e.run(['add', 'lost page', '--c', '[see] looks right', '--repo', 'nowhere', '--words', 'w']);
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /^minions: no repository named nowhere on this machine$/m);
  assert.match(unknown.err, /^do: .*minions repo add nowhere <its folder>$/m);
  e.ok(['repo', 'add', 'other', other]);
  e.ok(['add', 'mine', '--c', '[see] looks right', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'theirs', '--c', '[see] looks right', '--area', 'b', '--repo', 'other', '--words', 'w']);
  const mixed = e.run(['dispatch', '1', '2']);
  assert.equal(mixed.code, 1);
  assert.match(mixed.err, /^minions: the cards belong to different repositories: one batch works one repository$/m);
  assert.match(mixed.err, /^try: minions dispatch 1$/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.open').length, 0);
}));
