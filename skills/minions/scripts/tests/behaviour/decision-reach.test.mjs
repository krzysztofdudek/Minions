import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, parts, wtOf } from '../board.mjs';
import { localDay } from '../../lib/util.mjs';

const DAY = 86400000;

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--words', 'go', '--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

// a card of the product, with the links between cards the test asks for
const card = (e, title, area, words, ...flags) => String(e.card(title, '[see] works', ['--area', area, ...flags, '--words', words]));

function family(e) {
  const item = card(e, 'a meeting item', 'a', 'from the meeting');
  const analysis = card(e, 'analyse the item', 'b', 'analyse it', '--from', item);
  const task = card(e, 'a task from the analysis', 'c', 'do it', '--from', analysis);
  const other = card(e, 'unrelated', 'd', 'other');
  return { item, analysis, task, other };
}

test('a ruling scoped to a card reaches the briefs of every card that came from it, and show prints who made each one', withEnv({}, (e) => {
  setup(e);
  const { item, task, other } = family(e);
  assert.match(e.ok(['decide', 'items keep their meeting date', '--scope', `card:${item}`, '--words', 'his word']), new RegExp(`D1 recorded: reaches every brief holding card ${item} or a card that came from it`));
  e.ok(['decide', 'the task keeps the old format', '--scope', `card:${task}`, '--words', 'keep the old format']);
  assert.ok(wtOf(e.ok(['dispatch', task])));
  e.ok(['dispatch', other]);
  const brief3 = e.ok(['brief', 'B1']);
  const brief4 = e.ok(['brief', 'B2']);
  assert.match(brief3, new RegExp(`^- D1 \\(owner: "his word"\\) \\[card ${item}\\]: items keep their meeting date$`, 'm'));
  assert.match(brief3, new RegExp(`^- D2 \\(owner: "keep the old format"\\) \\[card ${task}\\]: the task keeps the old format$`, 'm'));
  assert.doesNotMatch(brief4, /D1 \(|D2 \(/);
  const show3 = e.ok(['show', task]);
  assert.match(show3, /^decisions about it:$/m);
  assert.match(show3, new RegExp(`^ {2}D2 \\(owner: "keep the old format"\\) \\[card ${task}\\]: the task keeps the old format$`, 'm'));
  assert.match(show3, new RegExp(`^ {2}D1 \\(owner: "his word"\\) \\[card ${item}\\]: items keep their meeting date \\(about card ${item}, which it came from\\)$`, 'm'));
  assert.doesNotMatch(e.ok(['show', other]), /decisions about it/);
  const j = e.json(['show', task]);
  assert.deepEqual(j.decisions.map((d) => [d.label, d.by, d.words]), [['D1', 'owner', 'his word'], ['D2', 'owner', 'keep the old format']]);
}));

test('list decisions and show --json name a card scope by card numbers, the ones decide takes', withEnv({}, (e) => {
  setup(e);
  const { item, analysis, task } = family(e);
  e.ok(['decide', 'items keep their meeting date', '--scope', `card:${item},${task}`, '--words', 'his word']);
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--scope', `card:${analysis}`, '--words', 'his word']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.scope]), [['D1', [`card:${item},${task}`]], ['D2', ['worker', `card:${analysis}`]]]);
  assert.deepEqual(e.json(['show', 'D1']).scope, [`card:${item},${task}`]);
  assert.deepEqual(e.json(['show', 'D2']).scope, ['worker', `card:${analysis}`]);
}));

test("a ruling with no scope is refused with the scopes to choose from, the owner's words included; once and a scope still go", withEnv({ git: false }, (e) => {
  e.board('g');
  e.card('a card', '[see] works', ['--area', 'ui', '--tag', 'ux', '--words', 'w']);
  let r;
  assert.equal(e.wrote(() => { r = e.run(['decide', 'keep it short', '--words', 'his word']); }), false);
  assert.equal(r.code, 1);
  assert.match(r.all, /a rule says what it is about: give --scope/);
  assert.match(r.all, /card:<cards> \(the cards it is about and every card that came from them\)/);
  assert.match(r.all, /area:<a> \(here: ui\)/);
  assert.match(r.all, /once \(recorded, reaches nobody\)/);
  assert.match(r.all, /try: minions decide "keep it short" --words "his word" --scope card:<cards>/);
  assert.match(e.ok(['decide', 'a note', '--scope', 'once', '--words', 'his word']), /D1 recorded: reaches nobody/);
  assert.match(e.ok(['decide', 'keep it short', '--scope', 'lead', '--words', 'short']), /D2 recorded: reaches the lead/);
}));

test("a rule without the owner's words is refused to the lead, a session and an agent of the board with nothing recorded, and replacing one without them only proposes the change", withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'a card', 'ui', 'w');
  const wt = wtOf(e.ok(['dispatch', one]));
  const callers = [[{}, /a rule of the board is the owner's: it needs his exact words\ntry: .*--words "<the owner's exact words>"/], [{ env: { MINIONS_BY: 'analyst-7' } }, /a rule of the board is the owner's: it needs his exact words/], [{ cwd: wt }, /a rule of the board is the owner's: this call comes from w1, an agent of this board/]];
  for (const extra of [['--scope', 'worker'], [], ['--scope', 'all', '--boundary'], ['--scope', 'lead', '--accepts', 'kind:defect'], ['--scope', 'once']]) {
    for (const [opts, why] of callers) {
      let r;
      assert.equal(e.wrote(() => { r = e.run(['decide', 'keep it short', ...extra], opts); }), false, 'nothing is recorded');
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, why);
    }
  }
  e.ok(['decide', 'answers stay short', '--scope', 'worker', '--words', 'krótko']);
  e.ok(['decide', 'reviews name the file', '--scope', 'reviewer', '--words', 'nazwa pliku']);
  for (const [i, [opts]] of callers.entries()) {
    assert.match(e.ok(['decide', `answers stay long, ${i}`, '--scope', 'worker', '--replaces', 'D1'], opts), new RegExp(`^C${i + 1} proposed: replace D1 with "answers stay long, ${i}"\\. Nothing of it holds`, 'm'));
  }
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.text]), [['D1', 'answers stay short'], ['D2', 'reviews name the file']]);
  assert.match(e.ok(['brief', 'B1']), /answers stay short/);
  assert.match(e.ok(['decide', 'answers stay short', '--scope', 'worker', '--scope', 'area:ui', '--replaces', 'D1']), /^C4 proposed: replace D1 with "answers stay short"\. Nothing of it holds/m, 'the same rule with a smaller reach is a proposal too');
  assert.notEqual(e.run(['narrow', 'D1', '--scope', 'worker', '--scope', 'area:ui']).code, 0, 'nothing gives a rule a smaller reach at once');
  assert.deepEqual(e.json(['show', 'D1']).scope, ['worker']);
  const apart = e.ok(['decide', 'reviews name the line', '--scope', 'reviewer', '--replaces', 'D2']);
  assert.match(apart, /^next: it is the owner's: one question to him with what it touches, applied on his yes: /m, 'a proposal on another rule does not wait for these');
  const alone = e.run(['change', 'apply', 'C5']);
  assert.equal(alone.code, 1, alone.all);
  assert.match(alone.err, /C5 is the owner's: it changes a rule, which only his words change/);
  const told = e.json(['owner']).waiting.find((x) => x.name === 'C5').told.join(' ');
  assert.match(told, /A change to a rule you set, with your words: "nazwa pliku"/);
  assert.match(told, /It would say instead: reviews name the line/);
  e.ok(['change', 'apply', 'C5', '--words', 'tak, z linią']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.text]), [['D1', 'answers stay short'], ['D3', 'reviews name the line']]);
  assert.match(e.ok(['show', 'D3']), /^D3 \(owner: "tak, z linią"\): reviews name the line$/m);
  const late = e.run(['decide', 'reviews name both', '--scope', 'reviewer', '--replaces', 'D2']);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /D2 is no longer in force: D3 holds now in its place: "reviews name the line", by the owner \("tak, z linią"\); nothing is recorded/);
}));

