import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withEnv, script, commitFile, git, codeOf, SCRIPT, stopServer, wtOf, PATIENCE, explainFailure } from '../board.mjs';
import { keepRef } from '../../lib/git.mjs';
const tagged = ['--tag', 'feature:work'];
const card = (e, title, criteria, flags = []) => e.card(title, criteria, [...tagged, ...flags]);

// a board whose landing check is this one and reports the test of each [run] criterion as passed; what init printed
function board(e, check = script(e, 'ok.mjs', 'process.exit(0)\n')) {
  const out = e.board('the goal', e.passing(check));
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  return out;
}

function inbox(e, lbl, data) {
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify(data));
}

const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);
const loopOf = (out) => out.match(/ · loop (\S+)$/m)[1];

test('the name owner is refused for a worker and a reviewer', withEnv({}, (e) => {
  board(e);
  const login = String(card(e, 'login', '[run] green', ['--class', 'critical', '--words', 'make login']));
  let named;
  assert.equal(e.wrote(() => (named = e.run(['dispatch', login, '--worker', 'owner']))), false);
  assert.equal(named.code, 1, named.all);
  assert.match(named.err, /owner is the owner's name/);
  const wt = wtOf(e.ok(['dispatch', login]));
  assert.equal(e.wrote(() => assert.equal(e.run(['takeover', 'B1', '--worker', 'owner', '--why', 'fresh eyes']).code, 1)), false);
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.wrote(() => assert.equal(e.run(['review', 'B1', '--reviewer', 'owner']).code, 1)), false);
  assert.match(e.ok(['next']), /B1/);
}));

test('every hint to accept a card carries the owner\'s words, under any intake', withEnv({ git: false }, (e) => {
  e.board('the goal', ['--intake', 'open']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.ok(['add', 'a dark mode', '--kind', 'idea', '--c', '[see] dark', '--plain', 'Nights would be easier on the eyes.']), /^1 ideas \(waits for the owner: minions accept 1 --words "…"\)$/m);
  const r = e.run(['dispatch', '1', '--here']);
  assert.equal(r.code, 1);
  assert.match(r.err, /^try: minions accept 1 --words "/m);
}));

test('a busy landing keeps the merge under a ref, puts the worktree back on its branch and exits 1', withEnv({}, (e) => {
  const loop = loopOf(board(e));
  const readme = card(e, 'readme', '[run] green', ['--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', String(readme)]));
  const branch = git(wt, 'rev-parse', '--abbrev-ref', 'HEAD');
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 green, not landed/);
  const busy = e.json(['show', 'B1']).fails.at(-1);
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), branch);
  assert.equal(git(e.dir, 'rev-parse', keepRef(loop, 'B1')), busy.commit);
  const again = e.run(['land', 'B1']);
  assert.equal(again.code, 1, again.all);
  assert.match(again.out, /B1 green, not landed/);
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), busy.commit);
  assert.equal(git(e.dir, 'for-each-ref', 'refs/keep/'), '');
}));

test('after a red landing the files the check made are gone, and the next report lands', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nfs.writeFileSync('check-output.txt', 'ran\\n');\nprocess.exit(!fs.existsSync('work.txt') || fs.existsSync('ok.txt') ? 0 : 1);\n");
  board(e, check);
  const work = String(card(e, 'work', '[run] green', ['--words', 'do the work']));
  const wt = wtOf(e.ok(['dispatch', work]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /B1 back to you: landing check fast RED/);
  assert.ok(!fs.existsSync(path.join(wt, 'check-output.txt')));
  commitFile(wt, 'ok.txt', 'ok\n', '1: ok');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at/);
  assert.equal(e.json(['show', work]).column, 'done');
}));

test('a batch whose worktree folder was deleted lands from its branch', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const work = String(card(e, 'work', '[run] green', ['--words', 'do the work']));
  const wt = wtOf(e.ok(['dispatch', work]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.rmSync(wt, { recursive: true, force: true });
  const out = e.ok(['land', 'B1']);
  assert.match(out, /the worktree of B1 was gone: made it again/);
  assert.match(out, /B1 landed at/);
  assert.ok(fs.existsSync(path.join(e.dir, 'work.txt')));
  assert.equal(e.json(['show', work]).column, 'done');
}));

