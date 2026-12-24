import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, parts, wtOf } from '../board.mjs';
import { prBoard, forgeTakes, forgeMoves, oneBatch, landedThroughPr, rebasedOnForge } from '../deliver-pr-board-kit.mjs';

test('a pull request rebased on the forge that also carries a commit after the report is refused', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const merge = rebasedOnForge(e, forge, origin, wt, branch, 'style.txt');
  const r = e.run(['land', 'B1', '--commit', merge]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /made after the report, and origin\/main holds them/);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 0);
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
  const landed = e.state().record.find((x) => x.do === 'batch.land');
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
  const landed = e.state().record.find((x) => x.do === 'batch.land');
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
  assert.match(g.all, /^main at [0-9a-f]{7} does not hold origin\/main at [0-9a-f]{7}, where the work lands: pull it in the checkout of main, then .*minions gate there$/m);
  assert.match(g.all, /^not ready: .*main behind origin\/main/m);
  git(e.dir, 'merge', '--ff-only', '-q', 'origin/main');
  const pulled = e.run(['gate']);
  assert.match(pulled.all, /^full \(before a release\): green at /m, 'the release gate runs a check that has not run at the tip');
  assert.doesNotMatch(pulled.all, /behind|not run/);
}));

test('with deliver pr a question that holds a card keeps its batch from going green for a pull request until it is answered', withEnv({}, (e) => {
  prBoard(e);
  const { card, wt } = oneBatch(e);
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: String(card) })]);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), new RegExp(`reported, not landed: card ${card} is held by Q1`));
  assert.equal(e.state().record.filter((x) => x.do === 'batch.green').length, 0);
  e.ok(['answer', 'Q1', 'yes', '--read', 'rule', '--words', 'yes']);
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
    const card = e.card(`a ${way} page`, '[run] green', ['--area', way, '--words', 'make it']);
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    const branch = git(wt, 'branch', '--show-current');
    commitFile(wt, `${way}-one.txt`, 'one\n', `${card}: one`);
    commitFile(wt, `${way}-two.txt`, 'two\n', `${card}: two`);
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

test('with deliver pr and deliver.remote naming another remote, the target is fetched from that remote and compared with it, not with origin', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const mirror = path.join(e.base, 'mirror.git');
  git(e.base, 'clone', '-q', '--bare', path.join(e.base, 'origin.git'), mirror);
  git(e.dir, 'remote', 'add', 'mirror', mirror);
  e.ok(['set', 'deliver.remote', 'mirror', '--words', 'the code goes to mirror']);
  commitFile(forge, 'one.txt', 'one\n', 'one');
  const ahead = commitFile(forge, 'two.txt', 'two\n', 'two');
  git(forge, 'push', '-q', mirror, 'main');
  git(e.dir, 'fetch', '-q', 'mirror');
  const out = e.ok(['health']);
  assert.match(out, /^side work: .*main is 2 commits behind mirror\/main/m);
  assert.match(out, /^probes: .*main is 2 commits behind mirror\/main/m);
  assert.doesNotMatch(out, /behind origin\/main/);
  const card = e.card('a page', '[run] green', ['--area', 'pages', '--words', 'make it']);
  git(e.dir, 'remote', 'set-url', 'mirror', path.join(e.base, 'gone.git'));
  const offline = e.ok(['dispatch', String(card)]);
  assert.match(offline, new RegExp(`^git could not fetch main from mirror \\(.*\\): B1 starts from mirror/main as fetched before, at ${ahead.slice(0, 7)}$`, 'm'));
}));

test('with deliver pr a revert whose pull request was closed is forgotten by revert --closed, and a later revert makes it anew', withEnv({}, (e) => {
  const { card, forge } = landedThroughPr(e);
  assert.match(e.run(['revert', 'B1', '--closed', '--why', 'none waits']).all, /B1 has no revert waiting/);
  const rb = e.ok(['revert', 'B1', '--why', 'gone']).match(/on branch (\S+),/)[1];
  assert.match(e.run(['revert', 'B1']).all, /when its pull request was closed: .*revert B1 --closed --why/);
  assert.notEqual(e.run(['revert', 'B1', '--closed']).code, 0);
  git(e.dir, 'branch', '-D', rb);
  const out = e.ok(['revert', 'B1', '--closed', '--why', 'the pull request was turned down']);
  assert.match(out, new RegExp(`^B1's revert is forgotten: the pull request was turned down · cards ${card} stay landed`, 'm'));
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
