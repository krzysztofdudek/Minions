import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const numberOf = (out) => out.match(/^(\d+) /m)[1];

// reads a part of a card as beyond its requirement when it speaks of the weather, at the share kept in p.txt beside it (0.9 when there is none);
// any other question gets its first answer. Every request is kept in asked.jsonl
const MODEL = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const pFile = path.join(__dirname, 'p.txt');
const p = fs.existsSync(pFile) ? Number(fs.readFileSync(pFile, 'utf8')) : 0.9;
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  if ('inside' in q.criteria) {
    const out = /weather/i.test(q.instructions);
    answers[id] = out ? { choice: 'beyond', probabilities: { beyond: p, against: 0, inside: Math.round((1 - p) * 100) / 100 } } : { choice: 'inside', probabilities: { inside: 0.95, beyond: 0.03, against: 0.02 } };
  } else {
    const choice = Object.keys(q.criteria)[0];
    answers[id] = { choice, probabilities: { [choice]: 0.9 } };
  }
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 1 } }));
`;

const DOWN = 'process.stderr.write("the model is down\\n"); process.exit(1);';

const model = (e) => script(e, 'model.cjs', MODEL);
const down = (e) => script(e, 'down.cjs', DOWN);
const readings = (e) => e.events().filter((x) => x.do === 'sift' && x.task === 'within');
const column = (e, no) => e.json(['show', String(no)]).column;
const opened = (e) => e.events().filter((x) => x.do === 'batch.open');
const idOf = (e, no) => e.events().find((x) => x.do === 'card.add' && String(x.no) === String(no)).id;

// requirement 1 is the shop; requirement 2, under it, promises that every invoice total adds up
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
}

test('with the decision model on, a card it reads as promising beyond its requirement at or above the threshold is refused by accept and dispatch and passed over by the engine, with the part named; an edit asks again, and a card read within then passes', withEnv({}, (e) => {
  tree(e);
  e.ok(['set', 'sift.cmd', model(e), ...words]);
  e.ok(['set', 'engine.tags', 'work', ...words]);

  const idea = numberOf(e.older(['add', 'invoices show the weather', '--kind', 'idea', '--from', '2', '--tag', 'work', '--c', '[see] each invoice shows the weather of its day', '--plain', 'Invoices show more.']));
  const refused = e.run(['accept', idea, ...words]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, new RegExp(`idea ${idea} promises what requirement 2 does not, as the decision model reads it at or above 0\\.7 \\(sift\\.beyond\\): criterion 1 \\("each invoice shows the weather of its day"\\) beyond requirement 2 \\(0\\.90\\)`));
  assert.match(refused.all, /only the decision model's reading is recorded/);
  assert.match(refused.all, new RegExp(`2\\. bring the change to the requirement it needs with it, which the owner's yes agrees with the card: .*edit 2 --add-c "<criterion>" --with ${idea}`));
  assert.equal(column(e, idea), 'ideas', 'the owner\'s words do not take it in either');

  const edited = e.ok(['edit', idea, '--replace-c', '[see] each invoice total adds up to its lines']);
  assert.match(edited, new RegExp(`^read again by the decision model: card ${idea} stays within requirement 2 now, so the door lets it pass$`, 'm'));
  assert.match(owner(e, ['accept', idea]), new RegExp(`^accepted ${idea}: ready`, 'm'), 'read within, the same accept takes it in');

  // taken in at filing by his words, before anything read it: the hand-out reads it
  const ready = numberOf(e.older(['add', 'the weather on the receipt', '--from', '2', '--tag', 'work', '--c', '[see] the receipt names the weather', '--plain', 'Something more on it.', ...words]));
  assert.equal(column(e, ready), 'ready');
  const before = readings(e).length;
  const out = e.run(['dispatch', ready]);
  assert.equal(out.code, 1, out.all);
  assert.match(out.all, new RegExp(`card ${ready} promises what requirement 2 does not, .*criterion 1 \\("the receipt names the weather"\\) beyond requirement 2 \\(0\\.90\\).*: it stays in Ready`));
  assert.equal(readings(e).length, before + 1, 'one reading');
  assert.equal(opened(e).length, 0);
  assert.match(e.ok(['show', ready]), /^blocked by: the decision model, which reads it beyond its requirement: criterion 1 \("the receipt names the weather"\) beyond requirement 2 \(0\.90\)$/m);
  assert.match(e.ok(['show', ready]), /^read against requirement 2 by the decision model: 1 part beyond or against at 0\.7 or more, held out of work until an edit fits it/m);
  assert.equal(e.run(['dispatch', ready]).code, 1);
  assert.equal(readings(e).length, before + 1, 'a reading kept for the texts as they stand is not asked again');

  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['_engine', '--once']);
  const handed = opened(e).flatMap((x) => x.cards);
  assert.ok(handed.includes(idOf(e, idea)), 'the card read within goes out');
  assert.ok(!handed.includes(idOf(e, ready)), 'the card read beyond stays in Ready');
  assert.equal(column(e, ready), 'ready');
}));

