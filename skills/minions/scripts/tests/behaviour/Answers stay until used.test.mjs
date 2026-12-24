import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cloneRepo, commitFile, git, makeRepo, script, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { actsIn, keptBy } from '../Board on files kit.mjs';
import { standAfter } from '../present.mjs';
import { AT, PERSON, asked, boardOn, say, told } from '../Say kit.mjs';

const onTrial = { env: { MINIONS_TEST_PRESENT: '1' } };
const TWO_WAYS = ['--context', 'There are two ways.', '--option', 'left => they go left', '--option', 'right => they go right', '--recommend', '1', '--because', 'it is shorter'];
const YES = ['--words', 'yes'];
const lead = (dir, title = 'Shop Lead') => {
  fs.mkdirSync(path.join(dir, '.minions', 'local'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title }));
};
const AT_LEAD = { env: { T3CODE_THREAD_ID: 't1' } };
const shop = (e) => {
  e.board('a shop');
  lead(e.dir);
  return String(e.matter('the export page'));
};
const questions = (e) => Object.keys(keptBy(e).files).filter((file) => file.startsWith('questions/'));
const Q1 = ['questions/0/1.json'];

test('an answer whose act was refused, or was not done before the process ended, stays with a move for it until the act went through or somebody settles it', withEnv(onTrial, (e) => {
  const page = shop(e);
  const till = String(e.matter('the till'));
  e.ok(['dispatch', till]);
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--act', `2 drop ${till}`, '--blocks', page]);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', ...YES], AT_LEAD), /not done: /);
  assert.match(e.ok(['next']), /Q1 was answered with option 2, and .* was not done: .* → minions answer Q1 --pick 2\|none --words "yes"/);
  assert.match(e.ok(['show', 'Q1']), /Which way does the page go\?/);
  const refused = actsIn(e);
  e.ok(['answer', 'Q1', '--pick', 'none', ...YES], AT_LEAD);
  assert.deepEqual(questions(e), [], 'settled, it has nothing left to do');
  standAfter(e.dir, refused.slice(0, refused.findIndex((x) => x.do === 'answer.act')));
  assert.deepEqual(questions(e), Q1);
  assert.match(e.ok(['next']), /Q1 was answered with option 2, and nothing says that it was carried out: .* → minions answer Q1 --pick 2\|none/);
  e.ok(['cancel', 'B1', '--why', 'stop']);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', ...YES], AT_LEAD), /option 2 “right” drops/);
  assert.deepEqual(questions(e), []);
}));