test('revert makes a folder of its own where a folder of the old name stands, and leaves that folder alone', withEnv({}, (e) => {
  const loop = loopOf(board(e));
  const work = card(e, 'work', '[run] green', ['--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', String(work)]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const there = path.join(e.wt, `${loop}-B1-revert`);
  git(e.dir, 'worktree', 'add', '-q', '--detach', there, 'main');
  fs.writeFileSync(path.join(there, 'mine.txt'), 'mine\n');
  const r = e.run(['revert', 'B1', '--why', 'wrong']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.all, /B1 reverted at/);
  assert.ok(fs.existsSync(path.join(there, 'mine.txt')));
}));

test('revert checkouts: a revert that crashed leaves its folder behind; the next revert of the same batch finds it, removes it and runs its check', withEnv({}, explainFailure((e) => {
  const check = path.join(e.base, 'scripts', 'check.mjs');
  board(e, script(e, 'check.mjs', 'process.exit(0)\n'));
  const work = card(e, 'work', '[run] green', ['--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', String(work)]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const log = path.join(e.base, 'checked-in');
  const pidFile = path.join(e.base, 'reverter-pid');
  const folders = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const logged = `fs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');`;
  // the check of the revert kills the process that reverts, as a crash of that process would
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.kill(Number(fs.readFileSync(${JSON.stringify(pidFile)}, 'utf8')), 'SIGKILL');\nprocess.exit(0);\n`);
  const lib = path.join(path.dirname(SCRIPT), 'lib');
  const reverter = path.join(e.base, 'reverter.mjs');
  fs.writeFileSync(reverter, `import fs from 'node:fs';\nimport { engineCtx } from ${JSON.stringify(pathToFileURL(path.join(lib, 'engine.mjs')).href)};\nimport { revert } from ${JSON.stringify(pathToFileURL(path.join(lib, 'batches.mjs')).href)};\nfs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nconst ctx = engineCtx(${JSON.stringify(e.dir)}, process.env);\nconst batch = [...ctx.board().batches.values()].find((x) => x.no === 1);\nrevert(ctx, batch, 'wrong');\n`);
  const crash = spawnSync(process.execPath, [reverter], { encoding: 'utf8', env: e.env(), timeout: PATIENCE });
  if (process.platform === 'win32') assert.ok(crash.status !== 0 && folders().length > 0, `${crash.stdout}${crash.stderr}`);
  else assert.equal(crash.signal, 'SIGKILL', `${crash.stdout}${crash.stderr}`);
  const [left] = folders();
  assert.ok(left && fs.existsSync(left), 'the crashed revert left its folder behind');
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.exit(0);\n`);
  const r = e.run(['revert', 'B1', '--why', 'wrong']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.all, /B1 reverted at/);
  assert.equal(fs.existsSync(left), false, 'the next revert removed the folder the crashed one left');
  assert.notEqual(folders().at(-1), left, 'the next revert checked in a folder of its own');
})));

test('a green landing check on a merge that never reached the target proves nothing for a card landed before', withEnv({}, (e) => {
  const ok = script(e, 'ok.mjs', 'process.exit(0)\n');
  e.board('the goal', [...e.passing(ok), '--check', `full=${ok}`]);
  e.ok(['set', 'checks.full.outcomes', `command ${script(e, 'full names.mjs', "process.stdout.write('passed the full suite\\n');\n")}`, '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const oneLeaf = e.leaf('one', '[run:full] the full suite');
  e.ok(['probe', String(oneLeaf), '--check', 'full', '--test', 'the full suite', '--criterion', '1']);
  const one = numberOf(e.ok(['add', '--under', `${oneLeaf}.1`, ...tagged, '--area', 'a', '--words', 'one']));
  const readme = card(e, 'readme', '[run] green', ['--area', 'b', '--words', 'two']);
  const wt1 = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt1, 'one.txt', 'one\n', '1: one');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at/);
  assert.equal(e.json(['show', String(one)]).column, 'checking');
  e.ok(['set', 'land.check', 'full', '--words', 'land on the full suite']);
  const wt2 = wtOf(e.ok(['dispatch', String(readme)]));
  commitFile(wt2, 'README.md', 'from the batch\n', '2: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 green, not landed/);
  assert.equal(e.json(['show', String(one)]).column, 'checking');
  git(e.dir, 'checkout', '--', 'README.md');
  e.ok(['land', 'B2']);
  assert.equal(e.json(['show', String(one)]).column, 'done');
}));

test('on a declared card, a run with no commit proves nothing', withEnv({}, (e) => {
  board(e);
  const docs = String(card(e, 'docs', '[run] green', ['--words', 'write the docs']));
  e.ok(['done', docs, '--note', 'written']);
  const outside = path.join(e.base, 'outside');
  fs.mkdirSync(outside);
  e.ok(['run', 'fast', '--root', e.dir], { cwd: outside });
  assert.equal(e.json(['list', 'runs']).runs.at(-1).commit, null);
  assert.equal(e.json(['show', docs]).column, 'checking');
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', docs]).column, 'done');
}));

test('whoever declared a card done cannot see it', withEnv({ git: false }, (e) => {
  e.board('the goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'copy', '--c', '[see] it reads well', '--words', 'write the copy']);
  e.ok(['done', '1', '--note', 'written', '--by', 'w7']);
  const r = e.run(['see', '1', '--note', 'fine', '--by', 'w7']);
  assert.equal(r.code, 1);
  assert.match(r.err, /w7 declared card 1 done/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['see', '1', '--note', 'fine', '--by', 'r2']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('an agent cannot make an accepted card wait after a card in ideas', withEnv({ git: false }, (e) => {
  e.board('the goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'checkout', '--c', '[see] it pays', '--words', 'build the checkout']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'a wish', '--c', '[see] it is there']);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.equal(e.run(['edit', '1', '--after', '2', '--by', 'agentA']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
  e.ok(['edit', '1', '--after', '2', '--words', 'wait for the wish']);
}));

test('the engine starts no reviewer on a review opened by hand and keeps its code', withEnv({}, (e) => {
  board(e);
  const login = card(e, 'login', '[run] green', ['--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', String(login)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = codeOf(e.ok(['review', 'B1']));
  const idle = `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`;
  e.ok(['set', 'runner.worker.cmd', idle, '--words', 'use it']);
  e.ok(['set', 'runner.reviewer.cmd', idle, '--words', 'use it']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  assert.ok(!e.json(['list', 'agents']).agents.some((a) => a.role === 'reviewer'));
  inbox(e, 'V1', { findings: [], covered: 'everything' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1/m);
}));

test('with the engine on and no reviewer runner, a review the policy needs stays among the console\'s moves', withEnv({}, (e) => {
  board(e);
  const login = card(e, 'login', '[run] green', ['--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', String(login)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'workers only']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  assert.deepEqual(e.json(['list', 'reviews']).reviews, []);
  assert.match(e.ok(['next']), /B1 is reported and needs a review before it lands +→ minions review B1/);
}));

test('the first debt review starts at the commit of init', withEnv({}, (e) => {
  e.board('the goal', ['--mode', 'balanced', ...e.passing()]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'side.txt', 'side\n', 'side work');
  const settings = card(e, 'settings', ['[run] green', '[see] reads well'], ['--words', 'settings page']);
  const wt = wtOf(e.ok(['dispatch', String(settings)]));
  commitFile(wt, 'settings.txt', 'settings\n', '1: settings');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', '--debt']);
  assert.match(e.ok(['show', 'V1']), new RegExp(`^V1 of the debt · round 1 · reviewer r\\d+ · ${start.slice(0, 7)}[0-9a-f]*\\.\\.`, 'm'));
}));

test('the helper that stops a hub fails when it had to kill it', withEnv({ git: false }, async (e) => {
  e.board('the goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const stays = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    await assert.rejects(stopServer(e, stays, 200), /had to kill it/);
  } finally {
    stays.kill('SIGKILL');
  }
}));
