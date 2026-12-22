import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';
import { branchesJson } from '../lib/tree.mjs';
import { localDay } from '../lib/util.mjs';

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
// a test that files cards with no agreed requirement behind them takes the board out of tracing first, so they are accepted as before
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt comes out.', '--c', '[run] a receipt prints', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '4', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
}

const modelOn = (e) => e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), ...words]);
const home = (e, no) => e.json(['show', String(no)]).home;

test('a card filed with the decision model on is placed in the tree as sifted, and a card cut from a requirement belongs to its branch', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  const out = e.older(['add', 'invoice totals round each line', '--plain', 'Invoice totals round each line.', '--c', '[see] ok']);
  assert.match(out, /^sifted, card 6: it belongs under requirement 2 \(0\.80\), "invoices add up" \(1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides\)$/m);
  assert.deepEqual(home(e, 6), { requirement: 2, top: 1, sub: 2, by: 'sifted', p: 0.8, behind: false });
  assert.match(e.ok(['show', '6']), /^place in the tree: no requirement behind it · the decision model reads it under requirement 2 \(invoices add up\), in the branch of 1 \(money is right\) \(0\.80\)$/m);
  const [call] = asked(e);
  assert.deepEqual(Object.keys(call.questions), ['c6']);
  assert.deepEqual(Object.keys(call.questions.c6.criteria), ['R2', 'R3', 'R5', 'none']);
  const sift = e.events().filter((x) => x.do === 'sift');
  assert.deepEqual(sift.map((x) => [x.task, x.step ?? null, x.tokens]), [['home', null, 1005], ['offer', 'criteria', 1005]], 'the place, then the offer of criteria under the likeliest branch');
  const placed = e.events().filter((x) => x.do === 'card.home');
  assert.equal(placed.length, 1);
  assert.equal(placed[0].p, 0.8);
  assert.equal(placed[0].sift, sift[0].id);

  const cut = e.older(['add', 'print the receipt footer', '--from', '3', '--c', '[see] ok', ...words]);
  assert.doesNotMatch(cut, /sifted/);
  assert.equal(asked(e).length, 2, 'a card cut from a requirement of the tree is not asked about');
  assert.deepEqual(home(e, 7), { requirement: 3, top: 1, sub: 3, by: 'came', behind: true, who: 'owner', confirmed: false, tense: 'builds' });
  assert.deepEqual(home(e, 2), { requirement: 2, top: 1, sub: 2, by: 'requirement' });
  assert.deepEqual(home(e, 1), { requirement: 1, top: 1, sub: null, by: 'requirement' });
}));

test('anybody puts a card under a requirement by hand, which is the link it came from and holds over the model\'s, and a card with no place is counted as no place yet', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  e.older(['add', 'invoice totals round each line', '--plain', 'Invoice totals round each line.', '--c', '[see] ok']);
  e.older(['add', 'print the receipt footer', '--from', '3', '--c', '[see] ok', ...words]);
  assert.match(e.older(['add', 'weather on the page', '--plain', 'Weather on the page.', '--c', '[see] ok']), /^sifted, card 8: it fits no branch \(0\.60\)/m);
  assert.equal(home(e, 8), null);
  assert.match(e.ok(['show', '8']), /^place in the tree: none yet \(.* home 8 <requirement>\)$/m);

  assert.match(e.ok(['home', '8', '5'], { env: { MINIONS_BY: 'w1' } }), /^card 8: requirement 5 \(doors open\), in the branch of 4 \(the shop opens\) · put under it by w1 · builds a change on its way$/m);
  assert.deepEqual(home(e, 8), { requirement: 5, top: 4, sub: 5, by: 'came', behind: true, who: 'w1', confirmed: true, tense: 'builds' });
  assert.deepEqual(e.json(['show', '8']).links.from, [5], 'home makes the link a card came from');
  e.ok(['home', '6', '3']);
  assert.deepEqual(home(e, 6), { requirement: 3, top: 1, sub: 3, by: 'came', behind: true, who: 'lead', confirmed: true, tense: 'builds' }, 'the hand moved what the model placed');
  assert.match(e.run(['home', '7', '2']).all, /card 7 came from requirement 3: it stands under it already; nothing is recorded\ndo: take that link back first: .*edit 7 --unfrom 3/);
  assert.match(e.run(['home', '7', '3']).all, /card 7 stands under requirement 3 already; nothing is recorded/);
  assert.match(e.run(['home', '2', '3']).all, /card 2 is a requirement of the tree: it is its own place; nothing is recorded/);
  assert.match(e.run(['home', '6', '7']).all, /card 7 is no requirement: a card is put under a requirement of the tree; nothing is recorded/);

  e.older(['add', 'weather again', '--plain', 'Weather again.', '--c', '[see] ok']);
  e.ok(['home', '--all', '--again']);
  const last = asked(e).at(-1);
  assert.deepEqual(Object.keys(last.questions), ['c9'], 'a card placed by hand is never asked about again');
  assert.deepEqual(home(e, 6).by, 'came');

  const b = e.json(['board']).branches;
  assert.deepEqual(b.tops.map((x) => [x.no, x.under, x.cards]), [[1, [2, 3], 5], [4, [5], 3]]);
  assert.deepEqual(b.subs.map((x) => [x.no, x.top, x.cards]), [[2, 1, 1], [3, 1, 3], [5, 4, 2]]);
  assert.equal(b.none.cards, 1, 'card 9 has no place yet');
}));

