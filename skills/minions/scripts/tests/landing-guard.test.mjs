import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, tmpDir } from './helpers.mjs';
import { keepRef } from '../lib/git.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { NEXT } from '../lib/store.mjs';
import { healthDetail } from '../lib/health.mjs';
import { runner } from './engine-kit.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function okCheck(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('a commit added to the branch after the report does not land: the landing merges the reported tip, and the checkout and branch go while the late commit is kept under a reference', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--class', 'critical', '--area', 'a', '--words', 'add it']);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'branch', '--show-current');
  const reported = commitFile(wt, 'about.txt', 'about\n', '1: about');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: ready to land/);
  const late = commitFile(wt, 'late.txt', 'not reported\n', '1: after the report');
  const out = e.ok(['land', 'B1']);
  const loop = e.events().find((x) => x.do === 'init').loop;
  assert.match(out, /^B1 landed at /m);
  assert.match(out, new RegExp(`^removed the worktree and the branch ${branch}; 1 commit on ${branch} came after the report and did not land, and is kept under ${keepRef(loop, 'B1-unlanded')}$`, 'm'));
  const landed = git(e.dir, 'rev-parse', 'main');
  assert.equal(git(e.dir, 'rev-parse', 'main^2'), reported);
  assert.ok(fs.existsSync(path.join(e.dir, 'about.txt')));
  assert.ok(!fs.existsSync(path.join(e.dir, 'late.txt')));
  assert.ok(!fs.existsSync(wt), 'its checkout is gone');
  assert.equal(git(e.dir, 'branch', '--list', branch), '', 'and so is its branch');
  assert.equal(git(e.dir, 'rev-parse', keepRef(loop, 'B1-unlanded')), late);
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, landed);
}));

