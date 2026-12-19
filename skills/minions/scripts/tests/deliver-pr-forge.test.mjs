import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf } from './helpers.mjs';
import { wtOf, prBoard, forgeTakes, forgeMoves, oneBatch } from './deliver-pr-kit.mjs';
import { landedThroughPr, rebasedOnForge } from './deliver-pr-forge-kit.mjs';

test('with deliver pr a new batch starts from the fetched remote target, also one a platform checks out, and from the last fetch when the remote cannot be reached', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const mainBefore = git(e.dir, 'rev-parse', 'main');
  const moved = forgeMoves(forge, 'other.txt', 'landed through a pull request\n', 'Merge pull request #1');
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'make it']);
  e.ok(['add', 'a style', '--c', '[run] green', '--area', 'styles', '--words', 'make it']);
  e.ok(['add', 'a menu', '--c', '[run] green', '--area', 'menus', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.equal(git(wt, 'rev-parse', 'HEAD'), moved);
  assert.ok(fs.existsSync(path.join(wt, 'other.txt')));
  const opens = () => e.events().filter((x) => x.do === 'batch.open');
  assert.equal(opens()[0].base, moved);
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);

  const moved2 = forgeMoves(forge, 'more.txt', 'more\n', 'Merge pull request #2');
  const brought = e.ok(['dispatch', '2', '--bring']);
  assert.match(brought, /on a branch of your own from origin\/main/);
  assert.equal(opens()[1].base, moved2);
  assert.match(e.run(['brief', 'B2']).all, /git worktree add -b <branch> <folder> origin\/main/);
  const own = path.join(e.base, 'own');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'mine', own, 'origin/main');
  assert.match(e.ok(['brief', 'B2'], { cwd: own }), /^B2 lives here now: /m);

  git(e.dir, 'remote', 'set-url', 'origin', path.join(e.base, 'gone.git'));
  const offline = e.ok(['dispatch', '3']);
  assert.match(offline, new RegExp(`^git could not fetch main from origin \\(.*\\): B3 starts from origin/main as fetched before, at ${moved2.slice(0, 7)}$`, 'm'));
  assert.equal(opens()[2].base, moved2);
}));

test('with deliver pr a revert is made on the fetched target and waits on a branch of its own for a pull request; its cards stay landed until the target holds it', withEnv({}, (e) => {
  const { origin, forge } = landedThroughPr(e);
  const mainBefore = git(e.dir, 'rev-parse', 'main');
  const later = forgeMoves(forge, 'other.txt', 'later work\n', 'someone else');
  const out = e.ok(['revert', 'B1', '--why', 'the owner wants it gone']);
  const m = out.match(new RegExp(`^B1 revert made at ([0-9a-f]{7}) on branch (\\S+), on origin/main at ${later.slice(0, 7)} · fast green \\(R\\d+\\) · nothing moved: cards 1 stay landed until origin/main holds the revert$`, 'm'));
  assert.ok(m, out);
  const rb = m[2];
  assert.match(rb, /^revert-[a-z0-9-]+$/);
  assert.match(out, new RegExp(`^it waits for its pull request: push ${rb} and open one into main; when it is merged: .*revert B1; after a squash or a rebase, name the commit that brought it: .*revert B1 --commit <commit>$`, 'm'));
  const revertCommit = git(e.dir, 'rev-parse', rb);
  assert.ok(revertCommit.startsWith(m[1]));
  assert.equal(git(e.dir, 'rev-parse', `${rb}^`), later);
  const files = git(e.dir, 'ls-tree', '--name-only', rb).split('\n');
  assert.ok(!files.includes('page.txt') && files.includes('other.txt'), files.join(' '));
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.equal(git(origin, 'rev-parse', 'main'), later);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B1-revert'));
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.notEqual(e.run(['dispatch', '1']).code, 0);
  assert.match(e.ok(['show', 'B1']), new RegExp(`^B1 landed at [0-9a-f]{7}, its revert waits for its pull request on ${rb}`, 'm'));
  assert.ok(e.json(['next']).moves.some((x) => /revert B1$/.test(x.cmd) && x.text.includes(rb)));

  const early = e.run(['revert', 'B1']);
  assert.notEqual(early.code, 0);
  assert.match(early.all, /B1 not reverted yet: origin\/main at [0-9a-f]{7} does not hold its revert/);
  assert.equal(e.events().filter((x) => x.do === 'batch.revert').length, 0);

  forgeTakes(e, forge, rb);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #22', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const found = e.ok(['revert', 'B1']);
  assert.match(found, new RegExp(`^B1 reverted at ${merge.slice(0, 7)} · found in origin/main: the revert ${revertCommit.slice(0, 7)} is in origin/main · cards 1 back in Ready$`, 'm'));
  const ev = e.events().find((x) => x.do === 'batch.revert');
  assert.equal(ev.commit, merge);
  assert.equal(ev.checked, revertCommit);
  assert.equal(ev.why, 'the owner wants it gone');
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.ok(!git(e.dir, 'branch', '--list', rb));
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.ok(!fs.existsSync(path.join(wt, 'page.txt')));
}));

