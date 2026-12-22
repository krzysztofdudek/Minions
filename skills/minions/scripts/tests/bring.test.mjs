import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, SCRIPT, skillPart, PATIENCE, probeScript, boardOf } from './helpers.mjs';
import { keepRef } from '../lib/git.mjs';

const boardLoop = (e) => e.events().find((x) => x.do === 'init').loop;
import { PRESETS } from '../lib/presets.mjs';
import { buildArgv, promptInput } from '../lib/runners.mjs';
import { readMessages } from '../lib/agentlog.mjs';
import { runnerPrompt } from '../lib/batches.mjs';
import { pidAlive, quote } from '../lib/util.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

const WAITS = "waits for its worker's checkout";
const of = (e, kind) => e.events().filter((x) => x.do === kind);

function setup(e, extra = []) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, ...extra]);
}

function own(e, name, from = 'main') {
  const dir = path.join(e.base, 'own', name);
  git(e.dir, 'worktree', 'add', '-q', '-b', name, dir, from);
  return fs.realpathSync.native(dir);
}

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

const branches = (e) => git(e.dir, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean).sort();

test('bring: dispatch --bring makes no branch and no worktree and prints the prompt of 7.4.1', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const out = e.ok(['dispatch', '1', '--bring']);
  assert.match(out, new RegExp(`^B1 open: cards 1 · worker w1 · ${WAITS}$`, 'm'));
  assert.ok(out.split('\n').includes(`You are a Minions worker. In your own checkout of ${e.dir}, on a branch of your own from main, run: minions brief B1. Do what it prints. End with the one line the tool gives you.`), out);
  const [open] = of(e, 'batch.open');
  assert.equal(open.bring, true);
  assert.equal(open.worktree, null);
  assert.equal(open.branch, null);
  assert.equal(open.base, git(e.dir, 'rev-parse', 'main'));
  assert.deepEqual(branches(e), ['main']);
  assert.ok(!fs.existsSync(e.wt));
  assert.equal(git(e.dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1);
  assert.match(e.ok(['show', 'B1']), new RegExp(`branch - · base [0-9a-f]{7} · ${WAITS}`));
  assert.match(e.run(['report', 'B1', '--done', 'all']).err, /B1 has no checkout yet: its worker's first brief takes one\ndo: /);
  assert.match(e.run(['dispatch', '1', '--here', '--bring']).err, /pick one/);
}));

test('bring: the prompt carries --root when the record is not at the top of the main checkout', withEnv({}, (e) => {
  const sub = path.join(e.dir, 'board');
  fs.mkdirSync(sub);
  e.ok(['init', 'the goal', '--words', 'go'], { cwd: sub });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w'], { cwd: sub });
  const out = e.ok(['dispatch', '1', '--bring'], { cwd: sub });
  assert.ok(out.includes(`run: minions brief B1 --root ${quote(sub)}. Do what it prints.`), out);
  const wt = own(e, 'mine');
  e.ok(['brief', 'B1', '--root', sub], { cwd: wt });
  assert.equal(e.json(['show', 'B1'], { cwd: wt }).worktree, wt);
}));

test('bring: the first brief adopts a fitting checkout; report lands from there and removes it with its branch', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--probe', `${probeScript(e, 'probe.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('made.txt') ? 0 : 1);\n")}`, '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const wt = own(e, 'mine');
  const out = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(out, new RegExp(`^B1 lives here now: ${wt.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}, on branch mine$`, 'm'));
  assert.ok(out.includes(`Work only in ${wt}, on branch mine. Do what the cards say and nothing else.`), out);
  const [ad] = of(e, 'batch.adopt');
  assert.equal(ad.worktree, wt);
  assert.equal(ad.branch, 'mine');
  assert.equal(ad.by, 'w1');
  const gd = git(wt, 'rev-parse', '--absolute-git-dir');
  assert.equal(fs.readFileSync(path.join(gd, 'minions-root'), 'utf8').trim(), e.dir);
  const before = of(e, 'run').filter((r) => r.probe);
  assert.equal(before.length, 1);
  assert.equal(before[0].expect, 'fail');
  assert.equal(before[0].where, 'batch');
  assert.match(e.ok(['run', 'fast'], { cwd: wt }), /fast green/);
  assert.equal(of(e, 'run').filter((r) => !r.probe).pop().where, 'batch');
  fs.writeFileSync(path.join(wt, 'made.txt'), 'x\n');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).err, /uncommitted changes: made\.txt/);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: make it');
  const rep = e.ok(['report', 'B1', '--done', 'all', '--note', 'made.txt'], { cwd: wt });
  assert.match(rep, /^B1 landed at [0-9a-f]{7} · fast green .* · probes 1\/1 · cards 1 done$/m);
  assert.equal(of(e, 'batch.report')[0].by, 'w1');
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(branches(e), ['main']);
  assert.ok(fs.existsSync(path.join(e.dir, 'made.txt')));
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.doesNotMatch(e.ok(['doctor']), /worktree of no open batch/);
}));