test('what he said to a tick in his own words stays until a card is filed for what is missing, the tick is asked anew, or whoever leads the board says that nothing is missing; the tick waits for that card', withEnv(onTrial, (e) => {
  const page = shop(e);
  e.ok(['tag', 'spring', '--title', 'Spring', '--c', '[owner] it looks right', ...YES]);
  e.ok(['edit', page, '--tag', 'spring', ...YES]);
  e.ok(['done', page, '--note', 'made', ...YES]);
  const answered = (no, words) => {
    e.ok(['ask', 'Does the spring page look right?', ...TWO_WAYS, '--tag', 'spring']);
    e.ok(['answer', no, words, '--read', 'rule', '--words', words], AT_LEAD);
  };
  answered('Q1', 'the title is too small');
  assert.match(e.ok(['next']), /the owner answered Q1 "the title is too small"; when that does not tick it, file a card .* --from Q1/);
  const fix = e.ok(['add', 'a bigger title', '--result', 'record', '--c', '[see] ok', '--plain', 'A bigger title.', '--from', 'Q1', ...YES]).match(/^(\d+) /m)[1];
  assert.deepEqual(questions(e), [], 'the card carries what he said from here on');
  assert.doesNotMatch(e.ok(['next']), /the owner's tick/, 'the tick waits for that card');
  e.ok(['done', fix, '--note', 'made', ...YES]);
  e.ok(['see', fix, '--note', 'it is bigger']);
  const next = e.ok(['next']);
  assert.match(next, /the tag spring waits for the owner's tick/);
  assert.doesNotMatch(next, /the owner answered Q1/);
  answered('Q2', 'it is fine for now');
  assert.deepEqual(questions(e), ['questions/0/2.json']);
  assert.match(e.ok(['answer', 'Q2', '--pick', 'none'], AT_LEAD), /Q2: nothing is left to do about the answer/);
  assert.deepEqual(questions(e), []);
  answered('Q3', 'I will look later');
  e.ok(['ask', 'Does it look right now?', ...TWO_WAYS, '--tag', 'spring']);
  assert.deepEqual(questions(e), ['questions/0/4.json']);
}));

test('the tick he answered in his own words waits for every card filed from that answer, and is asked for again once the last of them is done', withEnv(onTrial, (e) => {
  const page = shop(e);
  e.ok(['tag', 'spring', '--title', 'Spring', '--c', '[owner] it looks right', ...YES]);
  e.ok(['edit', page, '--tag', 'spring', ...YES]);
  e.ok(['done', page, '--note', 'made', ...YES]);
  e.ok(['ask', 'Does the spring page look right?', ...TWO_WAYS, '--tag', 'spring']);
  const said = 'the title is too small and the colour is wrong';
  e.ok(['answer', 'Q1', '--read', 'rule', '--words', said], AT_LEAD);
  const filed = (what) => e.ok(['add', what, '--result', 'record', '--plain', 'It is.', '--why', 'he said so', '--from', 'Q1', ...YES]).match(/^(\d+) /m)[1];
  const waiting = [filed('a bigger title'), filed('another colour'), filed('a wider page')];
  for (const card of waiting) {
    assert.doesNotMatch(e.ok(['next']), /the owner's tick/, `card ${card} is still to be done`);
    e.ok(['done', card, '--note', 'made', ...YES]);
  }
  assert.match(e.ok(['next']), /the tag spring waits for the owner's tick/);
  assert.deepEqual(questions(e), []);
}));

test('an answer against the default the work went on with stays, with a move, until a card is filed for what must be undone or whoever leads the board says that nothing is', withEnv(onTrial, (e) => {
  const page = shop(e);
  const against = (no) => {
    e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--meanwhile', '1', '--allowed-by', 'go on', '--blocks', page]);
    assert.match(e.ok(['answer', no, '--pick', '2', ...YES], AT_LEAD), new RegExp(`file what must be undone \\(.* --from ${no}\\)`));
    assert.match(e.ok(['next']), new RegExp(`${no} was answered against the default the work went on with .* --from ${no}`));
  };
  against('Q1');
  e.ok(['add', 'take the left way out', '--result', 'record', '--c', '[see] ok', '--plain', 'The left way goes.', '--from', 'Q1', ...YES]);
  assert.deepEqual(questions(e), []);
  against('Q2');
  e.ok(['answer', 'Q2', '--pick', 'none'], AT_LEAD);
  assert.deepEqual(questions(e), []);
  assert.doesNotMatch(e.ok(['next']), /against the default/);
}));

test('a remark on a pull request filed as a question is known by its address until that pull request is closed, also after his answer', withEnv(onTrial, (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0);')}`]);
  e.ok(['set', 'deliver', 'pr', ...YES]);
  lead(e.dir);
  const leaf = e.leaf('a page', ['[run] green'], [], {});
  const no = e.ok(['add', '--under', `${leaf}.1`, ...YES]).match(/\d+/)[0];
  const wt = wtOf(e.ok(['dispatch', no]));
  commitFile(wt, 'page.txt', 'the page', 'page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const url = 'https://forge.example/pull/1#r1';
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--remark', url, '--mergeable', 'no']);
  const ask = ['ask', 'The reviewer asks for a darker heading: may I make it darker?', ...TWO_WAYS, '--blocks', no, '--from', 'B1', '--remark', url];
  e.ok(ask);
  e.ok(['answer', 'Q1', '--pick', '1', ...YES], AT_LEAD);
  assert.match(e.run(ask).all, /is filed already, as Q1/);
  assert.deepEqual(questions(e), Q1);
  assert.match(e.ok(['next']), /the pull request of B1 is open and holds a remark that was answered in Q1 \("left"\): see that it is answered there, \S+#r1 → minions show B1/);
  e.ok(['cancel', 'B1', '--why', 'not now', ...YES]);
  assert.deepEqual(questions(e), []);
}));

test('with no lead thread his answer counts as heard once next has shown it to whoever leads the board, or once they act on what it is about', withEnv(onTrial, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page'));
  const till = String(e.matter('the till'));
  for (const no of ['Q1', 'Q2']) {
    e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
    e.ok(['answer', no, '--pick', '2', ...YES]);
    e.ok(['edit', till, '--why', `it is near ${no}`, ...YES]);
    assert.equal(questions(e).length, 1, 'an act on something else is no sign of it');
    if (no === 'Q1') {
      assert.match(e.ok(['next']), /^Q1 "Which way does the page go\?" answered by the owner at \S+: option 2 "right"/m);
      assert.doesNotMatch(e.ok(['next']), /Q1/);
    } else e.ok(['done', page, '--note', 'made', ...YES]);
    assert.deepEqual(questions(e), []);
  }
  lead(e.dir);
  e.ok(['ask', 'How wide is the till?', ...TWO_WAYS, '--blocks', till]);
  e.ok(['answer', 'Q3', '--pick', '1', ...YES]);
  e.ok(['next']);
  assert.deepEqual(questions(e), ['questions/0/3.json'], 'a board with a lead thread waits until the answer has reached it');
}));

test('with no lead thread an answer that came from another program is heard once next or show gave it to whoever leads the board, and never by an act on what it is about', withEnv(onTrial, (e) => {
  e.board('a shop');
  const m = boardOn(e);
  for (const [i, given] of [['next'], ['show', 'Q2']].entries()) {
    const q = asked(m, `Should the export leave out orders of year ${i}?`);
    assert.equal(say(m, q, 2).exit, 0);
    e.ok(['edit', String(q.page), '--why', 'it is slow', ...YES]);
    e.ok(['drop', String(q.page), '--why', 'no page', ...YES]);
    assert.equal(questions(e).length, 1, 'nobody was told what he said');
    assert.match(e.ok(given), /option 2 "Keep them"/);
    assert.deepEqual(questions(e), []);
    assert.doesNotMatch(e.ok(['next']), /was answered/);
  }
}));

test('with no lead thread his own words from another program are heard only once next or show gave them whole, stay named until a lead reads them, and never by an act on what they are about', withEnv(onTrial, (e) => {
  e.board('a shop');
  const m = boardOn(e);
  const wrote = (q, words) => assert.equal(told(e.run(['say', q.item, '--print', q.print, '--words', words, '--person', PERSON, '--at', AT, '--json'])).exit, 0);
  const heard = (q) => !!keptBy(e).files[`questions/0/${q.item.slice(1)}.json`].said.taken;
  const asks = Array.from({ length: 11 }, (_, i) => asked(m, `Should the export leave out orders of year ${i}?`));
  for (const [i, q] of asks.entries()) wrote(q, `Only those of the shop number ${i}.`);
  e.ok(['edit', String(asks[0].page), '--why', 'it is slow', ...YES]);
  assert.deepEqual(asks.filter(heard), [], 'nobody was given his words');
  const page = e.ok(['next']);
  const given = asks.filter((_, i) => page.includes(`"Only those of the shop number ${i}."`));
  assert.ok(given.length > 0 && given.length < asks.length, 'next prints only its first moves');
  assert.deepEqual(asks.filter(heard), given);
  const last = asks.at(-1);
  assert.match(e.ok(['show', last.item]), /"Only those of the shop number 10\."/);
  assert.ok(heard(last));
  assert.match(e.ok(['next']), /"Only those of the shop number 0\."/, 'heard, they still wait to be read');
  const reader = asks.find((q) => !heard(q));
  e.ok(['answer', reader.item, '--read', '2', '--at', AT]);
  e.ok(['edit', String(reader.page), '--why', 'it is slow', ...YES]);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`^${reader.item} was answered`, 'm'), 'whoever read them has heard the answer they make');
}));

test('with no lead thread an answer written down on another machine is not heard by an act here on what it is about', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  const page = String(one.files('the export page'));
  one.ok('ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page);
  two.ok('sync');
  two.ok('answer', 'Q1', '--pick', '2', ...WORDS);
  one.ok('sync');
  one.ok('edit', page, '--why', 'it is slow', ...WORDS);
  assert.match(one.ok('next'), /^Q1 .* option 2 "right"/m);
  assert.doesNotMatch(one.ok('next'), /was answered/);
}));

test('the move that closing a tag prints for a rule is taken as printed, and the tag opened again does not bring the old rule back beside the new one', withEnv(onTrial, (e) => {
  e.board('a shop');
  e.ok(['tag', 'spring', '--title', 'Spring', ...YES]);
  e.ok(['decide', 'pages stay light', '--scope', 'tag:spring', ...YES]);
  assert.match(e.ok(['tag', 'spring', '--close', ...YES]), /decide "pages stay light" --scope area:<area> --replaces D1 --words/);
  const rules = () => Object.keys(keptBy(e).files).filter((file) => file.startsWith('rules/'));
  assert.deepEqual(rules(), []);
  assert.match(e.ok(['show', 'D1']), /pages stay light/);
  assert.match(e.ok(['decide', 'pages stay light', '--scope', 'area:web', '--replaces', 'D1', ...YES]), /D2 recorded: .* replaces D1/);
  assert.deepEqual(rules(), ['rules/0/2.json']);
  e.ok(['tag', 'spring', '--reopen', ...YES]);
  assert.deepEqual(rules(), ['rules/0/2.json']);
}));

test('what waits for his look stays written with the title of whoever asked, whichever machine acts next, until he has looked', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  lead(one.dir);
  one.ok('add', 'the window', '--result', 'show', '--c', '[see] ok', '--plain', 'The window.', ...WORDS);
  one.ok('dispatch', '1');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 1: { state: 'done', proof: 'made' } }, links: ['https://example.com/x'] }));
  e.ok(['report', 'B1', '--file', file], { cwd: one.dir, env: { MINIONS_WORKTREES: undefined } });
  one.ok('see', '1', '--note', 'looks ok');
  two.ok('sync');
  const waits = () => keptBy(two).files['cards/0/1.json'].waits;
  const asked = waits();
  assert.deepEqual([asked.kind, asked.asks], ['look', 'Shop Lead']);
  lead(one.dir, 'Shop New lead');
  two.files('something else');
  assert.deepEqual(waits(), asked);
  one.files('one more');
  two.ok('sync');
  assert.deepEqual(waits(), asked);
  two.ok('see', '1', '--note', 'good', ...WORDS);
  assert.equal(keptBy(two).files['cards/0/1.json'], undefined, 'the card has ended with his look, and the wait goes with its file');
}));