test("only the owner's words end a rule of his: an agent is refused with nothing recorded, the session that leads the board only proposes it, and his words end it and record what holds instead", withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'a card', 'ui', 'w');
  e.ok(['add', 'totals are right', '--kind', 'requirement', '--plain', 'A total adds up.', '--tag', 'feature:x', '--words', 'agreed']);
  const wt = wtOf(e.ok(['dispatch', one]));
  e.ok(['decide', 'answers stay short', '--scope', 'worker', '--words', 'krótko']);
  e.ok(['decide', 'totals round once', '--scope', 'tag:feature:x', '--words', 'raz']);
  for (const label of ['D1', 'D2']) {
    for (const [opts, why] of [[{ cwd: wt }, /is the owner's: this call comes from w1, an agent of this board/], [{ env: { MINIONS_BY: 'analyst-7' } }, /is the owner's: it needs his exact words/]]) {
      let r;
      assert.equal(e.wrote(() => { r = e.run(['overturn', label, 'something else'], opts); }), false, 'nothing is recorded');
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, why);
    }
  }
  assert.match(e.ok(['overturn', 'D1', 'answers may be long']), /^C1 proposed: overturn D1, with "answers may be long" in its place\. Nothing of it holds/m);
  assert.match(e.ok(['overturn', 'D2']), /^C2 proposed: overturn D2\. Nothing of it holds/m);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D1', 'D2']);
  assert.match(e.run(['change', 'apply', 'C1']).err, /C1 is the owner's: it changes a rule, which only his words change/);
  assert.match(e.ok(['overturn', 'D1', 'answers may be long', '--words', 'mogą być długie']), /^D1 overturned: D3 in its place, reaches workers$/m);
  assert.match(e.ok(['show', 'D3']), /^D3 \(owner: "mogą być długie"\): answers may be long$/m);
  e.ok(['change', 'apply', 'C2', '--words', 'tak']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D3']);
}));

