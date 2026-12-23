import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, git, commitFile, SCRIPT, until, waitForGo, probeScript, explainFailure, stubDocker, imageOf } from './helpers.mjs';
import { logPath } from '../lib/logs.mjs';

function setup(e, { check = true } = {}) {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nconsole.log('checking ' + process.cwd());\nif (fs.existsSync('BROKEN')) { console.log('BROKEN found'); process.exit(1); }\nconsole.log('all good');\n");
  e.ok(['init', 'the goal', '--words', 'go', ...(check ? ['--check', `fast=${chk}`] : [])]);
  return chk;
}

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('dispatch creates the branch, the worktree and the root pointer; the worktree finds the record; two records do not collide', withEnv({}, explainFailure((e) => {
  setup(e);
  e.ok(['add', 'first card', '--c', 'it works', '--area', 'ui', '--words', 'w']);
  const out = e.ok(['dispatch', '1']);
  assert.match(out, /^B1 open: cards 1 · worker w1 · /m);
  assert.match(out, /^model: your choice; record it with --model$/m);
  assert.match(out, /^Raise a fresh agent with exactly this prompt:$/m);
  const wt = worktreeOf(out);
  assert.match(out, new RegExp(`^You are a Minions worker. Go to ${wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} and run: minions brief B1. Do what it prints. End with the one line the tool gives you.$`, 'm'));
  const loop = e.events().find((x) => x.do === 'init').loop;
  assert.equal(git(wt, 'branch', '--show-current'), 'first-card');
  assert.doesNotMatch(git(e.dir, 'branch', '--list'), new RegExp(`minions|${loop}|B1`));
  assert.ok(fs.existsSync(wt));
  assert.ok(path.basename(wt).startsWith(`${loop}-B1-`));
  const gd = git(wt, 'rev-parse', '--absolute-git-dir');
  assert.equal(fs.readFileSync(path.join(gd, 'minions-root'), 'utf8').trim(), e.dir);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /# Worker brief · batch B1/);
  e.ok(['run', 'fast'], { cwd: wt });
  assert.equal(e.events().filter((x) => x.do === 'run').pop().by, 'w1');
  const second = path.join(e.dir, 'other');
  fs.mkdirSync(second);
  e.ok(['init', 'second loop', '--words', 'go'], { cwd: second });
  e.ok(['add', 'first card', '--c', '[see] ok', '--words', 'w'], { cwd: second });
  const out2 = e.ok(['dispatch', '1'], { cwd: second });
  const wt2 = worktreeOf(out2);
  assert.notEqual(wt, wt2);
  const loop2 = JSON.parse(fs.readFileSync(path.join(second, '.minions', 'events', fs.readdirSync(path.join(second, '.minions', 'events'))[0]), 'utf8').split('\n')[0]).loop;
  assert.notEqual(loop, loop2);
  assert.equal(git(wt2, 'branch', '--show-current'), 'first-card-2');
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  commitFile(wt2, 'b.txt', 'b\n', '1: b');
  const p1 = spawnReport(e, wt, ['report', 'B1', '--done', 'all', '--note', 'a.txt']);
  const p2 = spawnReport(e, wt2, ['report', 'B1', '--done', 'all', '--note', 'b.txt']);
  return Promise.all([p1, p2]).then(([r1, r2]) => {
    assert.match(r1, /B1 landed at/);
    assert.match(r2, /B1 landed at/);
    const log = git(e.dir, 'log', '--first-parent', '--format=%s', 'main');
    assert.deepEqual(log.split('\n').filter((l) => l.startsWith('Merge branch')).sort(), ["Merge branch 'first-card'", "Merge branch 'first-card-2'"]);
    assert.ok(!fs.existsSync(path.join(git(e.dir, 'rev-parse', '--git-common-dir').startsWith('/') ? git(e.dir, 'rev-parse', '--git-common-dir') : path.join(e.dir, '.git'), 'minions-land.lock')));
  });
})));

function spawnLive(e, cwd, args) {
  const c = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env() });
  let out = '';
  c.stdout.on('data', (d) => (out += d));
  c.stderr.on('data', (d) => (out += d));
  return { out: () => out, done: new Promise((resolve) => c.on('close', () => resolve(out))) };
}

function spawnReport(e, cwd, args) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env() });
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.stderr.on('data', (d) => (out += d));
    c.on('close', () => resolve(out));
  });
}

