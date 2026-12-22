import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';

function landPage(e) {
  e.board('the goal', e.passing());
  const page = String(e.card('page', '[see] reads well'));
  const wt = wtOf(e.ok(['dispatch', page]));
  commitFile(wt, '1.txt', 'x\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.thing(page).column, 'checking');
  return page;
}

function restCard(e, card, waits) {
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, '2.txt', 'y\n', '2: work');
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'B2.json'), JSON.stringify({ cards: { [card]: { state: 'stuck', note: `card ${card} can be checked only once the cards it waits for are done` } } }));
  e.ok(['report', 'B2'], { cwd: wt });
  e.ok(['edit', card, '--after', waits, '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', 'it waits for the page']);
}

test('an idle board with debt over nothing opens no debt review, and the release gate still asks for it', withEnv({}, (e) => {
  landPage(e);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.doesNotMatch(e.ok(['next']), /the debt holds/);
  assert.doesNotMatch(e.round(), /opened on the debt/);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1);
  assert.match(gate.all, /debt 1 card/);
}));

test('a batch that rests only on a card the debt holds does not hold the debt review back: the next moves offer it, and the engine opens it', withEnv({}, (e) => {
  const page = landPage(e);
  const style = String(e.card('style', '[see] reads well'));
  restCard(e, style, page);
  assert.match(e.ok(['next']), new RegExp(`B2 waits: card ${style} waits for card ${page}`));
  assert.match(e.ok(['next']), /nothing else moves and the debt holds 1 card: review it so the board can finish\s+→ minions review --debt/);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.round(), /V1 opened on the debt/);
}));

test('a batch that also rests on a card the debt does not hold keeps the debt review waiting', withEnv({}, (e) => {
  const page = landPage(e);
  const style = String(e.card('style', '[see] reads well'));
  const note = e.matter('owner note', ['--for', 'owner', '--c', '[see] ok']);
  restCard(e, style, `${page},${note}`);
  assert.match(e.ok(['next']), new RegExp(`B2 waits: card ${style} waits for card ${page}`));
  assert.doesNotMatch(e.ok(['next']), /nothing else moves and the debt holds/);
}));

function landHere(e, card) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, `page ${card}.txt`, 'x\n', `page ${card}: work`);
  e.ok(['land', '--here', String(card), '--since', start]);
}

test('an area whose review debt is over twice the threshold gets no batch proposed and refuses a dispatch, and a card of another area still goes', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const pages = [1, 2, 3].map((n) => e.card(`page ${n}`, '[see] reads well', ['--area', 'pages']));
  const page4 = String(e.card('page 4', '[see] reads well', ['--area', 'pages', '--tag', 'feature:work']));
  const footer = String(e.card('footer', '[see] reads well', ['--area', 'footer', '--tag', 'feature:work']));
  const offers = (card) => new RegExp(`dispatch ${card}\\b`);
  landHere(e, pages[0]);
  assert.match(e.ok(['next']), offers(page4), 'a debt of one card is not over twice the threshold');
  landHere(e, pages[1]);
  assert.match(e.ok(['next']), offers(page4), 'a debt of two cards is twice the threshold, not over it');
  landHere(e, pages[2]);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, offers(page4), 'a debt of three cards is over twice the threshold: no batch is proposed in the area');
  assert.match(next, offers(footer), 'a card of another area is still proposed');
  assert.match(e.run(['dispatch', page4]).all, /the review debt of area pages is over twice the threshold/);
  assert.match(e.ok(['dispatch', footer]), /^B\d+ open: /m);
}));

test("When no Ready card in the engine's tags can start and at least one of them waits behind a card in checking, the engine opens a debt review of what is landed, whatever the thresholds", withEnv({}, (e) => {
  const page = landPage(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const style = String(e.card('style', '[see] reads well', ['--tag', 'feature:work']));
  const footer = String(e.card('footer'));
  e.ok(['edit', style, '--after', page, '--words', 'it waits for the page']);
  const wt = wtOf(e.ok(['dispatch', footer]));
  commitFile(wt, '3.txt', 'z\n', '3: work');
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'B2.json'), JSON.stringify({ cards: { [footer]: { state: 'stuck', note: `card ${footer} needs a decision from the lead` } } }));
  e.ok(['report', 'B2'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.round(), /V1 opened on the debt/);
}));