test("the owner's words need a scope too: with none nothing is recorded, and the refusal lists the open tags as a tree, the areas and how to say everywhere", withEnv({ git: false }, (e) => {
  e.board('g');
  e.card('a card', '[see] works', ['--area', 'ui', '--tag', 'release:0.4.0', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.4.0', '--words', 'w']);
  let r;
  assert.equal(e.wrote(() => { r = e.run(['decide', 'keep it short', '--words', 'short']); }), false);
  assert.equal(r.code, 1);
  assert.match(r.all, /a rule says what it is about: give --scope/);
  assert.match(r.all, /^ {4}release:0\.4\.0$/m);
  assert.match(r.all, /^ {6}feature:x$/m);
  assert.match(r.all, /area:<a> \(here: ui\)/);
  assert.match(r.all, /^ {2}all \(everywhere, every brief: say it outright with --scope all\)$/m);
  assert.match(r.all, /try: minions decide "keep it short" .*--scope card:<cards>/);
  assert.match(e.ok(['decide', 'keep it short', '--scope', 'all', '--words', 'short']), /D1 recorded: reaches every brief/);
}));

test('replacing or ending a rule holds no batch built under it: the work is kept', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  const two = card(e, 'second', 'b', 'w');
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--words', 'old names']);
  e.ok(['decide', 'workers write short messages', '--scope', 'worker', '--words', 'short']);
  const w1 = wtOf(e.ok(['dispatch', one]));
  e.ok(['dispatch', two]);
  commitFile(w1, 'a.txt', 'a\n', `${one}: a`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 });
  assert.match(e.ok(['show', 'B2']), /^built under: D1 D2$/m);
  const replaced = e.ok(['decide', 'workers use the new names', '--scope', 'worker', '--replaces', 'D1', '--words', 'new names']);
  assert.doesNotMatch(replaced, /built under|held/);
  const ended = e.ok(['decide', 'Ended D2: workers write short messages', '--scope', 'once', '--replaces', 'D2', '--words', 'end it']);
  assert.doesNotMatch(ended, /built under|held/);
  assert.deepEqual([e.json(['show', 'B1']).fails, e.json(['show', 'B2']).fails], [[], []]);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.equal(e.json(['show', 'B2']).state, 'open');
}));

test('an answer that keeps the default in other words, picking its option, holds nothing; a yes that changes it holds what was built under it', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  const two = card(e, 'second', 'b', 'w');
  e.ok(['ask', 'the list of changes was rewritten too: keep it?', ...parts({ meanwhile: 'leave it' }), '--blocks', one]);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--blocks', two]);
  e.ok(['dispatch', one]);
  e.ok(['dispatch', two]);
  assert.doesNotMatch(e.ok(['answer', 'Q1', 'lass es so', '--pick', '1', '--words', 'lass es so']), /built under|the default was in force/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  const but = e.ok(['answer', 'Q2', 'yes, but in blue', '--pick', 'none', '--words', 'yes, but in blue']);
  assert.match(but, new RegExp(`^B2 \\(cards ${two}\\) was built under it: held, back to its worker$`, 'm'));
  assert.equal(e.json(['show', 'B2']).state, 'back');
  assert.doesNotMatch(e.ok(['next']), /answered against its default/, 'an answer against a default is no move that waits: the batch it held is told instead');
}));

