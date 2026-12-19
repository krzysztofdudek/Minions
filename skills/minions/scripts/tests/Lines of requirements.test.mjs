import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf, git } from './helpers.mjs';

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
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--c', '[see] the tax shows', '--words', 'agreed']);
  e.ok(['add', 'invoices show the fee', '--kind', 'requirement', '--from', '1', '--c', '[see] the fee shows', '--words', 'agreed']);
  e.ok(['add', 'one file holds one thing', '--kind', 'requirement', '--from', '1', '--c', '[see] each file holds one thing', '--words', 'agreed']);
  e.ok(['form', '4', '--words', 'only the form of the code']);
}

const at = (dir, file) => path.join(dir, ...file.split('/'));
const read = (dir, file) => fs.readFileSync(at(dir, file), 'utf8');

// a card from the requirement named, carried and landed with the files it leaves; returns its number and batch
function land(e, title, from, files, message = 'A change with no number in its subject') {
  const no = Number(e.older(['add', title, ...(from ? ['--from', String(from)] : []), '--c', '[see] it is there', '--words', 'w']).match(/^(\d+)/)[1]);
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  const batch = e.events().findLast((x) => x.do === 'batch.open');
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
  const b = `B${e.json(['show', String(no)]).batch?.no ?? batch.no}`;
  const r = e.run(['report', b, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'it is there' } } }) });
  assert.equal(r.code, 0, r.all);
  if (e.json(['show', b]).state !== 'landed') e.ok(['land', b]);
  return { no, batch: b, commit: label };
}

const reqs = (s) => s.requirements.map((r) => r.requirement);
const spans = (x) => x.segments.map((s) => [s.from, s.to, reqs(s)]);

test('a file and a line name the requirements their code comes from, each on its own lines, and a line with none says why', withEnv({}, (e) => {
  board(e);
  const tax = land(e, 'build the tax', 2, { 'src/money.mjs': TAX });
  const fee = land(e, 'build the fee', 3, { 'src/money.mjs': (was) => was + FEE });
  const file = e.json(['impact', 'src/money.mjs', '--lines']);
  assert.deepEqual(spans(file), [[1, 4, [2]], [5, 9, [3]]]);
  assert.deepEqual(file.segments.map((s) => [s.batch, s.cards, s.commit]), [[tax.batch, [tax.no], tax.commit], [fee.batch, [fee.no], fee.commit]]);
  assert.equal(file.at, git(e.dir, 'rev-parse', 'main'));

  const line = e.json(['impact', 'src/money.mjs:2']);
  assert.deepEqual(line.what, { kind: 'file', file: 'src/money.mjs', from: 2, to: 2 });
  assert.deepEqual(spans(line), [[2, 2, [2]]]);
  assert.match(e.ok(['impact', 'src/money.mjs:4-6']), /^line 4: requirement 2 \(invoices show the tax\) · brought by card 5 \(B1 at [0-9a-f]{7}\), commit [0-9a-f]{7}\nlines 5-6: requirement 3 \(invoices show the fee\)/m);

  assert.match(e.ok(['impact', 'src/old.mjs:1']), /^line 1: no requirement: written before the board$/m);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  const loose = land(e, 'a colour nobody ordered', null, { 'src/colour.mjs': 'export const colour = 1;\n' });
  assert.match(e.ok(['impact', 'src/colour.mjs', '--lines']), new RegExp(`^no requirement, brought by a card that named none \\(card ${loose.no}\\): 1 line: 1$`, 'm'));
  assert.match(e.ok(['impact', 'src/colour.mjs:1']), new RegExp(`^line 1: no requirement: brought by card ${loose.no} \\(${loose.batch}\\), which named no requirement$`, 'm'));
  commitFile(e.dir, 'src/hand.mjs', 'export const hand = 1;\n', 'Made by hand');
  assert.match(e.ok(['impact', 'src/hand.mjs:1']), /^line 1: no requirement: brought by commit [0-9a-f]{7}, which came with no landing of the board$/m);

  const gone = e.run(['impact', 'src/none.mjs', '--lines']);
  assert.equal(gone.code, 1);
  assert.match(gone.err, /there is no file src\/none\.mjs on main at [0-9a-f]{7}/);
  assert.match(e.run(['impact', 'src/money.mjs:40']).err, /src\/money\.mjs has 9 lines on main/);
  assert.notEqual(e.run(['impact', String(tax.no), '--lines']).code, 0, 'a card has no lines of its own answer');
}));

