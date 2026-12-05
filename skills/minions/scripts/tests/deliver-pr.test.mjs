import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, cloneRepo, parts } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function prBoard(e, init = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') || (fs.existsSync('page.txt') && fs.existsSync('clash.txt')) ? 1 : 0);\n");
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`, ...init]);
  e.ok(['set', 'deliver', 'pr', '--words', 'the collective branch comes after the pull requests']);
  const forge = path.join(e.base, 'forge');
  cloneRepo(origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  return { origin, forge };
}

function forgeTakes(e, forge, branch) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'reset', '-q', '--hard', 'origin/main');
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${branch}`);
  return git(forge, 'rev-parse', 'FETCH_HEAD');
}

function forgeMoves(forge, file, text, msg) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'reset', '-q', '--hard', 'origin/main');
  const c = commitFile(forge, file, text, msg);
  git(forge, 'push', '-q', 'origin', 'main');
  return c;
}

function oneBatch(e, files = [['page.txt', 'the page\n']]) {
  e.ok(['add', 'a page', '--c', '[run] the landing check is green', '--area', 'pages', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'branch', '--show-current');
  let tip = null;
  for (const [f, t] of files) tip = commitFile(wt, f, t, `1: ${f}`);
  return { wt, branch, tip };
}

test('local landing stays the default and deliver pr is the owner\'s to set', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.equal(e.json(['config']).deliver, 'local');
  const r = e.run(['set', 'deliver', 'pr']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /owner/);
  assert.equal(e.events().filter((x) => x.do === 'config').length, 0);
}));

test('with deliver pr a green report moves nothing and waits for its pull request; pr records the address; a merge commit lands it', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const mainBefore = git(e.dir, 'rev-parse', 'main');
  const originBefore = git(origin, 'rev-parse', 'main');
  const { wt, branch, tip } = oneBatch(e);
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green on origin\/main at [0-9a-f]{7} · fast green in .* \(R\d+\) · nothing moved: it lands when the tool finds its work in origin\/main$/m);
  assert.match(out, /^it waits for its pull request: open one into main and record it: .*minions pr B1 <address>$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.equal(git(origin, 'rev-parse', 'main'), originBefore);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const next = e.json(['next']);
  assert.ok(next.moves.some((m) => /pr B1 <address>$/.test(m.cmd) && /green on origin\/main, waits for its pull request/.test(m.text)), JSON.stringify(next.moves));

  const again = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.notEqual(again.code, 0);
  assert.match(again.all, /green on origin\/main: it waits for its pull request/);

  const url = 'https://forge.example/acme/site/pull/7';
  const rec = e.ok(['pr', 'B1', url]);
  assert.match(rec, /^B1 in a pull request: https:\/\/forge\.example\/acme\/site\/pull\/7 · cards 1$/m);
  assert.match(rec, /when it is merged: .*land B1/);
  assert.match(e.ok(['show', 'B1']), /^B1 reported, in a pull request: https:\/\/forge\.example\/acme\/site\/pull\/7 · cards 1/m);
  assert.match(e.ok(['show', '1']), /^batch: B1 reported, in a pull request: https:\/\/forge/m);
  const board = e.json(['board']);
  const b1 = board.columns.doing.find((x) => x.batch === 'B1');
  assert.equal(b1.pr, url);
  assert.match(b1.line, /in a pull request/);
  assert.equal(b1.cards[0].pr, url);
  assert.ok(e.json(['next']).moves.some((m) => /land B1$/.test(m.cmd) && m.text.includes(url)));

  const early = e.run(['land', 'B1']);
  assert.notEqual(early.code, 0);
  assert.match(early.all, /B1 not landed: origin\/main at [0-9a-f]{7} does not hold its work yet/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0);

  const pushed = forgeTakes(e, forge, branch);
  assert.equal(pushed, tip);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const landed = e.ok(['land', 'B1']);
  assert.match(landed, /^B1 landed at [0-9a-f]{7} · fast green .* · cards 1 done$/m);
  assert.match(landed, /^found in origin\/main: its reported tip [0-9a-f]{7} is in origin\/main$/m);
  const ev = e.events().find((x) => x.do === 'batch.land');
  assert.equal(ev.commit, merge);
  assert.ok(ev.checked);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.ok(!fs.existsSync(wt));
}));