test('a question that runs on its default holds nothing, and an answer against the default holds the batch built under it, back to its worker', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  e.ok(['ask', 'Which colour should the page use?', ...parts({ meanwhile: 'gold', options: ['gold', 'bone'] }), '--blocks', one]);
  e.ok(['dispatch', one]);
  assert.match(e.ok(['show', 'B1']), /^built under: Q1$/m);
  assert.match(e.ok(['show', 'Q1']), /^built under its default: B1 \(open\)$/m);
  assert.equal(e.json(['show', 'B1']).state, 'open', 'no batch is held or sent back');
  assert.doesNotMatch(e.ok(['next']), /answered against its default/);
  const ans = e.ok(['answer', 'Q1', 'bone', '--pick', '2', '--words', 'bone']);
  const asked = e.json(['board']).feed.find((x) => x.text.startsWith('Q1 to ')).at;
  assert.match(ans, new RegExp(`the default was in force since ${asked.replace(/[.]/g, '\\.')}`), 'it was in force since the question was asked');
  assert.match(ans, new RegExp(`^B1 \\(cards ${one}\\) was built under it: held, back to its worker$`, 'm'));
}));

test('a default that names no card is built under by no batch: an answer against it sends no work back', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  e.ok(['ask', '--scope', 'once', 'the list of changes was rewritten too, though nothing asked for it: keep it?', ...parts({ meanwhile: 'leave it' })]);
  e.ok(['dispatch', one]);
  assert.doesNotMatch(e.ok(['show', 'B1']), /^built under:.*Q1/m);
  const out = e.ok(['answer', 'Q1', 'no, put it back', '--pick', 'none', '--words', 'no, put it back']);
  assert.match(out, /the default was in force since/);
  assert.doesNotMatch(out, /(?<![\w-])B1(?!\w)/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('an answer to a question about a card that holds nothing reaches the worker of that card: its brief says what was answered, and no other card reads it', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  const two = card(e, 'second', 'b', 'w');
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--blocks', one]);
  e.ok(['dispatch', one]);
  e.ok(['dispatch', two]);
  assert.match(e.ok(['answer', 'Q1', 'no, blue', '--pick', 'none', '--words', 'no, blue']), new RegExp(`^B1 \\(cards ${one}\\) was built under it: held, back to its worker$`, 'm'));
  assert.match(e.ok(['brief', 'B1']), /which colour\? Answer: no, blue/);
  assert.doesNotMatch(e.ok(['brief', 'B2']), /no, blue/);
}));

test('a ruling or a default that comes while a batch is in work is recorded as built under; one that comes while it waits for landing is not', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  const two = card(e, 'second', 'b', 'w');
  e.ok(['dispatch', one]);
  const w2 = wtOf(e.ok(['dispatch', two]));
  e.ok(['decide', 'the bundle shows the list price', '--scope', `card:${one}`, '--by', 'lead', '--words', 'his word']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--blocks', one]);
  assert.match(e.ok(['show', 'B1']), /^built under: D1 Q1$/m);
  commitFile(w2, 'b.txt', 'b\n', `${two}: b`);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['decide', 'the second keeps its old name', '--scope', `card:${two}`, '--by', 'lead', '--words', 'his word']);
  assert.doesNotMatch(e.ok(['show', 'B2']), /^built under:.*D2/m);
  e.ok(['decide', 'workers write short commit messages', '--scope', 'worker', '--by', 'lead', '--words', 'his word']);
  const over = e.ok(['overturn', 'D1', 'the bundle shows the discount', '--words', 'the discount']);
  assert.match(over, new RegExp(`^B1 \\(cards ${one}\\) was built under it: held, back to its worker$`, 'm'));
  assert.doesNotMatch(over, /(?<![\w-])B2(?!\w)/);
  assert.match(e.ok(['show', 'B1']), /^built under: D1 D3 D4 Q1$/m);
}));