test('bring: a checkout whose branch speaks of the board gets the name of its work at the first brief, and the report lands under that name', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const wt = own(e, 'run-minions-brief-b1');
  const out = e.ok(['brief', 'B1'], { cwd: wt });
  assert.ok(out.includes(`B1 lives here now: ${wt}, on branch make-it`), out);
  assert.ok(out.includes(`Work only in ${wt}, on branch make-it.`), out);
  assert.equal(git(wt, 'branch', '--show-current'), 'make-it');
  assert.equal(git(e.dir, 'branch', '--list', 'run-minions-brief-b1'), '');
  assert.equal(of(e, 'batch.adopt')[0].branch, 'make-it');
  commitFile(wt, 'made.txt', 'x\n', 'Make it');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.doesNotMatch(git(e.dir, 'log', '--format=%B', 'main'), /minions/i);
  assert.deepEqual(branches(e), ['main']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('bring: a branch a remote already holds keeps its name at the first brief', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const wt = own(e, 'run-minions-brief-b1');
  git(e.dir, 'update-ref', 'refs/remotes/origin/run-minions-brief-b1', 'main');
  assert.ok(e.ok(['brief', 'B1'], { cwd: wt }).includes(`B1 lives here now: ${wt}, on branch run-minions-brief-b1`));
  assert.equal(git(wt, 'branch', '--show-current'), 'run-minions-brief-b1');
  assert.equal(of(e, 'batch.adopt')[0].branch, 'run-minions-brief-b1');
}));

test('bring: a checkout that does not fit is refused with what is wrong; a second checkout is not adopted', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w']);
  const old = own(e, 'old');
  commitFile(e.dir, 'later.txt', 'x\n', 'later');
  e.ok(['dispatch', '1', '--bring']);
  const onMain = e.run(['brief', 'B1']);
  assert.equal(onMain.code, 1);
  assert.match(onMain.err, /^minions: this checkout is on main itself: B1 waits for a worktree of its own on a branch other than main\ndo: make a worktree on a new branch from main \(git worktree add -b <branch> <folder> main\), then run minions brief B1 there$/m);
  assert.match(e.run(['brief', 'B1'], { cwd: old }).err, /this checkout does not contain the batch's base [0-9a-f]{7}: .*\ndo: merge main into this branch/);
  const detached = path.join(e.base, 'own', 'detached');
  git(e.dir, 'worktree', 'add', '-q', '--detach', detached, 'main');
  assert.match(e.run(['brief', 'B1'], { cwd: detached }).err, /this checkout has no branch: its HEAD is detached.*\ndo: make a branch of your own here/);
  const elsewhere = path.join(e.base, 'elsewhere');
  fs.mkdirSync(elsewhere);
  assert.match(e.run(['brief', 'B1', '--root', e.dir], { cwd: elsewhere }).err, /this is not a checkout of .*\ndo: /);
  assert.equal(of(e, 'batch.adopt').length, 0);
  const first = own(e, 'first');
  e.ok(['brief', 'B1'], { cwd: first });
  const second = own(e, 'second');
  const again = e.ok(['brief', 'B1'], { cwd: second });
  assert.ok(again.includes(`B1 lives in ${first}, on branch first: this checkout is not taken; work there`), again);
  assert.ok(again.includes(`Work only in ${first}, on branch first.`), again);
  assert.equal(of(e, 'batch.adopt').length, 1);
  e.ok(['add', '--tag', 'feature:work', 'another', '--c', 'it works', '--words', 'w']);
  e.ok(['dispatch', '2', '--bring']);
  assert.match(e.run(['brief', 'B2'], { cwd: first }).err, /this checkout is the worktree of B1/);
  const take = e.ok(['takeover', 'B2', '--why', 'fresh start']);
  assert.match(take, /You are a Minions worker\. In your own checkout of .*, on a branch of your own from main, run: minions brief B2\./);
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /B1 cancelled/);
  assert.ok(!fs.existsSync(first));
  assert.equal(git(e.dir, 'branch', '--list', 'first'), '');
}));