test('after a squash the commit the worker names lands the batch; a commit that brings something else is refused', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['style.txt', 'bold\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/8']);
  const other = forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');

  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  git(forge, 'commit', '-q', '-m', 'A page (#8)');
  const squash = git(forge, 'rev-parse', 'HEAD');
  const after = commitFile(forge, 'later.txt', 'later\n', 'later work');
  git(forge, 'push', '-q', 'origin', 'main');

  const notYet = e.run(['land', 'B1']);
  assert.notEqual(notYet.code, 0);
  assert.match(notYet.all, /does not hold its work yet \(https:\/\/forge\.example\/pull\/8\)/);
  assert.match(notYet.all, /land B1 --commit <commit>/);

  const unrelated = e.run(['land', 'B1', '--commit', other]);
  assert.notEqual(unrelated.code, 0);
  assert.match(unrelated.all, /does not bring B1's change to page\.txt, style\.txt/);
  const later = e.run(['land', 'B1', '--commit', after]);
  assert.notEqual(later.code, 0);
  assert.match(later.all, /does not bring B1's change: [0-9a-f]{7} before it holds it already/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);

  const landed = e.ok(['land', 'B1', '--commit', squash]);
  assert.match(landed, /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.match(landed, new RegExp(`^found in origin/main: ${squash.slice(0, 7)} in origin/main brings its change$`, 'm'));
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, squash);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('after a rebase the last rebased commit lands the batch; one that brings only part of it, or other content in its files, is refused', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['style.txt', 'bold\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/9']);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');

  forgeTakes(e, forge, branch);
  const mb = git(forge, 'merge-base', 'HEAD', 'FETCH_HEAD');
  const picks = git(forge, 'rev-list', '--reverse', `${mb}..FETCH_HEAD`).split('\n');
  for (const c of picks) git(forge, 'cherry-pick', c);
  const last = git(forge, 'rev-parse', 'HEAD');
  const first = git(forge, 'rev-parse', 'HEAD~1');
  commitFile(forge, 'page.txt', 'someone rewrote the page\n', 'a different page');
  const different = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const part = e.run(['land', 'B1', '--commit', first]);
  assert.notEqual(part.code, 0);
  assert.match(part.all, /does not bring B1's change to page\.txt, style\.txt/);
  const changed = e.run(['land', 'B1', '--commit', different]);
  assert.notEqual(changed.code, 0);
  assert.match(changed.all, /does not bring B1's change to page\.txt, style\.txt/);

  const landed = e.ok(['land', 'B1', '--commit', last]);
  assert.match(landed, /^B1 landed at /m);
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, last);
}));

test('pr --closed sends the batch back; a target that moved is merged in by the worker and costs no attempt', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/10']);

  forgeMoves(forge, 'page.txt', 'their page\n', 'someone else made the page');
  git(e.dir, 'fetch', '-q', 'origin');
  const m = (() => {
    try {
      git(wt, 'merge', '-q', 'origin/main');
      return null;
    } catch {
      return 'conflict';
    }
  })();
  assert.equal(m, 'conflict');
  fs.writeFileSync(path.join(wt, 'page.txt'), 'the page, with theirs\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: merge origin/main');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green on origin\/main at /m);
  assert.match(out, /^in a pull request: https:\/\/forge\.example\/pull\/10; when it is merged/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0);

  const closed = e.ok(['pr', 'B1', '--closed', '--why', 'the owner wants it another way']);
  assert.match(closed, /^B1 back to you: its pull request https:\/\/forge\.example\/pull\/10 was closed: the owner wants it another way$/m);
  const show = e.json(['show', 'B1']);
  assert.equal(show.state, 'back');
  assert.equal(show.pr, null);
  assert.match(e.ok(['show', 'B1']), /back: its pull request was closed: https:\/\/forge\.example\/pull\/10: the owner wants it another way/);
  const noPr = e.run(['pr', 'B1', 'https://forge.example/pull/11']);
  assert.notEqual(noPr.code, 0);
}));

