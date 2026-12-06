import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, SCRIPT, PATIENCE, parts } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const S = JSON.stringify(SCRIPT);
const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\n`;
const LEAD_SEES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('lead', label, '--note', 'settled it');
`;
// a lead that writes the owner's tick up for him before it closes its call: a tick is closed only once it is written up
const LEAD_ASKS = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
if (label === 'L1') m('ask', 'Does the new screen look right on your phone?', '--context', 'The screen changed.', '--option', 'yes => the card is done', '--option', 'no => it goes back', '--recommend', '1', '--because', 'only you can see it', '--nothing-waits', '--card', '4');
m('lead', label, '--note', 'settled it');
`;
const DIES = `${HEAD}process.exit(1);\n`;

const runner = (e, name, code) => `${script(e, name, code)} {prompt}`;
const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);
const brief = (e, label) => fs.readFileSync(path.join(e.dir, '..', `brief-${label}.txt`), 'utf8');
const moves = (e) => e.json(['next']).moves;

function setup(e, lead) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  if (lead) e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', lead), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

async function settle(e) {
  const end = Date.now() + PATIENCE;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('with a lead runner the engine raises one lead call per thing and none for ideas with a plain line; the brief says what to decide and what to ask; a thing settled is not raised again', withEnv({}, async (e) => {
  setup(e, LEAD_ASKS);
  e.ok(['add', 'first idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'second idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['add', 'third idea', '--kind', 'idea', '--plain', 'You would see more.']);
  e.ok(['consider', '3', '--note', 'worth a look']);
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  assert.deepEqual(e.json(['board']).waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2']], 'the ideas with a plain line are the owner\'s to accept or put away');
  assert.deepEqual(e.json(['board']).next.filter((x) => x.kind === 'lead').map((x) => [x.cards, x.waits]), [[[4], null], [[3], null]]);
  const t = tick(e);
  assert.match(t, /L1 tick on 4/);
  assert.match(t, /L2 considering on 3/);
  assert.doesNotMatch(t, /ideas/);
  const opened = of(e, 'lead.open');
  assert.equal(opened.length, 2);
  await settle(e);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 2, 'no thing is raised again after its lead settled it');
  assert.deepEqual(['L1', 'L2'].map((l) => e.json(['show', l]).state), ['closed', 'closed']);
  assert.match(brief(e, 'L2'), /^When the cards were proposed without the owner/m);
  assert.doesNotMatch(brief(e, 'L1'), /^When the cards were proposed without the owner/m);
  assert.match(brief(e, 'L1'), /^Card 4 \(the new screen\) is done, and 1 criterion of the owner waits for his tick: "it looks right on the phone"\.$/m);
  assert.match(brief(e, 'L1'), /--nothing-waits --card 4 --look <card>\/<exhibit>/);
  assert.match(brief(e, 'L2'), /^Card 3 \(third idea\) is in consideration: taken in by lead at .*: worth a look\. For the owner: You would see more\.$/m);
  assert.equal(of(e, 'question').length, 1, 'the lead wrote the owner\'s tick up, and asked nothing else');
  assert.deepEqual(moves(e).filter((x) => x.settle), [], 'what a lead settled is no move of the console');

  e.ok(['add', 'fourth idea', '--kind', 'idea', '--plain', 'You would keep your place.']);
  assert.doesNotMatch(tick(e), /ideas/, 'an idea with a plain line goes to the owner: no lead call is raised for it');
  assert.equal(of(e, 'lead.open').length, 2);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['question', 'Q1'], ['idea', '1'], ['idea', '2'], ['idea', '5']]);
}));

test('a lead that ends as often as attempts allows without settling leaves the move with the console: next lists it, the owner is asked nothing; once it no longer waits the engine closes the call', withEnv({}, async (e) => {
  setup(e, DIES);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  assert.match(tick(e), /L1 ideas\n.*A1 lead lead started on L1/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const held = moves(e).filter((x) => x.settle);
  fs.rmSync(server);
  assert.deepEqual(held, [], 'while the lead works on it, the engine holds the move');
  await settle(e);
  assert.match(tick(e), /A2 lead lead started on L1/);
  await settle(e);
  assert.doesNotMatch(tick(e), /started|Q\d/);
  assert.equal(of(e, 'lead.open').length, 1);
  assert.equal(of(e, 'question').length, 0, 'the tool asks the owner nothing by itself');
  assert.deepEqual(e.json(['owner']).waiting, []);
  const st = e.json(['board']);
  assert.equal(st.board.engine.waitsOnOwner, 0);
  assert.deepEqual(st.next.filter((x) => x.kind === 'lead').map((x) => [x.label, x.waits]), [['L1', 'whoever leads the board']]);
  assert.deepEqual(st.settle.map((x) => [x.kind, x.cards, x.lead, x.console]), [['ideas', [2], 'L1', true]]);
  assert.match(e.ok(['next']), /^1\. 1 idea waits for a word: 2: settle it, or write it up for the owner → minions ask .* --blocks 2$/m);
  e.ok(['drop', '2', '--why', 'not worth doing']);
  assert.match(tick(e), /L1 closed: what it was raised for no longer waits/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(moves(e).filter((x) => x.settle), []);
}));

test('without a lead runner the engine raises no call: next lists each thing as a move of the console; a question to the owner about it takes the move away, and his answer brings it back to be acted on; gate counts the tick all along', withEnv({}, (e) => {
  setup(e, null);
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  assert.doesNotMatch(tick(e), /L\d/);
  assert.equal(of(e, 'lead.open').length, 0);
  const move = () => moves(e).filter((x) => x.settle).map((x) => x.text);
  assert.deepEqual(move(), ['card 1 waits for the owner\'s tick on 1 criterion: settle it, or write it up for the owner']);
  assert.equal(e.run(['next', '--check']).code, 0);
  assert.match(e.run(['gate']).out, /^not ready: .*1 tick waiting/m);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts(), '--card', '1']);
  assert.deepEqual(move(), [], 'written up for the owner: no move of the console');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  assert.match(e.run(['gate']).out, /^not ready: .*1 tick waiting/m);
  e.ok(['answer', 'Q1', 'yes, it does', '--words', 'yes, it does']);
  assert.deepEqual(move(), ['card 1: the owner answered Q1 "yes, it does"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done', 'card 1 waits for the owner\'s tick on 1 criterion: settle it, or write it up for the owner'], 'his answer is acted on');
  e.ok(['tick', '1', '--words', 'yes, it does']);
  assert.deepEqual(move(), []);
  assert.doesNotMatch(e.run(['gate']).out, /tick waiting/);
}));

test('a tag waits for the owner\'s tick only once its cards are done; written up with --tag it is no move, his answer brings it back, his tick ends it', withEnv({}, (e) => {
  setup(e, null);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['add', 'one', '--c', 'it works', '--tag', 'rel', '--words', 'w']);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  assert.deepEqual(ticks(), [], 'its card is not finished yet');
  e.ok(['done', '1', '--words', 'w']);
  const [move] = ticks();
  assert.match(move.cmd, /--nothing-waits --tag rel /);
  assert.match(e.run(['ask', 'Does it ship?', ...parts(), '--tag', 'nope']).all, /there is no tag nope/);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  assert.deepEqual(ticks(), [], 'written up for the owner');
  e.ok(['answer', 'Q1', 'yes, it ships', '--words', 'yes, it ships']);
  assert.deepEqual(ticks().map((x) => x.text), ['the tag rel: the owner answered Q1 "yes, it ships"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done', move.text], 'his answer is acted on');
  e.ok(['tick', 'rel', '--words', 'yes, it ships']);
  assert.deepEqual(ticks(), []);
}));

test('a question on a card in consideration that does not hold it leaves the card a move; one that holds it takes the move away', withEnv({}, (e) => {
  setup(e, null);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'look at it']);
  const considering = () => moves(e).filter((x) => x.settle === 'considering');
  assert.equal(considering().length, 1);
  e.ok(['ask', 'Should the list show a logo?', ...parts(), '--card', '1']);
  assert.equal(considering().length, 1, 'the question is about something else');
  e.ok(['ask', 'Should it go into Ready?', ...parts({ blocks: '1' })]);
  assert.equal(considering().length, 0);
}));

test('a lead raised for a tag tick writes it up with --tag; closing the call while the tick still waits is refused, and once the question is written up it closes', withEnv({}, async (e) => {
  const REFUSES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('lead', label, '--note', 'nothing to do');
`;
  setup(e, REFUSES);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['add', 'one', '--c', 'it works', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--words', 'w']);
  assert.match(tick(e), /L1 tick\n/);
  await settle(e);
  const lead = brief(e, 'L1');
  assert.match(lead, /^The tag rel is open, and 1 criterion of the owner waits for his tick: "it ships"\.$/m);
  assert.match(lead, /--nothing-waits --tag rel --look <card>\/<exhibit>/);
  assert.doesNotMatch(lead, /^Decide it yourself when it is technical/m, 'the owner\'s tick is not the lead\'s to decide');
  assert.equal(e.json(['show', 'L1']).state, 'open', 'the close the lead tried was refused');
  const refused = e.run(['lead', 'L1', '--note', 'nothing to do']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /L1 waits for the owner's tick on the tag rel/);
  assert.match(refused.all, /nothing is recorded/);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  assert.match(e.ok(['lead', 'L1', '--note', 'the owner is asked about the tick']), /^L1 closed: /m);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));

