import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, codeOf, wtOf } from './helpers.mjs';


function changesWithProbe(e, wt) {
  const dir = path.join(e.dir, '.minions', 'probes', 'V1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'safe.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('safe.txt') ? 0 : 1);\n");
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ breaks: { card: 1, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1, probe: 'node {probes}/V1/safe.mjs' }], covered: 'everything' }));
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt }), /V1 changes: B1 back to w1 · 1 confirmed finding \(P1\)/);
}

function mergeMain(wt, text) {
  try { git(wt, 'merge', '-q', 'main'); } catch {}
  fs.writeFileSync(path.join(wt, 'README.md'), text);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: merge main');
  return git(wt, 'rev-parse', 'HEAD');
}

test('after a changes verdict whose findings all had probes, the fix lands on its probes, but commits added after the batch caught up with main wait for a review of those commits', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt);
  const fixed = commitFile(wt, 'safe.txt', 'safe\n', '1: safe');
  commitFile(e.dir, 'other.txt', 'landed by another batch\n', 'another batch lands');
  commitFile(e.dir, 'README.md', 'from main\n', 'main changes the readme');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 main changed README\.md, which this checkout changes too: merge main into your branch/m);
  const merged = mergeMain(wt, 'resolved\n');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: waits for a review/);
  const land = e.run(['land', 'B1']);
  assert.equal(land.code, 1, land.all);
  assert.match(land.err, /B1 needs a review before it lands/);
  const v2 = e.ok(['review', 'B1']);
  assert.match(v2, /^V2 open: batch B1 \(round 2 of 2\) · reviewer r2 · /m);
  const brief = e.ok(['brief', 'V2', '--code', codeOf(v2)]);
  assert.match(brief, new RegExp(`^V1 asked for changes, every confirmed finding had a probe, and the batch passed them at ${fixed.slice(0, 7)}; it came back and its worker committed again\\. Judge the commits since ${fixed.slice(0, 7)} in full: anything in them may block\\.$`, 'm'));
  assert.doesNotMatch(brief, /Judge only whether each open finding is resolved/);
  const opened = e.events().filter((x) => x.do === 'review.open')[1];
  assert.equal(opened.to, merged);
  assert.deepEqual(git(wt, 'diff', '--name-only', `${opened.from}..${opened.to}`).split('\n').filter(Boolean), ['README.md']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ findings: [], covered: 'the merge' }));
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(v2)], { cwd: wt }), /^B1 landed at /m);
  assert.equal(git(e.dir, 'for-each-ref', 'refs/keep/'), '');
}));

test('after a changes verdict whose findings all had probes, a fix that first failed its probe, then came back from a red landing and is reported again on the same tip, lands without another review, even past its rounds', withEnv({}, (e) => {
  const flag = path.join(e.base, 'red-once');
  fs.writeFileSync(flag, '');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(flag)};\nif (fs.existsSync('safe.txt') && fs.existsSync(f)) { fs.rmSync(f); process.exit(1); }\n`);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'rounds', '1', '--words', 'one round']);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt);
  commitFile(wt, 'note.txt', 'not yet\n', '1: not yet');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you: P1 still fails/);
  commitFile(wt, 'safe.txt', 'safe\n', '1: safe');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.equal(e.events().filter((x) => x.do === 'review.open').length, 1);
}));

test('a batch past its rounds whose last changes verdict had probes for every finding still gets a review of new commits after it came back', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'rounds', '1', '--words', 'one round']);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt);
  commitFile(wt, 'safe.txt', 'safe\n', '1: safe');
  commitFile(e.dir, 'README.md', 'from main\n', 'main changes the readme');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 main changed README\.md, which this checkout changes too: merge main into your branch/m);
  mergeMain(wt, 'resolved\n');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: waits for a review/);
  const v2 = e.ok(['review', 'B1']);
  assert.match(v2, /^V2 open: batch B1 · reviewer r2 · /m);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ findings: [], covered: 'the merge' }));
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(v2)], { cwd: wt }), /^B1 landed at /m);
}));

test('the first review of a batch that merged the target leaves out what the target brought', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  const main = commitFile(e.dir, 'other.txt', 'landed by another batch\n', 'another batch lands');
  git(wt, 'merge', '-q', '--no-edit', 'main');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v1 = e.ok(['review', 'B1']);
  const opened = e.events().find((x) => x.do === 'review.open');
  assert.equal(opened.from, main);
  assert.deepEqual(git(wt, 'diff', '--name-only', `${opened.from}..${opened.to}`).split('\n').filter(Boolean), ['login.txt']);
  assert.match(e.ok(['brief', 'V1', '--code', codeOf(v1)]), new RegExp(`^The batch merged main at ${main.slice(0, 7)}\\. The scope leaves out what main brought: it starts from that commit\\.$`, 'm'));
}));

test('the review of a batch worked in place judges its own commits: its tip is already the target\'s, which is no merge to leave out', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  e.ok(['dispatch', '1', '--here']);
  const base = git(e.dir, 'rev-parse', 'HEAD');
  const tip = commitFile(e.dir, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all']);
  const v1 = e.ok(['review', 'B1']);
  const opened = e.events().find((x) => x.do === 'review.open');
  assert.deepEqual([opened.from, opened.to, opened.merged], [base, tip, undefined]);
  assert.doesNotMatch(e.ok(['brief', 'V1', '--code', codeOf(v1)]), /The batch merged main/);
}));

test('a finding whose probe names a script by its full path outside the board is filed as a card without the probe, and the verdict says why', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v1 = e.ok(['review', 'B1']);
  const red = path.join(e.base, 'elsewhere', 'red.mjs');
  fs.mkdirSync(path.dirname(red), { recursive: true });
  fs.writeFileSync(red, 'process.exit(1)\n');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', about: 1, probe: `node ${red}` }], covered: 'everything' }));
  const out = e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt });
  assert.match(out, /^"unsafe": the probe names .*red\.mjs by its full path, outside the board's folder: .*: it becomes a card without it$/m);
  assert.match(out, /^V1 approve: B1 · 1 card filed/m);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.ok(e.events().some((x) => x.do === 'card.add' && x.title === 'unsafe'));
}));