function redWhenBroken(e) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('a landing check red on the target by itself too charges the batch nothing: it lands, one defect is filed from the red run, and the check holds no other landing', withEnv({}, (e) => {
  redWhenBroken(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['add', '--tag', 'feature:work', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  const broken = git(e.dir, 'rev-parse', 'main');
  commitFile(wt1, 'menu.txt', 'menu\n', '1: menu');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  assert.match(out, /^B1 landed at \w+ · fast red, known \(R1\) · /m);
  assert.match(out, /^B1 not charged for fast: it is red on main by itself too \(R2\); filed 3 ready \(defect from R2\); it holds no landing until it is green on main again$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main^1'), broken);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.ok(!e.events().some((x) => x.do === 'batch.fail' && x.kind === 'red'));
  const known = e.events().find((x) => x.do === 'batch.fail' && x.kind === 'known');
  assert.equal(known.commit, broken);
  assert.equal(known.check, 'fast');
  const target = e.events().filter((x) => x.do === 'run').find((x) => x.id === known.run);
  assert.equal(target.where, 'target');
  assert.equal(target.commit, broken);
  const defect = e.json(['show', '3']);
  assert.equal(defect.kind, 'defect');
  assert.equal(defect.column, 'ready');
  assert.match(e.ok(['next']), /^known red, being fixed, holding no landing: fast \(card 3 fixes it\) on main +→ minions show 3$/m);
  assert.deepEqual(e.json(['board']).known.map((k) => [k.check, k.card, k.target]), [['fast', 3, 'main']]);
  assert.match(e.ok(['brief', 'B2']), /^## Red on the target, known and being fixed\ncheck fast is red on main since \w+: card 3 fixes it\. What it fails on main is not yours: it is not charged to you and not filed again; a test in it that fails with your work and not on main is yours\.$/m);
  commitFile(wt2, 'footer.txt', 'footer\n', '2: footer');
  const runs = e.events().filter((x) => x.do === 'run' && x.where === 'target').length;
  const second = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(second, /^B2 landed at \w+ · fast red, known \(R\d+\) · /m);
  assert.match(second, /^not charged, known red on main and being fixed: fast \(card 3 fixes it\)$/m);
  assert.equal(e.events().filter((x) => x.do === 'run' && x.where === 'target').length, runs, 'a known red is not run again on the target');
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 3, 'and is filed only once');
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  assert.doesNotMatch(e.ok(['brief', 'B3'], { cwd: wt3 }), /Red on the target, known and being fixed/, 'the batch that fixes it is not told it is not its own');
  git(wt3, 'rm', '-q', 'broken.txt');
  git(wt3, 'commit', '-q', '-m', '3: main is green again');
  assert.match(e.ok(['report', 'B3', '--done', 'all'], { cwd: wt3 }), /^B3 landed at \w+ · fast green in /m);
  assert.deepEqual(e.json(['board']).known, []);
  for (const lbl of ['B1', 'B2']) assert.equal(e.json(['show', lbl]).fails.filter((f) => f.kind !== 'known').length, 0);
}));

function namesFailures(e) {
  const check = script(e, 'suite.mjs', "import fs from 'node:fs';\nconst bad = fs.readdirSync('.').filter((f) => f.startsWith('broken')).sort();\nbad.forEach((f, i) => console.log(`not ok ${i + 1} - ${f} (${i + 3}ms)`));\nprocess.exit(bad.length ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('a batch whose check fails tests the run on the target\'s tip does not goes back, though no defect was filed for the red target before', withEnv({}, (e) => {
  namesFailures(e);
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken-a.txt', 'from outside\n', 'someone breaks main');
  const tip = git(e.dir, 'rev-parse', 'main');
  commitFile(wt, 'broken-b.txt', 'the batch breaks another test\n', '1: footer');
  const back = e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all;
  assert.match(back, /^B1 back to you: landing check fast RED \(R\d+\): main is red too \(R\d+\), but it fails more here than on main: not ok broken-b\.txt; main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('while the landing check is known red, a batch that fails more in it than the target does goes back for what it added, and lands once it adds nothing', withEnv({}, (e) => {
  namesFailures(e);
  for (const [t, a] of [['menu', 'ui'], ['footer', 'web']]) e.ok(['add', t, '--c', '[run] green', '--area', a, '--words', t]);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken-a.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt1, 'menu.txt', 'menu\n', '1: menu');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /^B1 not charged for fast: it is red on main by itself too \(R2\); filed 3 /m);
  const tip = git(e.dir, 'rev-parse', 'main');
  commitFile(wt2, 'broken-b.txt', 'the batch breaks another test\n', '2: footer');
  const back = e.run(['report', 'B2', '--done', 'all'], { cwd: wt2 }).all;
  assert.match(back, /^B2 back to you: landing check fast RED \(R\d+\): it is known red on main, but fails more here than on main \(R\d+\): not ok broken-b\.txt; main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.equal(e.json(['show', 'B2']).state, 'back');
  assert.equal(e.json(['show', 'B2']).fails.filter((f) => f.kind === 'red').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 3, 'nothing new is filed');
  git(wt2, 'rm', '-q', 'broken-b.txt');
  commitFile(wt2, 'footer.txt', 'footer\n', '2: footer without the break');
  const landed = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(landed, /^B2 landed at \w+ · fast red, known \(R\d+\) · /m);
  assert.match(landed, /^not charged, known red on main and being fixed: fast \(card 3 fixes it\)$/m);
}));

test('the batch that fixes a known landing check is not held to a failure the target took from elsewhere since its defect was filed, and the check is filed again for it', withEnv({}, (e) => {
  namesFailures(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken-a.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt1, 'menu.txt', 'menu\n', '1: menu');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /^B1 not charged for fast: .*filed 2 /m);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken-c.txt', 'from outside again\n', 'someone breaks main once more');
  git(wt2, 'rm', '-q', 'broken-a.txt');
  git(wt2, 'commit', '-q', '-m', '2: the first break is gone');
  const out = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(out, /^B2 landed at \w+ · fast red, known \(R\d+\) · /m);
  assert.match(out, /^not charged for what still fails in fast: it fails on main too \(R\d+\) and is not what card 2 fixes: not ok broken-c\.txt$/m);
  assert.equal(e.json(['show', 'B2']).fails.filter((f) => f.kind === 'red').length, 0);
  e.ok(['add', '--tag', 'feature:work', 'side', '--c', '[run] green', '--area', 'side', '--words', 'side']);
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt3, 'side.txt', 'side\n', '3: side');
  assert.match(e.ok(['report', 'B3', '--done', 'all'], { cwd: wt3 }), /^B3 not charged for fast: it is red on main by itself too \(R\d+\); filed 4 /m);
}));

test('the batch that fixes a known landing check still goes back for a failure its defect was filed for', withEnv({}, (e) => {
  namesFailures(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken-a.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt1, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken-c.txt', 'from outside again\n', 'someone breaks main once more');
  commitFile(wt2, 'fix.txt', 'not the fix\n', '2: a try');
  assert.match(e.run(['report', 'B2', '--done', 'all'], { cwd: wt2 }).all, /^B2 back to you: landing check fast RED \(R\d+\); main was not touched$/m);
}));

test('a landing check red on the merge and green on the target alone is charged to the batch as before', withEnv({}, (e) => {
  redWhenBroken(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'broken.txt', 'the batch broke it\n', '1: menu');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /^B1 back to you: landing check fast RED \(R1\); main was not touched$/m);
  const target = e.events().filter((x) => x.do === 'run' && x.where === 'target');
  assert.equal(target.length, 1);
  assert.equal(target[0].exit, 0);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
}));

test('a batch is taken over at most takeovers times; the owner raises the setting', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', '1']);
  assert.equal(e.json(['config']).takeovers, 2);
  e.ok(['takeover', 'B1', '--why', 'one']);
  e.ok(['takeover', 'B1', '--why', 'two']);
  const r = e.run(['takeover', 'B1', '--why', 'three']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, /B1 was taken over 2 times, the most the owner allows \(takeovers 2\): it waits for the lead, who cancels it, and only the owner raises takeovers/);
  assert.match(r.all, /^try: minions cancel B1 --why "…"$/m);
  assert.doesNotMatch(r.all, /try: minions ask/);
  assert.deepEqual(e.events().filter((x) => x.do === 'question'), [], 'no question to the owner is written at the limit');
  assert.equal(e.run(['set', 'takeovers', '3', '--by', 'agentA']).code, 1);
  e.ok(['set', 'takeovers', '3', '--words', 'one more try']);
  assert.match(e.ok(['takeover', 'B1', '--why', 'three']), /^B1 taken over by /m);
}));

test('a landing conflict is recorded with the target tip it met', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', '--tag', 'feature:work', 'readme', '--c', '[run] green', '--area', 'r', '--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /B1 reported: ready to land/);
  commitFile(e.dir, 'README.md', 'from main\n', 'main changes the readme');
  assert.match(e.run(['land', 'B1']).all, /B1 back to you: conflict with main in README.md/);
  const f = e.events().find((x) => x.do === 'batch.fail');
  assert.equal(f.kind, 'conflict');
  assert.equal(f.commit, git(e.dir, 'rev-parse', 'main'));
}));

