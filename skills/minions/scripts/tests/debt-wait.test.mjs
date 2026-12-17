import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from './helpers.mjs';

function landCardOne(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'page', '--c', '[see] reads well', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, '1.txt', 'x\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking');
}

function restCardTwo(e, waits) {
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, '2.txt', 'y\n', '2: work');
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'B2.json'), JSON.stringify({ cards: { 2: { state: 'stuck', note: 'card 2 can be checked only once the cards it waits for are done' } } }));
  e.ok(['report', 'B2'], { cwd: wt });
  e.ok(['edit', '2', '--after', waits, '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', 'it waits for the page']);
}

test('an idle board with debt over nothing opens no debt review, and the release gate still asks for it', withEnv({}, (e) => {
  landCardOne(e);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.doesNotMatch(e.ok(['next']), /the debt holds/);
  assert.doesNotMatch(e.ok(['_engine', '--once']), /opened on the debt/);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1);
  assert.match(gate.all, /debt 1 card/);
}));

test('a batch that rests only on a card the debt holds does not hold the debt review back: the next moves offer it, and the engine opens it', withEnv({}, (e) => {
  landCardOne(e);
  e.ok(['add', 'style', '--c', '[see] reads well', '--words', 'w']);
  restCardTwo(e, '1');
  assert.match(e.ok(['next']), /B2 waits: card 2 waits for card 1/);
  assert.match(e.ok(['next']), /nothing else moves and the debt holds 1 card: review it so the board can finish\s+→ minions review --debt/);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.ok(['_engine', '--once']), /V1 opened on the debt/);
}));

test('a batch that also rests on a card the debt does not hold keeps the debt review waiting', withEnv({}, (e) => {
  landCardOne(e);
  e.ok(['add', 'style', '--c', '[see] reads well', '--words', 'w']);
  e.ok(['add', 'owner note', '--for', 'owner', '--c', '[see] ok', '--words', 'w']);
  restCardTwo(e, '1,3');
  assert.match(e.ok(['next']), /B2 waits: card 2 waits for card 1/);
  assert.doesNotMatch(e.ok(['next']), /nothing else moves and the debt holds/);
}));

function landHere(e, card) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, `page ${card}.txt`, 'x\n', `page ${card}: work`);
  e.ok(['land', '--here', String(card), '--since', start]);
}

test('an area whose review debt is over twice the threshold gets no batch proposed and refuses a dispatch, and a card of another area still goes', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (let no = 1; no <= 3; no++) e.ok(['add', `page ${no}`, '--c', '[see] reads well', '--area', 'pages', '--words', 'w']);
  e.ok(['add', 'page 4', '--c', '[see] reads well', '--area', 'pages', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'footer', '--c', '[see] reads well', '--area', 'footer', '--tag', 'feature:work', '--words', 'w']);
  landHere(e, 1);
  assert.match(e.ok(['next']), /dispatch 4\b/, 'a debt of one card is not over twice the threshold');
  landHere(e, 2);
  assert.match(e.ok(['next']), /dispatch 4\b/, 'a debt of two cards is twice the threshold, not over it');
  landHere(e, 3);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /dispatch 4\b/, 'a debt of three cards is over twice the threshold: no batch is proposed in the area');
  assert.match(next, /dispatch 5\b/, 'a card of another area is still proposed');
  assert.match(e.run(['dispatch', '4']).all, /the review debt of area pages is over twice the threshold/);
  assert.match(e.ok(['dispatch', '5']), /^B\d+ open: /m);
}));

test("When no Ready card in the engine's tags can start and at least one of them waits behind a card in checking, the engine opens a debt review of what is landed, whatever the thresholds", withEnv({}, (e) => {
  landCardOne(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'style', '--c', '[see] reads well', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '2', '--after', '1', '--words', 'it waits for the page']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, '3.txt', 'z\n', '3: work');
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'B2.json'), JSON.stringify({ cards: { 3: { state: 'stuck', note: 'card 3 needs a decision from the lead' } } }));
  e.ok(['report', 'B2'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.ok(['_engine', '--once']), /V1 opened on the debt/);
}));
