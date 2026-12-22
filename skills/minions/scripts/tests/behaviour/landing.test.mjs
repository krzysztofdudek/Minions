import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { landLock } from '../../lib/batches.mjs';

function initWithCheck(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', e.passing(check));
}

const handWork = (e, title = 'hand work', words = 'w') => e.card(title, '[run] the landing check is green', ['--words', words]);
const lastFail = (e) => e.json(['show', 'B1']).fails.at(-1);
const runs = (e) => e.json(['list', 'runs']).runs;

test('land --here with --since attaches the commits after it to a card; side work goes to zero', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  const card = handWork(e);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
  assert.match(e.ok(['land', '--here', String(card), '--since', start]), /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.equal(e.json(['show', String(card)]).column, 'done');
  assert.equal(e.json(['show', 'B1']).base, start);
  assert.match(e.ok(['health']), /^side work: 0 commits/m);
}));

test('land --here with --since a later commit takes only the commits after that one', withEnv({}, (e) => {
  initWithCheck(e);
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  const since = commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  commitFile(e.dir, 'h3.txt', '3\n', 'hand 3');
  const card = handWork(e);
  assert.match(e.ok(['land', '--here', String(card), '--since', since]), /^B1 landed at/m);
  assert.equal(e.json(['show', 'B1']).base, since);
  assert.match(e.ok(['health']), /^side work: 2 commits/m);
}));

test('revert of a batch opened with --here undoes its commits with a new commit, runs the landing check and returns the cards to Ready', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  const card = handWork(e);
  e.ok(['land', '--here', String(card), '--since', start]);
  assert.ok(fs.existsSync(path.join(e.dir, 'h1.txt')));
  const landed = e.json(['show', 'B1']).landed.commit;
  const out = e.ok(['revert', 'B1', '--why', 'not wanted']);
  assert.match(out, new RegExp(`^B1 reverted at [0-9a-f]{7} · fast green \\(R\\d+\\) · cards ${card} back in Ready$`, 'm'));
  assert.ok(!fs.existsSync(path.join(e.dir, 'h1.txt')));
  assert.equal(git(e.dir, 'log', '-1', '--format=%B'), `Revert "hand 1"\n\nThis reverts commit ${landed}.`);
  const head = git(e.dir, 'rev-parse', 'HEAD');
  assert.ok(head.startsWith(out.match(/^B1 reverted at ([0-9a-f]{7})/m)[1]), out);
  assert.equal(runs(e).at(-1).commit, head);
  assert.equal(e.json(['show', String(card)]).column, 'ready');
  assert.match(e.ok(['health']), /reverts 1/);
}));

test('a revert of a landed batch keeps the reason given with its --why in the record, where it reads back', withEnv({}, (e) => {
  initWithCheck(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  const card = handWork(e);
  e.ok(['land', '--here', String(card), '--since', start]);
  assert.match(e.ok(['revert', 'B1', '--why', 'the owner wants the file out']), /^B1 reverted at [0-9a-f]{7}/m);
  const reverts = e.json(['health', 'landings']).items.filter((x) => x.kind === 'revert');
  assert.equal(reverts.length, 1);
  assert.equal(reverts[0].label, 'B1');
  assert.equal(reverts[0].detail, 'the owner wants the file out');
}));

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a red landing check that changes a tracked file leaves the target and the batch\'s branch as they were', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nconst bad = fs.existsSync('data.txt') && fs.readFileSync('data.txt', 'utf8') === 'v2\\n';\nfs.writeFileSync('data.txt', 'rewritten by the check\\n');\nprocess.exit(bad ? 1 : 0);\n");
  e.board('the goal', e.passing(check));
  commitFile(e.dir, 'data.txt', 'v1\n', 'data');
  const pre = git(e.dir, 'rev-parse', 'main');
  const card = e.card('change the data', '[run] green', ['--area', 'd', '--words', 'change it']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const branch = git(wt, 'branch', '--show-current');
  const tip = commitFile(wt, 'data.txt', 'v2\n', `${card}: new data`);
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
  const card = e.card('about page', '[run] green', ['--area', 'a', '--words', 'add it']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'about.txt', 'about\n', `${card}: about`);
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'a note the owner is still writing\n');
  fs.writeFileSync(path.join(e.dir, 'draft.txt'), 'his draft\n');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 landed at /m);
  assert.equal(fs.readFileSync(path.join(e.dir, 'README.md'), 'utf8'), 'hello\na note the owner is still writing\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'draft.txt'), 'utf8'), 'his draft\n');
  assert.ok(fs.existsSync(path.join(e.dir, 'about.txt')));
  const run = runs(e).find((x) => x.check === 'fast');
  assert.doesNotMatch(e.ok(['show', run.label]).split('\n')[0], /· dirty/);
  assert.equal(run.commit, git(e.dir, 'rev-parse', 'main'));
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

test('a landing that overlaps the owner\'s edit stays reported as busy and enters later without a new check', withEnv({}, (e) => {
  initWithCheck(e);
  const card = e.card('readme', '[run] green', ['--area', 'r', '--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'README.md', 'from the batch\n', `${card}: readme`);
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  const pre = git(e.dir, 'rev-parse', 'main');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green, not landed: uncommitted changes in .* overlap the landing/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.equal(fs.readFileSync(path.join(e.dir, 'README.md'), 'utf8'), 'the owner types here\n');
  const busy = lastFail(e);
  assert.equal(busy.kind, 'busy');
  assert.match(busy.commit, /^[0-9a-f]{40}$/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.match(e.ok(['next']), /B1 waits: uncommitted changes in the checkout of main block its landing/);
  const ran = runs(e).length;
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), busy.commit);
  assert.equal(runs(e).length, ran);
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

test('a batch opened with --here does not land over uncommitted changes of tracked files', withEnv({}, (e) => {
  initWithCheck(e);
  const card = e.card('in place', '[run] green', ['--words', 'do it here']);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['dispatch', String(card), '--here']);
  commitFile(e.dir, 'here.txt', 'h\n', `${card}: here`);
  assert.match(e.ok(['report', 'B1', '--done', 'all']), /B1 reported: ready to land/);
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'unsaved\n');
  const busy = e.run(['land', 'B1']);
  assert.equal(busy.code, 1, busy.all);
  assert.match(busy.out, /B1 not landed: .* has uncommitted changes in README.md/);
  assert.equal(lastFail(e).kind, 'busy');
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a landing reads the record again once it holds the lock, so what landed while it waited is seen', withEnv({}, (e) => {
  initWithCheck(e);
  const ctx = engineCtx(e.dir, e.env());
  assert.equal(ctx.board().cards.size, 0);
  e.matter('filed while this one waited', ['--c', 'works', '--words', 'w']);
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
  e.board('the goal', e.passing(check));
  commitFile(e.dir, 'data.txt', 'v1\n', 'data');
  const card = e.card('change the data', '[run] green', ['--area', 'd', '--words', 'change it']);
  commitFile(e.dir, 'data.txt', 'v2\n', `${card}: new data`);
  const lines = e.ok(['land', '--here', String(card)]).trimEnd().split('\n');
  assert.match(lines.at(-1), /^B1 back to you: landing check fast RED \(R1\); nothing was reset/);
  assert.equal(lines.indexOf('next: minions land B9'), 0);
}));