for (const join of ['merge', 'squash']) {
  test(`a ${join} landing whose commit a repository hook refuses is recorded as a hook refusal with the hook's output: the batch waits, no conflict is recorded, nothing goes back to the worker, and it lands once the hook accepts the commit`, { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
    okCheck(e);
    e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
    e.ok(['set', 'land.join', join, '--words', 'the test joins it this way']);
    e.ok(['add', '--tag', 'feature:work', 'readme', '--c', '[run] green', '--area', 'r', '--words', 'fix the readme']);
    const wt = wtOf(e.ok(['dispatch', '1']));
    commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
    assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /B1 reported: ready to land/);
    commitFile(e.dir, 'main.txt', 'from main\n', 'main changes another file');
    const hooks = tmpDir('minions-test-hooks-');
    fs.writeFileSync(path.join(hooks, 'commit-msg'), '#!/bin/sh\necho "commit-msg: trailers refused" >&2\nexit 1\n');
    fs.chmodSync(path.join(hooks, 'commit-msg'), 0o755);
    git(e.dir, 'config', 'core.hooksPath', hooks);
    const main = git(e.dir, 'rev-parse', 'main');
    const out = e.run(['land', 'B1']).all;
    assert.match(out, /^B1 not landed: the repository's commit hook refused the landing commit: commit-msg: trailers refused; main was not touched; when the hook accepts it: /m);
    assert.doesNotMatch(out, /conflict|back to you/);
    assert.equal(git(e.dir, 'rev-parse', 'main'), main);
    assert.equal(git(wt, 'status', '--porcelain'), '');
    assert.deepEqual(e.events().filter((x) => x.do === 'batch.fail').map((x) => [x.kind, x.detail]), [['hook', 'commit-msg: trailers refused']]);
    assert.equal(e.json(['show', 'B1']).state, 'reported');
    assert.match(e.ok(['next']), /B1 waits: the repository's commit hook refused its landing: commit-msg: trailers refused/);
    git(e.dir, 'config', '--unset', 'core.hooksPath');
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  }));
}