test('bring: a reviewer hands in its verdict from a checkout of its own at the reviewed commit, and its probes run there', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'auth check', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const wt = own(e, 'work');
  e.ok(['brief', 'B1'], { cwd: wt });
  const tip = commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt }), /waits for a review/);
  const rv = e.ok(['review', 'B1']);
  const code = codeOf(rv);
  const mine = path.join(e.base, 'own', 'review');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'review-b1', mine, 'work');
  const rdir = fs.realpathSync.native(mine);
  fs.writeFileSync(path.join(rdir, 'MARK'), 'only in the reviewer\'s checkout\n');
  const brief = e.ok(['brief', 'V1', '--code', code], { cwd: rdir });
  assert.ok(brief.includes(`..${tip.slice(0, 7)} in ${rdir} (`), brief);
  const probe = path.join(e.dir, '.minions', 'probes', 'V1', 'mark.mjs');
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  fs.writeFileSync(probe, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('MARK') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: 1, quote: 'works' }, plain: 'The owner would lose time.', title: 'the mark is there', why: 'a user sees it', blocks: true, probe: 'node {probes}/V1/mark.mjs', about: 1 }], covered: 'auth.txt' });
  const v = e.ok(['verdict', 'V1', '--code', code], { cwd: rdir });
  assert.match(v, /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\)$/m);
  const run = of(e, 'run').filter((r) => r.review).pop();
  assert.equal(run.commit, tip);
  assert.equal(run.exit, 1);
  assert.ok(fs.existsSync(rdir));
}));

test('bring: a debt review uses the caller\'s own checkout at the reviewed commit and leaves it', withEnv({}, (e) => {
  setup(e, ['--mode', 'balanced']);
  e.ok(['add', '--tag', 'feature:work', 'small thing', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'thing.txt', 'x\n', '1: thing');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const at = path.join(e.base, 'own', 'debt');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'debt-review', at, 'main');
  const dir = fs.realpathSync.native(at);
  const rv = e.ok(['review', '--debt'], { cwd: dir });
  assert.match(rv, new RegExp(`· reviewer r1 · ${dir.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}$`, 'm'));
  assert.equal(of(e, 'review.open')[0].borrowed, true);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: dir }), /^V1 findings: 1 batch leaves the debt/m);
  assert.ok(fs.existsSync(dir));
}));

test('bring: dispatch.bring is a key of the console and makes --bring the default', withEnv({}, (e) => {
  setup(e);
  assert.equal(e.json(['config'])['dispatch.bring'], false);
  assert.equal(e.run(['set', 'dispatch.bring', 'true', '--by', 'agentA']).code, 1);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'T3 makes the checkouts']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'and this', '--c', 'it works', '--words', 'w']);
  assert.match(e.ok(['dispatch', '1']), new RegExp(WAITS));
  assert.equal(of(e, 'batch.open')[0].bring, true);
  assert.match(e.ok(['dispatch', '2', '--here']), /^B2 open: cards 2 · worker w2 · /m);
  assert.equal(of(e, 'batch.open')[1].bring, undefined);
}));