test('a pull request that waits for his merge stays written with the title of whoever asked, whichever machine acts next', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  const code = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), code);
  for (const m of [one, two]) m.ok('repo', 'add', 'shop', cloneRepo(code, path.join(e.base, `shop of ${m.name}`)));
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'deliver', 'pr', ...WORDS);
  lead(one.dir);
  const no = e.card('The window opens', '[see] it opens', [], { cwd: one.dir });
  const wt = wtOf(one.ok('dispatch', String(no)));
  commitFile(wt, 'window.txt', 'open', 'window');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  one.ok('pr', 'B1', 'https://forge.example/pull/1');
  one.ok('pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes');
  two.ok('sync');
  const waits = () => keptBy(two).files[`cards/0/${no}.json`].waits;
  const asked = waits();
  assert.deepEqual([asked.kind, asked.asks], ['merge', 'Shop Lead']);
  lead(one.dir, 'Shop New lead');
  two.files('something else');
  one.files('one more');
  two.ok('sync');
  assert.deepEqual(waits(), asked);
  one.ok('cancel', 'B1', '--why', 'not now', ...WORDS);
  two.ok('sync');
  assert.equal(waits(), undefined);
}));

test('a rule and a text that have gone are read by their numbers as they stood, with what ended them, and neither ends twice', withEnv(onTrial, (e) => {
  e.board('the goal of the board', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0);')}`]);
  e.ok(['decide', 'round once', '--scope', 'worker', ...YES]);
  e.ok(['decide', 'round twice', '--scope', 'worker', '--replaces', 'D1', ...YES]);
  e.ok(['overturn', 'D2', '--words', 'no more']);
  const said = /nothing holds in its place, since D3 ended it, by the owner \("no more"\)/;
  assert.match(e.ok(['show', 'D1']), /^ended by the later decision "round twice"$/m);
  assert.match(e.run(['decide', 'round up', '--scope', 'worker', '--replaces', 'D1', ...YES]).err, said);
  e.ok(['owed', 'shop', 'enter:doing', 'Move {key}', ...YES]);
  const no = e.card('the page', '[run] green', ['--ref', 'shop:A-1']);
  e.ok(['dispatch', String(no)]);
  e.ok(['duty', 'done', 'O1', '--note', 'moved']);
  assert.ok(!('duties/0/1.json' in keptBy(e).files));
  assert.match(e.ok(['show', 'O1']), /Move A-1/);
  assert.match(e.run(['duty', 'done', 'O1', '--note', 'again']).err, /O1 is done already, by /);
}));