test('run records commit, exit, tail and log; dirty is flagged; detached runs finish; exclusive waits; retries make flaky', withEnv({}, async (e) => {
  setup(e);
  const head = git(e.dir, 'rev-parse', 'HEAD');
  const out = e.ok(['run', 'fast']);
  assert.match(out, new RegExp(`^R1 fast green · \\d+ s · ${head.slice(0, 7)}$`, 'm'));
  const ev = e.events().find((x) => x.do === 'run');
  assert.deepEqual([ev.commit, ev.exit, ev.dirty, ev.where], [head, 0, false, 'target']);
  assert.match(ev.tail, /all good/);
  assert.match(fs.readFileSync(logPath(e.dir, 'R1.log'), 'utf8'), /checking/);
  fs.writeFileSync(path.join(e.dir, 'BROKEN'), 'x');
  const untracked = e.run(['run', 'fast']);
  assert.match(untracked.out, /^R2 fast green · \d+ s · [0-9a-f]{7}$/m, 'what is not committed is no part of a check on the target');
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'edited\n');
  const redRun = e.run(['run', 'adhoc', '--cmd', script(e, 'broken.mjs', "console.log('BROKEN found'); process.exit(1);\n")]);
  assert.equal(redRun.code, 1);
  const red = redRun.out;
  assert.match(red, /^R3 adhoc RED \(exit 1\) · \d+ s · [0-9a-f]{7} · dirty$/m);
  assert.match(red, /BROKEN found/);
  assert.match(red, /full output: minions log R3/);
  assert.match(e.ok(['log', 'R3', '--grep', 'BROKEN']), /BROKEN found/);
  fs.rmSync(path.join(e.dir, 'BROKEN'));
  git(e.dir, 'checkout', '--', 'README.md');
  const slow = script(e, 'slow.mjs', "setTimeout(() => { console.log('slow done'); process.exit(3); }, 300);\n");
  assert.match(e.ok(['run', 'bg', '--cmd', slow, '--detach']), /R4 bg started in the background/);
  await until('R4 ended', () => {
    e.ok(['next']);
    return e.events().some((x) => x.do === 'run.end');
  });
  const end = e.events().find((x) => x.do === 'run.end');
  assert.equal(end.exit, 3);
  assert.match(end.tail, /slow done/);
  const stamp = path.join(e.base, 'stamps.txt');
  const go = path.join(e.base, 'go-exclusive');
  const excl = script(e, 'excl.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(stamp)}, 'start ' + Date.now() + '\\n');\n${waitForGo(go)}fs.appendFileSync(${JSON.stringify(stamp)}, 'end ' + Date.now() + '\\n');\n`);
  const name = `ex${process.pid}`;
  e.ok(['set', `checks.${name}.cmd`, excl, '--words', 'w']);
  e.ok(['set', `checks.${name}.exclusive`, 'true', '--words', 'w']);
  const first = spawnLive(e, e.dir, ['run', name]);
  await until('the first run holds the lock', () => fs.existsSync(stamp));
  const second = spawnLive(e, e.dir, ['run', name]);
  await until('the second run waits for the lock', () => /waiting for the exclusive lock of check/.test(second.out()));
  fs.writeFileSync(go, '');
  await Promise.all([first.done, second.done]);
  const lines = fs.readFileSync(stamp, 'utf8').trim().split('\n');
  assert.deepEqual(lines.map((l) => l.split(' ')[0]), ['start', 'end', 'start', 'end']);
  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(counter)};\nconst n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;\nfs.writeFileSync(f, String(n + 1));\nprocess.exit(n % 2 === 0 ? 1 : 0);\n`);
  e.ok(['set', 'checks.wobbly.cmd', flaky, '--words', 'w']);
  e.ok(['set', 'checks.wobbly.retries', '1', '--words', 'w']);
  assert.match(e.ok(['run', 'wobbly']), /green .* · flaky\nfiled card 1: check wobbly is flaky/);
  e.ok(['run', 'wobbly']);
  fs.rmSync(counter);
  e.ok(['run', 'wobbly']);
  const cards = e.json(['list', 'cards']).cards.filter((c) => c.tags.includes('flaky'));
  assert.equal(cards.length, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('report auto-lands: a merge with git\'s own message and no mark of the board, landing check recorded, worktree and branch gone, cards done', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'make a', '--c', 'a exists', '--words', 'w']);
  e.ok(['add', 'make b', '--c', '[run:fast] b exists', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1', '2']));
  const branch = git(wt, 'branch', '--show-current');
  commitFile(wt, 'a.txt', 'a\n', '1: add a');
  commitFile(wt, 'b.txt', 'b\n', '2: add b');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { 1: { state: 'done', proof: 'a.txt' }, 2: 'done' }, not_covered: 'nothing', notes: { ui: 'x'.repeat(600) } }));
  const out = e.ok(['report', 'B1'], { cwd: wt });
  assert.doesNotMatch(out, /characters/);
  assert.match(out, /^B1 landed at [0-9a-f]{7} · fast green in \d+ s \(R1\) · cards 1 2 done$/m);
  assert.ok(!fs.existsSync(path.join(inbox, 'B1.json')));
  const msg = git(e.dir, 'log', '-1', '--format=%B', 'main');
  assert.equal(msg, "Merge branch 'make-a'");
  assert.equal(git(e.dir, 'rev-list', '--parents', '-n', '1', 'main').split(' ').length, 3);
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(e.dir, 'branch', '--list', branch), '');
  const run = e.events().find((x) => x.do === 'run');
  assert.equal(run.commit, git(e.dir, 'rev-parse', 'main'));
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
}));

test('a report whose note is over 600 characters is refused, and nothing lands', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'make a', '--c', 'a exists', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: add a');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { 1: { state: 'done', proof: 'a.txt' } }, not_covered: 'nothing', notes: { ui: 'x'.repeat(601) } }));
  const pre = git(e.dir, 'rev-parse', 'main');
  const r = e.run(['report', 'B1'], { cwd: wt });
  assert.equal(r.code, 1);
  assert.match(r.all, /the note for ui is 601 characters: shorten it to 600 or fewer/);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.ok(fs.existsSync(path.join(inbox, 'B1.json')));
}));

test('a red landing check leaves the target untouched and sends the batch back; a conflict aborts and names the files', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'break it', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  const pre = git(e.dir, 'rev-parse', 'main');
  commitFile(wt, 'BROKEN', 'x\n', '1: oops');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 back to you: landing check fast RED \(R1\); main was not touched$/m);
  assert.match(out, /BROKEN found/);
  assert.equal(git(e.dir, 'rev-parse', 'main'), pre);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /## What came back\n- landing check red \(R1\): /);
  e.ok(['takeover', 'B1', '--worker', 'w9', '--why', 'a fresh pair of eyes']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /## What came back\n- landing check red \(R1\): /);
  git(wt, 'rm', '-q', 'BROKEN');
  git(wt, 'commit', '-q', '-m', '1: fix');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at/);
  e.ok(['add', 'conflict', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt2 = worktreeOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'README.md', 'from the batch\n', '2: readme');
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 reported: ready to land/);
  commitFile(e.dir, 'README.md', 'from main\n', 'side change');
  const c = e.run(['land', 'B2']).all;
  assert.match(c, /B2 back to you: conflict with main in README.md: merge main into your branch, resolve, commit, report again/);
  assert.equal(git(e.dir, 'status', '--porcelain', '--untracked-files=no'), '');
}));

test('a stop between the green runs and the record is repaired by the next command', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'half', '--c', 'works', '--area', 'c', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'c.txt', 'c\n', '1: c');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: ready to land \(minions land B1\)/);
  const loop = e.events().find((x) => x.do === 'init').loop;
  const branch = git(wt, 'branch', '--show-current');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', 'Land B1: 1 half', '-m', `Minions-Batch: B1\nMinions-Loop: ${loop}`, branch);
  const merge = git(wt, 'rev-parse', 'HEAD');
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', merge);
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^found a landing of B1 that was not recorded: recorded it$/m);
  assert.match(out, /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), merge);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 1);
  assert.equal(e.events().find((x) => x.do === 'batch.land').commit, merge);
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(e.dir, 'branch', '--list', branch), '');
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a merge of another loop, or one with no green run, at the target\'s tip is not recorded; this loop lands on top', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'ours', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'ours.txt', 'o\n', '1: ours');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  git(e.dir, 'checkout', '-q', '-b', 'side');
  commitFile(e.dir, 'side.txt', 's\n', 'their work');
  git(e.dir, 'checkout', '-q', 'main');
  git(e.dir, 'merge', '--no-ff', '-q', '-m', 'Land B1: theirs', '-m', 'Minions-Batch: B1\nMinions-Loop: zzzzzz', 'side');
  const foreign = git(e.dir, 'rev-parse', 'main');
  const out = e.ok(['land', 'B1']);
  assert.doesNotMatch(out, /found a landing/);
  assert.match(out, /^B1 landed at/m);
  assert.equal(git(e.dir, 'rev-parse', 'main^1'), foreign);
  assert.ok(!e.events().some((x) => x.do === 'batch.land' && x.commit === foreign));
  e.ok(['add', 'bad', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt2 = worktreeOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'BROKEN', 'x\n', '2: bad');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const loop = e.events().find((x) => x.do === 'init').loop;
  git(e.dir, 'merge', '--no-ff', '-q', '-m', 'Land B2', '-m', `Minions-Batch: B2\nMinions-Loop: ${loop}`, git(wt2, 'branch', '--show-current'));
  const unchecked = git(e.dir, 'rev-parse', 'main');
  const out2 = e.ok(['land', 'B2']);
  assert.match(out2, /main is at [0-9a-f]{7}, a merge of B2 with no green landing check recorded: not recorded/);
  assert.match(out2, /B2 back to you: landing check fast RED/);
  assert.equal(git(e.dir, 'rev-parse', 'main'), unchecked);
  assert.ok(!e.events().some((x) => x.do === 'batch.land' && x.batch === e.events().filter((y) => y.do === 'batch.open')[1].id));
  assert.equal(e.json(['show', 'B2']).state, 'back');
}));

test('probes: refused when passing, done only when green on the target, not by the worker, tampered; once its card is done a probe guards no landing', withEnv({}, (e) => {
  setup(e);
  const probes = path.join(e.dir, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'x'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'x', 'has-a.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  e.ok(['add', 'make a', '--c', 'works', '--area', 'a', '--words', 'w']);
  const pass = probeScript(e, 'pass.mjs', 'process.exit(0)\n');
  const r = e.run(['probe', '1', pass]);
  assert.equal(r.code, 1);
  assert.match(r.err, /the probe passes already: it shows nothing/);
  assert.match(e.ok(['probe', '1', 'node {probes}/x/has-a.mjs']), /P1 guards card 1: red now/);
  const p = e.events().find((x) => x.do === 'probe.add');
  assert.equal(p.files[0].path, 'x/has-a.mjs');
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  const r2 = e.run(['probe', '1', 'node {probes}/x/has-a.mjs'], { cwd: wt });
  assert.equal(r2.code, 1);
  assert.match(r2.err, /you carry B1/);
  assert.equal(e.json(['show', '1']).column, 'doing');
  commitFile(wt, 'b.txt', 'b\n', '1: wrong file');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you: P1 still fails/);
  const kept = fs.readFileSync(path.join(probes, 'x', 'has-a.mjs'), 'utf8');
  fs.appendFileSync(path.join(probes, 'x', 'has-a.mjs'), 'process.exit(0);\n');
  const t = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(t, /B1 back to you: P1 still fails/);
  const tam = e.events().filter((x) => x.do === 'run' && x.tampered).pop();
  assert.equal(tam.tampered, 'x/has-a.mjs');
  fs.writeFileSync(path.join(probes, 'x', 'has-a.mjs'), kept);
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at .* · probes 1\/1 · cards 1 done/);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.doesNotMatch(e.ok(['list', 'probes']), /^P1 .*· standing/m);
  e.ok(['add', 'remove a', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt2 = worktreeOf(e.ok(['dispatch', '2']));
  git(wt2, 'rm', '-q', 'a.txt');
  git(wt2, 'commit', '-q', '-m', '2: drop a');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /^B2 landed at /m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a card reopened after its fix landed gets a new probe shown red on a commit before the fix', withEnv({}, explainFailure((e) => {
  setup(e);
  const probes = path.join(e.dir, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'x'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'x', 'has-a.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  e.ok(['add', 'make a', '--c', 'works', '--area', 'a', '--words', 'w']);
  const before = git(e.dir, 'rev-parse', 'main');
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at /);
  e.ok(['reopen', '1', '--why', 'the fix needs a check', '--words', 'reopen it']);
  const now = e.run(['probe', '1', 'node {probes}/x/has-a.mjs']);
  assert.equal(now.code, 1);
  assert.match(now.err, /the probe passes already: it shows nothing \(R\d+\); when the fix of card 1 is in already, show it red on a commit before the fix/);
  assert.match(now.all, /minions probe 1 "node \{probes\}\/x\/has-a\.mjs" --at <a commit without the fix>/);
  const at = e.run(['probe', '1', 'node {probes}/x/has-a.mjs', '--at', 'main']);
  assert.equal(at.code, 1);
  assert.match(at.err, /the probe passes at main too/);
  assert.match(e.ok(['probe', '1', 'node {probes}/x/has-a.mjs', '--at', before.slice(0, 10)]), new RegExp(`^P1 guards card 1: red at ${before.slice(0, 10)} \\(R\\d+, exit 1\\)$`, 'm'));
  const p = e.events().find((x) => x.do === 'probe.add');
  assert.equal(p.at, before);
  assert.equal(e.events().find((x) => x.id === p.run).commit, before);
  assert.equal(e.run(['probe', '1', 'true', '--at', 'no-such-commit']).code, 1);
  assert.deepEqual(git(e.dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1);
})));

test('--here batches and land --here attach existing commits; side work is counted before and zero after', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'done by hand', '--c', 'works', '--words', 'w']);
  commitFile(e.dir, 'h1.txt', '1\n', 'hand 1');
  commitFile(e.dir, 'h2.txt', '2\n', 'hand 2');
  assert.match(e.ok(['health']), /side work: 2 commits/);
  assert.match(e.ok(['land', '--here', '1']), /B1 landed at [0-9a-f]{7} · fast green/);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  e.ok(['add', 'in place', '--c', 'works', '--words', 'w']);
  const d = e.ok(['dispatch', '2', '--here']);
  assert.match(d, new RegExp(`B2 open: cards 2 · worker w2 · ${e.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(e.ok(['brief', 'B2']), /Work in .*, on the branch that is checked out\. Do what the cards say and nothing else\./);
  commitFile(e.dir, 'h3.txt', '3\n', '2: in place');
  assert.match(e.ok(['report', 'B2', '--done', 'all']), /B2 landed at/);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  commitFile(e.dir, 'h4.txt', '4\n', 'more by hand');
  assert.match(e.ok(['health']), /side work: 1 commit\b/);
}));