test('A landing merge that fails with no unmerged file is recorded and told as a refused merge, not a conflict, with the last lines git and the repository\'s hooks printed, and the worker is not told to resolve a conflict', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', '--tag', 'feature:work', 'readme', '--c', '[run] green', '--area', 'r', '--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /B1 reported: ready to land/);
  commitFile(e.dir, 'main.txt', 'from main\n', 'main changes another file');
  const main = git(e.dir, 'rev-parse', 'main');
  git(e.dir, 'config', 'commit.gpgsign', 'true');
  // /bin/false is absent on macOS and Windows: the program is this node, which fails on the first option git passes it
  git(e.dir, 'config', 'gpg.program', process.execPath);
  const out = e.run(['land', 'B1']).all;
  assert.match(out, /^B1 not landed: git refused the landing merge with no file in conflict: .*error: gpg failed to sign the data.*fatal: failed to write commit object.*; main was not touched; settle what git says in .+, then .+ land B1/m);
  assert.doesNotMatch(out, /conflict with|resolve|back to you/);
  const fails = e.events().filter((x) => x.do === 'batch.fail');
  assert.deepEqual(fails.map((x) => x.kind), ['refused']);
  assert.match(fails[0].detail, /gpg failed to sign the data/);
  assert.equal(fails[0].files, undefined, 'no file list is recorded');
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(git(wt, 'status', '--porcelain'), '');
  assert.equal(e.json(['show', 'B1']).state, 'reported', 'the batch does not go back to its worker');
  assert.match(e.ok(['next']), /B1 waits: git refused its landing merge with no file in conflict: .*gpg failed to sign the data/);
  git(e.dir, 'config', '--unset', 'commit.gpgsign');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a worker started after a conflict with a new target tip is not an attempt; one after the same tip again, or after a red, is', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const worker = () => ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch().id, runner: 'x', pid: 999999 }]);
  const fail = (kind, commit) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'x', commit }]);
  const attempts = () => ctx.board().workerAttempts(batch());
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'a'.repeat(40));
  assert.equal(attempts(), 0);
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'b'.repeat(40));
  worker();
  assert.equal(attempts(), 1);
  fail('conflict', 'b'.repeat(40));
  worker();
  assert.equal(attempts(), 2);
  fail('red');
  worker();
  assert.equal(attempts(), 3);
  ctx.append([{ do: 'batch.takeover', batch: batch().id, worker: 'w9', why: 'fresh' }]);
  assert.equal(attempts(), 0);
}));

test('after two reds, a conflict with a new target tip as the latest return leaves an attempt for the worker that resolves it', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const worker = () => ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch().id, runner: 'x', pid: 999999 }]);
  const fail = (kind, tip) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'x', commit: tip ? tip.repeat(40) : undefined }]);
  const attempts = () => ctx.board().workerAttempts(batch());
  for (let i = 0; i < 2; i++) {
    worker();
    fail('red');
  }
  worker();
  fail('conflict', 'a');
  assert.equal(attempts(), 2);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  worker();
  assert.equal(attempts(), 3);
  fail('conflict', 'a');
  assert.equal(attempts(), 3);
  assert.match(e.ok(['next']), /minions takeover B1 /);
}));

