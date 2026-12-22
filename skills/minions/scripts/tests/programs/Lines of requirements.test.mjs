import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, cloneRepo, commitFile, wtOf, git, markRunnable } from '../board.mjs';
import { KILLED, cutShallow, withGit } from '../places-kit.mjs';

const TAX = `export function taxOf(amount, rate) {
  const rounded = Math.round(amount * rate);
  return rounded / 100;
}
`;
const FEE = `
export function feeOf(amount, fee) {
  const charged = amount + fee;
  return charged * 2;
}
`;
const OLD = `export const currency = 'the zloty, as it was before';
`;

// 1 is the branch, 2 the tax, 3 the fee, 4 the form of the code
function board(e) {
  commitFile(e.dir, 'src/old.mjs', OLD, 'Keep the currency');
  e.board('g');
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--c', '[see] the tax shows', '--words', 'agreed']);
  e.ok(['add', 'invoices show the fee', '--kind', 'requirement', '--from', '1', '--c', '[see] the fee shows', '--words', 'agreed']);
  e.ok(['add', 'one file holds one thing', '--kind', 'requirement', '--from', '1', '--c', '[see] each file holds one thing', '--words', 'agreed']);
  e.ok(['form', '4', '--words', 'only the form of the code']);
}

const at = (dir, file) => path.join(dir, ...file.split('/'));
const read = (dir, file) => fs.readFileSync(at(dir, file), 'utf8');
const numberOf = (out) => Number(out.match(/^(\d+)/)[1]);
const batchOf = (e, no) => e.json(['show', String(no)]).batch;

// a card that brings the code to the criterion of the requirement named, with the words given to it; returns its number
const file = (e, from) => numberOf(e.ok(['add', '--under', `${from}.1`, '--again', '--words', 'w']));

// such a card, carried and landed with the files it leaves; returns its number and batch
function land(e, from, files, message = 'A change with no number in its subject') {
  return landCard(e, file(e, from), files, message);
}

// a card already on the board: dispatched, carried with the files it leaves, reported and landed
function landCard(e, no, files, message = 'A change with no number in its subject') {
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  const b = out.match(/^(B\d+) open: /m)[1];
  for (const [file, text] of Object.entries(files)) {
    if (text === null) fs.rmSync(at(wt, file));
    else {
      fs.mkdirSync(path.dirname(at(wt, file)), { recursive: true });
      fs.writeFileSync(at(wt, file), typeof text === 'function' ? text(read(wt, file)) : text);
    }
  }
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', message);
  const label = git(wt, 'rev-parse', 'HEAD');
  const r = e.run(['report', b, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'it is there' } } }) });
  assert.equal(r.code, 0, r.all);
  if (e.json(['show', b]).state !== 'landed') e.ok(['land', b]);
  return { no, batch: b, commit: label };
}

const reqs = (s) => s.requirements.map((r) => r.requirement);
const spans = (x) => x.segments.map((s) => [s.from, s.to, reqs(s)]);

test('a requirement lists the files and the lines that serve it on the target today, also where later work moved them', withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  land(e, 3, { 'src/money.mjs': (was) => was + FEE });
  const files = (no) => Object.fromEntries(e.json(['impact', String(no), '--lines']).files.map((f) => [f.file, f.lines]));
  assert.deepEqual(files(2), { 'src/money.mjs': [[1, 4]] });
  assert.deepEqual(files(1), { 'src/money.mjs': [[1, 9]] }, 'a branch has the lines of what hangs under it');
  assert.match(e.ok(['impact', '2', '--lines']), /^serves it on main at [0-9a-f]{7}: 4 lines in 1 file\n {2}src\/money\.mjs: 1-4$/m);

  land(e, 3, { 'src/money.mjs': FEE, 'src/tax.mjs': `export const limit = 'the fee has an upper limit';\n${TAX}` });
  assert.deepEqual(files(2), { 'src/tax.mjs': [[2, 5]] }, 'found in a file none of its cards changed');
  assert.match(e.ok(['impact', '4', '--lines']), /^no line comes from it: no card under it has landed$/m);

  land(e, 3, { 'src/tax.mjs': null });
  assert.match(e.ok(['impact', '2', '--lines']), /^no line on main at [0-9a-f]{7} comes from it: none of what its cards brought is there today$/m);
}));