test('the protection heuristic flags a deleted test and an added .skip(', withEnv({}, (e) => {
  setup(e, { check: false });
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.js', 'test(1)\n', '1: fewer tests');
  commitFile(wt, 'tests/b.test.js', "it.skip('later', () => {})\n", '1: skip');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /protection changes: deleted test lines: tests\/a.test.js \(-2 \+0\); added skip: tests\/b.test.js: it.skip\('later'/);
  assert.match(e.ok(['health']), /protection changes: 2/);
}));

test('the protection heuristic counts only test files: a spec document quoting a skip marker is not one', withEnv({}, (e) => {
  setup(e, { check: false });
  commitFile(e.dir, 'docs/spec.md', '| a | b |\n| c | d |\n| e | f |\n', 'spec');
  commitFile(e.dir, 'src/widget.spec.js', 'a()\nb()\nc()\n', 'widget spec');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'docs/spec.md', '| `.skip(` | quoted |\n', '1: spec');
  commitFile(wt, 'src/widget.spec.js', 'a()\n', '1: fewer checks');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.doesNotMatch(out, /docs\/spec\.md/);
  assert.match(out, /protection changes: deleted test lines: src\/widget\.spec\.js \(-2 \+0\)/);
  assert.match(e.ok(['health']), /protection changes: 1/);
}));