test('a merge that adds conflict markers goes back to its worker and the target is not touched', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'notes', '--c', '[run] green', '--area', 'n', '--words', 'notes']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const pre = git(e.dir, 'rev-parse', 'main');
  commitFile(wt, 'notes.txt', 'top\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n', '1: notes');
  const out = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(out.code, 0, out.all);
  assert.match(out.all, /^B1 back to you: conflict markers in notes\.txt:2, notes\.txt:4, notes\.txt:6: resolve them, commit, report again; main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.ok(!e.events().some((x) => x.do === 'run'));
  const f = e.events().find((x) => x.do === 'batch.fail');
  assert.equal(f.kind, 'markers');
  assert.equal(e.json(['show', 'B1']).state, 'back');
  commitFile(wt, 'notes.txt', 'top\nours\n', '1: markers resolved');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
}));

test('a large file and a new binary file land flagged as protection changes until the owner clears them', withEnv({}, (e) => {
  okCheck(e);
  assert.equal(e.json(['config'])['land.size'], 1048576);
  e.ok(['set', 'land.size', '1000', '--words', 'flag files over a kilobyte']);
  e.ok(['add', '--tag', 'feature:work', 'assets', '--c', '[run] green', '--area', 'a', '--words', 'assets']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'big.txt'), 'x'.repeat(3000));
  fs.writeFileSync(path.join(wt, 'logo.bin'), Buffer.from([0, 1, 2, 3, 0, 255]));
  fs.writeFileSync(path.join(wt, 'small.txt'), 'small\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: assets');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^protection changes: large file: big\.txt \(3 KB\); new binary file: logo\.bin \(1 KB\)$/m);
  assert.deepEqual(e.events().find((x) => x.do === 'batch.land').protect, ['large file: big.txt (3 KB)', 'new binary file: logo.bin (1 KB)']);
  assert.match(e.ok(['health']), /^protection changes: 2 · B1: large file: big\.txt \(3 KB\); B1: new binary file: logo\.bin \(1 KB\)/m);
  e.ok(['fine', 'B1', '--words', 'the logo and the data are wanted']);
  assert.match(e.ok(['health']), /^protection changes: 0/m);
}));

test('a title underlined with seven = signs is not a conflict marker; a lone ======= between real markers is', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'license', '--c', '[run] green', '--area', 'docs', '--words', 'license']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'LICENSE.rst', 'License\n=======\n\nMIT.\n', '1: a license page with a title');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  e.ok(['add', '--tag', 'feature:work', 'notes', '--c', '[run] green', '--area', 'notes', '--words', 'notes']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'notes.txt', 'Changes\n=======\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n', '2: notes');
  assert.match(e.run(['report', 'B2', '--done', 'all'], { cwd: wt2 }).all, /^B2 back to you: conflict markers in notes\.txt:3, notes\.txt:5, notes\.txt:7: /m);
}));

test('a target red by itself holds no batch: both batches land, their work slots are free, and the defect that fixes it is dispatched', withEnv({}, (e) => {
  redWhenBroken(e);
  e.ok(['set', 'wip', '2']);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['add', '--tag', 'feature:work', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const wts = ['1', '2'].map((n) => wtOf(e.ok(['dispatch', n])));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  wts.forEach((wt, i) => {
    commitFile(wt, `work-${i + 1}.txt`, 'x\n', `${i + 1}: work`);
    e.run(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt });
  });
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', 'B2']).state, 'landed');
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /waits: main is red by itself/);
  assert.match(next, /→ minions dispatch 3$/m);
  assert.match(e.ok(['dispatch', '3']), /^B3 open: /m);
  e.ok(['add', '--tag', 'feature:work', 'header', '--c', '[run] green', '--area', 'top', '--words', 'header']);
  assert.equal(e.run(['dispatch', '4']).code, 0);
  e.ok(['add', '--tag', 'feature:work', 'side', '--c', '[run] green', '--area', 'side', '--words', 'side']);
  assert.match(e.run(['dispatch', '5']).all, /2 batches are open and wip is 2/);
}));

