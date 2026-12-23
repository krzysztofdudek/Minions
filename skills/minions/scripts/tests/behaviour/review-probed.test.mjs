import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, codeOf, wtOf, inlineScript } from '../board.mjs';

const login = (e) => e.card('login', '[see] it is safe', ['--class', 'critical', '--area', 'auth', '--words', 'make login']);
const reviews = (e) => e.json(['list', 'reviews']).reviews;
const range = (brief) => brief.match(/`git diff ([0-9a-f]{40})\.\.([0-9a-f]{40})/).slice(1);

function changesWithProbe(e, wt, card) {
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('safe.txt') ? 0 : 1);\n");
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ breaks: { card, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: card, probe }], covered: 'everything' }));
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
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = login(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt, card);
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
  assert.match(brief, new RegExp(`^V1 asked for changes, every confirmed finding had a result or a command that showed it, and the batch passed them at ${fixed.slice(0, 7)}; it came back and its worker committed again\\. Judge the commits since ${fixed.slice(0, 7)} in full: anything in them may block\\.$`, 'm'));
  assert.doesNotMatch(brief, /Judge only whether each open finding is resolved/);
  const [from, to] = range(brief);
  assert.equal(to, merged);
  assert.deepEqual(git(wt, 'diff', '--name-only', `${from}..${to}`).split('\n').filter(Boolean), ['README.md']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ findings: [], covered: 'the merge' }));
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(v2)], { cwd: wt }), /^B1 landed at /m);
  assert.equal(git(e.dir, 'for-each-ref', 'refs/keep/'), '');
}));

test('after a changes verdict whose findings all had probes, a fix that first failed its probe, then came back from a red landing and is reported again on the same tip, lands without another review, even past its rounds', withEnv({}, (e) => {
  const flag = path.join(e.base, 'red-once');
  fs.writeFileSync(flag, '');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(flag)};\nif (fs.existsSync('safe.txt') && fs.existsSync(f)) { fs.rmSync(f); process.exit(1); }\n`);
  e.board('the goal', ['--check', `fast=${check}`]);
  e.ok(['set', 'rounds', '1', '--words', 'one round']);
  const card = login(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt, card);
  commitFile(wt, 'note.txt', 'not yet\n', '1: not yet');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you: P1 still fails/);
  commitFile(wt, 'safe.txt', 'safe\n', '1: safe');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.equal(reviews(e).length, 1);
}));

test('a batch past its rounds whose last changes verdict had probes for every finding still gets a review of new commits after it came back', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'rounds', '1', '--words', 'one round']);
  const card = login(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  changesWithProbe(e, wt, card);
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
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = login(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  const main = commitFile(e.dir, 'other.txt', 'landed by another batch\n', 'another batch lands');
  git(wt, 'merge', '-q', '--no-edit', 'main');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v1 = e.ok(['review', 'B1']);
  const [from, to] = range(e.ok(['brief', 'V1', '--code', codeOf(v1)]));
  assert.equal(from, main);
  assert.deepEqual(git(wt, 'diff', '--name-only', `${from}..${to}`).split('\n').filter(Boolean), ['login.txt']);
  assert.match(e.ok(['brief', 'V1', '--code', codeOf(v1)]), new RegExp(`^The batch merged main at ${main.slice(0, 7)}\\. The scope leaves out what main brought: it starts from that commit\\.$`, 'm'));
}));

test('the review of a batch worked in place judges its own commits: its tip is already the target\'s, which is no merge to leave out', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = login(e);
  e.ok(['dispatch', String(card), '--here']);
  const base = git(e.dir, 'rev-parse', 'HEAD');
  const tip = commitFile(e.dir, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all']);
  const v1 = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1', '--code', codeOf(v1)]);
  assert.deepEqual(range(brief), [base, tip]);
  assert.doesNotMatch(brief, /The batch merged main/);
}));

test('a finding whose probe names a script by its full path outside the checkout refuses the verdict also when it blocks nothing, and nothing is recorded', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = login(e);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v1 = e.ok(['review', 'B1']);
  const red = path.join(e.base, 'elsewhere', 'red.mjs');
  fs.mkdirSync(path.dirname(red), { recursive: true });
  fs.writeFileSync(red, 'process.exit(1)\n');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', blocks: false, title: 'unsafe', why: 'users hit it', about: card, probe: `node ${red}` }], covered: 'everything' }));
  let out;
  assert.equal(e.wrote(() => { out = e.run(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt }); }), false);
  assert.equal(out.code, 1, out.all);
  assert.match(out.err, /finding 1 \("unsafe"\): its command names .*red\.mjs, a file outside the checkout it judges; nothing is recorded/);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
  assert.ok(!e.json(['list', 'cards', '--all']).cards.some((c) => c.title === 'unsafe'));
}));
