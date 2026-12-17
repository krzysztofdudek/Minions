import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { landLock } from '../lib/batches.mjs';

function initWithCheck(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
}

test('land --here with --since attaches the commits after it to a card; side work goes to zero', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
  assert.match(e.ok(['land', '--here', '1', '--since', start]), /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.events().find((x) => x.do === 'batch.open').base, start);
  assert.match(e.ok(['health']), /^side work: 0 commits/m);
}));

test('land --here with --since a later commit takes only the commits after that one', withEnv({}, (e) => {
  initWithCheck(e);
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  const since = commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  commitFile(e.dir, 'h3.txt', '3\n', 'hand 3');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  assert.match(e.ok(['land', '--here', '1', '--since', since]), /^B1 landed at/m);
  assert.equal(e.events().find((x) => x.do === 'batch.open').base, since);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
}));

test('revert of a batch opened with --here undoes its commits with a new commit, runs the landing check and returns the cards to Ready', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  e.ok(['land', '--here', '1', '--since', start]);
  assert.ok(fs.existsSync(path.join(e.dir, 'h1.txt')));
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at [0-9a-f]{7} · fast green \(R\d+\) · cards 1 back in Ready$/m);
  assert.ok(!fs.existsSync(path.join(e.dir, 'h1.txt')));
  assert.equal(git(e.dir, 'log', '-1', '--format=%B'), `Revert "hand 1"\n\nThis reverts commit ${e.events().find((x) => x.do === 'batch.land').commit}.`);
  const rev = e.events().find((x) => x.do === 'batch.revert');
  assert.equal(rev.commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.equal(e.events().filter((x) => x.do === 'run').pop().commit, rev.commit);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.ok(['health']), /reverts 1/);
}));

test('a revert of a landed batch keeps the reason given with its --why in the record, where it reads back', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  e.ok(['add', 'hand work', '--c', '[run] the landing check is green', '--words', 'w']);
  e.ok(['land', '--here', '1', '--since', start]);
  assert.match(e.ok(['revert', 'B1', '--why', 'the owner wants the file out']), /^B1 reverted at [0-9a-f]{7}/m);
  const landed = e.events().find((x) => x.do === 'batch.land');
  const reverts = e.events().filter((x) => x.do === 'batch.revert');
  assert.equal(reverts.length, 1);
  assert.equal(reverts[0].batch, landed.batch);
  assert.equal(reverts[0].why, 'the owner wants the file out');
}));

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a red landing check that changes a tracked file leaves the target and the batch\'s branch as they were', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nconst bad = fs.existsSync('data.txt') && fs.readFileSync('data.txt', 'utf8') === 'v2\\n';\nfs.writeFileSync('data.txt', 'rewritten by the check\\n');\nprocess.exit(bad ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  commitFile(e.dir, 'data.txt', 'v1\n', 'data');
  const pre = git(e.dir, 'rev-parse', 'main');
  e.ok(['add', 'change the data', '--c', '[run] green', '--area', 'd', '--words', 'change it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'branch', '--show-current');
  const tip = commitFile(wt, 'data.txt', 'v2\n', '1: new data');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 back to you: landing check fast RED \(R1\); main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.equal(fs.readFileSync(path.join(e.dir, 'data.txt'), 'utf8'), 'v1\n');
  assert.equal(git(e.dir, 'status', '--porcelain'), '');
  assert.equal(git(wt, 'branch', '--show-current'), branch);
  assert.equal(git(wt, 'rev-parse', 'HEAD'), tip);
  assert.equal(fs.readFileSync(path.join(wt, 'data.txt'), 'utf8'), 'v2\n');
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('the owner\'s uncommitted edit in the target checkout survives a landing, and the landing run is clean', withEnv({}, (e) => {
  initWithCheck(e);
  e.ok(['add', 'about page', '--c', '[run] green', '--area', 'a', '--words', 'add it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'about\n', '1: about');
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'a note the owner is still writing\n');
  fs.writeFileSync(path.join(e.dir, 'draft.txt'), 'his draft\n');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 landed at /m);
  assert.equal(fs.readFileSync(path.join(e.dir, 'README.md'), 'utf8'), 'hello\na note the owner is still writing\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'draft.txt'), 'utf8'), 'his draft\n');
  assert.ok(fs.existsSync(path.join(e.dir, 'about.txt')));
  const run = e.events().find((x) => x.do === 'run' && x.check === 'fast');
  assert.equal(run.dirty, false);
  assert.equal(run.commit, git(e.dir, 'rev-parse', 'main'));
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a landing that overlaps the owner\'s edit stays reported as busy and enters later without a new check', withEnv({}, (e) => {
  initWithCheck(e);
  e.ok(['add', 'readme', '--c', '[run] green', '--area', 'r', '--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  const pre = git(e.dir, 'rev-parse', 'main');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green, not landed: uncommitted changes in .* overlap the landing/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.equal(fs.readFileSync(path.join(e.dir, 'README.md'), 'utf8'), 'the owner types here\n');
  const busy = e.events().filter((x) => x.do === 'batch.fail').pop();
  assert.equal(busy.kind, 'busy');
  assert.match(busy.commit, /^[0-9a-f]{40}$/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.match(e.ok(['next']), /B1 waits: uncommitted changes in the checkout of main block its landing/);
  const runs = e.events().filter((x) => x.do === 'run').length;
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), busy.commit);
  assert.equal(e.events().filter((x) => x.do === 'run').length, runs);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a batch opened with --here does not land over uncommitted changes of tracked files', withEnv({}, (e) => {
  initWithCheck(e);
  e.ok(['add', 'in place', '--c', '[run] green', '--words', 'do it here']);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['dispatch', '1', '--here']);
  commitFile(e.dir, 'here.txt', 'h\n', '1: here');
  assert.match(e.ok(['report', 'B1', '--done', 'all']), /B1 reported: ready to land/);
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'unsaved\n');
  const busy = e.run(['land', 'B1']);
  assert.equal(busy.code, 1, busy.all);
  assert.match(busy.out, /B1 not landed: .* has uncommitted changes in README.md/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').pop().kind, 'busy');
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a landing reads the record again once it holds the lock, so what landed while it waited is seen', withEnv({}, (e) => {
  initWithCheck(e);
  const ctx = engineCtx(e.dir, e.env());
  assert.equal(ctx.board().cards.size, 0);
  e.ok(['add', 'filed while this one waited', '--c', 'works', '--words', 'w']);
  assert.equal(ctx.board().cards.size, 0);
  const release = landLock(ctx, e.dir);
  try {
    assert.equal(ctx.board().cards.size, 1);
  } finally {
    release();
  }
}));

test('a red landing check that prints another batch\'s command ends on the answer, after its output', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nconsole.log('next: minions land B9');\nprocess.exit(fs.existsSync('data.txt') && fs.readFileSync('data.txt', 'utf8') === 'v2\\n' ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  commitFile(e.dir, 'data.txt', 'v1\n', 'data');
  e.ok(['add', 'change the data', '--c', '[run] green', '--area', 'd', '--words', 'change it']);
  commitFile(e.dir, 'data.txt', 'v2\n', '1: new data');
  const lines = e.ok(['land', '--here', '1']).trimEnd().split('\n');
  assert.match(lines.at(-1), /^B1 back to you: landing check fast RED \(R1\); nothing was reset/);
  assert.equal(lines.indexOf('next: minions land B9'), 0);
}));