test('with no agent on record, next counts attempts from the returns: conflicts with a new tip of the target are free, reds are not', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const batch = () => [...ctx.board().batches.values()][0];
  const fail = (kind, tip) => ctx.append([{ do: 'batch.fail', batch: batch().id, kind, detail: 'README.md', commit: tip ? tip.repeat(40) : undefined }]);
  for (const tip of ['a', 'b', 'c']) fail('conflict', tip);
  assert.equal(ctx.board().attemptsUsed(batch()), 1);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  fail('conflict', 'c');
  fail('red');
  assert.equal(ctx.board().attemptsUsed(batch()), 2);
  assert.doesNotMatch(e.ok(['next']), /takeover B1/);
  fail('red');
  assert.equal(ctx.board().attemptsUsed(batch()), 3);
  assert.match(e.ok(['next']), /^\d+\. B1 came back 6 times: .* → minions takeover B1 /m);
  ctx.append([{ do: 'batch.takeover', batch: batch().id, worker: 'w9', why: 'fresh' }]);
  assert.equal(ctx.board().attemptsUsed(batch()), 0);
}));

test('an approving verdict on a batch while the target is red by itself lands it and names the known red', withEnv({}, (e) => {
  redWhenBroken(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['add', '--tag', 'feature:work', 'pay', '--c', '[run] green', '--area', 'pay', '--class', 'critical', '--words', 'pay']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main');
  commitFile(wt1, 'a.txt', 'x\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  commitFile(wt2, 'b.txt', 'x\n', '2: pay');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const verdict = (code, no) => {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `V${no}.json`), JSON.stringify({ findings: [], covered: 'all' }));
    return e.ok(['verdict', `V${no}`, '--code', code]);
  };
  const out = verdict(e.ok(['review', 'B2']).match(/--code (\w+)/)[1], 1);
  assert.match(out, /^V1 approve: B2$/m);
  assert.match(out, /^B2 landed at \w+ · fast red, known \(R\d+\) · /m);
  assert.match(out, /^not charged, known red on main and being fixed: fast \(card 3 fixes it\)$/m);
  assert.equal(e.json(['show', 'B2']).state, 'landed');
}));

test('recording a landing that a stop interrupted removes the checkout and branch when commits came after the report, and keeps those commits under a reference', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', '--tag', 'feature:work', 'half', '--c', '[run] green', '--area', 'c', '--words', 'half']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'branch', '--show-current');
  const reported = commitFile(wt, 'c.txt', 'c\n', '1: c');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const late = commitFile(wt, 'late.txt', 'not reported\n', '1: after the report');
  const loop = e.events().find((x) => x.do === 'init').loop;
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', 'Land B1: 1 half', '-m', `Minions-Batch: B1\nMinions-Loop: ${loop}`, reported);
  const merge = git(wt, 'rev-parse', 'HEAD');
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', merge);
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^found a landing of B1 that was not recorded: recorded it$/m);
  assert.match(out, new RegExp(`^removed the worktree and the branch ${branch}; 1 commit on ${branch} came after the report and did not land, and is kept under ${keepRef(loop, 'B1-unlanded')}$`, 'm'));
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, merge);
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(e.dir, 'branch', '--list', branch), '', 'the branch is gone');
  assert.equal(git(e.dir, 'rev-parse', keepRef(loop, 'B1-unlanded')), late);
}));