test('pr is refused on a board that lands locally', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'p\n', '1: page');
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r = e.run(['pr', 'B1', 'https://forge.example/pull/1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /lands its work itself \(deliver local\)/);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a pull request that carries commits made after the report does not land on the old check; after a report again it lands', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/12']);
  commitFile(wt, 'style.txt', 'after a review comment\n', '1: what the review asked');

  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #12', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const merged = e.run(['land', 'B1']);
  assert.notEqual(merged.code, 0);
  assert.match(merged.all, /B1 not landed: the pull request carries 1 commit made after the report, and origin\/main holds them; the landing check never ran on what origin\/main holds/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);

  const landed = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(landed, /^origin\/main held its work before the tool checked it: checked on [0-9a-f]{7}, where its work is$/m);
  assert.match(landed, /^B1 landed at /m);
  assert.doesNotMatch(landed, /did not land/);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

function prWithLater(e) {
  const { origin, forge } = prBoard(e);
  const { wt, branch, tip } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/13']);
  return { origin, forge, wt, branch, tip };
}

function refusedAfterReport(e) {
  const r = e.run(['land', 'B1']);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, /made after the report, and origin\/main holds them/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
  return r;
}

test('a fast-forward that brings commits made after the report is refused; a report again checks them', withEnv({}, (e) => {
  const { forge, wt, branch } = prWithLater(e);
  commitFile(wt, 'broken.txt', 'the check would fail\n', '1: after the report');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--ff-only', '-q', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  refusedAfterReport(e);
  const again = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(again, /^B1 back to you: origin\/main holds its work at [0-9a-f]{7}, merged before the tool checked it, and there landing check fast RED/m);
}));

test('a rebase that brings commits made after the report is refused whichever rebased commit is named', withEnv({}, (e) => {
  const { forge, wt, branch } = prWithLater(e);
  commitFile(wt, 'style.txt', 'bold\n', '1: after the report');
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  forgeTakes(e, forge, branch);
  const mb = git(forge, 'merge-base', 'HEAD', 'FETCH_HEAD');
  for (const c of git(forge, 'rev-list', '--reverse', `${mb}..FETCH_HEAD`).split('\n')) git(forge, 'cherry-pick', c);
  const last = git(forge, 'rev-parse', 'HEAD');
  const page = git(forge, 'rev-parse', 'HEAD~1');
  git(forge, 'push', '-q', 'origin', 'main');
  for (const c of [page, last]) {
    const r = e.run(['land', 'B1', '--commit', c]);
    assert.notEqual(r.code, 0, r.all);
  }
  assert.match(e.run(['land', 'B1', '--commit', page]).all, /made after the report, and origin\/main holds them/);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['land', 'B1', '--commit', last]), /^B1 landed at /m);
}));

test('a commit added to the pushed branch on the forge, then fast-forwarded, is refused', withEnv({}, (e) => {
  const { forge, branch } = prWithLater(e);
  forgeTakes(e, forge, branch);
  git(forge, 'checkout', '-q', '-B', branch, 'FETCH_HEAD');
  commitFile(forge, 'suggested.txt', 'applied on the forge\n', 'Apply suggestion');
  git(forge, 'push', '-q', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--ff-only', '-q', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  refusedAfterReport(e);
}));

test('commits after the report that the target does not hold do not stop the landing, and the answer says they did not land', withEnv({}, (e) => {
  const { forge, wt, branch } = prWithLater(e);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  commitFile(wt, 'next.txt', 'started later\n', '1: started after the merge');
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /1 commit on .* came after the report and did not land/);
}));

test('a pull request merged onto a target that moved is checked again where its work is; red there sends it back, green lands on that run', withEnv({}, (e) => {
  const { forge, branch } = prWithLater(e);
  forgeMoves(forge, 'clash.txt', 'breaks the page\n', 'someone else');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const red = e.ok(['land', 'B1']);
  assert.match(red, new RegExp(`^B1 back to you: origin/main holds its work at ${merge.slice(0, 7)}, on a target that moved since the check, and there landing check fast RED`, 'm'));
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
}));