test('the protection heuristic knows the test layouts of Go, RSpec, .NET and pytest', withEnv({}, (e) => {
  setup(e, { check: false });
  const shrunk = ['spec/models/user_spec.rb', 'specs/cart.rb', 'lib/user_spec.rb', 'src/Shop.Tests/CartTests.cs', 'src/Shop.Test/OrderTests.cs'];
  const skipped = { 'pkg/parse/parse_test.go': 't.Skip("flaky")', 'app/test_orders.py': '@pytest.mark.skip' };
  const other = ['app/tests_helper.py', 'app/latest_orders.py', 'src/Shop.Contests/Entry.cs', 'docs/inspect/notes.md'];
  for (const f of [...shrunk, ...other]) commitFile(e.dir, f, 'a()\nb()\nc()\n', 'before');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  for (const f of [...shrunk, ...other]) commitFile(wt, f, 'a()\n', '1: fewer lines');
  for (const [f, mark] of Object.entries(skipped)) commitFile(wt, f, `${mark}\n`, '1: skip');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  for (const f of shrunk) assert.ok(out.includes(`deleted test lines: ${f} (-2 +0)`), f);
  for (const f of Object.keys(skipped)) assert.ok(out.includes(`added skip: ${f}:`), f);
  for (const f of other) assert.ok(!out.includes(f), f);
  assert.match(e.ok(['health']), /protection changes: 7/);
}));