test('an overturn of a rule on the whole board holds only the batches whose cards its words name; a rule on one card holds its own batch', withEnv({}, (e) => {
  setup(e);
  const one = card(e, 'first', 'a', 'w');
  const two = card(e, 'second', 'b', 'w');
  const three = card(e, 'third', 'c', 'w');
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'area b keeps the old names', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'the third keeps its old name', '--scope', `card:${three}`, '--words', 'his word']);
  e.ok(['dispatch', one]);
  e.ok(['dispatch', two]);
  e.ok(['dispatch', three]);
  const st = e.json(['board']);
  assert.equal(st.rules.find((d) => d.label === 'D1').holds, 0, 'D1 names none of the cards of B1, B2 or B3');
  assert.equal(st.rules.find((d) => d.label === 'D2').holds, 1, 'D2 names area b, so only B2');
  assert.equal(st.rules.find((d) => d.label === 'D3').holds, 1, 'D3 is scoped to card 3, so B3');
  const over = e.ok(['overturn', 'D1', 'workers use the new names', '--words', 'new names']);
  assert.doesNotMatch(over, new RegExp(`B1 \\(cards ${one}\\)`));
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.deepEqual(['B1', 'B2', 'B3'].map((b) => e.json(['show', b]).fails), [[], [], []]);
  assert.match(e.ok(['overturn', 'D2', 'area b uses the new names', '--words', 'new names']), new RegExp(`^B2 \\(cards ${two}\\) was built under it: held, back to its worker$`, 'm'));
  assert.match(e.ok(['overturn', 'D3', `card ${three} uses the new name`, '--words', 'new name']), new RegExp(`^B3 \\(cards ${three}\\) was built under it: held, back to its worker$`, 'm'));
  assert.equal(e.json(['show', 'B2']).state, 'back');
  assert.equal(e.json(['show', 'B3']).state, 'back');
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('a new ruling prints the rulings in force that overlap its scope', withEnv({ git: false }, (e) => {
  e.board('g');
  e.card('ui card', '[see] works', ['--area', 'ui', '--tag', 'ux', '--words', 'w']);
  e.card('api card', '[see] works', ['--area', 'api', '--words', 'w']);
  assert.doesNotMatch(e.ok(['decide', 'workers write tests first', '--scope', 'worker', '--words', 'his word']), /same ground/);
  const second = e.ok(['decide', 'ui uses the gold palette', '--scope', 'area:ui', '--words', 'his word']);
  assert.match(second, /^in force over the same ground:\n- D1 \(owner: "his word"\): workers write tests first$/m);
  assert.doesNotMatch(e.ok(['decide', 'reviewers read the diff twice', '--scope', 'reviewer', '--scope', 'area:api', '--words', 'his word']), /same ground/);
  const third = e.ok(['decide', 'ux cards keep the old icons', '--scope', 'tag:ux', '--scope', 'worker', '--words', 'his word']);
  assert.match(third, /- D1 \(owner: "his word"\)/);
  assert.match(third, /- D2 \(owner: "his word"\)/);
  assert.doesNotMatch(third, /- D3 \(/);
  assert.doesNotMatch(e.ok(['decide', 'a note', '--scope', 'once', '--words', 'his word']), /same ground/);
  const over = e.ok(['overturn', 'D2', 'ui uses the blue palette', '--words', 'blue']);
  assert.doesNotMatch(over, /- D2 \(/);
  assert.match(over, /- D4 \(owner: "his word"\) \[tag ux\]: ux cards keep the old icons/);
}));

test('a decision until a date reaches briefs before that day and nobody from its start, and keeps what it let in before', withEnv({ git: false }, (e) => {
  e.board('g');
  const refused = (day) => e.run(['decide', 'no releases', '--until', day, '--scope', 'lead', '--words', 'w']);
  assert.match(refused('2999-02-30').all, /is no date of the calendar/);
  assert.match(refused('2020-01-01').all, /would never be in force/);
  const day = localDay(new Date(Date.now() + 3 * DAY));
  assert.match(e.ok(['decide', 'take defects', '--accepts', 'kind:defect', '--until', day, '--scope', 'lead', '--words', 'w']), new RegExp(`D1 recorded: reaches the lead, until ${day}`));
  assert.equal(e.json(['show', 'D1']).inForce, true);
  e.ok(['add', 'it breaks', '--kind', 'defect', '--result', 'record', '--c', 'works', '--plain', 'The page breaks when you open it.']);
  assert.equal(e.json(['show', '1']).column, 'ready');

  e.clock.shift(4 * DAY);
  assert.equal(e.json(['show', 'D1']).inForce, false);
  assert.match(e.ok(['show', 'D1']), new RegExp(`^ended · reaches nobody \\(ended at the start of ${day}\\)`, 'm'));
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.run(['overturn', 'D1', '--words', 'w2']).all, new RegExp(`D1 is not in force: it ended at the start of ${day}`));
}));
