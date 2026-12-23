import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, wtOf } from '../board.mjs';

const words = ['--words', 'yes'];

// keeps each request beside itself; with a `slow` file there it answers nothing and stays
const MODEL = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
if (fs.existsSync(path.join(__dirname, 'slow'))) setTimeout(() => {}, 60000);
else process.stdout.write(JSON.stringify({ answers: Object.fromEntries(Object.keys(req.questions).map((id) => [id, { type: 'choice', choice: 'holds', probabilities: { holds: 0.9 } }])), usage: { input_tokens: 10, output_tokens: 1 } }));
`;

const asked = (e) => {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

// requirement 2 is agreed; card 3 under it lands two files and reports a finding that proposes a requirement (card 4), which he agrees and card 5 lands
function story(e, more = 0) {
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', 'Add up');
  e.board('the goal', ['--words', 'go']);
  e.ok(['add', 'the shop', '--kind', 'requirement', ...words]);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--from', '1', '--c', '[see] every invoice adds up', ...words]);
  e.ok(['add', '--under', '2.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '3']));
  for (let i = 0; i < more; i++) fs.writeFileSync(path.join(wt, 'src', `more${i}.mjs`), `export const more = ${i};\n`);
  commitFile(wt, 'src/total.mjs', 'export const total = 2;\n', 'Sum the lines');
  commitFile(wt, 'src/tax.mjs', 'export const tax = 3;\n', 'Add the tax');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'src' } }, found: [
    { criteria: ['[see] a receipt is printed'], title: 'receipts come out', plain: 'A customer would leave without a receipt.', requirement: 2 },
  ] }) });
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), ...words]);
}

test('sift runs the decision model on a requirement within sift.timeout.', withEnv({}, (e) => {
  story(e, 60);
  e.ok(['set', 'sift.timeout', '3', ...words]);
  fs.writeFileSync(path.join(e.base, 'scripts', 'slow'), '');
  const trace = path.join(e.base, 'git.trace');
  const out = e.ok(['sift', '2'], { env: { GIT_TRACE: trace } });
  assert.match(out, /^sifted, requirement 2: read only in part, for the time of sift\.timeout \(3 s\) ran out: 0 files read of its 62 places in code, 62 not read for lack of time \(/m);
  assert.doesNotMatch(out, /criterion 1:/, 'nothing is told of a criterion no file was read for');
  assert.equal(asked(e).length, 1, 'no call starts when nothing is left');
  assert.equal(fs.readFileSync(trace, 'utf8').split('\n').filter((l) => / git show /.test(l)).length, 1, 'no file is opened when nothing is left');
}));

test('Asking the decision model about an agreed requirement reads it against the code of its places, also when an agent\'s finding proposed it.', withEnv({}, (e) => {
  story(e);
  e.ok(['accept', '4', ...words]);
  e.ok(['add', '--under', '4.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '5']));
  commitFile(wt, 'src/receipt.mjs', 'export const receipt = 4;\n', 'Print the receipt');
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 5: { state: 'done', proof: 'src' } } }) });
  e.ok(['see', '5', '--note', 'looked', '--by', 'tester']);
  const out = e.ok(['sift', '4']);
  assert.match(out, /^sifted, requirement 4: read against 1 file of its 1 place in code/m);
  assert.match(out, /^ {2}criterion 1: held in 1 file of 1 read, broken in none$/m);
  assert.match(asked(e).at(-1).state, /^The file src\/receipt\.mjs /);

  let r;
  assert.equal(e.wrote(() => { r = e.run(['sift', '5']); }), false, 'nothing is recorded');
  assert.equal(r.code, 1);
  assert.match(r.all, /card 5 is no requirement: .*; card 5 brings the code to requirement 4; nothing is recorded/);
  assert.match(r.all, /sift 4/);
}));