test('a no to a tag\'s tick, or an answer in free words, is acted on: the lead files a card for what is missing and closes its call with it; once that card is done the owner is asked about the tag again', withEnv({}, async (e) => {
  const FILES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
if (label === 'L1') {
m('add', 'the export', '--c', 'the export opens', '--tag', 'rel', '--caused-by', '1', '--plain', 'Without the export you cannot show the release to users.');
m('accept', '2', '--note', 'the export finishes the release he has not ticked');
m('lead', label, '--note', 'filed the export he says is missing', '--made', '2');
} else m('lead', label, '--note', 'nothing to do');
`;
  setup(e, FILES);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['add', 'one', '--c', 'it works', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--words', 'w']);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  e.ok(['answer', 'Q1', 'no, the export is missing', '--words', 'no, the export is missing']);
  assert.match(tick(e), /L1 tick\n/);
  await settle(e);
  const first = brief(e, 'L1');
  assert.match(first, /The owner answered Q1 about it: "no, the export is missing"; act on what he said\./);
  assert.match(first, /add "<what is missing>" --c "<what he can check>" --tag rel/);
  assert.equal(e.json(['show', 'L1']).state, 'closed', 'the call closed with the card it filed for his answer');
  assert.equal(e.json(['show', '2']).column, 'ready', 'the card finishes work he commissioned, so it goes into Ready');
  assert.deepEqual(moves(e).filter((x) => x.settle), [], 'the tag waits for that card, which is not done yet');
  e.ok(['done', '2', '--words', 'w']);
  assert.match(tick(e), /L2 tick\n/, 'once that card is done, the owner is asked about the tag again');
  await settle(e);
  const again = brief(e, 'L2');
  assert.match(again, /^The tag rel is open, and 1 criterion of the owner waits for his tick: "it ships"\.$/m);
  assert.doesNotMatch(again, /act on what he said/, 'his answer to the earlier question was acted on already');
}));

test('a free answer to a card\'s tick is acted on the same way: the lead files a card caused by the card, and its tick comes back once that card is done', withEnv({}, async (e) => {
  const FILES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
if (label === 'L1') {
m('add', 'the list', '--c', 'the list shows the export', '--caused-by', '1', '--plain', 'Without the list the screen is empty.');
m('accept', '2', '--note', 'the list finishes the screen he has not ticked');
m('lead', label, '--note', 'filed the list he says is missing', '--made', '2');
} else m('lead', label, '--note', 'nothing to do');
`;
  setup(e, FILES);
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts(), '--card', '1']);
  e.ok(['answer', 'Q1', 'no, the list is empty', '--words', 'no, the list is empty']);
  assert.match(tick(e), /L1 tick on 1/);
  await settle(e);
  const first = brief(e, 'L1');
  assert.match(first, /The owner answered Q1 about it: "no, the list is empty"; act on what he said\./);
  assert.match(first, /add "<what is missing>" --c "<what he can check>" --caused-by 1 --plain/);
  assert.equal(e.json(['show', 'L1']).state, 'closed', 'the call closed with the card it filed for his answer');
  assert.deepEqual(moves(e).filter((x) => x.settle), [], 'the card\'s tick waits for the card it filed, which is not done yet');
  e.ok(['done', '2', '--words', 'w']);
  assert.match(tick(e), /L2 tick on 1/, 'once that card is done, the owner is asked about the card again');
  await settle(e);
  const again = brief(e, 'L2');
  assert.match(again, /^Card 1 \(the new screen\) is done, and 1 criterion of the owner waits for his tick: "it looks right on the phone"\.$/m);
  assert.doesNotMatch(again, /act on what he said/);
}));

