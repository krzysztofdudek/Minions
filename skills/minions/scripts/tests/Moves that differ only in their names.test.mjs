import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { groupMoves } from '../lib/moves.mjs';

const ctx = { cmd: (rest) => `minions ${rest}` };
const move = (text, cmd, extra = {}) => ({ text, cmd, ...extra });
const startContext = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;

test('moves that differ only in the batch they name print as one line with their count and the command that lists them', () => {
  const lines = groupMoves(ctx, [
    move('B12 came back: landing check red (R1)', 'minions show B12'),
    move('B13 came back: landing check red (R1)', 'minions show B13'),
    move('B14 came back: landing check red (R1)', 'minions show B14'),
  ]);
  assert.deepEqual(lines.map(({ text, cmd, count }) => ({ text, cmd, count })), [
    { text: 'B… came back: landing check red (R1) · 3 batches', cmd: 'minions list batches 12 13 14', count: 3 },
  ]);
});

test('moves that differ only in the question or the cards they name group too, and a single move keeps its own words', () => {
  const questions = groupMoves(ctx, [
    move('Q4 was answered with option 1 and its act was not done', 'minions answer Q4 --pick 1'),
    move('Q5 was answered with option 1 and its act was not done', 'minions answer Q5 --pick 1'),
  ]);
  assert.deepEqual(questions.map(({ text, cmd, count }) => ({ text, cmd, count })), [
    { text: 'Q… was answered with option 1 and its act was not done · 2 questions', cmd: 'minions list questions 4 5', count: 2 },
  ]);
  const cards = groupMoves(ctx, [
    move('card 3 stays in Ready: it needs vpn, which this machine cannot reach', 'minions reach vpn   (only where this machine reaches it)'),
    move('card 7 stays in Ready: it needs vpn, which this machine cannot reach', 'minions reach vpn   (only where this machine reaches it)'),
    move('cards 8 9 stay in Ready: they need vpn, which this machine cannot reach', 'minions reach vpn   (only where this machine reaches it)'),
  ]);
  assert.deepEqual(cards.map(({ text, cmd, count }) => ({ text, cmd, count })), [
    { text: 'card … stays in Ready: it needs vpn, which this machine cannot reach · 2 cards', cmd: 'minions list cards 3 7', count: 2 },
    { text: 'cards 8 9 stay in Ready: they need vpn, which this machine cannot reach', cmd: 'minions reach vpn   (only where this machine reaches it)', count: 1 },
  ]);
});

test('moves stay apart when they differ in anything but the number they name, or name more than one kind of thing, or name no number at all', () => {
  const apart = groupMoves(ctx, [
    move('B12 came back: landing check red (R1)', 'minions show B12'),
    move('B13 came back: landing check red (R2)', 'minions show B13'),
    move('B14 came back 2 times: landing check red (R1)', 'minions show B14'),
    move('B15 came back: landing check red (R1)', 'minions takeover B15 --worker <name>'),
    move('B16 came back: landing check red (R1)', 'minions show B16', { owner: true }),
    move('B17 waits: card 5 is not done yet', 'minions show B17'),
    move('B18 waits: card 5 is not done yet', 'minions show B18'),
    move('this board has no lead thread', 'minions watch thread here'),
    move('this board has no lead thread', 'minions watch thread here'),
  ]);
  assert.equal(apart.length, 9);
  assert.ok(apart.every((x) => x.count === 1));
});

test('cards that wait for the same machine print as one move on next and on the session start page, and the JSON still lists each move', withEnv({}, (e) => {
  e.ok(['init', 'ship the board', '--words', 'ship it']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (const area of ['one', 'two', 'three']) e.ok(['add', '--tag', 'feature:work', `a task in ${area}`, '--c', '[run] it works', '--needs', 'vpn', '--area', area, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a task for a lab', '--c', '[run] it works', '--needs', 'lab', '--area', 'four', '--words', 'w']);
  const same = /^\d+\. card … stays in Ready: it needs vpn, which this machine cannot reach · 3 cards +→ minions list cards 1 2 3$/m;
  const lab = /^\d+\. card \d+ stays in Ready: it needs lab, which this machine cannot reach +→ minions reach lab/m;
  const next = e.ok(['next']);
  assert.match(next, same);
  assert.match(next, lab);
  assert.match(startContext(e), same);
  assert.equal(e.json(['next']).moves.filter((m) => /stays in Ready: it needs vpn/.test(m.text)).length, 3);
}));

test('the command a group of moves names prints exactly the items it counts, and list takes numbers only of cards, batches and questions', withEnv({}, (e) => {
  e.ok(['init', 'ship the board', '--words', 'ship it']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (const area of ['one', 'two', 'three']) e.ok(['add', '--tag', 'feature:work', `a task in ${area}`, '--c', '[run] it works', '--needs', 'vpn', '--area', area, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a task for a lab', '--c', '[run] it works', '--needs', 'lab', '--area', 'four', '--words', 'w']);
  const command = e.ok(['next']).match(/^\d+\. card … stays in Ready: it needs vpn.* → (minions list cards [\d ]+)$/m)?.[1];
  assert.ok(command, 'the vpn cards print as one line with the command that lists them');
  const group = e.ok(command.split(' ').slice(1));
  assert.match(group, /a task in one/);
  assert.match(group, /a task in two/);
  assert.match(group, /a task in three/);
  assert.doesNotMatch(group, /a task for a lab/);
  const picked = e.ok(['list', 'cards', '2', '4']);
  assert.match(picked, /a task in two/);
  assert.match(picked, /a task for a lab/);
  assert.doesNotMatch(picked, /a task in one|a task in three/);
  assert.match(e.run(['list', 'decisions', '3']).err, /list decisions takes no numbers/);
  assert.match(e.run(['list', 'cards', 'x']).err, /list cards takes numbers, such as minions list cards 3 4/);
}));