test('lines that a rewrite for the form of the code touched or moved still belong to the requirements they served, with the rewrite shown beside them', withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  land(e, 3, { 'src/money.mjs': (was) => was + FEE });
  land(e, 4, { 'src/money.mjs': (was) => was.replaceAll('rounded', 'wholeCents') });
  const named = e.json(['impact', 'src/money.mjs', '--lines']);
  assert.deepEqual(named.segments.map((s) => [s.from, s.to, reqs(s), s.rewritten.map((r) => r.requirement)]), [[1, 1, [2], []], [2, 3, [2], [4]], [4, 4, [2], []], [5, 9, [3], []]]);
  assert.match(e.ok(['impact', 'src/money.mjs:2']), /^line 2: requirement 2 .* · rewritten since for requirement 4 \(one file holds one thing, about the form of the code\)$/m);

  // the fee moves to a file of its own, indented and with another name in it: no line but the first is the same text
  const moved = FEE.trim().split('\n').map((l) => `  ${l.replaceAll('charged', 'total')}`).join('\n');
  land(e, 4, { 'src/money.mjs': (was) => was.slice(0, was.indexOf('\nexport function feeOf')), 'src/fee.mjs': `${moved}\n` });
  assert.deepEqual(spans(e.json(['impact', 'src/fee.mjs', '--lines'])), [[1, 4, [3]]]);
  const fee = e.json(['impact', '3', '--lines']);
  assert.deepEqual(fee.files.map((f) => [f.file, f.lines]), [['src/fee.mjs', [[1, 4]]]]);
  const form = e.json(['impact', '4', '--lines']);
  assert.deepEqual(form.files.map((f) => [f.file, f.count, f.rewritten]), [['src/fee.mjs', 0, [[1, 4]]], ['src/money.mjs', 0, [[2, 3]]]]);

  land(e, 2, { 'src/money.mjs': (was) => was.replace('amount * rate', 'amount * rate * 0.5') });
  assert.deepEqual(e.json(['impact', 'src/money.mjs:2']).segments.map((s) => [reqs(s), s.rewritten]), [[[2], []]], 'a change of behaviour after the rewrite is the last word');
}));

test('a squashed landing names its card, and lines a revert puts back belong to the requirement they served before', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'land.join', 'squash', '--words', 'one commit per change']);
  const tax = land(e, 2, { 'src/money.mjs': TAX });
  const first = e.json(['impact', 'src/money.mjs', '--lines']);
  assert.deepEqual(spans(first), [[1, 4, [2]]]);
  assert.notEqual(first.segments[0].commit, tax.commit, 'the line comes from the commit the landing made');
  const fee = land(e, 3, { 'src/money.mjs': FEE });
  assert.deepEqual(spans(e.json(['impact', 'src/money.mjs', '--lines'])).flatMap((s) => s[2]).includes(3), true);
  e.ok(['revert', fee.batch, '--why', 'not wanted']);
  assert.deepEqual(spans(e.json(['impact', 'src/money.mjs', '--lines'])), [[1, 4, [2]]]);
}));

test('a worker\'s brief names the files and lines that serve each requirement its cards come from, a few files at a time, and says so when the map knows none', withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  land(e, 2, { 'src/a.mjs': 'export const a = 1;\n', 'src/b.mjs': 'export const b = 2;\n', 'src/c.mjs': 'export const c = 3;\n', 'src/d.mjs': 'export const d = 4;\n' });
  const rate = file(e, 2);
  const fee = file(e, 4);
  const briefOf = (no) => {
    e.ok(['dispatch', String(no)]);
    return e.ok(['brief', batchOf(e, no)]);
  };
  assert.match(briefOf(rate), /^## Where the code of your requirements is today\nrequirement 2 · invoices show the tax: serves it on main at [0-9a-f]{7}: 8 lines in 5 files\n {2}src\/a\.mjs: 1\n {2}src\/b\.mjs: 1\n {2}src\/c\.mjs: 1\n {2}… 2 more files: .*impact 2 --lines$/m);
  assert.match(briefOf(fee), /^requirement 4 · one file holds one thing: no line comes from it: no card under it has landed$/m);
}));

test('a requirement withdrawn with nothing in its place lists the code that served only it, as a proposal, and removes nothing', withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  land(e, 3, { 'src/money.mjs': (was) => was + FEE });
  const idea = numberOf(e.ok(['add', 'an idea nobody built', '--kind', 'requirement', '--c', '[see] ok', '--words', 'agreed']));
  const carrier = file(e, 3);
  e.ok(['edit', '3', '--add-c', '[see] the fee shows the rate', '--with', String(carrier)]);
  e.ok(['edit', String(carrier), '--under', '3.2']);
  e.ok(['retire', '2', '--in', 'C1']);
  e.ok(['retire', String(idea), '--in', 'C1']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  landCard(e, carrier, { 'src/rate.mjs': 'export const rate = 0.2;\n' });
  assert.match(e.ok(['show', '2']), /^retired by C1 on /m);

  const state = () => [git(e.dir, 'rev-parse', 'main'), git(e.dir, 'status', '--porcelain')];
  const before = state();
  assert.equal(e.wrote(() => {
    assert.match(e.ok(['show', '2']), /^the code that served only it, as a proposal to look through; the board removes nothing: 4 lines in 1 file on main at [0-9a-f]{7}\n {2}src\/money\.mjs: 1-4$/m);
    assert.match(e.ok(['show', String(idea)]), /^no line is left by it: none of the code that served only it is on the target today$/m);
  }), false, 'showing it records nothing');
  assert.deepEqual(state(), before, 'showing it changes nothing');
  assert.match(git(e.dir, 'show', 'main:src/money.mjs'), /taxOf/, 'the code stays where it is');
}));

