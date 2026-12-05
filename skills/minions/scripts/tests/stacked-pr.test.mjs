import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function prBoard(e, init = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`, ...init]);
  e.ok(['set', 'deliver', 'pr', '--words', 'the collective branch comes after the pull requests']);
  const forge = path.join(e.base, 'forge');
  git(e.base, 'clone', '-q', origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  return { origin, forge };
}

function forgeMerges(e, forge, branch, { squash = false, into = 'main', msg = 'Merge pull request' } = {}) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-B', into, `origin/${into}`);
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${branch}`);
  if (squash) {
    git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
    git(forge, 'commit', '-q', '-m', msg);
  } else git(forge, 'merge', '--no-ff', '-q', '-m', msg, 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', into);
  return git(forge, 'rev-parse', 'HEAD');
}

function forgePushes(e, forge, branch) {
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${branch}:refs/heads/${branch}`);
  git(forge, 'push', '-q', 'origin', branch);
}

function work(e, no, files) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  let tip = null;
  for (const [f, t] of files) tip = commitFile(wt, f, t, `${no}: ${f}`);
  return { out, wt, branch: git(wt, 'branch', '--show-current'), tip };
}

test('with deliver pr a batch holds one request: a mix of series or references is refused with the split, and next proposes them apart', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', 'login form', '--c', '[run] green', '--area', 'ui', '--tag', 'auth', '--ref', 'jira:A-1', '--words', 'make the login']);
  e.ok(['add', 'login button', '--c', '[run] green', '--area', 'ui', '--tag', 'auth', '--ref', 'jira:A-1', '--words', 'make the login']);
  e.ok(['add', 'report page', '--c', '[run] green', '--area', 'ui', '--tag', 'reports', '--words', 'make the reports']);
  e.ok(['add', 'report filter', '--c', '[run] green', '--area', 'ui', '--tag', 'reports', '--ref', 'jira:B-2', '--words', 'make the reports']);
  const r = e.run(['dispatch', '1', '2', '3', '4']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /with deliver pr a batch is one pull request, and a pull request serves one request: these cards are of 3 \(cards 1 2: series auth, reference jira:A-1; card 3: series reports; card 4: series reports, reference jira:B-2\)/);
  assert.match(r.all, /do: dispatch them apart: .*dispatch 1 2, then .*dispatch 3, then .*dispatch 4/);
  assert.equal(e.events().filter((x) => x.do === 'batch.open').length, 0);
  const moves = e.json(['next']).moves.filter((m) => / dispatch /.test(m.cmd));
  assert.deepEqual(moves.map((m) => m.cmd.replace(/^.* dispatch /, '')), ['1 2']);
  e.ok(['dispatch', '1', '2']);
}));

test('on a board that lands by itself the cards of an area still go together whatever their series', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login form', '--c', '[run] green', '--area', 'ui', '--tag', 'auth', '--words', 'w']);
  e.ok(['add', 'report page', '--c', '[run] green', '--area', 'ui', '--tag', 'reports', '--words', 'w']);
  assert.match(e.ok(['dispatch', '1', '2']), /^B1 open: cards 1 2/m);
}));

test('a card that waits after a card in an open pull request starts on that batch\'s branch; the brief names the pull request; the first landing says what the second merges in', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'make the page']);
  e.ok(['add', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--after', '1', '--words', 'style it']);
  const blocked = e.run(['dispatch', '2']);
  assert.notEqual(blocked.code, 0);
  assert.match(blocked.all, /card 2 is blocked by card 1/);

  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  assert.notEqual(e.run(['dispatch', '2']).code, 0, 'green but no pull request yet');
  const url1 = 'https://forge.example/pull/1';
  e.ok(['pr', 'B1', url1]);

  assert.ok(e.json(['next']).moves.some((m) => /dispatch 2$/.test(m.cmd)));
  const b2 = work(e, 2, [['style.txt', 'bold\n']]);
  assert.match(b2.out, new RegExp(`^B2 stands on B1, which waits in its pull request ${url1}: it starts from ${b1.branch} at ${b1.tip.slice(0, 7)}, and its own pull request goes into ${b1.branch}$`, 'm'));
  assert.equal(e.events().find((x) => x.do === 'batch.open' && x.no === 2).base, b1.tip);
  assert.equal(git(b2.wt, 'rev-parse', 'HEAD~1'), b1.tip);
  const brief = e.ok(['brief', 'B2'], { cwd: b2.wt });
  assert.match(brief, /## What it stands on\nB1 \(cards 1\) waits in its pull request https:\/\/forge\.example\/pull\/1, not merged yet\. This batch starts from its branch /);
  assert.match(brief, new RegExp(`This batch's pull request goes into ${b1.branch}, not into main.*pr B2 <address> --base ${b1.branch}`));

  const rep = e.ok(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  assert.match(rep, /^B2 green on origin\/main at /m);
  const bad = e.run(['pr', 'B2', 'https://forge.example/pull/2', '--base', 'develop']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.all, new RegExp(`B2 not recorded: its pull request goes into develop, and work lands only in main or, while B1 waits for its own, in ${b1.branch}, which it stands on`));
  assert.match(e.ok(['pr', 'B2', 'https://forge.example/pull/2']), new RegExp(`^B2 in a pull request: https://forge\\.example/pull/2 into ${b1.branch} · cards 2$`, 'm'));
  assert.equal(e.json(['show', 'B2']).pr.base, b1.branch);

  forgePushes(e, forge, b1.branch);
  forgeMerges(e, forge, b1.branch);
  const landed = e.ok(['land', 'B1']);
  assert.match(landed, /^B1 landed at /m);
  assert.match(landed, new RegExp(`^B2 stood on B1, which landed at [0-9a-f]{7}: merge origin/main into ${b2.branch} \\(git fetch origin, then git merge origin/main\\), commit, report again; its pull request now goes into main: when the forge did not point https://forge\\.example/pull/2 at main by itself, point it there and record it: .*pr B2 https://forge\\.example/pull/2 --base main$`, 'm'));
  assert.match(e.ok(['pr', 'B2', 'https://forge.example/pull/2', '--base', 'main']), /^B2 in a pull request: https:\/\/forge\.example\/pull\/2 · cards 2$/m);
  assert.notEqual(e.run(['pr', 'B2', 'https://forge.example/pull/2', '--base', b1.branch]).code, 0, 'B1 landed: its branch is no base any more');

  forgeMerges(e, forge, b2.branch);
  const second = e.ok(['land', 'B2']);
  assert.match(second, /^B2 landed at .* · cards 2 done$/m);
  const ev = e.events().filter((x) => x.do === 'batch.land').pop();
  assert.equal(ev.lines, 1, 'only the style line counts for B2, not the page of B1');
}));

