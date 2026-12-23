import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, parts } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { leadMatters } from '../../lib/matters.mjs';
import { watchEvents } from '../../lib/watch.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}
// what the watch sends the lead's thread to decide, as kind and the card numbers of each matter
const matters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind !== 'wait').map((m) => [m.kind, m.cards.map((c) => c.no)]);
const decideEvents = (e) => watchEvents(libCtx(e)).filter((x) => x.event === 'decide');

const runner = (e, name, code) => `${script(e, name, code)} {prompt}`;
const tick = (e) => e.round();
const moves = (e) => e.json(['next']).moves;
const agents = (e) => e.json(['list', 'agents']).agents;
const leadCalls = (e) => agents(e).filter((a) => a.label.startsWith('L'));
const questions = (e) => e.json(['list', 'questions']).questions;

function setup(e) {
  e.board('the goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

test("the engine raises no agent for what waits for whoever leads the board: each thing goes to the lead's thread as one decide event, none for ideas with a plain line, and a thing settled leaves it", withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'first idea', '--kind', 'idea', '--result', 'record', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'second idea', '--kind', 'idea', '--result', 'record', '--plain', 'You would wait less.']);
  e.ok(['add', 'third idea', '--kind', 'idea', '--result', 'record', '--plain', 'You would see more.']);
  const screen = e.card('the new screen', '[owner] it looks right on the phone', ['--tag', 'feature:work', '--done', '--words', 'w']);
  assert.deepEqual(e.state().waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2'], ['idea', '3']], 'the ideas with a plain line are the owner\'s to accept or put away');
  assert.deepEqual(e.state().next.filter((x) => x.kind === 'lead'), [], 'no plan opens a lead call');
  tick(e);
  assert.equal(leadCalls(e).length, 0);
  assert.equal(agents(e).length, 0, 'no agent is raised to decide one thing');
  assert.deepEqual(matters(e), [['tick', [screen]]]);
  const [tickEvent] = decideEvents(e);
  assert.match(tickEvent.line, new RegExp(`^tick · card ${screen} waits for the owner's tick on 1 criterion: you put it to the owner$`));
  assert.match(tickEvent.cmd, new RegExp(`minions ask .* --act "1 tick ${screen}" --act "2 return ${screen}" .*--blocks ${screen}`));
  assert.equal(questions(e).length, 0, 'the tool asks the owner nothing: the tick waits for the lead');
  e.ok(['ask', 'Does the new screen look right on your phone?', '--context', 'The screen changed.', '--option', 'yes => the card is done', '--option', 'no => it goes back', '--recommend', '1', '--because', 'only you can see it', '--blocks', String(screen)]);
  assert.deepEqual(matters(e), [], 'what the lead settled leaves the matters');
  assert.deepEqual(moves(e).filter((x) => x.settle), [], 'and is no move of the console');
  const fourth = Number(e.ok(['add', 'fourth idea', '--kind', 'idea', '--result', 'record', '--plain', 'You would keep your place.']).match(/^(\d+) /m)[1]);
  tick(e);
  assert.deepEqual(matters(e), [], 'an idea with a plain line goes to the owner, not to the lead');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['question', 'Q1'], ['idea', '1'], ['idea', '2'], ['idea', '3'], ['idea', String(fourth)]]);
}));

test('without a lead runner the engine raises no call: next lists each thing as a move of the console; a question to the owner about it takes the move away, and his answer brings it back to be acted on; gate counts the tick all along', withEnv({}, (e) => {
  setup(e);
  const screen = e.card('the new screen', '[owner] it looks right on the phone', ['--tag', 'feature:work', '--done', '--words', 'w']);
  assert.doesNotMatch(tick(e), /L\d/);
  assert.equal(leadCalls(e).length, 0);
  const move = () => moves(e).filter((x) => x.settle).map((x) => x.text);
  assert.deepEqual(move(), [`card ${screen} waits for the owner's tick on 1 criterion: settle it, or write it up for the owner`]);
  assert.equal(e.run(['next', '--check']).code, 0);
  assert.match(e.run(['gate']).out, /^not ready: .*1 tick waiting/m);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts({ blocks: String(screen) })]);
  assert.deepEqual(move(), [], 'written up for the owner: no move of the console');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  assert.match(e.run(['gate']).out, /^not ready: .*1 tick waiting/m);
  e.ok(['answer', 'Q1', 'yes, it does', '--words', 'yes, it does']);
  assert.deepEqual(move(), [`card ${screen}: the owner answered Q1 "yes, it does"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done`, `card ${screen} waits for the owner's tick on 1 criterion: settle it, or write it up for the owner`], 'his answer is acted on');
  e.ok(['tick', String(screen), '--words', 'yes, it does']);
  assert.deepEqual(move(), []);
  assert.doesNotMatch(e.run(['gate']).out, /tick waiting/);
}));

