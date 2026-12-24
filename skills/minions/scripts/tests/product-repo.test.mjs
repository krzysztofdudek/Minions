import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, oneLocalDay } from './helpers.mjs';

const TOPIC = ['Topics', '2026.12.14 - Product repository'];
const PATTERN = '{repo}.trees/{name}';
const ENV = { MINIONS_WORKTREES: undefined };

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const commonOf = (dir) => git(dir, 'rev-parse', '--git-common-dir');
const gitDirOf = (repo) => path.join(repo, '.git').split(path.sep).join('/');

function at(e, dir) {
  return {
    run: (args, cwd = dir) => e.run(args, { cwd, env: ENV }),
    ok: (args, cwd = dir) => e.ok(args, { cwd, env: ENV }),
  };
}

function boardIn(e, workspace) {
  fs.mkdirSync(path.join(workspace, ...TOPIC), { recursive: true });
  return at(e, path.join(workspace, ...TOPIC));
}

test('a board that names its product repository sends a card that names none into it, whichever folder dispatch runs from', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  const web = makeRepo(path.join(e.base, 'code', 'web'));
  const m = boardIn(e, workspace);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['repo', 'add', 'web', web]);
  assert.match(m.ok(['set', 'product', 'api']), /^product = api · kept by the board$/m);
  m.ok(['add', 'the topic', '--kind', 'requirement', '--plain', 'It works.', '--words', 'w']);
  m.ok(['add', 'the parts', '--kind', 'requirement', '--from', '1', '--plain', 'They work.', '--c', '[see] they work', '--words', 'w']);
  for (const [area, repo] of [['n', []], ['w', ['--repo', 'web']], ['l', []]]) m.ok(['add', '--under', '2.1', '--area', area, ...repo, '--again', '--words', 'w']);
  const inside = path.join(workspace, ...TOPIC, 'notes');
  fs.mkdirSync(inside, { recursive: true });
  const wtNote = wtOf(m.ok(['dispatch', '3'], inside));
  const wtWeb = wtOf(m.ok(['dispatch', '4']));
  const wtList = wtOf(m.ok(['dispatch', '5']));
  assert.equal(commonOf(wtNote), gitDirOf(api));
  assert.equal(commonOf(wtWeb), gitDirOf(web));
  assert.equal(commonOf(wtList), gitDirOf(api));
})));

test('a shared board that names no product repository keeps a card that names none in its record\'s folder and says so once in its digest, with the move that names one', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const origin = path.join(e.base, 'workspace.git');
  git(e.base, 'clone', '-q', '--bare', workspace, origin);
  git(workspace, 'remote', 'add', 'origin', origin);
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  const m = boardIn(e, workspace);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0', '--shared']);
  m.ok(['set', 'deliver', 'push', '--words', 'push']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['add', 'topic note', '--c', '[run] the note is there', '--area', 'n', '--words', 'w']);
  const unset = 'names no product repository';
  const before = m.ok(['next']);
  assert.equal(before.split(unset).length - 1, 1);
  assert.match(before, /minions set product <repository name>/);
  assert.equal(commonOf(wtOf(m.ok(['dispatch', '1']))), gitDirOf(workspace));
  m.ok(['set', 'product', 'api']);
  assert.ok(!m.ok(['next']).includes(unset));
})));

test('the product setting takes the name of a repository, or none, and refuses other text', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const m = boardIn(e, workspace);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  const refused = m.run(['set', 'product', 'two words']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /product is the name of a repository added with repo add, such as api, or none/);
  m.ok(['set', 'product', 'api']);
  assert.match(m.ok(['set', 'product', 'none']), /^product = \(none\) \(was api\) · kept by the board$/m);
})));

test('naming the product repository after a batch took a card leaves that card in the repository its batch works, and a card no batch took yet goes into the product', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  const m = boardIn(e, workspace);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['add', 'topic note', '--c', '[run] the note is there', '--area', 'n', '--words', 'w']);
  m.ok(['add', 'api list', '--c', '[run] the list is there', '--area', 'l', '--words', 'w']);
  assert.equal(commonOf(wtOf(m.ok(['dispatch', '1']))), gitDirOf(workspace));
  m.ok(['set', 'product', 'api']);
  assert.doesNotMatch(m.ok(['show', '1']), /· repo api/);
  assert.match(m.ok(['show', '2']), /· repo api/);
})));

test('a branch pattern set for one repository and the worktrees pattern take effect on the next dispatch there, and another repository keeps the default branch name', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  const web = makeRepo(path.join(e.base, 'code', 'web'));
  const m = boardIn(e, workspace);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['repo', 'add', 'web', web]);
  m.ok(['set', 'branches.api', 'api/{name}', '--words', 'api branches carry a prefix']);
  m.ok(['add', 'api list', '--c', '[run] the list is there', '--area', 'l', '--repo', 'api', '--words', 'w']);
  m.ok(['add', 'web page', '--c', '[run] the page is there', '--area', 'w', '--repo', 'web', '--words', 'w']);
  const wtApi = wtOf(m.ok(['dispatch', '1']));
  const wtWeb = wtOf(m.ok(['dispatch', '2']));
  assert.match(git(wtApi, 'branch', '--show-current'), /^api\//);
  assert.equal(path.basename(path.dirname(wtApi)), 'api.trees');
  assert.equal(commonOf(wtApi), gitDirOf(api));
  assert.doesNotMatch(git(wtWeb, 'branch', '--show-current'), /\//);
  assert.equal(path.basename(path.dirname(wtWeb)), 'web.trees');
  assert.equal(commonOf(wtWeb), gitDirOf(web));
})));