test('one command places every card with no place yet on a board that turned the decision model on later, and says what it took', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'invoice totals round each line', '--plain', 'Invoice totals round each line.', '--c', '[see] ok']);
  e.older(['add', 'a door that sticks', '--plain', 'A door that sticks.', '--c', '[see] ok']);
  e.older(['add', 'weather on the page', '--plain', 'Weather on the page.', '--c', '[see] ok']);
  assert.match(e.run(['home', '--all']).all, /the decision model is off on this board/);
  assert.equal(home(e, 6), null);
  modelOn(e);
  const out = e.ok(['home', '--all']);
  assert.match(out, /^sifted the place in the tree of 3 cards with no place yet: 2 under a branch, 1 fit no branch, 0 got no answer$/m);
  assert.match(out, /^it took 1 call, 1,005 tokens and [\d.]+ s; not proof: it creates, closes and changes nothing; the lead or the owner decides$/m);
  assert.deepEqual(home(e, 6), { requirement: 2, top: 1, sub: 2, by: 'sifted', p: 0.8, behind: false });
  assert.deepEqual(home(e, 7), { requirement: 5, top: 4, sub: 5, by: 'sifted', p: 0.8, behind: false });
  assert.match(e.ok(['home', '--all']), /^no card to ask about: the decision model read 1 card as fitting no branch before \(home --all --again asks again\)$/m);
  const json = e.json(['home', '--all', '--again']);
  assert.equal(json.asked, 1);
  assert.equal(json.none, 1);
  assert.equal(json.calls, 1);
  assert.equal(json.tokens, 1005);
}));

test('the first mend for a card the decision model reads as fitting no branch names no requirement to put it under, and one it reads under a requirement names that one', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  const none = e.older(['add', 'weather on the page', '--plain', 'Weather on the page.', '--c', '[see] ok']);
  assert.match(none, /^sifted, card 6: it fits no branch \(0\.60\)/m);
  assert.match(none, /^ {2}1\. put it under a requirement that already promises it: .* home 6 <requirement>$/m);
  const under = e.older(['add', 'doors lock at night', '--plain', 'Doors lock at night.', '--c', '[see] ok']);
  assert.match(under, /^sifted, card 7: it belongs under requirement 5 \(0\.80\), "doors open"/m);
  assert.match(under, /^ {2}1\. put it under a requirement that already promises it: .* home 7 5$/m);
}));

test('home --all is refused on a board whose tree has no branches yet', withEnv({}, (e) => {
  e.ok(['init', 'a shop', ...words]);
  modelOn(e);
  e.ok(['add', 'a lone requirement', '--kind', 'requirement', '--plain', 'One thing.', ...words]);
  e.ok(['add', 'a card', '--c', '[see] ok', ...words]);
  assert.equal(asked(e).length, 0, 'with no branch there is nothing to ask');
  assert.match(e.run(['home', '--all']).all, /the requirement tree has no branches yet: a branch is an agreed requirement that hangs under none and holds at least one agreed requirement; nothing is recorded/);
}));