test('conflict markers that are meant to be there are a protection change: the owner clears them with fine and the batch lands', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'merge tool fixture', '--c', '[run] green', '--area', 'n', '--words', 'fixture']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const fixture = 'top\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n';
  commitFile(wt, 'fixtures/conflict.txt', fixture, '1: a fixture with a whole conflict');
  const back = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(back, /^B1 back to you: conflict markers in fixtures\/conflict\.txt:2, fixtures\/conflict\.txt:4, fixtures\/conflict\.txt:6: /m);
  assert.match(back, /^when the markers are meant to be there, the owner decides: minions fine B1 --words "…" lets them land$/m);
  assert.match(e.ok(['health']), /^protection changes: 1 · B1: conflict markers in fixtures\/conflict\.txt:2, .*sent back; fine B1 lets them land/m);
  const page = () => healthDetail(engineCtx(e.dir, e.env()), 'protection');
  const waiting = page();
  assert.equal(waiting.indicator.value, 1);
  assert.deepEqual(waiting.items.map((x) => [x.label, x.fine, x.files.map((f) => f.path)]), [['B1', false, ['fixtures/conflict.txt']]]);
  assert.equal(e.run(['fine', 'B1', '--by', 'agentA']).code === 0, false);
  assert.match(e.ok(['fine', 'B1', '--words', 'the fixture needs its markers']), /^B1: the conflict markers in .* are fine; the next landing of B1 takes them as they are$/m);
  assert.match(e.ok(['health']), /^protection changes: 0/m);
  assert.match(e.ok(['show', 'B1']), /the owner let them land as they are/);
  assert.equal(e.run(['fine', 'B1', '--words', 'again']).code, 1);
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^protection changes: conflict markers the owner cleared: fixtures\/conflict\.txt:2, fixtures\/conflict\.txt:4, fixtures\/conflict\.txt:6$/m);
  assert.equal(fs.readFileSync(path.join(e.dir, 'fixtures', 'conflict.txt'), 'utf8'), fixture);
  assert.match(e.ok(['health']), /^protection changes: 0/m);
  assert.deepEqual(page().items, []);
}));

test('a batch held for its conflict markers is a move for whoever leads the board, not an item of the owner\'s: next offers writing it up and the takeover for leftovers', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'notes', '--c', '[run] green', '--area', 'n', '--words', 'notes']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'notes.txt', 'top\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n', '1: notes');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  const next = e.ok(['next']);
  assert.match(next, /^on the owner: 0 questions written · 1 thing to write up {5}→ minions owner$/m);
  assert.match(next, /^\d+\. B1 came back for conflict markers in notes\.txt:2, notes\.txt:4, notes\.txt:6: settle it, or write it up for the owner → minions ask "<one question>\?" .* --blocks 1$/m);
  assert.match(next, /^\d+\. B1: when they are leftovers, a fresh worker takes it over +→ minions takeover B1 --worker <name> --hand --why "…"$/m);
  const board = () => e.json(['board']);
  assert.deepEqual(board().waiting, []);
  assert.deepEqual(board().settle.map((x) => [x.kind, x.cards]), [['markers', [1]]]);
  e.ok(['takeover', 'B1', '--worker', 'w2', '--why', 'they are leftovers']);
  assert.deepEqual(board().settle, []);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^- conflict markers in notes\.txt:2, notes\.txt:4, notes\.txt:6: remove the leftovers, commit, report again$/m);
  commitFile(wt, 'notes.txt', 'top\nours\n', '1: markers resolved');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
}));

test('with no takeover left, leftover conflict markers are answered by cancelling the batch', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'takeovers', '0', '--words', 'no takeovers']);
  e.ok(['add', '--tag', 'feature:work', 'notes', '--c', '[run] green', '--area', 'n', '--words', 'notes']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'notes.txt', 'top\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n', '1: notes');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['next']), /^\d+\. B1: when they are leftovers, no takeover is left: cancel it +→ minions cancel B1 --why "…"$/m);
}));

test('markers the owner cleared in one file do not let markers in another file land', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'fixtures', '--c', '[run] green', '--area', 'n', '--words', 'fixtures']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['fine', 'B1', '--words', 'a keeps its markers']);
  commitFile(wt, 'b.txt', '<<<<<<< HEAD\nx\n>>>>>>> other\n', '1: b');
  const pre = git(e.dir, 'rev-parse', 'main');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 back to you: conflict markers in a\.txt:1, .*b\.txt:1, b\.txt:3: /m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
}));

test('a batch reported while the target is red by itself is landed by the engine with the other batches', withEnv({}, (e) => {
  redWhenBroken(e);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['add', '--tag', 'feature:work', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt1, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  commitFile(wt2, 'footer.txt', 'footer\n', '2: footer');
  const out = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(out, /^B2 reported: the engine lands it with the other batches that are ready\. Your part is done\.$/m);
  assert.doesNotMatch(out, /red by itself/);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
}));