test('with deliver pr a revert after a squash takes back exactly the change of the batch, and a squashed revert is found by the commit named', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['style.txt', 'bold\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  git(forge, 'commit', '-q', '-m', 'A page (#21)');
  const squash = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1', '--commit', squash]), /^B1 landed at /m);
  forgeMoves(forge, 'other.txt', 'later work\n', 'someone else');
  const out = e.ok(['revert', 'B1', '--why', 'gone']);
  const rb = out.match(/on branch (\S+),/)[1];
  const files = git(e.dir, 'ls-tree', '--name-only', rb).split('\n');
  assert.ok(!files.includes('page.txt') && !files.includes('style.txt') && files.includes('other.txt'), files.join(' '));

  forgeTakes(e, forge, rb);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  git(forge, 'commit', '-q', '-m', 'Revert a page (#23)');
  const squashed = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.notEqual(e.run(['revert', 'B1']).code, 0);
  const wrong = e.run(['revert', 'B1', '--commit', squash]);
  assert.notEqual(wrong.code, 0);
  assert.match(wrong.all, /does not hold its revert/);
  assert.match(e.ok(['revert', 'B1', '--commit', squashed]), new RegExp(`^B1 reverted at ${squashed.slice(0, 7)} · found in origin/main: ${squashed.slice(0, 7)} in origin/main brings the revert`, 'm'));
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('with deliver pr the revert of a batch the tool landed itself before the switch takes back only that batch, not what its worker merged in', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${check}`]);
  const { wt } = oneBatch(e);
  commitFile(e.dir, 'other.txt', 'someone else\n', 'work of someone else on main');
  git(wt, 'merge', '-q', '--no-edit', 'main');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  git(e.dir, 'push', '-q', 'origin', 'main');
  e.ok(['set', 'deliver', 'pr', '--words', 'from now on through pull requests']);
  const out = e.ok(['revert', 'B1', '--why', 'gone']);
  const files = git(e.dir, 'ls-tree', '--name-only', out.match(/on branch (\S+),/)[1]).split('\n');
  assert.ok(!files.includes('page.txt') && files.includes('other.txt'), files.join(' '));
}));

test('with deliver pr the review of landed work opens on the fetched target, and its brief shows the runs of the landing check', withEnv({}, (e) => {
  landedThroughPr(e);
  const opened = e.ok(['review', '--debt']);
  const v = e.events().filter((x) => x.do === 'review.open').pop();
  assert.equal(v.to, git(e.dir, 'rev-parse', 'origin/main'));
  assert.ok(fs.existsSync(path.join(v.worktree, 'page.txt')));
  const brief = e.ok(['brief', 'V1', '--code', codeOf(opened)]);
  assert.match(brief, /the landing check is green\s+seen: R\d+ fast green at [0-9a-f]{7}/);
  assert.doesNotMatch(brief, /not run at/);
}));

test('with deliver pr the review of a batch that merged the remote target leaves out what that target brought', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  const moved = forgeMoves(forge, 'other.txt', 'someone else\n', 'Merge pull request #3');
  git(wt, 'fetch', '-q', 'origin');
  git(wt, 'merge', '-q', '--no-edit', 'origin/main');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const v = e.events().filter((x) => x.do === 'review.open').pop();
  assert.equal(v.merged, moved);
  assert.ok(!git(e.dir, 'diff', '--name-only', v.from, v.to).split('\n').includes('other.txt'));
  assert.match(e.ok(['brief', 'V1']), /The batch merged origin\/main at /);
}));

test('with deliver pr a report of a batch with no checkout yet tells its worker to branch from the remote target', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', 'a page', '--c', '[run] the landing check is green', '--area', 'pages', '--words', 'make the page']);
  e.ok(['dispatch', '1', '--bring']);
  const r = e.run(['report', 'B1', '--done', 'all']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /on a new branch from origin\/main, then works, commits and reports there/);
}));

test('a landing that must check the batch\'s worktree is refused while it holds uncommitted changes, and keeps them', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  fs.writeFileSync(path.join(wt, 'README.md'), 'being written\n');
  fs.writeFileSync(path.join(wt, 'notes.txt'), 'new and not committed\n');
  const r = e.run(['land', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /B1 not landed: its worktree .* has uncommitted changes in README\.md, notes\.txt, and the landing is checked there on a clean tree/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land' || x.do === 'batch.fail').length, 0);
  assert.equal(fs.readFileSync(path.join(wt, 'README.md'), 'utf8'), 'being written\n');
  assert.equal(git(wt, 'branch', '--show-current'), branch);
  git(wt, 'checkout', '-q', '--', 'README.md');
  fs.rmSync(path.join(wt, 'notes.txt'));
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a landing that needs no check in the batch\'s worktree keeps the worktree with its uncommitted changes', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  fs.writeFileSync(path.join(wt, 'README.md'), 'being written\n');
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^uncommitted changes in .* did not land \(README\.md\); the branch and the worktree stay$/m);
  assert.equal(fs.readFileSync(path.join(wt, 'README.md'), 'utf8'), 'being written\n');
  assert.equal(git(wt, 'branch', '--show-current'), branch);
}));

test('a local landing is refused while the batch\'s worktree holds uncommitted changes', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  const { wt } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.writeFileSync(path.join(wt, 'README.md'), 'being written\n');
  const r = e.run(['land', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /B1 not landed: its worktree .* has uncommitted changes in README\.md/);
  assert.equal(fs.readFileSync(path.join(wt, 'README.md'), 'utf8'), 'being written\n');
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
}));

function updatedOnForge(e, forge, origin, wt, branch) {
  git(wt, 'push', '-q', origin, branch);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-b', branch, `origin/${branch}`);
  git(forge, 'merge', '--no-ff', '-q', '-m', "Merge branch 'main' into the pull request", 'origin/main');
}

test('a pull request brought up to date with the target on the forge lands, checked where its work is', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  updatedOnForge(e, forge, origin, wt, branch);
  git(forge, 'push', '-q', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^origin\/main moved since the check: checked again on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
}));

test('a pull request brought up to date on the forge that also carries a commit after the report is refused, and counts only that commit', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  updatedOnForge(e, forge, origin, wt, branch);
  commitFile(forge, 'style.txt', 'added on the forge\n', 'a suggestion taken');
  git(forge, 'push', '-q', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  const r = e.run(['land', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /the pull request carries 1 commit made after the report, and origin\/main holds them/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
}));

test('a pull request brought up to date on the forge by a rebase, then merged, lands on the merge commit named, checked there', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const merge = rebasedOnForge(e, forge, origin, wt, branch);
  const out = e.ok(['land', 'B1', '--commit', merge]);
  assert.match(out, /checked again on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
}));