const RUNNER = (record) => `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [repo, ref, title, prompt] = process.argv.slice(2);
const label = prompt.match(/brief ([BVL]\\d+)/)[1];
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ cwd: process.cwd(), repo, ref, title, prompt }) + '\\n');
const m = (cwd, ...a) => spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, ...a], { cwd, encoding: 'utf8' });
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const dir = path.join(path.dirname(repo), 'platform', label + '-' + process.pid);
git(repo, 'worktree', 'add', '-q', '-b', 'platform-' + label + '-' + process.pid, dir, ref);
const brief = m(dir, 'brief', label);
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ label, brief: brief.stdout + brief.stderr }) + '\\n');
if (label.startsWith('B')) {
  fs.writeFileSync(path.join(dir, 'work-' + label + '.txt'), 'x\\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'work ' + label);
  const r = m(dir, 'report', label, '--done', 'all', '--note', 'see the file');
  process.stdout.write(r.stdout + r.stderr);
} else {
  const root = process.env.MINIONS_ROOT;
  fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  const r = m(dir, 'verdict', label);
  process.stdout.write(r.stdout + r.stderr);
}
`;

// a remote worker: its own PATH finds an older minions first and it has no record in its environment, as a T3 thread has none
const THREAD = (record, older) => `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [repo, ref, title, prompt] = process.argv.slice(2);
const log = (x) => fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify(x) + '\\n');
log({ cwd: process.cwd(), repo, ref, title, prompt });
const label = prompt.match(/brief ([BVL]\\d+)/)[1];
const tool = prompt.match(/[Rr]un: (node \\S+) brief/)[1].split(' ');
const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const env = { ...process.env, [key]: [${JSON.stringify(older)}, process.env[key]].join(path.delimiter) };
delete env.MINIONS_ROOT;
delete env.MINIONS_BY;
const said = (r) => r.stdout + r.stderr;
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const dir = path.join(path.dirname(repo), 'platform', label + '-' + process.pid);
git(repo, 'worktree', 'add', '-q', '-b', 'platform-' + label + '-' + process.pid, dir, ref);
const brief = spawnSync(tool[0], [...tool.slice(1), 'brief', label], { cwd: dir, env, encoding: 'utf8' });
const report = said(brief).match(/^Then run: (.*)$/m)[1].replace(/"/g, '');
log({ label, brief: said(brief), then: report });
fs.writeFileSync(path.join(dir, 'work-' + label + '.txt'), 'x\\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-q', '-m', 'work ' + label);
const inbox = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox');
fs.mkdirSync(inbox, { recursive: true });
fs.writeFileSync(path.join(inbox, label + '.json'), JSON.stringify({ cards: { 1: { state: 'done', proof: 'see the file' } } }));
const [cmd, ...args] = report.split(' ');
const r = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8' });
log({ label, reported: said(r), status: r.status });
`;

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('bring: with dispatch.bring the engine starts the runner in {repo} with {ref} and {title}; the agent brings its checkout, a reviewer its own', withEnv({}, async (e) => {
  setup(e);
  const record = path.join(e.base, 'calls.jsonl');
  const runner = `${script(e, 'platform.mjs', RUNNER(record))} {repo} {ref} {title} {prompt}`;
  e.ok(['set', 'runner.worker.cmd', runner, '--words', 'a stand-in platform']);
  e.ok(['set', 'runner.reviewer.cmd', runner, '--words', 'a stand-in platform']);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'the platform makes the checkouts']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const deadline = Date.now() + PATIENCE;
  while (e.json(['show', '1']).column !== 'done') {
    if (Date.now() > deadline) throw new Error(`not landed: ${e.ok(['next'])}\n${fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : ''}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
  const calls = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const starts = calls.filter((c) => c.prompt);
  const [worker, reviewer] = starts;
  assert.equal(worker.cwd, e.dir);
  assert.equal(worker.repo, e.dir);
  assert.equal(worker.ref, 'main');
  assert.equal(worker.title, 'B1 - worker w1');
  assert.equal(worker.prompt, `You are a Minions worker. In your own checkout of ${path.basename(e.dir)}, on a branch of your own from main, run: node ${SCRIPT.split(path.sep).join('/')} brief B1. Do what it prints. Your agent number is A1. A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck. End with the one line the tool gives you.`);
  assert.match(worker.prompt, /^[A-Za-z0-9 .,:\-_/]+$/);
  const open = of(e, 'batch.open')[0];
  assert.equal(open.bring, true);
  const [ad] = of(e, 'batch.adopt');
  assert.equal(ad.branch, 'make-it');
  assert.equal(reviewer.cwd, e.dir);
  assert.equal(reviewer.ref, ad.branch);
  assert.equal(reviewer.title, 'V1 - reviewer r1');
  assert.equal(of(e, 'review.verdict')[0].verdict, 'approve');
  assert.ok(of(e, 'batch.land').length === 1);
  assert.ok(!fs.existsSync(ad.worktree));
  assert.equal(git(e.dir, 'branch', '--list', ad.branch), '');
}));

const DIES_AFTER_BRIEF = (record, platform) => `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [repo, ref, title, prompt] = process.argv.slice(2);
const label = prompt.match(/brief ([BVL]\\d+)/)[1];
const went = prompt.match(/Go to (\\S+) and run/)?.[1];
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ cwd: process.cwd(), repo, ref, title, prompt }) + '\\n');
const m = (cwd, ...a) => spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, ...a], { cwd, encoding: 'utf8' });
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const dir = went ?? path.join(${JSON.stringify(platform)}, label + '-' + process.pid);
if (!went) git(repo, 'worktree', 'add', '-q', '-b', 'platform-' + label + '-' + process.pid, dir, ref);
const brief = m(dir, 'brief', label);
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ label, brief: brief.stdout + brief.stderr }) + '\\n');
if (!went) process.exit(1);
fs.writeFileSync(path.join(dir, 'work-' + label + '.txt'), 'x\\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-q', '-m', 'work ' + label);
const held = went ? path.dirname(dir) : null;
if (held) fs.chmodSync(held, 0o555);
let r;
try {
  r = m(dir, 'report', label, '--done', 'all', '--note', 'see the file');
} finally {
  if (held) fs.chmodSync(held, 0o755);
}
process.stdout.write(r.stdout + r.stderr);
`;

test('bring: a batch that already has its checkout gets its next worker in that checkout, and its prompt sends the worker there, not to a checkout of its own', withEnv({}, async (e) => {
  setup(e);
  const record = path.join(e.base, 'calls.jsonl');
  const platform = path.join(path.dirname(e.dir), 'platform');
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', DIES_AFTER_BRIEF(record, platform))} {repo} {ref} {title} {prompt}`, '--words', 'a stand-in platform']);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'the platform makes the checkouts']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const deadline = Date.now() + PATIENCE;
  while (e.json(['show', '1']).column !== 'done') {
    if (Date.now() > deadline) throw new Error(`not landed: ${e.ok(['next'])}\n${fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : ''}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
  const wt = of(e, 'batch.adopt')[0].worktree;
  assert.ok(fs.existsSync(wt), 'the report removed the checkout while its worker still held it');
  fs.writeFileSync(path.join(wt, 'left-over.txt'), 'x\n');
  e.ok(['_engine', '--once']);
  await settle(e);
  assert.ok(fs.existsSync(path.join(wt, 'left-over.txt')), 'a checkout that holds a file no commit has is kept');
  fs.rmSync(path.join(wt, 'left-over.txt'));
  const gone = Date.now() + PATIENCE;
  while (fs.existsSync(wt)) {
    if (Date.now() > gone) throw new Error(`the checkout is still there: ${fs.readdirSync(wt).join(' ')}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
  const [first, second] = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.prompt);
  assert.equal(first.cwd, e.dir);
  assert.match(first.prompt, /^You are a Minions worker\. In your own checkout of /);
  assert.equal(second.cwd, wt);
  assert.ok(second.prompt.startsWith(`You are a Minions worker. Go to ${wt} and run: `), second.prompt);
  assert.doesNotMatch(second.prompt, /own checkout/);
  assert.equal(of(e, 'batch.land').length, 1);
  assert.ok(!fs.existsSync(wt));
}));