test('a card with no agreed requirement behind it is taken into work by nobody, the owner\'s words included, and goes out to nobody; the requirement he files with it lets his one yes take both in', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  const early = numberOf(owner(e, ['add', 'a weather widget', '--c', '[see] weather', '--plain', 'Weather.']));
  assert.equal(column(e, early), 'ready', 'a board with no tree does not trace its work');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '2', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);

  const before = e.events().length;
  const refusedAdd = e.older(['add', 'a clock in the corner', '--c', '[see] a clock', '--plain', 'A clock.', '--words', 'tak'], { fails: true });
  assert.equal(refusedAdd.code, 1, refusedAdd.all);
  assert.match(refusedAdd.all, /a task with no agreed requirement behind it is taken in by nobody, the owner's words included: work enters Ready only under a requirement it builds or keeps; nothing is recorded/);
  assert.equal(e.events().length, before, 'his words at filing take in no card with nothing behind it');
  const filed = e.older(['add', 'a clock in the corner', '--c', '[see] a clock', '--plain', 'A clock.']);
  const clock = numberOf(filed);
  assert.match(filed, new RegExp(`^${clock} ideas, held: the owner's accept is refused until an agreed requirement stands behind it$`, 'm'));
  const refused = e.run(['accept', clock, ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, new RegExp(`card ${clock} has no agreed requirement behind it: work enters Ready only under a requirement it builds or keeps; nothing is recorded`));
  assert.equal(column(e, clock), 'ideas');

  const out = e.run(['dispatch', early]);
  assert.equal(out.code, 1, out.all);
  assert.match(out.all, new RegExp(`card ${early} has no agreed requirement behind it: .*; the owner's words alone take no card there: it stays in Ready; nothing is recorded`));
  assert.match(e.ok(['show', early]), /^blocked by: no agreed requirement behind it$/m);
  assert.doesNotMatch(e.json(['next']).moves.map((m) => m.cmd ?? '').join('\n'), new RegExp(`dispatch ${early}\\b`));

  const req = numberOf(e.ok(['add', 'the corner shows the time', '--kind', 'requirement', '--from', '2', '--plain', 'The time shows.', '--c', '[see] a clock shows the time', '--with', clock]));
  const both = owner(e, ['accept', clock]);
  assert.match(both, new RegExp(`^accepted ${clock} ${req}: ready, agreed`, 'm'), 'his one yes agrees the requirement he filed with it and takes the card in');
  e.ok(['home', early, '3']);
  assert.doesNotMatch(e.ok(['show', early]), /^blocked by:/m, 'put under a requirement, it may go out');
}));