test('a target that moved harmlessly is checked again and the landing rests on that run', withEnv({}, (e) => {
  const { forge, branch } = prWithLater(e);
  forgeMoves(forge, 'other.txt', 'harmless\n', 'someone else');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^origin\/main moved since the check: checked again on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
  const land = e.events().find((x) => x.do === 'batch.land');
  assert.equal(land.commit, merge);
  assert.equal(land.checked, undefined);
  assert.equal(e.events().find((x) => x.do === 'run' && x.id === land.run).commit, merge);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

function landedThroughPr(e) {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/20']);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #20', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  return { origin, forge };
}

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
  assert.match(rb, /^minions\/.+\/B1-revert$/);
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
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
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
  assert.match(r.all, /on a new branch from origin\/main, work and commit there/);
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

function rebasedOnForge(e, forge, origin, wt, branch, extra = null) {
  git(wt, 'push', '-q', origin, branch);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-b', branch, `origin/${branch}`);
  git(forge, 'rebase', '-q', 'origin/main');
  if (extra) commitFile(forge, extra, 'added on the forge\n', 'a suggestion taken');
  git(forge, 'push', '-q', '-f', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  return git(forge, 'rev-parse', 'HEAD');
}

test('a pull request brought up to date on the forge by a rebase, then merged, lands on the merge commit named, checked there', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const merge = rebasedOnForge(e, forge, origin, wt, branch);
  const out = e.ok(['land', 'B1', '--commit', merge]);
  assert.match(out, /checked again on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
}));

test('a pull request rebased on the forge that also carries a commit after the report is refused', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const merge = rebasedOnForge(e, forge, origin, wt, branch, 'style.txt');
  const r = e.run(['land', 'B1', '--commit', merge]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /made after the report, and origin\/main holds them/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
}));

function trimmedTests(e) {
  commitFile(e.dir, 'tests/page.test.js', 'test one\ntest two\ntest three\n', 'tests');
  const board = prBoard(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  const { wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['tests/page.test.js', 'test one\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  return { ...board, wt, branch };
}

test('work merged into the target before the tool checked it lands at the first land, checked where it is, with its protection changes', withEnv({}, (e) => {
  const { forge, branch } = trimmedTests(e);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['land', 'B1']);
  assert.doesNotMatch(out, /waits for its pull request/);
  assert.match(out, /^origin\/main held its work before the tool checked it: checked on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
  const landed = e.events().find((x) => x.do === 'batch.land');
  assert.ok(landed.protect.some((p) => /deleted test lines: tests\/page\.test\.js/.test(p)), JSON.stringify(landed.protect));
  assert.equal(landed.lines, 3);
  assert.equal(landed.checked, undefined);
}));

test('work squashed into the target before the tool checked it lands on the commit named, with its protection changes', withEnv({}, (e) => {
  const { forge, branch } = trimmedTests(e);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  git(forge, 'commit', '-q', '-m', 'A page (#7)');
  const squash = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['land', 'B1', '--commit', squash]);
  assert.match(out, new RegExp(`^B1 landed at ${squash.slice(0, 7)} `, 'm'));
  const landed = e.events().find((x) => x.do === 'batch.land');
  assert.ok(landed.protect.some((p) => /deleted test lines: tests\/page\.test\.js/.test(p)), JSON.stringify(landed.protect));
}));

test('with deliver pr the release check is not ready while the local target does not hold what landed in the remote target', withEnv({}, (e) => {
  const full = script(e, 'full.mjs', 'process.exit(0)\n');
  const { forge } = prBoard(e, ['--check', `full=${full}`]);
  e.ok(['run', 'full']);
  assert.equal(e.run(['gate']).code, 0);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  e.ok(['land', 'B1']);
  const g = e.run(['gate']);
  assert.notEqual(g.code, 0);
  assert.match(g.all, /^main at [0-9a-f]{7} does not hold origin\/main at [0-9a-f]{7}, where the work lands: pull it in the checkout of main, then .*minions run full there$/m);
  assert.match(g.all, /^not ready: .*main behind origin\/main/m);
  git(e.dir, 'merge', '--ff-only', '-q', 'origin/main');
  const pulled = e.run(['gate']);
  assert.doesNotMatch(pulled.all, /behind/);
  assert.match(pulled.all, /^full: not run at /m);
  e.ok(['run', 'full']);
  const ran = e.run(['gate']);
  assert.match(ran.all, /^full: green at /m);
  assert.doesNotMatch(ran.all, /behind|not run/);
}));

test('with deliver pr a question that holds a card keeps its batch from going green for a pull request until it is answered', withEnv({}, (e) => {
  prBoard(e);
  const { wt } = oneBatch(e);
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: '1' })]);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /reported, not landed: card 1 is held by Q1/);
  assert.equal(e.events().filter((x) => x.do === 'batch.green').length, 0);
  e.ok(['answer', 'Q1', 'yes', '--words', 'yes']);
  assert.match(e.ok(['land', 'B1']), /B1 green on origin\/main/);
}));

test('handing out, reporting and landing through pull requests leave the repository\'s record of its last fetch as another session left it', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  git(e.dir, 'fetch', '-q', 'origin', 'main');
  const file = path.join(e.dir, '.git', 'FETCH_HEAD');
  const planted = fs.readFileSync(file, 'utf8').replace(/\tbranch 'main'/, "\tbranch 'side'");
  fs.writeFileSync(file, planted);
  const same = (step) => assert.equal(fs.readFileSync(file, 'utf8'), planted, `${step} rewrote FETCH_HEAD`);
  const { wt, branch } = oneBatch(e);
  same('dispatch');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  same('report');
  e.ok(['pr', 'B1', 'https://forge.example/pull/9']);
  git(e.dir, 'push', '-q', 'origin', branch);
  assert.notEqual(e.run(['land', 'B1']).code, 0);
  same('a land that finds nothing yet');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #9', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  e.ok(['land', 'B1']);
  same('land');
}));