test('a tag waits for the owner\'s tick only once its cards are done; written up with --tag it is no move, his answer brings it back, his tick ends it', withEnv({}, (e) => {
  setup(e);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  const one = e.card('one', 'it works', ['--tag', 'rel', '--words', 'w']);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  assert.deepEqual(ticks(), [], 'its card is not finished yet');
  e.ok(['done', String(one), '--words', 'w']);
  const [move] = ticks();
  assert.match(move.cmd, / --tag rel /);
  assert.match(e.run(['ask', 'Does it ship?', ...parts({ tag: 'nope' })]).all, /there is no tag nope/);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts({ tag: 'rel' })]);
  assert.deepEqual(ticks(), [], 'written up for the owner');
  e.ok(['answer', 'Q1', 'yes, it ships', '--words', 'yes, it ships']);
  assert.deepEqual(ticks().map((x) => x.text), ['the tag rel: the owner answered Q1 "yes, it ships"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done', move.text], 'his answer is acted on');
  e.ok(['tick', 'rel', '--words', 'yes, it ships']);
  assert.deepEqual(ticks(), []);
}));

test('a question on a card that would go out under two references that does not hold it leaves the card a move; one that holds it takes the move away', withEnv({}, (e) => {
  setup(e);
  const no = String(e.card('two references', '[see] ok', ['--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']));
  const refs = () => moves(e).filter((x) => x.settle === 'refs');
  assert.equal(refs().length, 1);
  e.ok(['ask', 'Should the list show a logo?', ...parts({ meanwhile: 'go on as planned', blocks: no })]);
  assert.equal(refs().length, 1, 'the question is about something else');
  e.ok(['ask', 'Which reference does it go out under?', ...parts({ blocks: no })]);
  assert.equal(refs().length, 0);
}));

test("a tag's tick goes to the lead as one matter, whose command writes it up for the owner with --tag; once the question is written up it leaves the matters", withEnv({}, async (e) => {
  setup(e);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  const one = e.card('one', 'it works', ['--tag', 'rel', '--words', 'w']);
  e.ok(['done', String(one), '--words', 'w']);
  tick(e);
  assert.equal(leadCalls(e).length, 0);
  assert.deepEqual(matters(e), [['tick', []]]);
  const [d] = decideEvents(e);
  assert.match(d.line, /^tick · the tag rel waits for the owner's tick on "it ships": you put it to the owner$/);
  assert.match(d.cmd, /--act "1 tick tag:rel" .*--tag rel/);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts({ tag: 'rel' })]);
  assert.deepEqual(matters(e), []);
}));

test("a no to a tag's tick, or an answer in free words, is acted on: the lead's matter names the card for what is missing, which the session that leads the board files; once that card is done the tag goes to the lead again", withEnv({}, async (e) => {
  setup(e);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  const one = e.card('one', 'it works', ['--tag', 'rel', '--words', 'w']);
  e.ok(['done', String(one), '--words', 'w']);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts({ tag: 'rel' })]);
  e.ok(['answer', 'Q1', 'no, the export is missing', '--words', 'no, the export is missing']);
  const [first] = decideEvents(e);
  assert.match(first.line, /he answered Q1 "no, the export is missing": when that does not tick it, file a card for what he says is missing$/);
  assert.match(first.cmd, new RegExp(`minions add --under <requirement>\\.<n> --tag rel --caused-by ${one} .*--from Q1$`));
  const opens = e.leaf('the export', 'the export opens');
  const missing = Number(e.ok(['add', '--under', `${opens}.1`, '--tag', 'rel', '--caused-by', String(one), '--from', 'Q1']).match(/^(\d+) /m)[1]);
  e.ok(['accept', String(missing), '--note', 'the export finishes the release he has not ticked']);
  assert.equal(e.json(['show', String(missing)]).column, 'ready', 'the session takes the card in');
  assert.deepEqual(matters(e), [], 'the tag waits for that card, which is not done yet');
  e.ok(['done', String(missing), '--words', 'w']);
  const [again] = decideEvents(e);
  assert.match(again.line, /^tick · the tag rel waits for the owner's tick on "it ships": you put it to the owner$/, 'his answer to the earlier question was acted on already');
  assert.notEqual(again.key, first.key, 'a matter of its own, sent again');
}));

test('a free answer to a card\'s tick is acted on the same way: the session that leads the board files a card caused by the card, and its tick comes back once that card is done', withEnv({}, async (e) => {
  setup(e);
  const screen = e.card('the new screen', '[owner] it looks right on the phone', ['--tag', 'feature:work', '--done', '--words', 'w']);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts({ blocks: String(screen) })]);
  e.ok(['answer', 'Q1', 'no, the list is empty', '--words', 'no, the list is empty']);
  const [first] = decideEvents(e);
  assert.match(first.line, new RegExp(`^tick · card ${screen} waits for the owner's tick on 1 criterion: you put it to the owner; he answered Q1 "no, the list is empty"`));
  assert.match(first.cmd, new RegExp(`--caused-by ${screen} .*--from Q1$`));
  const shows = e.leaf('the list', 'the list shows the export');
  const missing = Number(e.ok(['add', '--under', `${shows}.1`, '--caused-by', String(screen), '--from', 'Q1']).match(/^(\d+) /m)[1]);
  e.ok(['accept', String(missing), '--note', 'the list finishes the screen he has not ticked']);
  assert.deepEqual(matters(e), [], 'the card\'s tick waits for the card it filed, which is not done yet');
  e.ok(['done', String(missing), '--words', 'w']);
  const [again] = decideEvents(e);
  assert.match(again.line, new RegExp(`^tick · card ${screen} waits for the owner's tick on 1 criterion: you put it to the owner$`));
}));