test('an answer whose act ends the only card its rule reaches is told whole, and leaves with that rule', withEnv(onTrial, (e) => {
  const page = shop(e);
  e.ok(['ask', 'Do we still want the page?', ...TWO_WAYS, '--act', `2 drop ${page}`, '--blocks', page]);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', ...YES], AT_LEAD), /recorded as D1 · option 2 drops /);
  assert.deepEqual(Object.keys(keptBy(e).files).filter((file) => /^(questions|rules)\//.test(file)), []);
  assert.match(e.ok(['show', 'D1']), /Do we still want the page\? Answer: right$/m);
}));

test('an act that was refused is nothing left to do once it holds, whoever did it, and what becomes of it later does not bring the question back', withEnv(onTrial, (e) => {
  const page = shop(e);
  const till = String(e.matter('the till'));
  e.ok(['dispatch', till]);
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--act', `2 drop ${till}`, '--blocks', page]);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', ...YES], AT_LEAD), /not done: /);
  e.ok(['cancel', 'B1', '--why', 'stop']);
  assert.deepEqual(questions(e), Q1);
  assert.match(e.ok(['next']), /Q1 was answered with option 2, and .* was not done/);
  e.ok(['drop', till, '--why', 'not wanted', ...YES]);
  assert.deepEqual(questions(e), []);
  e.ok(['reopen', till, ...YES]);
  assert.deepEqual(questions(e), []);
  assert.doesNotMatch(e.ok(['next']), /Q1/);
}));