test('with deliver pr what the forge brought for a batch is no side work once the owner pulls main: a merge, a squash, a fast-forward and rebased copies', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const ways = {
    merge: (branch) => { forgeTakes(e, forge, branch); git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request', 'FETCH_HEAD'); },
    squash: (branch) => { forgeTakes(e, forge, branch); git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD'); git(forge, 'commit', '-q', '-m', 'a squashed pull request'); },
    fastForward: (branch) => { forgeTakes(e, forge, branch); git(forge, 'merge', '--ff-only', '-q', 'FETCH_HEAD'); },
    rebase: (branch) => { forgeTakes(e, forge, branch); git(forge, 'cherry-pick', 'FETCH_HEAD~2..FETCH_HEAD'); },
  };
  let n = 0;
  for (const [way, take] of Object.entries(ways)) {
    n++;
    e.ok(['add', `a ${way} page`, '--c', '[run] green', '--area', way, '--words', 'make it']);
    const wt = wtOf(e.ok(['dispatch', String(n)]));
    const branch = git(wt, 'branch', '--show-current');
    commitFile(wt, `${way}-one.txt`, 'one\n', `${n}: one`);
    commitFile(wt, `${way}-two.txt`, 'two\n', `${n}: two`);
    e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt });
    if (way === 'rebase') forgeMoves(forge, 'moved.txt', 'someone else\n', 'someone else');
    take(branch);
    git(forge, 'push', '-q', 'origin', 'main');
    const named = way === 'squash' || way === 'rebase' ? ['--commit', git(forge, 'rev-parse', 'HEAD')] : [];
    e.ok(['land', `B${n}`, ...named]);
    git(e.dir, 'fetch', '-q', 'origin');
    git(e.dir, 'merge', '--ff-only', '-q', 'origin/main');
    const side = e.json(['health']).side_work;
    assert.equal(side.value, way === 'rebase' ? 1 : 0, `${way}: ${side.detail}`);
    if (way === 'rebase') assert.equal(git(e.dir, 'log', '-1', '--format=%s', side.detail), 'someone else');
  }
}));

test('with deliver pr health says that the local target lags behind the remote one it shows', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  assert.doesNotMatch(e.ok(['health']), /behind/);
  assert.doesNotMatch(e.ok(['next']), /behind/);
  forgeMoves(forge, 'one.txt', 'one\n', 'one');
  forgeMoves(forge, 'two.txt', 'two\n', 'two');
  git(e.dir, 'fetch', '-q', 'origin');
  const out = e.ok(['health']);
  assert.match(out, /^side work: .*main is 2 commits behind origin\/main/m);
  assert.match(out, /^probes: .*main is 2 commits behind origin\/main/m);
  assert.match(e.ok(['next']), /^health: .* · main is 2 commits behind origin\/main: side work and probes are of main as it is here$/m);
  const h = e.json(['health']);
  assert.equal(h.probes.lag, 'main is 2 commits behind origin/main');
  assert.equal(h.probes.level, 'warn');
  assert.equal(h.side_work.level, 'warn');
  git(e.dir, 'merge', '--ff-only', '-q', 'origin/main');
  assert.doesNotMatch(e.ok(['health']), /behind/);
}));

test('with deliver pr a revert whose pull request was closed is forgotten by revert --closed, and a later revert makes it anew', withEnv({}, (e) => {
  const { forge } = landedThroughPr(e);
  assert.match(e.run(['revert', 'B1', '--closed', '--why', 'none waits']).all, /B1 has no revert waiting/);
  const rb = e.ok(['revert', 'B1', '--why', 'gone']).match(/on branch (\S+),/)[1];
  assert.match(e.run(['revert', 'B1']).all, /when its pull request was closed: .*revert B1 --closed --why/);
  assert.notEqual(e.run(['revert', 'B1', '--closed']).code, 0);
  git(e.dir, 'branch', '-D', rb);
  const out = e.ok(['revert', 'B1', '--closed', '--why', 'the pull request was turned down']);
  assert.match(out, /^B1's revert is forgotten: the pull request was turned down · cards 1 stay landed/m);
  assert.ok(!e.json(['next']).moves.some((x) => /revert B1$/.test(x.cmd)));
  assert.doesNotMatch(e.ok(['show', 'B1']), /its revert waits/);
  assert.match(e.ok(['revert', 'B1', '--why', 'gone after all']), /^B1 revert made at /m);
  e.ok(['revert', 'B1', '--closed', '--why', 'again']);
  assert.ok(!git(e.dir, 'branch', '--list', rb));
  e.ok(['revert', 'B1', '--why', 'once more']);
  forgeTakes(e, forge, rb);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #23', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.run(['revert', 'B1', '--closed', '--why', 'too late']).all, /holds its revert/);
  assert.match(e.ok(['revert', 'B1']), /^B1 reverted at /m);
}));
