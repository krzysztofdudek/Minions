import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--plain', 'One is wanted.']);
  e.ok(['add', 'Two', '--plain', 'Two is wanted.']);
  e.ok(['ask', 'Which way?', ...parts({ blocks: '1' })]);
  e.ok(['ask', 'Which order?', ...parts({ blocks: '2' })]);
}

test('the console withdraws an open question to the owner with his words and a reason: it leaves his list, frees the card it held, and an answer is refused', withEnv({ git: false }, (e) => {
  setup(e);
  assert.match(e.ok(['owner']), /Q1: Which way\? · holds card 1/);
  assert.match(e.ok(['withdraw', 'Q1', '--why', 'card 1 was checked by hand', '--words', 'niepotrzebne']), /^Q1 withdrawn: card 1 was checked by hand$/m);
  const owner = e.ok(['owner']);
  assert.doesNotMatch(owner, /Which way\?/);
  assert.match(owner, /Q2: Which order\? · holds card 2/, 'a question that holds another card stays');
  const shown = e.ok(['show', 'Q1']);
  assert.match(shown, /^withdrawn: card 1 was checked by hand$/m);
  assert.doesNotMatch(shown, /comes back/, 'a withdrawal is final');
  assert.doesNotMatch(e.ok(['show', '1']), /asked in Q1/, 'the card it held is free of it');
  const recorded = e.events().filter((x) => x.do === 'withdraw').at(-1);
  assert.deepEqual([recorded.by, recorded.via, recorded.words], ['owner', 'lead', 'niepotrzebne']);
  const refused = e.run(['answer', 'Q1', 'go on', '--words', 'go on']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn: card 1 was checked by hand, so there is nothing to answer/);
  assert.doesNotMatch(refused.all, /comes back/);
}));

test('a withdrawal stays when the card it held is dropped and reopened', withEnv({ git: false }, (e) => {
  setup(e);
  e.ok(['withdraw', 'Q1', '--why', 'card 1 was checked by hand', '--words', 'niepotrzebne']);
  e.ok(['drop', '1', '--why', 'a duplicate']);
  e.ok(['reopen', '1', '--why', 'it is needed after all']);
  assert.doesNotMatch(e.ok(['owner']), /Which way\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: card 1 was checked by hand$/m);
}));

test('a worker cannot withdraw a question, and a withdrawal without his words or without a reason, or a question not to the owner, or one answered already, is refused with nothing recorded', withEnv({ git: false }, (e) => {
  setup(e);
  e.ok(['ask', 'Who decides the order?', '--to', 'lead', '--default', 'go on as planned', '--blocks', '2']);
  e.ok(['answer', 'Q2', 'go on as planned', '--pick', '1', '--words', 'go on as planned']);
  const before = e.events().length;
  const worker = e.run(['withdraw', 'Q1', '--why', 'nope'], { env: { MINIONS_BY: 'w1' } });
  assert.notEqual(worker.code, 0);
  assert.match(worker.err, /the console withdraws a question, and this call comes from w1; nothing is recorded/);
  const named = e.run(['withdraw', 'Q1', '--why', 'nope', '--words', 'tak'], { env: { MINIONS_BY: 'w1' } });
  assert.notEqual(named.code, 0);
  assert.match(named.err, /the console withdraws a question, and this call comes from w1; nothing is recorded/);
  const unsaid = e.run(['withdraw', 'Q1', '--why', 'nope']);
  assert.notEqual(unsaid.code, 0);
  assert.match(unsaid.err, /withdrawing Q1 is the owner's: it needs his exact words/);
  const noReason = e.run(['withdraw', 'Q1', '--words', 'tak']);
  assert.notEqual(noReason.code, 0);
  assert.match(noReason.err, /--why needs the reason the question leaves his list/);
  const answered = e.run(['withdraw', 'Q2', '--why', 'nope', '--words', 'tak']);
  assert.notEqual(answered.code, 0);
  assert.match(answered.err, /Q2 is answered already/);
  assert.equal(e.events().length, before, 'nothing is recorded');
  assert.match(e.ok(['owner']), /Q1: Which way\?/);
}));

test('a question asked to the lead is not withdrawn by the console', withEnv({ git: false }, (e) => {
  setup(e);
  e.ok(['ask', 'Who decides the order?', '--to', 'lead', '--default', 'go on as planned', '--blocks', '2']);
  const lead = e.run(['withdraw', 'Q3', '--why', 'nope']);
  assert.notEqual(lead.code, 0);
  assert.match(lead.err, /Q3 is asked to the lead: only a question to the owner is withdrawn here; nothing is recorded/);
}));

test('an owner question that a lead passed a stop on, once withdrawn with a reason, frees the card: the card is no longer blocked by it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'One', '--plain', 'One is wanted.']);
  e.ok(['ask', 'Which way?', '--to', 'lead', '--card', '1', ...parts({ blocks: '1' })]);
  e.ok(['ask', 'Which way exactly?', ...parts({ blocks: '1' })]);
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), /^Q1 answered: asked the owner as Q2, so card 1 waits on Q2 until he answers$/m);
  e.ok(['ask', 'Which proof counts?', '--to', 'lead', '--card', '1', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q3', 'the recorded red counts']);
  assert.equal(e.json(['show', '1']).blocked, true, 'card 1 still waits on his question Q2');
  assert.match(e.ok(['withdraw', 'Q2', '--why', 'his decision D1 already answers it', '--words', 'tak']), /^Q2 withdrawn: his decision D1 already answers it$/m);
  assert.equal(e.json(['show', '1']).blocked, false, 'once his question is withdrawn nothing holds the card');
}));