test('home refuses a requirement that holds only others, is proposed, pruned, stale or retired, names up to three a card can stand under, and records nothing', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'a card under nothing', '--plain', 'A card under nothing.', '--c', '[see] ok']);
  const quiet = () => e.events().length;
  const refused = (req, why, near) => {
    const was = quiet();
    const r = e.run(['home', '6', String(req)]);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.all, new RegExp(`requirement ${req} ${why}: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; nothing is recorded`));
    if (near) assert.match(r.all, new RegExp(`do: put it under one of ${near}: .*home 6 ${near.match(/\d+/)[0]}`));
    else assert.doesNotMatch(r.all, /put it under one of/);
    assert.equal(quiet(), was, 'a refused home records nothing');
  };
  refused(1, 'only holds others: it has no criteria of its own', 'requirement 2 \\(invoices add up\\), requirement 3 \\(receipts come out\\), requirement 5 \\(doors open\\)');
  e.ok(['add', 'receipts print in colour', '--kind', 'requirement', '--from', '3', '--c', '[see] colour', '--plain', 'Receipts come out in colour.'], { env: { MINIONS_BY: 'w1' } });
  refused(7, 'is proposed, not agreed', 'requirement 3 \\(receipts come out\\), requirement 2 \\(invoices add up\\), requirement 5 \\(doors open\\)');
  e.ok(['prune', '--branch', '5', 'the doors', '--why', 'the shop has no doors', '--words', 'bez drzwi']);
  refused(5, 'is pruned', 'requirement 2 \\(invoices add up\\), requirement 3 \\(receipts come out\\)');
  e.ok(['edit', '1', '--plain', 'Money adds up to the cent.', ...words]);
  refused(2, 'is stale', null);
  e.ok(['add', 'the shop closes', '--kind', 'requirement', '--from', '4', '--plain', 'The shop closes.', '--c', '[see] it closes', ...words]);
  e.ok(['drop', '8', '--why', 'it never closes', ...words]);
  refused(8, 'is retired: it was dropped', null);
  assert.equal(home(e, 6), null);
}));

test('a card put under a requirement before its text is built builds a change on its way, and one put under it after restores the text in force', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'print the receipt', '--from', '3', '--done', ...words]);
  e.older(['add', 'the receipt prints the date', '--plain', 'The receipt prints the date.']);
  assert.match(e.ok(['home', '7', '3']), /^card 7: requirement 3 \(receipts come out\), in the branch of 1 \(money is right\) · put under it by lead · builds a change on its way$/m);
  e.ok(['accept', '7', ...words]);
  e.ok(['done', '7', '--note', 'built']);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', ...words]);
  e.ok(['probe', '3', '--test', 'fast', '--criterion', '1']);
  e.ok(['run', 'fast']);
  e.older(['add', 'the receipt prints twice', '--plain', 'The receipt prints twice.', '--kind', 'defect', '--c', '[see] once']);
  e.ok(['home', '8', '3'], { env: { MINIONS_BY: 'w2' } });
  assert.match(e.ok(['show', '8']), /^place in the tree: requirement 3 \(receipts come out\), in the branch of 1 \(money is right\) · put under it by w2 · restores a text in force$/m);
  assert.equal(home(e, 8).tense, 'restores');
  assert.equal(home(e, 7).tense, 'builds', 'a card put under it before it was proven builds the text');
  assert.match(e.ok(['show', '6']), /^place in the tree: requirement 3 \(receipts come out\), .* · it came from it, linked by owner · builds a change on its way$/m);
  assert.deepEqual(e.json(['show', '3']).links.to, [6, 7, 8], 'each card home put under it is among its cards');
}));

test('a card with only the decision model\'s place reads no requirement behind it in show, in lists and in the state, and that place still counts on the wall', withEnv({}, (e) => {
  tree(e);
  e.ok(['trace', 'out', ...words]);
  modelOn(e);
  e.ok(['add', 'invoice totals round each line', '--c', '[see] ok', '--tag', 'money', ...words]);
  e.ok(['add', 'print the receipt footer', '--from', '3', '--c', '[see] ok', '--tag', 'money', ...words]);
  assert.match(e.ok(['show', '6']), /^place in the tree: no requirement behind it · the decision model reads it under requirement 2/m);
  const list = e.ok(['list', 'cards']);
  assert.match(list, /^6 .*· ready · no requirement behind it$/m);
  assert.match(list, /^7 .*· ready$/m);
  assert.match(e.ok(['next']), /^cards: .*2 ready \(.*1 with no requirement behind it\)/m);
  assert.equal(e.json(['list', 'cards']).cards.find((c) => c.no === 6).home.behind, false);
  const b = e.json(['board']).branches;
  assert.deepEqual(b.subs.map((x) => [x.no, x.cards]), [[2, 2], [3, 2], [5, 1]], 'the model\'s place still counts card 6 under requirement 2');
}));