test('takeover, cancel and revert', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  const t = e.ok(['takeover', 'B1', '--worker', 'w9', '--why', 'stuck']);
  assert.match(t, /B1 taken over by w9/);
  assert.match(t, /You are a Minions worker\. Go to/);
  commitFile(wt, 'one.txt', '1\n', '1: one');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed/);
  const wt2 = worktreeOf(e.ok(['dispatch', '2']));
  assert.match(e.ok(['cancel', 'B2', '--why', 'not now']), /B2 cancelled: cards 2 back in Ready\nremoved the worktree/);
  assert.ok(!fs.existsSync(wt2));
  assert.equal(e.json(['show', '2']).column, 'ready');
  const r = e.ok(['revert', 'B1', '--why', 'wrong idea']);
  assert.match(r, /B1 reverted at [0-9a-f]{7} · fast green \(R\d+\) · cards 1 back in Ready/);
  assert.ok(!fs.existsSync(path.join(e.dir, 'one.txt')));
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('cancelling a batch whose copy holds uncommitted changes removes its dev container and the images of its copy, and keeps those of another batch', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt1 = worktreeOf(e.ok(['dispatch', '1']));
  const wt2 = worktreeOf(e.ok(['dispatch', '2']));
  fs.writeFileSync(path.join(wt1, 'draft.txt'), 'half done\n');
  const docker = stubDocker(e, { id1: wt1, id2: wt2 }, { [imageOf(wt1)]: true, [imageOf(wt2)]: true });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /B1 cancelled/);
  } finally {
    process.env.PATH = was;
  }
  assert.ok(fs.existsSync(path.join(wt1, 'draft.txt')), 'the copy keeps its uncommitted draft');
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), { id2: wt2 });
  assert.deepEqual(docker.calls('rmi'), [`rmi ${imageOf(wt1)}`]);
  assert.deepEqual(docker.imagesLeft(), { [imageOf(wt2)]: true });
}));