const NO = 'no, the list is empty';
const fileFrom = (e, move, extra = []) => {
  const from = move.cmd.match(/--from (Q\d+)$/)[1];
  e.ok(['add', 'the list', '--c', 'the list shows its rows', ...extra, '--caused-by', '1', '--plain', 'Without the list the screen is empty.', '--from', from]);
};

test('without a lead runner, words that do not tick a card or a tag offer the console a card to file; once filed, the question is not offered again until that card is done', withEnv({}, (e) => {
  setup(e, null);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  const [ask] = ticks();
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts(), '--card', '1']);
  e.ok(['answer', 'Q1', NO, '--words', NO]);
  const [file, again] = ticks();
  assert.match(file.text, /the owner answered Q1 "no, the list is empty"; when that does not tick it, file a card/);
  assert.match(file.cmd, /add "<what is missing>" --c "<what he can check>" --caused-by 1 --plain "[^"]+" --from Q1$/);
  assert.equal(again.text, ask.text);
  fileFrom(e, file);
  assert.deepEqual(ticks(), [], 'the tick waits for the card, also while it is an idea');
  e.ok(['accept', '2', '--note', 'it finishes the screen he has not ticked']);
  assert.deepEqual(ticks(), [], 'the tick waits for the card in Ready');
  e.ok(['done', '2', '--words', 'w']);
  assert.deepEqual(ticks().map((x) => x.text), [ask.text], 'he is asked again, and his earlier answer is acted on already');
  e.ok(['ask', 'Does the new screen look right now?', ...parts(), '--card', '1']);
  e.ok(['answer', 'Q2', 'no, the button is gone', '--words', 'no, the button is gone']);
  assert.match(ticks()[0].cmd, /--from Q2$/, 'a second no is a new answer to act on');
  e.ok(['tick', '1', '--words', 'fine after all']);
  assert.deepEqual(ticks(), []);

  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['edit', '1', '--tag', 'rel', '--words', 'w']);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  e.ok(['answer', 'Q3', NO, '--words', NO]);
  const [missing] = ticks();
  assert.match(missing.cmd, /--tag rel --caused-by 1 --plain "[^"]+" --from Q3$/);
  fileFrom(e, missing, ['--again']);
  assert.deepEqual(ticks(), [], 'the tag waits for the card, whether or not it carries the tag');
  e.ok(['accept', '3', '--note', 'it finishes the release he has not ticked']);
  e.ok(['done', '3', '--words', 'w']);
  assert.equal(ticks().length, 1);
}));

test('a tick the console took over from a lead that gave up comes back to a lead once the card filed for his answer is done', withEnv({}, async (e) => {
  setup(e, DIES);
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts(), '--card', '1']);
  e.ok(['answer', 'Q1', NO, '--words', NO]);
  assert.match(tick(e), /L1 tick on 1/);
  await settle(e);
  tick(e);
  const [file] = moves(e).filter((x) => x.settle === 'tick');
  fileFrom(e, file);
  e.ok(['accept', '2', '--note', 'it finishes the screen he has not ticked']);
  e.ok(['edit', '2', '--for', 'owner', '--words', 'w']);
  assert.match(tick(e), /L1 closed: what it was raised for no longer waits/);
  e.ok(['done', '2', '--words', 'w']);
  assert.match(tick(e), /L2 tick on 1/);
  await settle(e);
}));
