import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf } from './helpers.mjs';

function okCheck(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
}

// card 1 lands a.txt with P1 guarding it, so P1 stands on main
function standingProbe(e) {
  okCheck(e);
  e.ok(['set', 'probes.when', 'landing', '--words', 'w']);
  const probes = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(probes, { recursive: true });
  fs.writeFileSync(path.join(probes, 'has-a.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  e.ok(['add', 'make a', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', 'node {probes}/x/has-a.mjs']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at .* · probes 1\/1 · /m);
}

function landCard(e, no, change) {
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  change(wt);
  return { batch, out: e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, wt };
}

const targetRuns = (e) => e.events().filter((x) => x.do === 'run' && x.where === 'target');

test('a standing probe red on the target by itself too lets the batch land, files one defect, holds no later landing, is named in briefs, and guards again once green on the target', withEnv({}, (e) => {
  standingProbe(e);
  git(e.dir, 'rm', '-q', 'a.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone takes a out of main');
  const broken = git(e.dir, 'rev-parse', 'main');
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const b2 = landCard(e, 2, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '2: menu'));
  assert.match(b2.out, /^B2 landed at \w+ · fast green in .* · probes 0\/1 · /m);
  assert.match(b2.out, /^B2 not charged for P1: it is red on main by itself too \(R\d+\); filed 3 ready \(defect from R\d+\); it holds no landing until it is green on main again$/m);
  const known = e.events().find((x) => x.do === 'batch.fail' && x.kind === 'known');
  const p1 = e.events().find((x) => x.do === 'probe.add').id;
  assert.equal(known.probe, p1);
  assert.equal(known.commit, broken);
  assert.equal(targetRuns(e).length, 2);
  assert.equal(targetRuns(e)[0].probe, p1);
  assert.equal(targetRuns(e)[0].commit, broken);
  const defect = e.json(['show', '3']);
  assert.equal(defect.kind, 'defect');
  assert.equal(defect.column, 'ready');
  assert.match(defect.title, /^main is red by itself: P1 \(card 1: make a\) fails on \w+$/);
  const defectProbe = e.events().filter((x) => x.do === 'probe.add').at(-1);
  assert.equal(defectProbe.cmd, 'node {probes}/x/has-a.mjs', 'the defect carries the probe\'s command');
  assert.equal(defectProbe.run, targetRuns(e)[1].id, 'and its probe is red on the tip, where it was filed');
  assert.equal(targetRuns(e)[1].commit, broken);
  assert.equal(targetRuns(e)[1].exit, 1);
  assert.ok(!e.events().some((x) => x.do === 'batch.fail' && x.kind === 'guard'), 'the batch is not charged');

  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const out4 = e.ok(['dispatch', '4']);
  const wt4 = wtOf(out4);
  assert.match(e.ok(['brief', 'B3'], { cwd: wt4 }), /^## Red on the target, known and being fixed\nstanding probe P1 is red on main since \w+: card 3 fixes it\. What it fails on main is not yours: it is not charged to you and not filed again; a test in it that fails with your work and not on main is yours\.$/m);
  commitFile(wt4, 'footer.txt', 'footer\n', '4: footer');
  const r4 = e.run(['report', 'B3', '--done', 'all'], { cwd: wt4 }).all;
  assert.match(r4, /^B3 landed at \w+ · fast green in .* · probes 0\/1 · /m);
  assert.match(r4, /^not charged, known red on main and being fixed: P1 \(card 3 fixes it\)$/m);
  assert.equal(targetRuns(e).filter((x) => x.probe === p1).length, 1, 'a known red is not run again on the target');
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 4, 'and not filed again');

  commitFile(e.dir, 'a.txt', 'a\n', 'someone puts a back on main');
  e.ok(['add', 'header', '--c', '[run] green', '--area', 'top', '--words', 'header']);
  const b5 = landCard(e, 5, (wt) => commitFile(wt, 'header.txt', 'header\n', '5: header'));
  assert.match(b5.out, /^B4 landed at \w+ · fast green in .* · probes 1\/1 · /m);
  assert.deepEqual(e.json(['board']).known, [], 'green on the target again, P1 guards again');

  e.ok(['add', 'drop a', '--c', '[run] green', '--area', 'b', '--words', 'drop a']);
  const b6 = landCard(e, 6, (wt) => {
    git(wt, 'rm', '-q', 'a.txt');
    git(wt, 'commit', '-q', '-m', '6: drop a');
  });
  assert.match(b6.out, /^B5 back to you: P1 \(card 1: make a\) fails after this change; main was not touched$/m);
  const last = targetRuns(e).at(-1);
  assert.equal(last.probe, p1);
  assert.equal(last.exit, 0, 'run once more on the target tip, green there: the batch broke it');
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 6);
}));

test('a check that cannot run at all on the merge and on the target is red on the target, never the batch\'s fault', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=minions-no-such-tool-anywhere']);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const b1 = landCard(e, 1, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  assert.match(b1.out, /^B1 landed at \w+ · fast red, known \(R\d+\) · /m);
  assert.match(b1.out, /^B1 not charged for fast: it is red on main by itself too \(R\d+\); filed 2 ready \(defect from R\d+\); /m);
  assert.notEqual(targetRuns(e)[0].exit, 0);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', 'B1']).fails.filter((f) => f.kind !== 'known').length, 0);
}));

test('a check red on the target again while the defect filed for it is still open reuses that defect', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main');
  const b1 = landCard(e, 1, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  assert.match(b1.out, /filed 2 ready \(defect from R\d+\)/);
  git(e.dir, 'rm', '-q', 'broken.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone mends main');
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const b2 = landCard(e, 3, (wt) => commitFile(wt, 'footer.txt', 'footer\n', '3: footer'));
  assert.match(b2.out, /^B2 landed at \w+ · fast green in /m);
  assert.deepEqual(e.json(['board']).known, []);
  assert.equal(e.json(['show', '2']).column, 'ready', 'the defect stays open');
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main again');
  e.ok(['add', 'header', '--c', '[run] green', '--area', 'top', '--words', 'header']);
  const b3 = landCard(e, 4, (wt) => commitFile(wt, 'header.txt', 'header\n', '4: header'));
  assert.match(b3.out, /^B3 not charged for fast: it is red on main by itself too \(R\d+\); card 2 fixes it already; it holds no landing until it is green on main again$/m);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 4);
  assert.deepEqual(e.json(['board']).known.map((k) => [k.check, k.card]), [['fast', 2]]);
}));

test('with no engine tags listed, the engine still takes the defect filed for a check red on the target, and no other untagged card', withEnv({}, (e) => {
  standingProbe(e);
  git(e.dir, 'rm', '-q', 'a.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone takes a out of main');
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  landCard(e, 2, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '2: menu'));
  assert.equal(e.json(['show', '3']).kind, 'defect');
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const moves = () => e.json(['next']).moves.map((m) => m.cmd).join('\n');
  assert.match(moves(), /dispatch 3\b/, 'no list: the defect is taken');
  assert.doesNotMatch(moves(), /dispatch 4\b/, 'no list: an ordinary untagged card is not');
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  assert.match(moves(), /dispatch 3\b/, 'a list that leaves the defect out takes it all the same');
  assert.doesNotMatch(moves(), /dispatch 4\b/);
}));
