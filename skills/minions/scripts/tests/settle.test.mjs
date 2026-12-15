import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, PATIENCE, PROCESSES, parts } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';
import { pidAlive } from '../lib/util.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';
import { watchEvents } from '../lib/watch.mjs';


function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}
// what the watch sends the lead's thread to decide, as kind and the card numbers of each matter
const matters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind !== 'wait').map((m) => [m.kind, m.cards.map((c) => c.no)]);
const decideEvents = (e) => watchEvents(libCtx(e)).filter((x) => x.event === 'decide');

const runner = (e, name, code) => `${script(e, name, code)} {prompt}`;
const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);
const moves = (e) => e.json(['next']).moves;

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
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

test('the engine raises no agent for what waits for whoever leads the board: each thing goes to the lead\'s thread as one decide event, none for ideas with a plain line, and a thing settled leaves it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'first idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'second idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['add', 'third idea', '--kind', 'idea', '--plain', 'You would see more.']);
  e.ok(['consider', '3', '--note', 'worth a look']);
  e.ok(['add', '--tag', 'feature:work', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  assert.deepEqual(e.json(['board']).waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2']], 'the ideas with a plain line are the owner\'s to accept or put away');
  assert.deepEqual(e.json(['board']).next.filter((x) => x.kind === 'lead'), [], 'no plan opens a lead call');
  tick(e);
  await settle(e);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'agent.start').length, 0, 'no agent is raised to decide one thing');
  assert.deepEqual(matters(e), [['tick', [4]], ['considering', [3]]]);
  const [tickEvent, considerEvent] = decideEvents(e);
  assert.match(tickEvent.line, /^tick · card 4 waits for the owner's tick on 1 criterion: you put it to the owner$/);
  assert.match(tickEvent.cmd, /minions ask .* --act "1 tick 4" --act "2 return 4" .*--card 4/);
  assert.match(considerEvent.line, /^considering · card 3 is in consideration: third idea: let it into Ready, send it back to ideas, defer or drop$/);
  assert.match(considerEvent.cmd, /minions accept 3 --words "<the owner's exact words>" {3}or {3}minions consider 3 --back/, 'an idea is taken in by his words');
  assert.equal(of(e, 'question').length, 0, 'the tool asks the owner nothing: the tick waits for the lead');
  e.ok(['ask', 'Does the new screen look right on your phone?', '--context', 'The screen changed.', '--option', 'yes => the card is done', '--option', 'no => it goes back', '--recommend', '1', '--because', 'only you can see it', '--nothing-waits', '--card', '4']);
  e.ok(['defer', '3', '--why', 'not now', '--line', 'The third idea waits for later.']);
  assert.deepEqual(matters(e), [], 'what the lead settled leaves the matters');
  assert.deepEqual(moves(e).filter((x) => x.settle), [], 'and is no move of the console');
  e.ok(['add', 'fourth idea', '--kind', 'idea', '--plain', 'You would keep your place.']);
  tick(e);
  assert.deepEqual(matters(e), [], 'an idea with a plain line goes to the owner, not to the lead');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['question', 'Q1'], ['idea', '1'], ['idea', '2'], ['idea', '5']]);
}));

test('an idea about work he commissioned raises no lead call: it waits for the session that leads the board, which next names, and the owner is not asked', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  assert.doesNotMatch(tick(e), /L\d|lead started/);
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length], [0, 0], 'no call and no question, however many rounds pass');
  assert.deepEqual(moves(e).filter((x) => x.settle), []);
  assert.deepEqual(moves(e).filter((x) => /in Ideas wait/.test(x.text)).map((x) => [x.text, x.cmd]), [['1 card in Ideas waits for the word of the session that leads the board or the owner\'s: 2', 'minions accept 2 --note "…"']]);
  assert.match(e.ok(['show', '2']), /^held by: the session that leads the board, whose word or the owner's lets it in$/m);
  assert.deepEqual(e.json(['owner']).waiting, []);
  e.ok(['drop', '2', '--why', 'not worth doing']);
  assert.deepEqual(moves(e).filter((x) => /in Ideas wait/.test(x.text)), []);
}));

test('without a lead runner the engine raises no call: next lists each thing as a move of the console; a question to the owner about it takes the move away, and his answer brings it back to be acted on; gate counts the tick all along', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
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
  setup(e);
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
  setup(e);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'look at it']);
  const considering = () => moves(e).filter((x) => x.settle === 'considering');
  assert.equal(considering().length, 1);
  e.ok(['ask', 'Should the list show a logo?', ...parts(), '--card', '1']);
  assert.equal(considering().length, 1, 'the question is about something else');
  e.ok(['ask', 'Should it go into Ready?', ...parts({ blocks: '1' })]);
  assert.equal(considering().length, 0);
}));

