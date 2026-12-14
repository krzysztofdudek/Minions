import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts, wtOf, commitFile } from './helpers.mjs';
import { HEAD, runner, settle } from './engine-kit.mjs';

const tick = (e) => e.ok(['_engine', '--once']);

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

function shop(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'tak']);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up', '--words', 'tak']);
  e.ok(['add', 'invoice totals round each line', '--c', '[see] each line rounds', '--plain', 'Lines round.']);
  e.ok(['ask', 'Should each line round?', ...parts({ blocks: '3' })]);
}

function totals(e, cmd) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'sift.cmd', cmd, '--words', 'włącz model decyzyjny']);
  e.ok(['decide', 'every release goes out on a Monday', '--scope', 'all', '--words', 'wydania w poniedziałki']);
  e.ok(['add', 'invoices add up', '--c', '[see] the total adds up', '--words', 'make it']);
}

test('a question to the owner that holds a card leaves his list once the card is accepted under an agreed requirement, and the engine says why; placing the card under it alone does not', withEnv({ git: false }, (e) => {
  shop(e);
  e.ok(['home', '3', '2']);
  tick(e);
  assert.match(e.ok(['owner']), /Q1: Should each line round\? · holds card 3/, 'placed under the requirement but not accepted: the question still waits');
  e.ok(['accept', '3', '--words', 'tak']);
  assert.match(tick(e), /Q1 withdrawn: every card it holds \(3\) stands under an agreed requirement/);
  assert.doesNotMatch(e.ok(['owner']), /Should each line round\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: every card it holds \(3\) stands under an agreed requirement$/m);
  const refused = e.run(['answer', 'Q1', 'round each line', '--pick', '1', '--words', 'round each line']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn: every card it holds \(3\) stands under an agreed requirement, so there is nothing to answer$/m);
}));

test('a withdrawal the engine recorded stays when the card it held is dropped and reopened', withEnv({ git: false }, (e) => {
  shop(e);
  e.ok(['home', '3', '2']);
  e.ok(['accept', '3', '--words', 'tak']);
  tick(e);
  e.ok(['drop', '3', '--why', 'a duplicate', '--words', 'nie']);
  e.ok(['reopen', '3', '--why', 'it is needed after all', '--words', 'wróć']);
  assert.doesNotMatch(e.ok(['owner']), /Should each line round\?/, 'it does not come back');
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: every card it holds \(3\) stands under an agreed requirement$/m);
}));

test('a question to the owner that holds a card leaves his list when a decision of his in force already answers what it asked, and the engine says which', withEnv({}, (e) => {
  totals(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', '[ruled] which way for the totals?', ...parts({ blocks: '1' })]);
  assert.match(e.ok(['owner']), /Q1: .* · holds card 1/);
  assert.match(tick(e), /Q1 withdrawn: his decision D1 already answers it/);
  assert.doesNotMatch(e.ok(['owner']), /which way for the totals/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: his decision D1 already answers it$/m);
}));

test('a question to the owner that holds a card leaves his list when his answer to the question it asks again already decides it, and a question he has not answered yet stays', withEnv({}, (e) => {
  totals(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', 'which way for the totals?', ...parts({ blocks: '1' })]);
  e.ok(['ask', '[again] which way for the totals after all?', ...parts({ blocks: '1' })]);
  assert.match(e.ok(['owner']), /Q2: \[again\] which way for the totals after all\?/, 'Q1 is not answered yet: nothing decides Q2');
  e.ok(['answer', 'Q1', 'go on as planned', '--pick', '1', '--words', 'go on as planned']);
  assert.match(tick(e), /Q2 withdrawn: his answer to Q1 already answers it/);
  assert.doesNotMatch(e.ok(['owner']), /after all/);
}));

function agreedCard(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'tak']);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up', '--words', 'tak']);
  e.ok(['add', 'pick a db', '--c', '[see] the app has a database', '--plain', 'A database is picked.']);
  e.ok(['home', '3', '2']);
  e.ok(['accept', '3', '--words', 'tak']);
}