let seq = 0;
const extra = (b, e) => ({ id: `t.${++seq}`, n: b.n + seq, by: 'engine', ...e });
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const HOUR = 3600 * 1000;

test('the board\'s state counts each branch for each period: agent time and how much grew, per day, new and done, waiting, at work, red, and how its requirements are proven', withEnv({}, (e) => {
  tree(e);
  e.ok(['trace', 'out', ...words]);
  modelOn(e);
  e.ok(['add', 'invoice totals round each line', '--c', '[see] ok', '--area', 'money', ...words]);
  e.ok(['add', 'print the receipt footer', '--from', '3', '--c', '[see] ok', ...words]);
  e.ok(['add', 'invoice lines round twice', '--from', '6', '--c', '[see] ok', '--area', 'money', ...words]);
  e.ok(['add', 'call the bank', '--for', 'owner', '--plain', 'Call the bank about the invoices.', '--why', 'the invoices are wrong'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['done', '7', '--note', 'printed']);
  e.ok(['see', '7', '--note', 'looked at the footer', '--by', 'tester']);
  e.ok(['tick', '2', ...words]);
  wtOf(e.ok(['dispatch', '6', '8']));

  const state = e.json(['board']).branches;
  const sub = (no) => state.subs.find((x) => x.no === no);
  assert.equal(sub(2).waiting, 0);
  assert.equal(state.none.waiting, 1, 'the owner\'s own task waits on him outside the tree, whatever it is about');
  assert.equal(sub(3).periods.day.done, 1);
  assert.equal(sub(2).periods.day.new, 3, 'requirement 2 and cards 6 and 8 are new today in its branch');
  assert.deepEqual(state.tops.find((x) => x.no === 1).requirements, { test: 0, tick: 1, noTest: 1, notMet: 0, open: 0 });
  assert.deepEqual(state.tops.find((x) => x.no === 4).requirements, { test: 0, tick: 0, noTest: 0, notMet: 0, open: 1 });
  assert.deepEqual(Object.keys(state.periods), ['day', 'week', 'all']);

  const events = e.events();
  const batch = events.find((x) => x.do === 'batch.open');
  const b0 = fold(events);
  const more = [
    extra(b0, { do: 'agent.start', no: 1, at: ago(3 * 24 * HOUR), role: 'worker', ref: batch.id }),
    extra(b0, { do: 'agent.end', agent: 't.1', at: ago(3 * 24 * HOUR - 60000), secs: 40 }),
    extra(b0, { do: 'agent.start', no: 2, at: ago(2 * HOUR), role: 'worker', ref: batch.id }),
    extra(b0, { do: 'agent.end', agent: 't.3', at: ago(HOUR), secs: 100 }),
    extra(b0, { do: 'agent.start', no: 3, at: ago(60000), role: 'reviewer', ref: batch.id }),
    extra(b0, { do: 'run', no: 900, at: ago(HOUR), check: 'fast', batch: batch.id, exit: 1, expect: 'pass' }),
    extra(b0, { do: 'run', no: 901, at: ago(2 * 24 * HOUR), check: 'fast', batch: batch.id, exit: 1, expect: 'pass' }),
  ];
  const b = fold([...events, ...more]);
  const got = branchesJson(b);
  const two = got.subs.find((x) => x.no === 2);
  assert.deepEqual(two.atWork, ['A3']);
  assert.deepEqual([two.periods.day.secs, two.periods.day.grownSecs, two.periods.day.grown], [100, 50, 0.5], 'card 8 grew from card 6: half the time');
  assert.deepEqual([two.periods.week.secs, two.periods.all.secs], [140, 140]);
  assert.deepEqual(two.periods.week.perDay, [[localDay(new Date(Date.now() - 3 * 24 * HOUR + 60000)), 40], [localDay(new Date(Date.now() - HOUR)), 100]]);
  assert.deepEqual([two.periods.day.red, two.periods.week.red, two.periods.all.red], [1, 2, 2]);
  assert.equal(got.tops.find((x) => x.no === 1).periods.day.secs, 100, 'the top branch counts the time of every branch under it');
  assert.equal(got.subs.find((x) => x.no === 5).periods.all.secs, 0);
  assert.equal(got.none.periods.all.secs, 0);
}));

test('a requirement filed under a requirement it came from is not sent to the decision model: its place is that requirement\'s branch', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  e.ok(['add', 'payments clear', '--kind', 'requirement', '--from', '2', '--plain', 'Payments clear.'], { env: { MINIONS_BY: 'w1' } });
  assert.equal(asked(e).length, 0, 'a requirement that came from a requirement of the tree is not asked about');
  assert.equal(home(e, 6)?.requirement, 2, 'it hangs under the requirement it came from');
  assert.equal(home(e, 6)?.by, 'came');
  e.older(['add', 'weather on the page', '--plain', 'Weather on the page.', '--c', '[see] ok']);
  assert.equal(asked(e).length, 1, 'a card with no origin is still asked about');
  assert.deepEqual(Object.keys(asked(e)[0].questions), ['c7']);
}));

