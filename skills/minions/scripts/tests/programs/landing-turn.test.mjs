import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, SCRIPT, wtOf, OTHERS_ENV } from '../board.mjs';
import { tick, settle } from '../engine-kit.mjs';
import { card } from '../engine-tree-kit.mjs';

// a live process holds the engine's lock, so a report leaves the landing to the engine
function drive(e) {
  const dir = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner'), `${process.pid}\n${new Date().toISOString()}\nengine\n`);
  fs.writeFileSync(path.join(dir, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: null, parent: null }));
}

function board(e, check = 'process.exit(0)\n') {
  e.board('the goal', e.passing(script(e, 'check.mjs', check)));
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['set', 'wip', '5', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  commitFile(e.dir, 'shared.txt', 'start\n', 'the shared file');
}

// the number each batch's card was filed under, by the batch's number
const filed = new WeakMap();
const cardOf = (e, no) => filed.get(e)[no];

function open(e, no, file, text) {
  const made = card(e, `card ${no}`, '[run] green', ['--area', `a${no}`]);
  filed.set(e, { ...filed.get(e), [no]: made });
  const wt = wtOf(e.ok(['dispatch', String(made)]));
  commitFile(wt, file, text, `${no}: ${file}`);
  return wt;
}

const report = (e, no, wt) => e.run(['report', `B${no}`, '--done', 'all'], { cwd: wt }).all;
const state = (e, no) => e.json(['show', `B${no}`]).state;
const numbers = (e) => e.json(['list', 'batches']).batches.map((x) => Number(x.label.slice(1))).sort((a, b) => a - b);
const batchOf = (e, no) => e.json(['show', `B${no}`]);
const lands = (e) => numbers(e).map((no) => ({ no, ...batchOf(e, no).landed })).filter((x) => x.commit).sort((a, b) => a.n - b.n);
const fails = (e) => numbers(e).flatMap((no) => batchOf(e, no).fails).sort((a, b) => a.n - b.n);
const landed = (e) => lands(e).map((x) => x.no);

function meet(wt, no, text) {
  git(wt, 'merge', '-q', '-s', 'ours', '-m', `${no}: merge main`, 'main');
  commitFile(wt, 'shared.txt', text, `${no}: both lines`);
}

// B1 reports before B2 lands on shared.txt, so B2's landing sends B1 back for its conflict (a report made after that landing is told to catch up instead); its worker merges main
function cameBack(e) {
  const one = open(e, 1, 'shared.txt', 'one\n');
  const two = open(e, 2, 'shared.txt', 'two\n');
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  report(e, 2, two);
  report(e, 1, one);
  assert.match(e.ok(['land', 'B2']), /B1 back to its worker: B2 put it in conflict with main in shared\.txt/);
  e.ok(['set', 'land.auto', 'true', '--words', 'the default']);
  return one;
}

test('a batch that came back for a conflict and reports again lands alone before the group, and a newer batch on the same file is merged onto it', withEnv({}, async (e) => {
  board(e);
  const one = cameBack(e);
  const three = open(e, 3, 'shared.txt', 'two\nthree\n');
  const four = open(e, 4, 'four.txt', 'four\n');
  const five = open(e, 5, 'five.txt', 'five\n');
  meet(one, 1, 'two\none\n');
  drive(e);
  [[3, three], [4, four], [5, five], [1, one]].forEach(([no, wt]) => report(e, no, wt));
  const out = tick(e);
  await settle(e);
  assert.match(out, /B1 landed at [\s\S]*B3 back to its worker: B1 put it in conflict with main in shared\.txt[\s\S]*B4 B5 landed together at /);
  assert.deepEqual(landed(e), [2, 1, 4, 5]);
  const [, first] = lands(e);
  assert.equal(fails(e).filter((f) => f.kind === 'conflict').length, 2);
  assert.equal(fs.readFileSync(path.join(e.dir, 'shared.txt'), 'utf8'), 'two\none\n');
  git(e.dir, 'merge-base', '--is-ancestor', first.commit, fails(e).at(-1).commit);
}));

test('a batch that waits for a review after its conflict keeps a newer one on the same file from landing; the others land, and the list of batches says who goes first', withEnv({}, async (e) => {
  board(e);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle reviewer']);
  const one = cameBack(e);
  const three = open(e, 3, 'shared.txt', 'two\nthree\n');
  const four = open(e, 4, 'four.txt', 'four\n');
  meet(one, 1, 'two\none\n');
  e.ok(['edit', String(cardOf(e, 1)), '--class', 'critical', '--words', 'look at it']);
  drive(e);
  [[3, three], [4, four], [1, one]].forEach(([no, wt]) => report(e, no, wt));
  const out = tick(e);
  await settle(e);
  assert.match(out, /B3 waits: B1 came back for a conflict in shared\.txt and lands first$/m);
  assert.deepEqual([1, 3, 4].map((no) => state(e, no)), ['reported', 'reported', 'landed']);
  assert.match(e.ok(['list', 'batches']), /^B3 reported, waits: B1 came back for a conflict in shared\.txt and lands first /m);
  assert.doesNotMatch(e.ok(['health', 'waits']), /B3 reported and not landed/);

  e.ok(['ask', 'which line first?', '--blocks', String(cardOf(e, 1)), '--to', 'lead']);
  assert.match(tick(e), /B3 landed at /);
  await settle(e);
  assert.equal(state(e, 1), 'reported');
}));

for (const together of [false, true]) {
  test(`a batch that reports again while ${together ? 'a group' : 'one batch'} on its file is checked still lands first`, withEnv({}, async (e) => {
    const go = path.join(e.base, 'go.txt');
    board(e, `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nif (fs.existsSync(${JSON.stringify(go)})) {\n  const cwd = fs.readFileSync(${JSON.stringify(go)}, 'utf8');\n  fs.rmSync(${JSON.stringify(go)});\n  spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'report', 'B1', '--done', 'all'], { cwd, env: ${OTHERS_ENV} });\n}\nprocess.exit(0);\n`);
    const one = cameBack(e);
    const three = open(e, 3, 'shared.txt', 'two\nthree\n');
    const four = together ? open(e, 4, 'four.txt', 'four\n') : null;
    meet(one, 1, 'two\none\n');
    drive(e);
    report(e, 3, three);
    if (together) report(e, 4, four);
    fs.writeFileSync(go, one);
    const out = tick(e);
    await settle(e);
    assert.match(out, together ? /B3 B4 together: green, not landed: B1 came back for a conflict in shared\.txt and lands first, and B3 changes that file too/ : /B3 green, not landed: B1 came back for a conflict in shared\.txt and lands first/);
    assert.deepEqual(landed(e), [2]);
    assert.equal(git(three, 'rev-parse', '--abbrev-ref', 'HEAD'), git(three, 'for-each-ref', '--points-at', e.json(['show', 'B3']).tip, '--format=%(refname:short)', 'refs/heads'));
    tick(e);
    await settle(e);
    assert.deepEqual(landed(e), together ? [2, 1, 4] : [2, 1]);
  }));
}

test('health names an open batch that came back for conflicts twice, and it lands before one that came back once', withEnv({}, async (e) => {
  board(e);
  const one = cameBack(e);
  assert.doesNotMatch(e.ok(['health']), /back for conflicts twice or more/);
  const three = open(e, 3, 'shared.txt', 'two\nthree\n');
  meet(one, 1, 'two\none\n');
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  report(e, 1, one);
  report(e, 3, three);
  commitFile(e.dir, 'shared.txt', 'two\nside\n', 'main moves outside the board');
  assert.match(e.run(['land', 'B1']).all, /B1 back to you: conflict with main in shared\.txt/);
  assert.match(e.run(['land', 'B3']).all, /B3 back to you: conflict with main in shared\.txt/);
  assert.match(e.ok(['health']), /^batches back for conflicts twice or more: B1 2 times in shared\.txt {3}→ minions health conflict-loops$/m);
  assert.match(e.ok(['health', 'conflict-loops']), /^B1 · 2 conflicts in shared\.txt$/m);
  meet(one, 1, 'two\nside\none\n');
  meet(three, 3, 'two\nside\nthree\n');
  e.ok(['set', 'land.auto', 'true', '--words', 'the default']);
  drive(e);
  report(e, 3, three);
  report(e, 1, one);
  assert.match(tick(e), /B1 landed at [\s\S]*B3 back to its worker: B1 put it in conflict/);
  await settle(e);
  assert.doesNotMatch(e.ok(['health']), /B1 2 times/);
}));