test('a question to the owner that holds a card whose worker stopped twice stays on his list, although the card stands under an agreed requirement', withEnv({}, (e) => {
  agreedCard(e);
  const wt = wtOf(e.ok(['dispatch', '3']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  e.ok(['answer', 'Q1', 'sqlite']);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'stuck', note: 'postgres or sqlite, again?' } } }) });
  e.ok(['answer', 'Q2', 'sqlite, as before']);
  assert.match(e.ok(['health', 'waits']), /card 3 stopped 2 times/);
  e.ok(['ask', 'Which database does the app use?', ...parts({ blocks: '3' })]);
  tick(e);
  assert.match(e.ok(['owner']), /Which database does the app use\?/, 'the card stopped twice and waits for his answer');
  assert.doesNotMatch(e.ok(['show', 'Q3']), /^withdrawn:/m);
}));

test('a question to the owner that holds a card of a batch which came back after its last takeover stays on his list, although the card stands under an agreed requirement', withEnv({}, (e) => {
  agreedCard(e);
  e.ok(['dispatch', '3']);
  e.ok(['takeover', 'B1', '--why', 'a first look']);
  e.ok(['takeover', 'B1', '--why', 'a second look']);
  e.ok(['ask', 'Which database does the app use?', ...parts({ blocks: '3' })]);
  tick(e);
  assert.match(e.ok(['owner']), /Which database does the app use\?/, 'the batch used its last takeover, and only his answer lets it go on');
}));

test('a stuck call no lead decides asks the owner nothing when no lead runner is set: the question of the worker waits for whoever leads the board, although the card stands under an agreed requirement', withEnv({}, (e) => {
  agreedCard(e);
  const wt = wtOf(e.ok(['dispatch', '3']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  e.ok(['set', 'runner.worker.cmd', 'true', '--words', 'tak']);
  e.ok(['engine', 'on', '--words', 'tak']);
  const ticks = tick(e) + tick(e);
  assert.match(ticks, /L1 stuck on Q1/);
  assert.doesNotMatch(ticks, /to the owner/, 'no lead is set to decide, and the owner is not asked in its place');
  assert.equal(e.json(['show', 'L1']).state, 'open');
  assert.doesNotMatch(e.ok(['owner']), /holds card 3/);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /^withdrawn:/m);
}));

test('a question to the lead is withdrawn at the next round once every card it holds is done, dropped or landed', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'invoices add up', '--c', '[see] the total adds up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'invoices round', '--c', '[see] each line rounds', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'total.txt', 'total\n', '1: total');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking', 'landed, and waits for a look');
  e.ok(['ask', 'Which rounding mode?', '--to', 'lead', '--blocks', '1,2']);
  assert.doesNotMatch(tick(e), /Q1 withdrawn/, 'card 2 is still open');
  e.ok(['drop', '2', '--why', 'not wanted', '--words', 'not wanted']);
  assert.match(tick(e), /Q1 withdrawn: every card it holds \(1 2\) is done, dropped or landed/);
  assert.equal(e.json(['show', 'Q1']).withdrawn, 'every card it holds (1 2) is done, dropped or landed');
}));

test('a lead call raised for a question to the lead closes at the round after its lead ends once every card the question holds is dropped, with no withdrawal of its own, and no lead starts on it again', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'pick a db', '--c', '[see] the app has a database', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'postgres or sqlite for the app?' } } }) });
  const gate = path.join(e.base, 'lead-may-end');
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}while (!fs.existsSync(${JSON.stringify(gate)})) await new Promise((r) => setTimeout(r, 50));\n`), '--words', 'use the script']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', `${HEAD}\n`), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  tick(e);
  const leads = () => e.events().filter((x) => x.do === 'agent.start' && x.role === 'lead').length;
  assert.equal(e.json(['show', 'L1']).state, 'open');
  assert.equal(leads(), 1, 'a lead works on the call');
  e.ok(['cancel', 'B1', '--why', 'not wanted any more']);
  e.ok(['drop', '1', '--why', 'not wanted any more', '--words', 'not wanted any more']);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'open', 'its lead is still at work');
  fs.writeFileSync(gate, '');
  await settle(e);
  assert.match(tick(e), /L1 closed: what it was raised for no longer waits/);
  assert.equal(e.events().filter((x) => x.do === 'withdraw').length, 0, 'the question stopped waiting with no withdrawal of its own');
  tick(e);
  assert.equal(leads(), 1, 'no lead starts on it again');
}));