test('a requirement lists the files and the lines that serve it on the target today, also where later work moved them', withEnv({}, (e) => {
  board(e);
  land(e, 'build the tax', 2, { 'src/money.mjs': TAX });
  land(e, 'build the fee', 3, { 'src/money.mjs': (was) => was + FEE });
  const files = (no) => Object.fromEntries(e.json(['impact', String(no), '--lines']).files.map((f) => [f.file, f.lines]));
  assert.deepEqual(files(2), { 'src/money.mjs': [[1, 4]] });
  assert.deepEqual(files(1), { 'src/money.mjs': [[1, 9]] }, 'a branch has the lines of what hangs under it');
  assert.match(e.ok(['impact', '2', '--lines']), /^serves it on main at [0-9a-f]{7}: 4 lines in 1 file\n {2}src\/money\.mjs: 1-4$/m);

  land(e, 'the fee has a file and a limit', 3, { 'src/money.mjs': FEE, 'src/tax.mjs': `export const limit = 'the fee has an upper limit';\n${TAX}` });
  assert.deepEqual(files(2), { 'src/tax.mjs': [[2, 5]] }, 'found in a file none of its cards changed');
  assert.match(e.ok(['impact', '4', '--lines']), /^no line comes from it: no card under it has landed$/m);

  land(e, 'the tax goes', 3, { 'src/tax.mjs': null });
  assert.match(e.ok(['impact', '2', '--lines']), /^no line on main at [0-9a-f]{7} comes from it: none of what its cards brought is there today$/m);
}));

test('lines that a rewrite for the form of the code touched or moved still belong to the requirements they served, with the rewrite shown beside them', withEnv({}, (e) => {
  board(e);
  land(e, 'build the tax', 2, { 'src/money.mjs': TAX });
  land(e, 'build the fee', 3, { 'src/money.mjs': (was) => was + FEE });
  land(e, 'clearer names', 4, { 'src/money.mjs': (was) => was.replaceAll('rounded', 'wholeCents') });
  const named = e.json(['impact', 'src/money.mjs', '--lines']);
  assert.deepEqual(named.segments.map((s) => [s.from, s.to, reqs(s), s.rewritten.map((r) => r.requirement)]), [[1, 1, [2], []], [2, 3, [2], [4]], [4, 4, [2], []], [5, 9, [3], []]]);
  assert.match(e.ok(['impact', 'src/money.mjs:2']), /^line 2: requirement 2 .* · rewritten since for requirement 4 \(one file holds one thing, about the form of the code\)$/m);

  // the fee moves to a file of its own, indented and with another name in it: no line but the first is the same text
  const moved = FEE.trim().split('\n').map((l) => `  ${l.replaceAll('charged', 'total')}`).join('\n');
  land(e, 'a file for the fee', 4, { 'src/money.mjs': (was) => was.slice(0, was.indexOf('\nexport function feeOf')), 'src/fee.mjs': `${moved}\n` });
  assert.deepEqual(spans(e.json(['impact', 'src/fee.mjs', '--lines'])), [[1, 4, [3]]]);
  const fee = e.json(['impact', '3', '--lines']);
  assert.deepEqual(fee.files.map((f) => [f.file, f.lines]), [['src/fee.mjs', [[1, 4]]]]);
  const form = e.json(['impact', '4', '--lines']);
  assert.deepEqual(form.files.map((f) => [f.file, f.count, f.rewritten]), [['src/fee.mjs', 0, [[1, 4]]], ['src/money.mjs', 0, [[2, 3]]]]);

  land(e, 'the tax takes a discount', 2, { 'src/money.mjs': (was) => was.replace('amount * rate', 'amount * rate * 0.5') });
  assert.deepEqual(e.json(['impact', 'src/money.mjs:2']).segments.map((s) => [reqs(s), s.rewritten]), [[[2], []]], 'a change of behaviour after the rewrite is the last word');
}));

test('the lines are only shown: asking records nothing and changes nothing, and code with no requirement still lands', withEnv({}, (e) => {
  board(e);
  land(e, 'build the tax', 2, { 'src/money.mjs': TAX });
  const state = () => [e.events().length, git(e.dir, 'for-each-ref'), git(e.dir, 'status', '--porcelain'), git(e.dir, 'worktree', 'list')];
  const before = state();
  e.ok(['impact', 'src/money.mjs', '--lines']);
  e.ok(['impact', 'src/old.mjs:1']);
  e.ok(['impact', '2', '--lines']);
  assert.deepEqual(state(), before);
  const was = e.json(['impact', '2']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  const loose = land(e, 'it takes the tax out, for no requirement', null, { 'src/money.mjs': 'export const nothing = 0;\n' });
  assert.equal(e.json(['show', loose.batch]).state, 'landed');
  assert.deepEqual(e.json(['impact', '2']).asItIs, was.asItIs, 'what the record answers stays as it was');
}));

test('a squashed landing names its card, and lines a revert puts back belong to the requirement they served before', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'land.join', 'squash', '--words', 'one commit per change']);
  const tax = land(e, 'build the tax', 2, { 'src/money.mjs': TAX });
  const first = e.json(['impact', 'src/money.mjs', '--lines']);
  assert.deepEqual(spans(first), [[1, 4, [2]]]);
  assert.notEqual(first.segments[0].commit, tax.commit, 'the line comes from the commit the landing made');
  const fee = land(e, 'the fee replaces the tax', 3, { 'src/money.mjs': FEE });
  assert.deepEqual(spans(e.json(['impact', 'src/money.mjs', '--lines'])).flatMap((s) => s[2]).includes(3), true);
  e.ok(['revert', fee.batch, '--why', 'not wanted']);
  assert.deepEqual(spans(e.json(['impact', 'src/money.mjs', '--lines'])), [[1, 4, [2]]]);
}));
