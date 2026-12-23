import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from '../board.mjs';

const words = ['--words', 'tak'];

// places a card about invoices under requirement 2 and one about doors under requirement 5; anything else fits no branch
const MODEL = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  if (!/^c\\d+$/.test(id)) continue;
  const choice = /invoice/i.test(q.instructions) ? 'R2' : /door/i.test(q.instructions) ? 'R5' : 'none';
  const p = choice === 'none' ? 0.6 : 0.8;
  answers[id] = { choice, probabilities: { [choice]: p } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

const asked = (e) => {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

// two top branches: 1 holds 2 and 3, 4 holds 5
function tree(e) {
  e.board('a shop that sells');
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt comes out.', '--c', '[run] a receipt prints', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '4', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
}

const modelOn = (e) => e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), ...words]);
const home = (e, no) => e.json(['show', String(no)]).home;


test('a requirement filed under a requirement it came from is not sent to the decision model: its place is that requirement\'s branch', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  e.ok(['add', 'payments clear', '--kind', 'requirement', '--from', '2', '--plain', 'Payments clear.'], { env: { MINIONS_BY: 'w1' } });
  assert.equal(asked(e).length, 0, 'a requirement that came from a requirement of the tree is not asked about');
  assert.equal(home(e, 6)?.requirement, 2, 'it hangs under the requirement it came from');
  assert.equal(home(e, 6)?.by, 'came');
}));

test('a requirement outside the tree has no place in show, the decision model is not asked where it goes, and home refuses it as outside the tree, whichever record names a place for it', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  e.ok(['add', 'payments clear', '--kind', 'requirement', '--plain', 'Payments clear.', '--c', '[see] a payment clears', ...words]);
  assert.equal(asked(e).some((r) => 'c6' in r.questions), false, 'the decision model is not asked where a requirement goes');
  assert.match(e.ok(['show', '6']), /^place in the tree: none, it is outside the tree \(minions edit 6 --from <requirement> hangs it under one\)$/m);
  e.ok(['add', '--under', '2.1', ...words]);
  const before = home(e, 7);
  assert.equal(e.wrote(() => assert.match(e.run(['home', '7', '6']).all, /requirement 6 is outside the tree: no branch holds it: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; nothing is recorded/)), false, 'a refused home records nothing');
  assert.deepEqual(home(e, 7), before);
}));