test('an answer about a tick is nothing left to do once the tick is given through another question, its criterion is gone or not his any more, or its tag is closed', withEnv(onTrial, (e) => {
  const page = shop(e);
  const ends = [['--c', '[see] ok'], ['--close'], null];
  e.ok(['tag', 'spring', '--title', 'Spring', ...YES]);
  e.ok(['edit', page, '--tag', 'spring', ...YES]);
  e.ok(['done', page, '--note', 'made', ...YES]);
  for (const [i, end] of ends.entries()) {
    e.ok(['tag', 'spring', '--c', `[owner] it looks right, ${i}`, '--c', '[see] ok', ...YES]);
    e.ok(['ask', 'Does the spring page look right?', ...TWO_WAYS, '--tag', 'spring', '--act', '1 tick tag:spring']);
    e.ok(['answer', `Q${i + 1}`, 'do not ask me about looks', '--read', 'rule', '--words', 'do not ask me about looks'], AT_LEAD);
    assert.deepEqual(questions(e), [`questions/0/${i + 1}.json`]);
    assert.match(e.ok(['next']), new RegExp(`--from Q${i + 1}`));
    e.ok(end ? ['tag', 'spring', ...end, ...YES] : ['tick', 'tag:spring', ...YES]);
    assert.deepEqual(questions(e), [], `${end}`);
    assert.doesNotMatch(e.ok(['next']), new RegExp(`\\bQ${i + 1}\\b`));
    if (end?.[0] === '--close') e.ok(['tag', 'spring', '--reopen', ...YES]);
  }
}));