// refuses a call of more than four cards, and any call that holds a card named huge, for its size, as the decision model refuses a long input
const SIZED = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const big = Object.keys(req.questions).length > 4 || Object.values(req.questions).some((q) => /huge/.test(q.instructions));
if (big) { console.error('Input exceeds the token limit'); process.exit(1); }
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  if (!/^c\\d+$/.test(id)) continue;
  const choice = /invoice/i.test(q.instructions) ? 'R2' : 'none';
  answers[id] = { choice, probabilities: { [choice]: 0.8 } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

// answers every card with the first branch of the tree
const FIRST = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  const choice = Object.keys(q.criteria).find((k) => k !== 'none');
  answers[id] = { choice, probabilities: { [choice]: 0.8 } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

test('a call the decision model refuses for its size is split in halves, each half is asked again, and the summary says so', withEnv({}, (e) => {
  tree(e);
  for (let i = 1; i <= 10; i++) e.older(['add', `invoice line ${i} rounds`, '--plain', `Invoice line ${i} rounds.`, '--c', '[see] ok']);
  e.ok(['set', 'sift.cmd', script(e, 'sized.cjs', SIZED), ...words]);
  const out = e.ok(['home', '--all']);
  assert.match(out, /^sifted the place in the tree of 10 cards with no place yet: 10 under a branch, 0 fit no branch, 0 got no answer$/m);
  assert.match(out, /^it took 7 calls, 4,020 tokens and [\d.]+ s; not proof: it creates, closes and changes nothing; the lead or the owner decides$/m);
  assert.match(out, /^the decision model refused 3 calls for its size: they were split in halves and each half asked again$/m);
  assert.doesNotMatch(out, /alone for its size/);
  assert.deepEqual(asked(e).map((r) => Object.keys(r.questions).length), [10, 5, 3, 2, 5, 3, 2]);
  for (let no = 6; no <= 15; no++) assert.equal(home(e, no)?.requirement, 2, `card ${no} is placed under requirement 2`);
  const sifts = e.events().filter((x) => x.do === 'sift');
  assert.deepEqual(sifts.map((x) => [x.asked, x.refused ?? null]), [[10, 'size'], [5, 'size'], [3, null], [2, null], [5, 'size'], [3, null], [2, null]]);
}));

test('a card the decision model refuses alone for its size gets no answer, and the other cards of its call are placed', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'invoice line one rounds', '--plain', 'Invoice line one rounds.', '--c', '[see] ok']);
  e.older(['add', 'invoice line two rounds', '--plain', 'Invoice line two rounds.', '--c', '[see] ok']);
  e.older(['add', 'huge invoice of the year', '--plain', 'Huge invoice of the year.', '--c', '[see] ok']);
  e.ok(['set', 'sift.cmd', script(e, 'sized.cjs', SIZED), ...words]);
  const out = e.ok(['home', '--all']);
  assert.match(out, /^sifted the place in the tree of 3 cards with no place yet: 2 under a branch, 0 fit no branch, 1 got no answer \(the command ended with 1: Input exceeds the token limit\)$/m);
  assert.match(out, /^it took 3 calls, 1,005 tokens and [\d.]+ s; not proof/m);
  assert.match(out, /^the decision model refused 1 call for its size: it was split in halves and each half asked again$/m);
  assert.match(out, /^the decision model refused 1 card alone for its size: it got no answer$/m);
  assert.equal(home(e, 6)?.requirement, 2);
  assert.equal(home(e, 7)?.requirement, 2);
  assert.equal(home(e, 8), null, 'the card refused alone has no place');
}));