test('a stack merged from the top down lands both batches: the upper pull request merged into the lower branch is not counted against the lower one', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  e.ok(['add', 'more of the page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const b2 = work(e, 2, [['more.txt', 'more\n']]);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  e.ok(['pr', 'B2', 'https://forge.example/pull/2']);

  forgePushes(e, forge, b1.branch);
  forgeMerges(e, forge, b2.branch, { into: b1.branch });
  git(forge, 'checkout', '-q', '-B', 'main', 'origin/main');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #1', b1.branch);
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.match(e.ok(['land', 'B2']), /^B2 landed at /m);
}));

test('with deliver pr an area with an open pull request takes a new batch standing on it, up to pr.depth; a pull request gives up its wip slot; the views count the merges that wait on the owner', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['set', 'wip', '1']);
  for (const t of ['a page', 'a second part', 'a third part']) e.ok(['add', t, '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  const held = e.run(['dispatch', '2']);
  assert.notEqual(held.code, 0);
  assert.match(held.all, /area pages is held by B1: two batches never share an area, unless the new one stands on the pull request of the one that holds it/);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  assert.ok(!e.json(['next']).moves.some((m) => /dispatch 2/.test(m.cmd)), 'green with no pull request still holds the area');
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);

  assert.match(e.ok(['next']), /^on the owner: 1 pull request to merge, holding 1 area/m);
  const owner = e.ok(['owner']);
  assert.match(owner, /^1 pull request to merge, holding 1 area:\n- B1 \(card 1\) · area pages · https:\/\/forge\.example\/pull\/1   → .*land B1 once it is merged$/m);
  const oj = e.json(['owner']).merges;
  assert.deepEqual([oj.count, oj.areas], [1, ['pages']]);
  assert.deepEqual(e.json(['board']).merges.batches.map((x) => [x.batch, x.url, x.area]), [['B1', 'https://forge.example/pull/1', 'pages']]);

  assert.ok(e.json(['next']).moves.some((m) => /dispatch 2 3$/.test(m.cmd)), 'the area is offered again, standing on B1, with wip 1');
  const b2 = work(e, 2, [['second.txt', 'two\n']]);
  assert.match(b2.out, /^B2 stands on B1/m);
  const working = e.run(['dispatch', '3']);
  assert.notEqual(working.code, 0);
  assert.match(working.all, /area pages is held by B2/);

  e.ok(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  e.ok(['pr', 'B2', 'https://forge.example/pull/2']);
  const deep = e.run(['dispatch', '3']);
  assert.notEqual(deep.code, 0);
  assert.match(deep.all, /area pages waits on B2's pull request https:\/\/forge\.example\/pull\/2, and a batch on it would make a stack of 3: pr\.depth is 2/);
  assert.match(e.ok(['next']), /^on the owner: 2 pull requests to merge, holding 1 area/m);
  assert.notEqual(e.run(['set', 'pr.depth', '3']).code, 0, 'pr.depth is the owner\'s');
  e.ok(['set', 'pr.depth', '3', '--words', 'three may wait']);
  assert.match(e.ok(['dispatch', '3']), /^B3 stands on B2/m);
}));