test('a tag\'s tick goes to the lead as one matter, whose command writes it up for the owner with --tag; once the question is written up it leaves the matters', withEnv({}, async (e) => {
  setup(e);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['add', 'one', '--c', 'it works', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--words', 'w']);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.deepEqual(matters(e), [['tick', []]]);
  const [d] = decideEvents(e);
  assert.match(d.line, /^tick · the tag rel waits for the owner's tick on "it ships": you put it to the owner$/);
  assert.match(d.cmd, /--act "1 tick tag:rel" .*--tag rel/);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  assert.deepEqual(matters(e), []);
}));

test('a no to a tag\'s tick, or an answer in free words, is acted on: the lead\'s matter names the card for what is missing, which the session that leads the board files; once that card is done the tag goes to the lead again', withEnv({}, async (e) => {
  setup(e);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['add', 'one', '--c', 'it works', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--words', 'w']);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts(), '--tag', 'rel']);
  e.ok(['answer', 'Q1', 'no, the export is missing', '--words', 'no, the export is missing']);
  const [first] = decideEvents(e);
  assert.match(first.line, /he answered Q1 "no, the export is missing": when that does not tick it, file a card for what he says is missing$/);
  assert.match(first.cmd, /minions add "<what is missing>" .*--tag rel --caused-by 1 .*--from Q1$/);
  e.ok(['add', 'the export', '--c', 'the export opens', '--tag', 'rel', '--caused-by', '1', '--plain', 'Without the export you cannot show the release to users.', '--from', 'Q1']);
  e.ok(['accept', '2', '--note', 'the export finishes the release he has not ticked']);
  assert.equal(e.json(['show', '2']).column, 'ready', 'the session takes the card in');
  assert.deepEqual(matters(e), [], 'the tag waits for that card, which is not done yet');
  e.ok(['done', '2', '--words', 'w']);
  const [again] = decideEvents(e);
  assert.match(again.line, /^tick · the tag rel waits for the owner's tick on "it ships": you put it to the owner$/, 'his answer to the earlier question was acted on already');
  assert.notEqual(again.key, first.key, 'a matter of its own, sent again');
}));

test('a free answer to a card\'s tick is acted on the same way: the session that leads the board files a card caused by the card, and its tick comes back once that card is done', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts(), '--card', '1']);
  e.ok(['answer', 'Q1', 'no, the list is empty', '--words', 'no, the list is empty']);
  const [first] = decideEvents(e);
  assert.match(first.line, /^tick · card 1 waits for the owner's tick on 1 criterion: you put it to the owner; he answered Q1 "no, the list is empty"/);
  assert.match(first.cmd, /--caused-by 1 .*--from Q1$/);
  e.ok(['add', 'the list', '--c', 'the list shows the export', '--caused-by', '1', '--plain', 'Without the list the screen is empty.', '--from', 'Q1']);
  e.ok(['accept', '2', '--note', 'the list finishes the screen he has not ticked']);
  assert.deepEqual(matters(e), [], 'the card\'s tick waits for the card it filed, which is not done yet');
  e.ok(['done', '2', '--words', 'w']);
  const [again] = decideEvents(e);
  assert.match(again.line, /^tick · card 1 waits for the owner's tick on 1 criterion: you put it to the owner$/);
}));

const NO = 'no, the list is empty';
const fileFrom = (e, move, extra = []) => {
  const from = move.cmd.match(/--from (Q\d+)$/)[1];
  e.ok(['add', 'the list', '--c', 'the list shows its rows', ...extra, '--caused-by', '1', '--plain', 'Without the list the screen is empty.', '--from', from]);
};

test('without a lead runner, words that do not tick a card or a tag offer the console a card to file; once filed, the question is not offered again until that card is done', withEnv({}, (e) => {
  setup(e);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  e.ok(['add', '--tag', 'feature:work', 'the new screen', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']);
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

const considering = (e) => matters(e).filter(([kind]) => kind === 'considering').map(([, cards]) => cards);

function tenOfATag(e) {
  e.ok(['tag', 'rel', '--title', 'Release 1', '--words', 'track it']);
  for (let i = 1; i <= 10; i++) e.ok(['add', `idea ${i}`, '--kind', 'idea', '--tag', 'rel', '--plain', 'You would wait less.']);
  e.ok(['consider', '1-10', '--note', 'planning the release with the owner']);
}

test('ten cards of one tag taken into consideration by a live console go to the lead as no matter; once the console is gone they go to it as one matter for all ten', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, async (e) => {
  setup(e);
  tenOfATag(e);
  tick(e);
  assert.deepEqual(considering(e), [], 'the console plans them with the owner');
  assert.match(e.ok(['show', '4']), /^held by: the session lead, which plans it with the owner, until it has left it alone for 30 min$/m);
  testClock.shift(29 * 60000);
  assert.deepEqual(considering(e), []);
  testClock.shift(2 * 60000);
  assert.deepEqual(considering(e), [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], 'left alone for stale minutes: one matter for the whole tag');
  assert.match(e.ok(['show', '4']), /^held by: the session that leads the board: a word on it after its analysis$/m);
  const [d] = decideEvents(e);
  assert.match(d.line, /^considering · 10 cards of the tag rel are in consideration: 1 2 3 4 5 6 …: let them into Ready, send them back to ideas, defer or drop$/);
  assert.match(d.cmd, /minions accept 1,2,3,4,5,6,7,8,9,10 --words "<the owner's exact words>"/);
  assert.equal(of(e, 'lead.open').length, 0);
}));

test('a card that an open question to the owner would accept goes to the lead as no matter; the cards it does not name are one matter', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'stale', '0', '--words', 'at once']);
  tenOfATag(e);
  e.ok(['ask', 'Should the first part go into work?', ...parts(), '--look', 'plan:rel', '--act', '1 accept 1-7']);
  assert.deepEqual(considering(e), [[8, 9, 10]]);
  e.ok(['ask', 'Should the rest go into work too?', ...parts(), '--act', '1 accept 8 9 10']);
  assert.deepEqual(considering(e), [], 'every card is named by an open question to the owner');
}));
