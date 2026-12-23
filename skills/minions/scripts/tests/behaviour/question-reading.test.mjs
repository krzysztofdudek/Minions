import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';

// reads a part as one a stranger could not follow when that part holds [murky]; told to read nothing, it answers no part
const model = (reads) => `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  const choice = q.instructions.includes('[murky]') ? 'no' : 'yes';
  if (${reads}) answers[id] = { choice, probabilities: { [choice]: 0.9 } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;
const STRANGER = model(true);
const MODEL = model(false);

function asked(e) {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

// what a reading and a question hold that no command shows, from the board the tool reads
const fold = (e) => engineCtx(e.dir, e.env()).board();
const readings = (e) => [...fold(e).siftIdx.values()].flat().sort((a, b) => a.n - b.n);
const question = (e, no) => [...fold(e).questions.values()].find((q) => q.no === no);
const cardOf = (e, no) => [...fold(e).cards.values()].find((c) => c.no === Number(no));

function board(e, cmd) {
  e.board('the goal');
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'turn the decision model on']);
  e.ok(['decide', 'every release goes out on a Monday', '--scope', 'all', '--words', 'releases go out on Mondays']);
  return e.card('invoices add up', '[see] the total adds up', ['--words', 'make it']);
}

const murky = (more = {}) => parts({ meanwhile: 'go on as planned', context: 'It works the way [murky] said.', because: 'it is what [murky] does', ...more });

test('with a decision model on, a question to the owner a stranger could not follow is refused naming its parts, the third refusal for one card files it marked, and stats counts them', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', STRANGER)));
  const receipts = String(e.card('receipts print', '[see] it prints', ['--words', 'make it']));
  const before = readings(e).length;
  const first = e.run(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.equal(first.code, 1);
  assert.match(first.err, /the decision model read the context, the reason of this question to the owner as not understandable to a person who has read nothing of the project: say in them what each thing is/);
  assert.match(first.err, new RegExp(`This is refusal 1 of 2 for card ${card}: the third reading like this files the question marked as hard to follow for him; only the decision model's reading is recorded`));
  assert.match(first.err, /try: minions ask "show the total on the receipt\?"/);
  const added = readings(e).slice(before);
  assert.deepEqual(added.map((x) => [x.task, x.unclear]), [['stranger', ['the context', 'the reason']]], 'only the sift event is recorded');
  assert.equal(added[0].on, cardOf(e, card).id);
  const req = asked(e).at(-1);
  assert.deepEqual(Object.keys(req.questions).filter((k) => k.startsWith('clear_')), ['clear_question', 'clear_context', 'clear_option_1', 'clear_option_2', 'clear_reason']);
  assert.match(req.questions.clear_context.instructions, /^Take the context of the question: "It works the way \[murky\] said\."\. Think of a person stopped in the street, who has read nothing of this project/);
  assert.match(req.questions.clear_option_1.instructions, /"go on as planned => the work goes on that way"/);
  assert.deepEqual(Object.keys(req.questions.clear_reason.criteria), ['yes', 'no']);

  assert.match(e.run(['ask', 'show the total on the receipt?', ...murky({ context: 'It works as planned.', blocks: card })]).err, new RegExp(`read the reason of this question .* say in it what each thing is.* This is refusal 2 of 2 for card ${card}`, 's'));
  assert.equal(e.json(['list', 'questions']).questions.length, 0);
  const third = e.ok(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.match(third, /^Q1 asked to the owner: /m);
  assert.match(third, new RegExp(`^filed marked as hard to follow: the decision model read the context, the reason as not understandable to a person who has read nothing, for the third time on card ${card}; the owner sees the mark$`, 'm'));
  const q1 = question(e, 1);
  assert.deepEqual([q1.refused, q1.unclear], [2, ['the context', 'the reason']]);
  const mark = 'hard to follow: after three tries, the decision model still read the context, the reason as not understandable to a person who has read nothing of the board';
  assert.match(e.ok(['owner']), new RegExp(`^1\\. [^\\n]*Q1: [^\\n]*\\n(?: {3}[^\\n]*\\n)*? {3}${mark}$`, 'm'));
  assert.deepEqual(e.owner().waiting.find((w) => w.label === 'Q1').unclear, ['the context', 'the reason']);
  assert.match(e.ok(['show', 'Q1']), new RegExp(`^${mark}$`, 'm'));
  assert.deepEqual(e.json(['show', 'Q1']).unclear, ['the context', 'the reason']);

  assert.match(e.run(['ask', 'print the total in bold?', ...murky({ blocks: card })]).err, new RegExp(`This is refusal 1 of 2 for card ${card}`), 'a question filed for the card starts its count again');
  const rewritten = e.ok(['ask', 'print the total in bold?', ...parts({ meanwhile: 'go on as planned' }), '--blocks', card]);
  assert.doesNotMatch(rewritten, /hard to follow/);
  const q2 = question(e, 2);
  assert.deepEqual([q2.refused, q2.unclear], [1, null]);
  assert.doesNotMatch(e.ok(['show', 'Q2']), /hard to follow/);
  assert.match(e.run(['ask', 'print the receipt twice?', ...murky({ blocks: receipts })]).err, new RegExp(`This is refusal 1 of 2 for card ${receipts}`), 'another card counts on its own');
  assert.match(e.run(['ask', '--scope', 'once', 'print the receipt twice?', ...murky()]).err, /This is refusal 1 of 2 for your questions to him that name no card/);

  assert.match(e.ok(['stats']), /^questions to the owner read as a stranger would: refused 5 · rewritten after a refusal and filed 1 · filed marked as hard to follow 1$/m);
  assert.deepEqual(e.json(['stats']).sift.strangers, { refused: 5, rewritten: 1, marked: 1 });
}));

test('with a decision model that does not read the parts, a question a stranger could not follow is filed as without the reading', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', MODEL)));
  const out = e.ok(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.match(out, /^Q1 asked to the owner: /m);
  assert.doesNotMatch(out, /hard to follow/);
  const q = question(e, 1);
  assert.deepEqual([q.read, q.refused, q.unclear], [null, 0, null]);
  assert.doesNotMatch(e.ok(['stats']), /read as a stranger would/);
}));

test('with a decision model on, a question to the owner or to the lead is filed with no reading of whose it is', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', STRANGER)));
  const owner = e.ok(['ask', 'show the total on the receipt?', ...parts({ meanwhile: 'go on as planned' }), '--blocks', card]);
  const lead = e.ok(['ask', 'which branch?', '--to', 'lead', '--default', 'main']);
  for (const out of [owner, lead, e.ok(['owner']), e.ok(['show', 'Q1']), e.ok(['show', 'Q2']), e.ok(['stats'])]) assert.doesNotMatch(out, /read for the owner|sifted: |questions read by the decision model/);
  assert.deepEqual(asked(e).map((r) => Object.keys(r.questions).filter((k) => !k.startsWith('clear_'))), [[]], 'the one call asks about the parts a stranger reads, and a question to the lead makes none');
}));

test('nothing decided in place of the owner is written up or listed: an answer of the lead takes no write-up, and the list takes no period', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', MODEL)));
  e.ok(['ask', 'which branch?', '--to', 'lead', '--blocks', card]);
  for (const flag of ['--about', '--decided', '--means']) assert.equal(e.run(['answer', 'Q1', 'main', flag, 'The totals show on the receipt.']).code, 2, flag);
  assert.equal(e.run(['owner', '--period', 'week']).code, 2);
  e.ok(['answer', 'Q1', 'main']);
  assert.doesNotMatch(e.ok(['owner']), /decided without you/);
}));
