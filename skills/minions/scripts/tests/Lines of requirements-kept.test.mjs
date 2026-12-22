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
  return landCard(e, no, files, message);
}

// a card already on the board: dispatched, carried with the files it leaves, reported and landed
function landCard(e, no, files, message = 'A change with no number in its subject') {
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