test('the engine finds a pull request merged with a merge commit, and one squashed among later commits, and lands them by itself', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  e.ok(['add', 'a style', '--c', '[run] green', '--area', 'styles', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  const b2 = work(e, 2, [['style.txt', 'bold\n'], ['font.txt', 'serif\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['pr', 'B2', 'https://forge.example/pull/2']);
  e.ok(['engine', 'on', '--words', 'drive']);

  const quiet = e.ok(['_engine', '--once']);
  assert.doesNotMatch(quiet, /landed|not landed/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);

  const merge = forgeMerges(e, forge, b1.branch);
  commitFile(forge, 'other.txt', 'someone else\n', 'unrelated work');
  git(forge, 'push', '-q', 'origin', 'main');
  const squash = forgeMerges(e, forge, b2.branch, { squash: true, msg: 'A style (#2)' });
  commitFile(forge, 'later.txt', 'later\n', 'later work');
  git(forge, 'push', '-q', 'origin', 'main');

  const out = e.ok(['_engine', '--once']);
  assert.match(out, /B1 landed at /);
  assert.match(out, /B2 landed at /);
  assert.match(out, new RegExp(`found in origin/main: ${squash.slice(0, 7)} in origin/main brings its change`));
  const lands = e.events().filter((x) => x.do === 'batch.land');
  assert.deepEqual(lands.map((x) => [x.commit, x.auto, x.by]), [[merge, true, 'engine'], [squash, true, 'engine']]);
  assert.equal(e.json(['show', '2']).column, 'done');
}));

test('the engine does not land a squash that brings more than the reported change, and says why', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['engine', 'on', '--words', 'drive']);
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-B', 'main', 'origin/main');
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${b1.branch}`);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  commitFile(forge, 'extra.txt', 'slipped in\n', 'A page (#1)');
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['_engine', '--once']);
  assert.match(out, /B1 not landed: [0-9a-f]{7} brings more than the reported tip/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
}));

test('a batch that stands on a cancelled batch holds its work: report, pr and land refuse it, cancel and next name the move, and its brief says to stop', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  e.ok(['add', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--after', '1', '--words', 'w']);
  e.ok(['add', 'a menu', '--c', '[run] green', '--area', 'menus', '--after', '1', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const b2 = work(e, 2, [['style.txt', 'bold\n']]);
  const b3 = work(e, 3, [['menu.txt', 'menu\n']]);
  e.ok(['report', 'B3', '--done', 'all'], { cwd: b3.wt });
  e.ok(['pr', 'B3', 'https://forge.example/pull/3']);

  const cancel = e.ok(['cancel', 'B1', '--why', 'not the page after all']);
  assert.match(cancel, /^B2 stands on B1 and holds its work: it cannot be reported, recorded or landed now; .*cancel B2 --why "B1, which it stood on, was cancelled" sends its cards back to Ready to start again from origin\/main$/m);
  assert.match(cancel, /^B3 stands on B1 and holds its work/m);

  const rep = e.run(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  assert.notEqual(rep.code, 0);
  assert.match(rep.all, /B2 not taken: it stands on B1, which was cancelled, so its branch holds B1's work, which nobody will review or count and which would reach origin\/main with it; cancel it, and its cards go back to Ready to start again from origin\/main/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report' && x.batch === e.events().find((y) => y.do === 'batch.open' && y.no === 2).id).length, 0);
  assert.match(e.ok(['brief', 'B2'], { cwd: b2.wt }), /## What it stands on\nB1 \(cards 1\), which this batch started on, was cancelled: .* The tool takes no report of this batch now/);

  assert.notEqual(e.run(['pr', 'B3', 'https://forge.example/pull/3']).code, 0);
  forgeMerges(e, forge, b3.branch);
  const land = e.run(['land', 'B3']);
  assert.notEqual(land.code, 0);
  assert.match(land.all, /B3 not landed: it stands on B1, which was cancelled/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
  const moves = e.json(['next']).moves;
  assert.ok(moves.some((m) => /cancel B2 --why/.test(m.cmd) && /B2 stands on B1, which was cancelled, and holds its work/.test(m.text)), JSON.stringify(moves));

  e.ok(['cancel', 'B2', '--why', 'B1, which it stood on, was cancelled']);
  assert.equal(e.json(['show', '2']).column, 'ready');
}));