test('bring: a batch whose checkout is gone while its branch stays gets its next worker in that checkout, made again, and the worker is told so', withEnv({}, async (e) => {
  setup(e);
  const record = path.join(e.base, 'calls.jsonl');
  const platform = path.join(path.dirname(e.dir), 'platform');
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', DIES_AFTER_BRIEF(record, platform))} {repo} {ref} {title} {prompt}`, '--words', 'a stand-in platform']);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'the platform makes the checkouts']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await settle(e);
  const [adopted] = of(e, 'batch.adopt');
  assert.ok(adopted, 'the first worker adopted a checkout of its own');
  git(e.dir, 'worktree', 'remove', '--force', adopted.worktree);
  e.ok(['_engine', '--once']);
  await settle(e);
  const [, second] = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.prompt);
  assert.equal(second.cwd, adopted.worktree, 'the second worker starts in the checkout the tool made again');
  assert.ok(second.prompt.startsWith(`You are a Minions worker. Go to ${adopted.worktree} and run: `), second.prompt);
  assert.match(second.prompt, /Its worktree was gone when this worker started: the tool made it again from its branch\./);
}));

test('bring: a batch whose checkout and branch are both gone gets no worker', withEnv({}, async (e) => {
  setup(e);
  const record = path.join(e.base, 'calls.jsonl');
  const platform = path.join(path.dirname(e.dir), 'platform');
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', DIES_AFTER_BRIEF(record, platform))} {repo} {ref} {title} {prompt}`, '--words', 'a stand-in platform']);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'the platform makes the checkouts']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await settle(e);
  const [adopted] = of(e, 'batch.adopt');
  assert.ok(adopted, 'the first worker adopted a checkout of its own');
  const started = of(e, 'agent.start').length;
  git(e.dir, 'worktree', 'remove', '--force', adopted.worktree);
  git(e.dir, 'branch', '-D', adopted.branch);
  e.ok(['_engine', '--once']);
  await settle(e);
  assert.equal(of(e, 'agent.start').length, started, 'no worker is raised for a batch with nothing left to start on');
  assert.ok(!fs.existsSync(adopted.worktree), 'no checkout is made from a branch that is gone');
}));