test('home --all says in its figures how many cards it placed, fit no branch, got no answer, and how many calls it halved or refused alone', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'invoice line one rounds', '--plain', 'Invoice line one rounds.', '--c', '[see] ok']);
  e.older(['add', 'invoice line two rounds', '--plain', 'Invoice line two rounds.', '--c', '[see] ok']);
  e.older(['add', 'huge invoice of the year', '--plain', 'Huge invoice of the year.', '--c', '[see] ok']);
  e.older(['add', 'weather on the page', '--plain', 'Weather on the page.', '--c', '[see] ok']);
  e.ok(['set', 'sift.cmd', script(e, 'sized.cjs', SIZED), ...words]);
  const { secs, ...json } = e.json(['home', '--all']);
  assert.equal(typeof secs, 'number');
  assert.deepEqual(json, { asked: 4, placed: 2, none: 1, unanswered: 1, left: 0, calls: 5, tokens: 2010, halved: 2, refusedAlone: 1 });
}));

test('a call names every branch in 200 characters at most, so 20 cards on a tree of 80 branches stay under 200,000 tokens', withEnv({}, (e) => {
  e.ok(['init', 'a shop', ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  for (let i = 1; i <= 80; i++) e.ok(['add', `branch ${i} ${'s'.repeat(500)}`, '--kind', 'requirement', '--from', '1', '--plain', `Branch ${i}.`, '--c', `[owner] branch ${i} holds`, ...words]);
  for (let i = 1; i <= 20; i++) e.older(['add', `invoice totals round line ${i}`, '--plain', `Invoice totals are right for line ${i}.`, '--c', '[see] ok']);
  e.ok(['set', 'sift.cmd', script(e, 'first.cjs', FIRST), ...words]);
  e.ok(['home', '--all']);
  const [call] = asked(e);
  assert.equal(Object.keys(call.questions).length, 20, 'the twenty cards are asked in one call');
  const criteria = Object.values(call.questions)[0].criteria;
  assert.equal(Object.keys(criteria).length, 81, 'each of the 80 branches, and none');
  assert.ok(Math.max(...Object.values(criteria).map((t) => t.length)) <= 200, 'a branch is named in 200 characters at most');
  assert.ok(JSON.stringify(call).length <= 800000, 'under 200,000 tokens, at four characters to a token');
}));

// a record an older tool wrote, appended to the record of older boards as the suite's other helpers append one
const older = (e, fields) => {
  const last = e.events().reduce((a, x) => (x.n > a.n ? x : a));
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), `${JSON.stringify({ id: `older.${last.n + 1}`, n: last.n + 1, at: last.at, by: 'lead', ...fields })}\n`);
};
const idOf = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === no).id;

test('a requirement a hand placed under the tree in a record an older tool wrote hangs under that requirement: a card goes under it, and requirements lists it in the branch where it was placed', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'payments clear', '--kind', 'requirement', '--plain', 'Payments clear.', '--c', '[see] a payment clears', ...words]);
  e.older(['add', 'a card', '--plain', 'A card.', '--c', '[see] ok']);
  older(e, { do: 'card.home', card: idOf(e, 6), home: idOf(e, 1), hand: true });
  assert.match(e.ok(['show', '6']), /^place in the tree: requirement 6 \(payments clear\), in the branch of 1 \(money is right\) · a requirement of the tree$/m);
  assert.match(e.ok(['home', '7', '6']), /^card 7: requirement 6 \(payments clear\), in the branch of 1 \(money is right\) · put under it by lead/m);
  assert.match(e.ok(['requirements']), /^ {2}6 · payments clear · requirement, agreed$/m);
  assert.deepEqual(e.json(['board']).branches.tops.find((x) => x.no === 1).under, [2, 3, 6]);
}));

test('a requirement outside the tree has no place in show, the decision model is not asked where it goes, and home refuses it as outside the tree, whichever record names a place for it', withEnv({}, (e) => {
  tree(e);
  modelOn(e);
  e.ok(['add', 'payments clear', '--kind', 'requirement', '--plain', 'Payments clear.', '--c', '[see] a payment clears', ...words]);
  assert.equal(asked(e).some((r) => 'c6' in r.questions), false, 'the decision model is not asked where a requirement goes');
  older(e, { do: 'card.home', card: idOf(e, 6), home: idOf(e, 2), p: 0.8 });
  assert.match(e.ok(['show', '6']), /^place in the tree: none, it is outside the tree \(minions edit 6 --from <requirement> hangs it under one\)$/m);
  e.older(['add', 'a card', '--plain', 'A card.', '--c', '[see] ok']);
  const was = e.events().length;
  assert.match(e.run(['home', '7', '6']).all, /requirement 6 is outside the tree: no branch holds it: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; nothing is recorded/);
  assert.equal(e.events().length, was, 'a refused home records nothing');
  assert.equal(home(e, 7), null);
}));