test('a brief the map cannot answer in time names the command for the lines, and does not wait for git', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  const rate = file(e, 2);
  e.ok(['dispatch', String(rate)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-git-'));
  fs.writeFileSync(path.join(dir, 'git'), '#!/bin/sh\ncase " $* " in\n  *" rev-list "*) sleep 120 ;;\nesac\nexport PATH="$MINIONS_TEST_GIT_PATH"\nexec git "$@"\n');
  markRunnable(path.join(dir, 'git'));
  const was = process.env.PATH;
  process.env.MINIONS_TEST_GIT_PATH = was;
  process.env.PATH = `${dir}${path.delimiter}${was}`;
  try {
    const started = Date.now();
    const text = e.ok(['brief', batchOf(e, rate)]);
    assert.ok(Date.now() - started < 100000, 'the brief does not wait for a git answer that never comes');
    assert.match(text, /^requirement 2 · invoices show the tax: the map gave no answer here: .*impact 2 --lines$/m);
  } finally {
    process.env.PATH = was;
    delete process.env.MINIONS_TEST_GIT_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));

test('in a shallow clone that was cut above the work of a requirement, its lines are unread in the map and in the brief, never none and never written before the board', withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  const rate = file(e, 2);
  e.ok(['dispatch', String(rate)]);
  const batch = batchOf(e, rate);
  cutShallow(e.dir);
  const reason = 'unread, git could not read the commits: .*(shallow|bad object).*';
  const map = e.ok(['impact', '2', '--lines']);
  assert.match(map, new RegExp(`^its lines: ${reason}$`, 'm'));
  assert.doesNotMatch(map, /none of what its cards brought/);
  assert.match(e.ok(['brief', batch]), new RegExp(`^requirement 2 · invoices show the tax: its lines are ${reason}impact 2 --lines$`, 'm'));
  assert.match(e.ok(['impact', 'src/money.mjs:2']), /^line 2: unread: the clone is shallow, so git cannot tell what brought it$/m);
  const whole = e.ok(['impact', 'src/money.mjs', '--lines']);
  assert.match(whole, /^unread, the clone is shallow, so git cannot tell what brought it: 4 lines: 1-4$/m);
  assert.doesNotMatch(whole, /written before the board/);
}));

test('when git is killed while the lines are read, they are unread with the reason, never none', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  board(e);
  land(e, 2, { 'src/money.mjs': TAX });
  for (const call of ['blame', 'ls-tree', 'log']) {
    withGit([call], KILLED, () => {
      const map = e.ok(['impact', '2', '--lines']);
      assert.match(map, new RegExp(`^its lines: unread, git could not read the commits: git ${call} gave no answer`, 'm'), call);
      assert.doesNotMatch(map, /^no line /m);
    });
  }
  withGit(['blame'], KILLED, () => assert.match(e.ok(['impact', 'src/money.mjs', '--lines']), /^file src\/money\.mjs on main: its lines are unread, git could not read the commits: git blame gave no answer/m));
}));

test('on a board that delivers by pull requests the lines of a requirement, and the brief, are read at the target on the remote while the local branch is behind it', withEnv({}, (e) => {
  board(e);
  const origin = path.join(e.base, 'origin.git');
  const forge = path.join(e.base, 'forge');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  cloneRepo(origin, forge);
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  const merged = (wt) => {
    git(forge, 'fetch', '-q', e.dir, git(wt, 'branch', '--show-current'));
    git(forge, 'merge', '-q', '--no-ff', '--no-edit', 'FETCH_HEAD');
    git(forge, 'push', '-q', 'origin', 'main');
    git(e.dir, 'fetch', '-q', 'origin');
  };
  const work = (no, name, text) => {
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    if (git(wt, 'rev-parse', 'HEAD') !== git(e.dir, 'rev-parse', 'origin/main')) git(wt, 'merge', '-q', '--ff-only', 'origin/main');
    commitFile(wt, name, text, 'A change with no number in its subject');
    const batch = batchOf(e, no);
    e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'it is there' } } }) });
    merged(wt);
    return batch;
  };
  const behind = git(e.dir, 'rev-parse', 'main');
  const card = file(e, 2);
  e.ok(['cancel', work(card, 'src/fee.mjs', FEE), '--why', 'begun again']);
  e.ok(['land', work(card, 'src/money.mjs', TAX)]);
  assert.equal(git(e.dir, 'rev-parse', 'main'), behind);
  const files = ['src/fee.mjs', 'src/money.mjs'];
  const map = e.json(['impact', '2', '--lines']);
  assert.deepEqual(map.files.map((f) => f.file), files, 'also the file of the batch that never landed');
  assert.match(e.ok(['impact', '2', '--lines']), /^serves it on origin\/main at [0-9a-f]{7}: 9 lines in 2 files$/m);
  assert.match(e.ok(['impact', 'src/fee.mjs:2']), /^line 2: requirement 2 .* · brought by card \d+ \(B1, which never landed\), commit [0-9a-f]{7}$/m);
  const next = file(e, 2);
  e.ok(['dispatch', String(next)]);
  assert.match(e.ok(['brief', batchOf(e, next)]), /^requirement 2 · invoices show the tax: serves it on origin\/main at [0-9a-f]{7}: 9 lines in 2 files$/m);
}));