test('a worker the engine raises runs the tool the engine runs, also when an older minions is first on its PATH', withEnv({}, async (e) => {
  setup(e);
  const record = path.join(e.base, 'calls.jsonl');
  const older = path.join(e.base, 'older');
  const olderLog = path.join(e.base, 'older.log');
  fs.mkdirSync(older, { recursive: true });
  fs.writeFileSync(path.join(older, 'minions'), `#!/bin/sh\necho ran >> '${olderLog}'\nexit 9\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(older, 'minions.cmd'), `@echo ran >> "${olderLog}"\r\n@exit /b 9\r\n`);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'thread.mjs', THREAD(record, older))} {repo} {ref} {title} {prompt}`, '--words', 'a stand-in thread']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'platform.mjs', RUNNER(record))} {repo} {ref} {title} {prompt}`, '--words', 'a stand-in platform']);
  e.ok(['set', 'dispatch.bring', 'true', '--words', 'the thread makes the checkouts']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const deadline = Date.now() + PATIENCE;
  while (e.json(['show', '1']).column !== 'done') {
    if (Date.now() > deadline) throw new Error(`not landed: ${e.ok(['next'])}\n${fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : ''}`);
    e.ok(['_engine', '--once']);
    await settle(e);
  }
  const calls = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const tool = `node ${SCRIPT.split(path.sep).join('/')}`;
  const [worker] = calls.filter((c) => c.prompt?.includes('brief B1.'));
  assert.ok(worker.prompt.includes(`run: ${tool} brief B1.`), worker.prompt);
  const [brief] = calls.filter((c) => c.then !== undefined);
  assert.equal(brief.then, `node ${SCRIPT} report B1`, brief.brief);
  const [reported] = calls.filter((c) => c.status !== undefined);
  assert.equal(reported.status, 0, reported.reported);
  assert.ok(!fs.existsSync(olderLog), 'the older minions ran');
  assert.equal(of(e, 'batch.land').length, 1);
}));

test('bring: a leading ~ in the worktrees pattern and in MINIONS_WORKTREES is the home folder', withEnv({}, (e) => {
  const home = path.join(e.base, 'home');
  fs.mkdirSync(home);
  const env = { HOME: home, USERPROFILE: home };
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'it works', '--area', 'b', '--words', 'w']);
  const a = e.json(['dispatch', '1'], { env: { ...env, MINIONS_WORKTREES: '~/from-env/{name}' } }).worktree;
  assert.ok(a.startsWith(fs.realpathSync.native(path.join(home, 'from-env')) + path.sep), a);
  e.ok(['set', 'worktrees', '~/from-config/{repo}-{name}', '--words', 'under my home']);
  const b = e.json(['dispatch', '2'], { env: { ...env, MINIONS_WORKTREES: undefined } }).worktree;
  assert.ok(b.startsWith(fs.realpathSync.native(path.join(home, 'from-config')) + path.sep + 'repo-'), b);
}));

test('bring: runner preset t3-workflow writes the template with dispatch.bring on, no usage reader and the t3-json reader', withEnv({}, (e) => {
  setup(e);
  assert.equal(PRESETS['t3-workflow'].cmd, 'minions _t3-workflow {repo} --provider {provider:claudeAgent} --model {model} --option {options} --ref {ref} --title {title} --key minions-{agent}');
  assert.equal(e.run(['runner', 'preset', 't3-workflow', '--by', 'agentA']).code, 1);
  const out = e.ok(['runner', 'preset', 't3-workflow', '--words', 'T3 runs the agents']);
  assert.match(out, /runner t3-workflow set for worker, reviewer: .* · output t3-json · session remote · dispatch\.bring on$/m);
  const cfg = e.json(['config']);
  const get = (k) => cfg[k];
  assert.equal(get('runner.worker.cmd'), PRESETS['t3-workflow'].cmd);
  assert.equal(get('runner.reviewer.output'), 't3-json');
  assert.equal(get('dispatch.bring'), true);
  for (const role of ['worker', 'reviewer']) assert.equal(get(`runner.${role}.session`), 'remote');
  assert.equal(PRESETS['t3-workflow'].session, 'remote');
  assert.deepEqual(Object.keys(PRESETS), ['t3-workflow']);
  assert.equal(e.run(['set', 'runner.worker.session', 'local', '--by', 'agentA']).code, 1);
  e.ok(['set', 'runner.reviewer.session', 'local', '--words', 'the reviewer runs here']);
  assert.equal(e.json(['config'])['runner.reviewer.session'], 'local');
  assert.equal(e.json(['config'])['runner.worker.session'], 'remote');
  e.ok(['runner', 'preset', 't3-workflow', '--role', 'reviewer', '--words', 'T3 reviews again']);
  assert.equal(e.json(['config'])['runner.reviewer.session'], 'remote');
  const argv = buildArgv(PRESETS['t3-workflow'].cmd, { prompt: 'You are a Minions worker.', repo: '/r', ref: 'main', title: 'B3 - worker w3', model: '', agent: 'abcd1234-A7' });
  assert.deepEqual(argv, ['minions', '_t3-workflow', '/r', '--provider', 'claudeAgent', '--ref', 'main', '--title', 'B3 - worker w3', '--key', 'minions-abcd1234-A7']);
  assert.equal(promptInput(PRESETS['t3-workflow'].cmd, 'You are a Minions worker.'), 'You are a Minions worker.');
  assert.equal(promptInput('agent -p {prompt}', 'You are a Minions worker.'), undefined);
  assert.ok(buildArgv(PRESETS['t3-workflow'].cmd, { prompt: 'p', repo: '/r', ref: 'main', title: 't', model: 'opus' }).join(' ').includes('--model opus'));
  assert.match(runnerPrompt('reviewer', 'V2', ' --root /a/b'), /^[A-Za-z0-9 .,:\-_/]+$/);
}));

test('bring: the t3-json reader turns the one object T3 prints into an ends message, on one line or over several', () => {
  const one = JSON.stringify({ threadId: 'th1', runId: 'ru1', status: 'completed', reply: 'B1 landed at abc1234', error: null });
  const a = readMessages('t3-json', `${one}\n`).items;
  assert.deepEqual(a.map(({ line, kind, title, text }) => ({ line, kind, title, text })), [{ line: 1, kind: 'ends', title: 'completed · thread th1', text: 'B1 landed at abc1234' }]);
  assert.equal(a[0].raw, one);
  const pretty = JSON.stringify({ threadId: 'th2', runId: 'ru2', status: 'failed', reply: null, error: 'the provider refused' }, null, 2);
  const b = readMessages('t3-json', `starting\n${pretty}\n`);
  assert.deepEqual(b.items.map(({ kind, text }) => [kind, text]), [['other', 'starting'], ['ends', 'the provider refused']]);
  assert.equal(b.next, pretty.split('\n').length + 1);
  assert.equal(b.items[1].raw, pretty);
  const half = readMessages('t3-json', '{\n  "threadId": "th3",\n', { open: true });
  assert.deepEqual([half.next, half.items.length], [0, 0]);
});

test('bring: the board, the inspector and the brief on the page read well for a batch that waits for its worker\'s checkout', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const state = e.json(['board']);
  const [d] = state.columns.doing;
  assert.equal(d.batch, 'B1');
  assert.equal(d.line, WAITS);
  assert.equal(d.worktree, null);
  assert.equal(d.bring, true);
  assert.match(e.ok(['board']), new RegExp(`B1 open, ${WAITS} · cards 1 · worker w1`));
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  try {
    const batch = (await (await fetch(new URL('state?card=1', base))).json()).card.batch;
    assert.equal(batch.label, 'B1');
    assert.equal(batch.bring, true);
    assert.equal(batch.checkout, WAITS);
    assert.equal(batch.worktree, null);
    const brief = await (await fetch(new URL('brief/B1', base))).text();
    assert.match(brief, /It waits for its worker's checkout: a worktree on a branch of its own from main\. Do what the cards say and nothing else\./);
    assert.equal(of(e, 'batch.adopt').length, 0);
    const st = await boardOf(async () => (await fetch(new URL('state', base))).json());
    assert.equal(st.columns.doing[0].line, WAITS);
    assert.ok(st.next.some((x) => x.text === 'worker w1 on B1 in a checkout of its own'), JSON.stringify(st.next));
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  const wt = own(e, 'mine');
  e.ok(['brief', 'B1'], { cwd: wt });
  const after = e.json(['board']).columns.doing[0];
  assert.equal(after.worktree, wt);
  assert.equal(after.line, 'working');
}));

test('bring: the skill says when to dispatch with --bring', () => {
  const part = skillPart('Driving by hand');
  const hand = part.slice(part.indexOf('## Driving by hand'), part.indexOf('## What to start'));
  assert.match(hand, /--bring/);
  assert.match(hand, /first `minions brief` takes its checkout/);
});

test('bring: cancel removes an adopted checkout and its branch, keeps its commit on a ref, and doctor names nothing', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--words', 'w']);
  e.ok(['dispatch', '1', '--bring']);
  const wt = own(e, 'kept');
  e.ok(['brief', 'B1'], { cwd: wt });
  const half = commitFile(wt, 'half.txt', 'x\n', '1: half of it');
  assert.ok(e.ok(['cancel', 'B1', '--why', 'not now']).includes('removed the worktree and the branch kept; its 1 commit is kept under refs/keep/'));
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(e.dir, 'branch', '--list', 'kept'), '');
  assert.match(git(e.dir, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/keep/'), new RegExp(`^${keepRef(boardLoop(e), 'B1-unlanded')} ${half}$`, 'm'));
  assert.doesNotMatch(e.ok(['doctor']), /worktree of no open batch/);
}));

test('bring: in a linked worktree the copy of a shared record is not the record; the tool uses the main checkout\'s', withEnv({}, (e) => {
  setup(e, ['--shared']);
  const sub = path.join(e.dir, 'tools', 'importer');
  fs.mkdirSync(sub, { recursive: true });
  e.ok(['init', 'the importer', '--words', 'go', '--shared'], { cwd: sub });
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'records');
  const wt = own(e, 'feature');
  assert.ok(fs.existsSync(path.join(wt, '.minions', 'loop')));
  const added = (dir) => fs.readdirSync(path.join(dir, '.minions', 'events'))
    .flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)))
    .filter((x) => x.do === 'card.add').map((x) => x.title);
  e.ok(['add', '--tag', 'feature:work', 'filed from the worktree', '--c', 'it works', '--words', 'w'], { cwd: wt });
  assert.deepEqual(added(e.dir), ['filed from the worktree']);
  e.ok(['add', '--tag', 'feature:work', 'filed for the importer', '--c', 'it works', '--words', 'w'], { cwd: path.join(wt, 'tools', 'importer') });
  assert.deepEqual(added(sub), ['filed for the importer']);
  assert.deepEqual(added(e.dir), ['filed from the worktree']);
  assert.equal(git(wt, 'status', '--porcelain'), '');
}));