test('a batch waiting to land keeps its dev container and the images of its copy, and landing it with uncommitted changes in the copy removes them', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  fs.writeFileSync(path.join(e.dir, 'one.txt'), 'local edit\n');
  const docker = stubDocker(e, { id1: wt }, { [imageOf(wt)]: true });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 green, not landed: uncommitted changes in .* overlap the landing/m);
    assert.equal(e.json(['show', 'B1']).state, 'reported');
    assert.deepEqual(docker.calls('rm'), []);
    assert.deepEqual(docker.calls('rmi'), []);
    assert.deepEqual(docker.left(), { id1: wt });
    fs.writeFileSync(path.join(wt, 'draft.txt'), 'half done\n');
    fs.rmSync(path.join(e.dir, 'one.txt'));
    const out = e.ok(['land', 'B1']);
    assert.match(out, /B1 landed at/);
    assert.match(out, /uncommitted changes in .* did not land/);
  } finally {
    process.env.PATH = was;
  }
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), {});
  assert.deepEqual(docker.calls('rmi'), [`rmi ${imageOf(wt)}`]);
  assert.deepEqual(docker.imagesLeft(), {});
}));

test('a batch that comes back keeps its dev container and the images of its copy', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'break it', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'BROKEN', 'x\n', '1: oops');
  const docker = stubDocker(e, { id1: wt }, { [imageOf(wt)]: true });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 back to you/);
  } finally {
    process.env.PATH = was;
  }
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(docker.calls('rm'), []);
  assert.deepEqual(docker.calls('rmi'), []);
  assert.deepEqual(docker.left(), { id1: wt });
  assert.deepEqual(docker.imagesLeft(), { [imageOf(wt)]: true });
}));
