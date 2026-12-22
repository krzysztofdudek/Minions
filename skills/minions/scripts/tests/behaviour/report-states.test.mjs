import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'go'];
const work = ['--tag', 'feature:work'];
const inboxOf = (e) => path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
const hand = (e, cards) => fs.writeFileSync(inboxOf(e), JSON.stringify({ cards }));
const questions = (e) => e.json(['list', 'questions']).questions;

test('a report that gives a card a state the tool does not know is refused and keeps its batch and commits; done and stuck are accepted', withEnv({}, (e) => {
  e.board('g');
  const one = e.card('one', '[see] ok', work);
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  const tip = commitFile(wt, 'a.txt', 'a\n', '1: a');
  hand(e, { [one]: { state: 'open' } });
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['report', 'B1'], { cwd: wt }).err; }), false);
  assert.match(refused, /"open", which the tool does not know: a card takes "done", "stuck" or "waiting"/);
  assert.equal(e.thing('B1').state, 'open');
  hand(e, { [one]: { state: 'done', proof: 'a' } });
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.thing('B1').tip, tip);
  assert.equal(e.thing('B1').state, 'landed');
}));

test('a stuck card with a question is accepted by the report', withEnv({}, (e) => {
  e.board('g');
  const one = e.card('one', '[see] ok', work);
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  const tip = commitFile(wt, 'a.txt', 'a\n', '1: a');
  hand(e, { [one]: { state: 'stuck', note: 'which price the bundle shows' } });
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.thing('B1').tip, tip);
  assert.deepEqual(questions(e).map((q) => q.text), ['which price the bundle shows']);
}));

test('A batch with one card done and one card answered \'wait for card X\' and given --after X can be reported so the done card lands and the waiting card goes back to wait for X, without a second question to the lead', withEnv({}, (e) => {
  e.board('g', e.passing());
  const [one, two, three] = ['one', 'two', 'three'].map((title) => e.card(title, '[run] green', work));
  const wt = wtOf(e.ok(['dispatch', String(one), String(two)]));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  e.ok(['edit', String(two), '--after', String(three), ...words]);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`^\\d+\\. Card ${two} waits for card ${three}, as its record says\\. Report it "waiting", with no question:`, 'm'));
  hand(e, { [one]: 'done', [two]: { state: 'waiting' } });
  assert.match(e.ok(['report', 'B1'], { cwd: wt }), new RegExp(`^card ${two} back in Ready, waits for card ${three}, and B1's committed work goes on without it$`, 'm'));
  assert.equal(e.thing('B1').state, 'landed');
  assert.deepEqual(questions(e), []);
  assert.equal(e.thing(one).column, 'done');
  assert.equal(e.thing(two).column, 'ready');
  assert.match(e.ok(['show', String(two)]), new RegExp(`blocked by: card ${three}`));
}));

test('A waiting card with a committed part keeps that work for when X lands instead of the batch being sent back to cut it', withEnv({}, (e) => {
  e.board('g', e.passing());
  const [one, , three] = ['one', 'two', 'three'].map((title) => e.card(title, '[run] green', work));
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt, 'b.txt', 'b\n', '1: b');
  e.ok(['edit', String(one), '--after', String(three), ...words]);
  hand(e, { [one]: 'waiting' });
  const out = e.ok(['report', 'B1'], { cwd: wt });
  assert.doesNotMatch(out, /cut|back to you|left/);
  assert.deepEqual(e.thing('B1').fails, []);
  assert.deepEqual(questions(e), []);
  assert.equal(e.thing(one).column, 'ready');
  assert.match(e.ok(['show', String(one)]), new RegExp(`blocked by: card ${three}`));
  assert.equal(fs.readFileSync(path.join(e.dir, 'b.txt'), 'utf8'), 'b\n');
}));

test('a card reported waiting that names no open card to wait for is refused and keeps its batch and commits', withEnv({}, (e) => {
  e.board('g');
  const one = e.card('one', '[see] ok', work);
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  const tip = commitFile(wt, 'a.txt', 'a\n', '1: a');
  hand(e, { [one]: { state: 'waiting' } });
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['report', 'B1'], { cwd: wt }).err; }), false);
  assert.match(refused, /is reported as waiting, but it waits for no card/);
  assert.equal(e.thing('B1').state, 'open');
  hand(e, { [one]: { state: 'done', proof: 'a' } });
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.thing('B1').tip, tip);
  assert.equal(e.thing('B1').state, 'landed');
}));
