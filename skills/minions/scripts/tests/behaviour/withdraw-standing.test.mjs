import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, parts, wtOf, commitFile } from '../board.mjs';

const tick = (e) => e.round();

const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const asked = req.state.split('A question that an agent wants answered:')[1] || '';
const has = (m) => asked.includes('[' + m + ']');
const first = (id) => Object.keys(req.questions[id].criteria).find((k) => k !== 'none');
const plan = {
  kind: 'product',
  differ: ['yes', 0.9],
  undo: ['yes', 0.8],
  rule: has('ruled') ? [first('rule'), 0.9] : ['none', 0.9],
  prior: ['none', 0.9],
  same: has('again') ? ['Q1', 0.9] : ['none', 0.9],
};
const answers = {};
for (const id of Object.keys(req.questions)) {
  const [choice, p] = Array.isArray(plan[id]) ? plan[id] : [plan[id], 0.85];
  answers[id] = { choice, probabilities: { [choice]: p } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

test("a question about open work stays on the owner's list when its cards stand under an agreed requirement and when an earlier decision of his is close to it", withEnv({}, (e) => {
  e.board('the goal');
  const totals = e.card('totals', '[see] the total adds up', ['--words', 'make it']);
  const rounding = e.card('round each line', '[see] each line rounds');
  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz model decyzyjny']);
  e.ok(['decide', 'every release goes out on a Monday', '--scope', 'all', '--words', 'wydania w poniedziałki']);
  e.ok(['ask', 'Should each line round?', ...parts({ blocks: String(rounding) })]);
  e.ok(['ask', '[ruled] which way for the totals?', ...parts({ blocks: String(totals) })]);
  e.ok(['ask', '[again] which way for the totals after all?', ...parts({ blocks: String(totals) })]);
  e.ok(['answer', 'Q2', 'go on as planned', '--pick', '1', '--words', 'go on as planned']);
  assert.doesNotMatch(tick(e), /Q[13] withdrawn/);
  const owner = e.ok(['owner']);
  assert.match(owner, new RegExp(`Q1: Should each line round\\? · holds card ${rounding}`));
  assert.match(owner, /Q3: \[again\] which way for the totals after all\?/);
  e.ok(['ask', '[ruled] and for the credit notes?', ...parts({ blocks: String(totals) })]);
  tick(e);
  assert.match(e.ok(['owner']), /Q4: \[ruled\] and for the credit notes\?/);
}));

function agreedCard(e) {
  e.board('the goal');
  return e.card('pick a db', '[see] the app has a database');
}

test('a question to the owner that holds a card of a batch which came back after its last takeover stays on his list, although the card stands under an agreed requirement', withEnv({}, (e) => {
  const db = agreedCard(e);
  e.ok(['dispatch', String(db)]);
  e.ok(['takeover', 'B1', '--why', 'a first look']);
  e.ok(['takeover', 'B1', '--why', 'a second look']);
  e.ok(['ask', 'Which database does the app use?', ...parts({ blocks: String(db) })]);
  tick(e);
  assert.match(e.ok(['owner']), /Which database does the app use\?/, 'the batch used its last takeover, and only his answer lets it go on');
}));

test("a stuck question asks the owner nothing: it goes to the lead's thread and waits for whoever leads the board, although the card stands under an agreed requirement", withEnv({}, (e) => {
  const db = agreedCard(e);
  const wt = wtOf(e.ok(['dispatch', String(db)]));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [db]: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  e.ok(['set', 'runner.worker.cmd', 'true', '--words', 'tak']);
  e.ok(['engine', 'on', '--words', 'tak']);
  const ticks = tick(e) + tick(e);
  assert.doesNotMatch(ticks, /to the owner|stuck on/, 'no agent is raised, and the owner is not asked in the lead\'s place');
  assert.equal(e.run(['show', 'L1']).code, 1);
  assert.match(e.ok(['next']), new RegExp(`Q1 to the lead, from worker \\S+ of B1 stopped on card ${db}: "postgres or sqlite\\?" +→ minions answer Q1 "<your answer>"`));
  assert.doesNotMatch(e.ok(['owner']), new RegExp(`holds card ${db}`));
  assert.doesNotMatch(e.ok(['show', 'Q1']), /^withdrawn:/m);
}));

test('a question to the lead is withdrawn at the next round once every card it holds is done, dropped or landed', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  const adds = e.card('invoices add up', '[see] the total adds up', ['--area', 'a']);
  const rounds = e.card('invoices round', '[see] each line rounds');
  const wt = wtOf(e.ok(['dispatch', String(adds)]));
  commitFile(wt, 'total.txt', 'total\n', '1: total');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.thing(adds).column, 'checking', 'landed, and waits for a look');
  e.ok(['ask', 'Which rounding mode?', '--to', 'lead', '--blocks', `${adds},${rounds}`]);
  assert.doesNotMatch(tick(e), /Q1 withdrawn/, 'card 2 is still open');
  e.ok(['drop', String(rounds), '--why', 'not wanted', '--words', 'not wanted']);
  assert.match(tick(e), new RegExp(`Q1 withdrawn: every card it holds \\(${adds} ${rounds}\\) is done, dropped or landed`));
  assert.equal(e.json(['show', 'Q1']).withdrawn, `every card it holds (${adds} ${rounds}) is done, dropped or landed`);
}));
