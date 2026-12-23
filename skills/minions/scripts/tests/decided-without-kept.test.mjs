import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';

const NOT_PROOF = 'not proof: it creates, closes and changes nothing; the lead or the owner decides';

// reads the marks in the question's own words: [hard] goes out and cannot be undone, [easy] changes the product and can be undone, [tech] is a technical choice, [again] asks what Q1 asked
const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const asked = req.state.split('A question that an agent wants answered:')[1] || '';
const has = (m) => asked.includes('[' + m + ']');
const plan = {
  kind: [has('hard') ? 'outward' : has('tech') ? 'technical' : 'product', 0.85],
  differ: ['yes', 0.9],
  undo: has('hard') ? ['no', 0.8] : ['yes', 0.8],
  rule: ['none', 0.9],
  prior: ['none', 0.9],
  same: has('again') ? ['Q1', 0.9] : ['none', 0.9],
};
const answers = {};
for (const id of Object.keys(req.questions)) answers[id] = { choice: plan[id][0], probabilities: { [plan[id][0]]: plan[id][1] } };
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

const sifts = (e) => e.events().filter((x) => x.do === 'sift');
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function board(e, model = true) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  if (model) e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz model decyzyjny']);
  e.ok(['add', 'invoices add up', '--c', 'works', '--area', 'pay', '--words', 'make it']);
  e.ok(['add', 'receipts print', '--c', 'works', '--area', 'pay', '--words', 'make it']);
}

test('with a decision model on, a question to the lead is read as one to the owner is, recorded as a sift on it, and the lead sees the reading with it', withEnv({}, (e) => {
  board(e);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: start');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: '[hard] publish the price list on the website now?' } } }));
  assert.match(e.ok(['report', 'B1'], { cwd: wt }), /card 1 waits in B1 on a question to the lead/);
  const q1 = e.events().find((x) => x.do === 'question');
  const [first] = sifts(e);
  assert.equal(first.task, 'question');
  assert.equal(first.on, q1.id, 'the reading is a sift event on the question itself');
  assert.deepEqual(first.answers.kind, { choice: 'outward', p: 0.85 });
  assert.match(e.ok(['show', 'Q1']), /^ {2}yours and hard to undo · outward: it goes out or cannot be taken back · /m);

  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const [m] = leadMatters(ctx).filter((x) => x.kind === 'stuck');
  assert.match(m.line, /stopped on card 1: "\[hard\] publish the price list on the website now\?"; the decision model read it as a question to the owner would be read: yours and hard to undo · outward: it goes out or cannot be taken back$/);
  assert.equal(m.cmd, 'minions answer Q1 "<your answer>" --about "<what it was about>" --decided "<what was decided>" --means "<what it means for him>"', 'it looks like his decision: settled in his place, it is written up for him');

  const tech = e.ok(['ask', '[tech] which library for the totals?', '--to', 'lead', '--blocks', '2']);
  assert.match(tech, new RegExp(`^sifted, Q2, read for the owner: an agent could decide this · technical: a choice of how to build, test or repair \\(1,005 tokens; ${NOT_PROOF}\\)$`, 'm'));
  assert.doesNotMatch(tech, /writes it up/);
  const easy = e.ok(['ask', '[easy] show the totals on the receipt?', '--to', 'lead', '--blocks', '2']);
  assert.match(easy, /^sifted, Q3, read for the owner: yours and easy to undo · product: it changes what the product does \(/m);
  assert.match(easy, /^it reads as the owner's: whoever answers it in his place writes it up for him, minions answer Q3 "…" --about/m);
  assert.equal(sifts(e).length, 3, 'one call per question to the lead');
}));