const NO = 'no, the list is empty';
const fileFrom = (e, move, leaf, cause) => {
  const from = move.cmd.match(/--from (Q\d+)$/)[1];
  return Number(e.ok(['add', '--under', `${leaf}.1`, '--caused-by', String(cause), '--from', from]).match(/^(\d+) /m)[1]);
};

test('without a lead runner, words that do not tick a card or a tag offer the console a card to file; once filed, the question is not offered again until that card is done', withEnv({}, (e) => {
  setup(e);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  const screen = e.card('the new screen', '[owner] it looks right on the phone', ['--tag', 'feature:work', '--done', '--words', 'w']);
  const [ask] = ticks();
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts({ blocks: String(screen) })]);
  e.ok(['answer', 'Q1', NO, '--words', NO]);
  const [file, again] = ticks();
  assert.match(file.text, /the owner answered Q1 "no, the list is empty"; when that does not tick it, file a card/);
  assert.match(file.cmd, new RegExp(`add --under <requirement>\\.<n> --caused-by ${screen} --from Q1$`));
  assert.equal(again.text, ask.text);
  const rows = e.leaf('the list', 'the list shows its rows');
  const second = fileFrom(e, file, rows, screen);
  assert.deepEqual(ticks(), [], 'the tick waits for the card, also while it is an idea');
  e.ok(['accept', String(second), '--note', 'it finishes the screen he has not ticked']);
  assert.deepEqual(ticks(), [], 'the tick waits for the card in Ready');
  e.ok(['done', String(second), '--words', 'w']);
  assert.deepEqual(ticks().map((x) => x.text), [ask.text], 'he is asked again, and his earlier answer is acted on already');
  e.ok(['ask', 'Does the new screen look right now?', ...parts({ blocks: String(screen) })]);
  e.ok(['answer', 'Q2', 'no, the button is gone', '--words', 'no, the button is gone']);
  assert.match(ticks()[0].cmd, /--from Q2$/, 'a second no is a new answer to act on');
  e.ok(['tick', String(screen), '--words', 'fine after all']);
  assert.deepEqual(ticks(), []);

  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'track it']);
  e.ok(['edit', String(screen), '--tag', 'rel', '--words', 'w']);
  e.ok(['ask', 'Does release 1 ship well enough for you?', ...parts({ tag: 'rel' })]);
  e.ok(['answer', 'Q3', NO, '--words', NO]);
  const [missing] = ticks();
  assert.match(missing.cmd, new RegExp(`--tag rel --caused-by ${screen} --from Q3$`));
  const other = e.leaf('the list again', 'the list shows its rows');
  const third = fileFrom(e, missing, other, screen);
  assert.deepEqual(ticks(), [], 'the tag waits for the card, whether or not it carries the tag');
  e.ok(['accept', String(third), '--note', 'it finishes the release he has not ticked']);
  e.ok(['done', String(third), '--words', 'w']);
  assert.equal(ticks().length, 1);
}));

test('a no to a matter\'s tick in a plain folder prints the command that files what is missing: run as printed, the card it files is linked to the matter and to the question', withEnv({ git: false }, (e) => {
  setup(e);
  const ticks = () => moves(e).filter((x) => x.settle === 'tick');
  const screen = Number(e.ok(['add', 'the new screen', '--tag', 'feature:work', '--c', '[owner] it looks right on the phone', '--done', '--words', 'w']).match(/^(\d+) /m)[1]);
  e.ok(['ask', 'Does the new screen look right on your phone?', ...parts({ blocks: String(screen) })]);
  e.ok(['answer', 'Q1', NO, '--words', NO]);
  const [file] = ticks();
  assert.match(file.cmd, new RegExp(`^minions add "<what is missing>" --c "<what he can check>" --caused-by ${screen} --plain "[^"]+" --from Q1$`));
  const words = file.cmd
    .replace('<what is missing>', 'the list')
    .replace('<what he can check>', 'the list shows its rows')
    .replace(/--plain "[^"]+"/, '--plain "Without the list the screen is empty."')
    .match(/"[^"]*"|\S+/g)
    .map((t) => (t.startsWith('"') ? t.slice(1, -1) : t))
    .slice(1);
  const filed = Number(e.ok(words).match(/^(\d+) /m)[1]);
  assert.deepEqual(ticks(), [], 'the tick waits for the card it filed');
  const shown = e.ok(['show', String(filed)]);
  assert.match(shown, new RegExp(`caused by: ${screen}\\n`), 'the card is linked to the matter it came from');
  assert.match(shown, /from: Q1\n/, 'the card is linked to the question');
}));