test('the threshold is a setting with a default of 0.7; a model that gives no answer leaves the card waiting with its reason and it is asked again at the next round; a board with no decision model works as before', withEnv({}, (e) => {
  tree(e);
  assert.equal(e.json(['config'])['sift.beyond'], 0.7);
  assert.match(e.run(['set', 'sift.beyond', '1.5', ...words]).all, /sift\.beyond is a number from 0 to 1/);
  const free = numberOf(e.older(['add', 'the weather in the footer', '--from', '2', '--c', '[see] the footer names the weather', '--plain', 'Something more on it.', ...words]));
  const card = numberOf(e.older(['add', 'the weather on the invoice', '--from', '2', '--tag', 'work', '--c', '[see] the invoice names the weather', '--plain', 'Something more on it.', ...words]));
  assert.match(e.ok(['dispatch', free]), /^B1 open/m, 'a board with no decision model set dispatches as before');
  assert.equal(e.events().filter((x) => x.do === 'sift').length, 0, 'and asks nothing');

  e.ok(['set', 'engine.tags', 'work', ...words]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['set', 'sift.cmd', down(e), ...words]);
  const out = e.run(['dispatch', card]);
  assert.equal(out.code, 1, out.all);
  assert.match(out.all, new RegExp(`card ${card} waits for the decision model to read it against requirement 2, and it gave no answer: the command ended with 1: the model is down; it is asked again at the next accept, dispatch or round: it stays in Ready`));
  assert.equal(readings(e).length, 1);
  e.ok(['engine', 'on', ...words]);
  e.ok(['_engine', '--once']);
  assert.equal(readings(e).length, 2, 'the next round asks again');
  assert.equal(opened(e).length, 1, 'with no answer the card waits');
  assert.match(e.ok(['show', card]), /^read against requirement 2 by the decision model: no answer \(the command ended with 1: the model is down\)/m);
  e.ok(['engine', 'off', ...words]);

  e.ok(['set', 'sift.cmd', model(e), ...words]);
  fs.writeFileSync(path.join(e.base, 'scripts', 'p.txt'), '0.6');
  e.ok(['set', 'sift.beyond', '0.65', ...words]);
  assert.match(e.ok(['dispatch', card]), /^B2 open/m, 'read at 0.6, under the threshold of 0.65: it goes out');
}));

test('at a release, every card of its tag that went into work is read the same way, and the gate names each card read beyond its requirement', withEnv({}, (e) => {
  tree(e);
  const inside = numberOf(e.older(['add', 'invoice totals', '--from', '2', '--tag', 'release:1.0.0', '--c', '[see] each total adds up', '--plain', 'Totals.', ...words]));
  const beyond = numberOf(e.older(['add', 'the weather on the invoice', '--from', '2', '--tag', 'release:1.0.0', '--c', '[see] the invoice names the weather', '--plain', 'Something more on it.', ...words]));
  const other = numberOf(e.older(['add', 'the weather in the footer', '--from', '2', '--tag', 'release:2.0.0', '--c', '[see] the footer names the weather', '--plain', 'Something more on it.', ...words]));
  e.ok(['set', 'sift.cmd', model(e), ...words]);
  const g = e.run(['gate', '--tag', 'release:1.0.0']);
  assert.match(g.out, new RegExp(`^beyond its requirement as the decision model reads it at 0\\.7 or more \\(sift\\.beyond\\), holding nothing: ${beyond} \\(criterion 1 \\("the invoice names the weather"\\) beyond requirement 2 \\(0\\.90\\)\\)$`, 'm'));
  const read = readings(e).map((x) => x.on);
  assert.ok(read.includes(idOf(e, inside)) && read.includes(idOf(e, beyond)), 'every card of the tag is read');
  assert.ok(!read.includes(idOf(e, other)), 'a card of another tag is not');
  e.run(['gate', '--tag', 'release:1.0.0']);
  assert.equal(readings(e).length, read.length, 'a reading kept for the texts as they stand is not asked again');
}));
