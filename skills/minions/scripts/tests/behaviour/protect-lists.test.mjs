import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from '../board.mjs';

const worktreeOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function setup(e) {
  e.board('the goal');
}

function shrink(e, card, files, lines = 'a\n') {
  const wt = worktreeOf(e.ok(['dispatch', String(card)]));
  for (const f of files) commitFile(wt, f, lines, `${card}: fewer lines`);
  return e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
}

test('with no list set, the protection heuristic keeps its own lists: a GitLab CI file is not one, a GitHub workflow is', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, '.gitlab-ci.yml', 'a\nb\nc\n', 'gitlab');
  commitFile(e.dir, '.github/workflows/ci.yml', 'a\nb\nc\n', 'github');
  const loosen = e.card('loosen', '[see] ok', ['--words', 'w']);
  const out = shrink(e, loosen, ['.gitlab-ci.yml', '.github/workflows/ci.yml'], 'a\n');
  assert.doesNotMatch(out, /\.gitlab-ci\.yml/);
  assert.match(out, /deleted test lines: \.github\/workflows\/ci\.yml \(-2 \+0\)/);
  assert.match(e.ok(['health']), /protection changes: 1/);
}));

test('a board names its CI files: a change that weakens one of them is a change to what protects, and the list replaces the default one', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'protect.paths', '.gitlab-ci.yml azure-pipelines.yml', '--words', 'these are our CI files']);
  commitFile(e.dir, '.gitlab-ci.yml', 'a\nb\nc\n', 'gitlab');
  commitFile(e.dir, 'azure-pipelines.yml', 'a\nb\nc\n', 'azure');
  commitFile(e.dir, '.github/workflows/ci.yml', 'a\nb\nc\n', 'github');
  const loosen = e.card('loosen', '[see] ok', ['--words', 'w']);
  const out = shrink(e, loosen, ['.gitlab-ci.yml', 'azure-pipelines.yml', '.github/workflows/ci.yml']);
  assert.match(out, /deleted test lines: \.gitlab-ci\.yml \(-2 \+0\)/);
  assert.match(out, /deleted test lines: azure-pipelines\.yml \(-2 \+0\)/);
  assert.doesNotMatch(out, /\.github\/workflows/);
  assert.match(e.ok(['health']), /protection changes: 2/);
}));

test('a debt review shows a change to a CI file the board names among the changes to what protects', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${chk}`]);
  e.ok(['set', 'protect.paths', '.gitlab-ci.yml', '--words', 'this is our CI file']);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  commitFile(e.dir, '.gitlab-ci.yml', 'a\nb\nc\n', 'gitlab');
  const trim = e.card('trim', '[see] works', ['--area', 'a', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', String(trim)]));
  commitFile(wt, '.gitlab-ci.yml', 'a\n', `${trim}: fewer steps`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /landed at/);
  e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V1']), /^- B1: deleted test lines: \.gitlab-ci\.yml \(-2 \+0\)$/m);
}));

test('a list of globs: * is a part of a name, ** any folders, a name with no slash matches at any depth, and a pattern with a slash starts at the top folder', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'protect.paths', '**/*.spec.ts pipelines/** build.yml', '--words', 'these are ours']);
  const files = ['web/app.spec.ts', 'pipelines/x/deploy.yml', 'sub/build.yml', 'docs/pipelines/x.md', 'src/app.ts', 'tests/b.test.js'];
  for (const f of files) commitFile(e.dir, f, 'a\nb\nc\n', 'before');
  const loosen = e.card('loosen', '[see] ok', ['--words', 'w']);
  const out = shrink(e, loosen, files);
  const flagged = (f) => new RegExp(`deleted test lines: ${escape(f)} \\(-2 \\+0\\)`);
  for (const f of ['web/app.spec.ts', 'pipelines/x/deploy.yml', 'sub/build.yml']) assert.match(out, flagged(f), f);
  for (const f of ['docs/pipelines/x.md', 'src/app.ts', 'tests/b.test.js']) assert.doesNotMatch(out, flagged(f), f);
  assert.match(e.ok(['health']), /protection changes: 3/);
}));

test('a list of skip markers: a marker that starts with a word character must begin a word, and the list replaces the default markers', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'protect.skips', 'xit( @pytest.mark.skip', '--words', 'these are our markers']);
  const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js'];
  for (const f of files) commitFile(e.dir, f, 'a()\n', 'before');
  const skip = e.card('skip', '[see] ok', ['--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', String(skip)]));
  commitFile(wt, 'tests/a.test.js', "a()\nxit('later', () => {})\n", `${skip}: skip`);
  commitFile(wt, 'tests/b.test.js', 'a()\nprocess.exit(1)\n', `${skip}: exit`);
  commitFile(wt, 'tests/c.test.js', "a()\nit.skip('later', () => {})\n", `${skip}: default marker`);
  commitFile(wt, 'tests/d.test.js', 'a()\n@pytest.mark.skip\n', `${skip}: pytest marker`);
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /added skip: tests\/a\.test\.js: xit\('later', \(\) => \{\}\)/);
  assert.match(out, /added skip: tests\/d\.test\.js: @pytest\.mark\.skip/);
  assert.doesNotMatch(out, /tests\/b\.test\.js/);
  assert.doesNotMatch(out, /tests\/c\.test\.js/);
  assert.match(e.ok(['health']), /protection changes: 2/);
}));

test('the lists of the board are set by the session that leads the board: a path that leaves the repository, or names a folder, is refused; a list set to none is cleared', withEnv({}, (e) => {
  setup(e);
  const bare = e.run(['set', 'protect.paths', '.gitlab-ci.yml', '--by', 'agentA']);
  assert.equal(bare.code, 1, 'a list is the console\'s');
  for (const bad of ['/tests/**', 'tests/', '../ci.yml']) {
    const r = e.run(['set', 'protect.paths', bad, '--words', 'w']);
    assert.equal(r.code, 1, bad);
    assert.match(r.err, /protect\.paths lists paths of the repository/, bad);
  }
  e.ok(['set', 'protect.paths', '.gitlab-ci.yml,azure-pipelines.yml', '--words', 'these are our CI files']);
  assert.deepEqual(e.json(['config'])['protect.paths'], ['.gitlab-ci.yml', 'azure-pipelines.yml']);
  e.ok(['set', 'protect.paths', 'none', '--words', 'back to the defaults']);
  assert.equal(e.json(['config'])['protect.paths'], null);
}));
