import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, makeRepo, wtOf } from '../board.mjs';
import { Config, parseValue } from '../../lib/config.mjs';
import { ciBranch, pushBranch } from '../../lib/pushes.mjs';
import { deliversPr } from '../../lib/batches.mjs';

const words = ['--words', 'go'];
const board = (raw) => ({ config: new Config(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, { value: v }]))), sharesCode: () => false, branchOf: () => 'main' });

test('deliver and push.branch of a repository fall back to the board\'s, and a repository\'s own setting wins', () => {
  const pr = board({ deliver: 'pr', 'deliver.other': 'local', 'push.branch': 'next', 'push.branch.other': 'release' });
  assert.equal(deliversPr(pr), true);
  assert.equal(deliversPr(pr, 'other'), false);
  assert.equal(deliversPr(pr, 'third'), true);
  assert.equal(pushBranch(pr), null);
  assert.equal(pushBranch(pr, 'other'), 'release');
  assert.equal(pushBranch(pr, 'third'), null);
  const local = board({ 'push.branch': 'next', 'deliver.other': 'pr' });
  assert.equal(deliversPr(local), false);
  assert.equal(deliversPr(local, 'other'), true);
  assert.equal(pushBranch(local), 'next');
  assert.equal(pushBranch(local, 'other'), null);
  assert.equal(pushBranch(local, 'third'), 'next');
  assert.equal(local.config.deliversAnyPr(), true);
  assert.equal(board({ deliver: 'local' }).config.deliversAnyPr(), false);
  assert.equal(board({ deliver: 'local', 'deliver.remote': 'origin' }).config.deliversAnyPr(), false);
  assert.equal(board({ deliver: 'pr', 'deliver.other': null }).config.deliversAnyPr(), true);
  const push = board({ deliver: 'push', 'deliver.other': 'local', 'push.branch': 'next' });
  assert.deepEqual([deliversPr(push), pushBranch(push), ciBranch(push)], [false, null, 'main'], 'the CI read is that of the branch the landing goes onto');
  assert.deepEqual([pushBranch(push, 'other'), ciBranch(push, 'other')], ['next', 'next']);
  assert.equal(pushBranch({ ...push, sharesCode: () => true }, 'other'), null, 'a board whose machines share their code pushes to no CI branch');
  assert.equal(deliversPr(board({ deliver: 'pr', 'deliver.other': null }), 'other'), true, 'a cleared setting falls back to the board\'s');
});

test('deliver.<name> and push.branch.<name> take their values; none clears a repository\'s own setting', () => {
  assert.deepEqual(parseValue('deliver.other', 'pr'), { value: 'pr' });
  assert.match(parseValue('deliver.other', 'remote').error, /^deliver\.other is one of local, push, pr$/);
  assert.deepEqual(parseValue('deliver.other', 'none'), { value: null });
  assert.deepEqual(parseValue('push.branch.other', 'release'), { value: 'release' });
  assert.match(parseValue('push.branch.other', 'bad..name').error, /^push\.branch\.other is the name of a branch/);
  assert.deepEqual(parseValue('push.branch.other', 'none'), { value: null });
});

test('deliver is set per repository: its batch waits for its pull request, the board\'s own batch lands locally; a repository cannot be named remote', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  const origin = path.join(e.base, 'other-origin.git');
  git(e.base, 'clone', '-q', '--bare', other, origin);
  git(other, 'remote', 'add', 'origin', origin);
  git(other, 'fetch', '-q', 'origin');
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  e.board('two repositories', [...words, ...e.passing(check)]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.run(['repo', 'add', 'remote', other]).err, /^minions: a repository cannot be named remote: deliver\.remote is the name of the remote/m);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'repos.json'), 'utf8'))), ['repo']);
  e.ok(['repo', 'add', 'other', other]);
  assert.notEqual(e.run(['set', 'deliver.other', 'pr']).code, 0, 'deliver.other is the owner\'s to set');
  e.ok(['set', 'deliver.other', 'pr', '--words', 'the other repository goes through pull requests']);
  e.ok(['set', 'push.branch.other', 'next', '--words', 'the other repository pushes to next']);
  const config = e.json(['config']);
  assert.equal(config['deliver.other'], 'pr');
  assert.equal(config['push.branch.other'], 'next');
  assert.equal(config.deliver, 'local');

  const page = e.card('a page', '[run] the page is in the repository', ['--tag', 'feature:work', '--area', 'pages', '--words', 'w']);
  const otherPage = e.card('other page', '[run] the page is in the repository', ['--tag', 'feature:work', '--area', 'ui', '--repo', 'other', '--words', 'w']);
  const here = wtOf(e.ok(['dispatch', String(page)]));
  const there = wtOf(e.ok(['dispatch', String(otherPage)]));
  commitFile(here, 'page.txt', 'the page\n', `${page}: a page`);
  commitFile(there, 'other.txt', 'the other page\n', `${otherPage}: other page`);
  const mainBefore = git(e.dir, 'rev-parse', 'main');
  const otherBefore = git(other, 'rev-parse', 'main');

  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: here }), /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.notEqual(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.ok(fs.existsSync(path.join(e.dir, 'page.txt')));

  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: there }), /^it waits for its pull request: /m);
  assert.equal(git(other, 'rev-parse', 'main'), otherBefore);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
  assert.match(e.run(['land', 'B2']).all, /B2 not landed: origin\/main at [0-9a-f]{7} does not hold its work yet/);
  assert.match(e.ok(['pr', 'B2', 'https://forge.example/acme/other/pull/3']), /^B2 in a pull request: https:\/\/forge\.example\/acme\/other\/pull\/3/m);
  assert.match(e.ok(['show', 'B2']), /reported, in a pull request: https:\/\/forge\.example\/acme\/other\/pull\/3/);
  assert.match(e.run(['pr', 'B1', 'https://forge.example/acme/site/pull/4']).err, /this board lands its work itself \(deliver local\)/);
}));
