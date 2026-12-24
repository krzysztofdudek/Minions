import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from '../board.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { breaksJson, breaksOf, breaksText } from '../../lib/breaks.mjs';
import { keptBy } from '../Board on files kit.mjs';

const TWO_WAYS = ['--context', 'There are two ways.', '--option', 'left => they go left', '--option', 'right => they go right', '--recommend', '1', '--because', 'it is shorter'];
const folder = (e, name) => Object.keys(keptBy(e).files).filter((file) => file.startsWith(`${name}/`));
// the lead gives his answer itself, so it has heard it and nothing of the question is left to do
function answered(e, cwd, ...args) {
  fs.writeFileSync(path.join(cwd, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title: 'Shop • Lead' }));
  return e.ok(['answer', ...args], { cwd, env: { MINIONS_WORKTREES: undefined, T3CODE_THREAD_ID: 't1' } });
}
const WHEN = '\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z';
const ended = (out) => out.split('\n').filter((line) => line.startsWith('ended by ')).at(-1);
const endedBy = (person, machine, more) => new RegExp(`^ended by ${person} on ${machine} at ${WHEN} ${more}$`);

test('show of an answered question, an ended rule and a dropped card prints its last text, who ended it, on which machine, when, and his words, also on another machine of the board', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e, undefined, (m) => {
    m.files('the export page');
    m.ok('decide', 'prices are whole', '--scope', 'all', '--words', 'whole prices');
    m.ok('decide', 'the page is blue', '--scope', 'card:1', '--words', 'a blue page');
    m.ok('ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', '1');
  });
  answered(e, one.dir, 'Q1', '--pick', '2', '--words', 'to the right');
  one.ok('decide', 'prices have cents', '--scope', 'all', '--replaces', 'D1', '--words', 'cents again');
  one.ok('drop', '1', '--why', 'not needed', '--words', 'drop the page');
  two.ok('sync');
  assert.deepEqual([folder(two, 'questions'), folder(two, 'rules')], [[], ['rules/0/4.json']], 'what is asked for below has left the board');
  const { machine } = two.json('show', 'D1').ended;
  for (const m of [one, two]) {
    const question = m.ok('show', 'Q1');
    assert.match(question, /^Q1 to the owner: Which way does the page go\?$/m);
    assert.match(question, /^option 2: right => they go right$/m);
    assert.match(ended(question), endedBy('one', machine, '\\(answer\\): "to the right"'));

    const rule = m.ok('show', 'D1');
    assert.match(rule, /^D1 \(owner: "whole prices"\): prices are whole\nended · /m);
    assert.match(rule, /^D1 is no longer in force: D4 holds now in its place: "prices have cents", by the owner \("cents again"\)$/m);
    assert.match(ended(rule), endedBy('one', machine, '\\(decision\\): "cents again"'));

    const card = m.ok('show', '1');
    assert.match(card, /^1 · the export page\ndropped · /m);
    assert.match(ended(card), endedBy('one', machine, '\\(card\\.mark\\): "drop the page"'));

    const along = m.ok('show', 'D2');
    assert.match(along, /^D2 \(owner: "a blue page"\) \[card 1\]: the page is blue\nended · /m);
    assert.match(ended(along), endedBy('one', machine, '\\(card\\.mark\\), with card 1: "drop the page"'));
  }
  const { person, at, act, words } = two.json('show', 'Q1').ended;
  assert.deepEqual([person, act, words], ['one', 'answer', 'to the right']);
  assert.match(at, new RegExp(`^${WHEN}$`));
}));

test('a withdrawn question, a finished matter and a tag that was closed say who ended them; a thing that stands and one that never was do not', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page', ['--tag', 'web']));
  assert.doesNotMatch(e.ok(['show', page]) + e.ok(['show', 'tag:web']), /^ended by /m);
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
  e.ok(['withdraw', 'Q1', '--why', 'it is settled', '--words', 'take it back']);
  const withdrawn = e.ok(['show', 'Q1']);
  assert.match(withdrawn, /^withdrawn: it is settled$/m);
  assert.match(ended(withdrawn), endedBy('owner', '\\S+', '\\(\\S+\\): "take it back"'));

  e.ok(['done', page, '--note', 'it is up', '--words', 'it is done']);
  assert.match(ended(e.ok(['show', page])), endedBy('owner', '\\S+', '\\(card\\.done\\): "it is done"'));

  e.ok(['tag', 'web', '--close', '--words', 'close the web']);
  assert.match(ended(e.ok(['show', 'tag:web'])), endedBy('owner', '\\S+', '\\(tag\\): "close the web"'));
  e.ok(['tag', 'web', '--title', 'the web shop', '--words', 'name it']);
  assert.match(ended(e.ok(['show', 'tag:web'])), endedBy('owner', '\\S+', '\\(tag\\): "close the web"'), 'a new title ends nothing');

  for (const [never, name] of [['Q7', 'question'], ['D7', 'decision'], ['O7', 'duty'], ['7', 'card']]) {
    const said = e.run(['show', never]);
    assert.equal(said.code, 1);
    assert.match(said.err, new RegExp(`there is no ${name} ${never}`));
  }
}));

test('a retired requirement, an applied and a dropped change and a text that went out say who ended them', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop', e.passing(script(e, 'check.mjs', 'process.exit(0)\n')));
  for (const title of ['the page', 'the old page']) e.ok(['add', title, '--kind', 'requirement', '--plain', `${title}.`, '--c', `[see] ${title} works`, '--again', '--words', 'agreed']);
  e.ok(['add', '--under', '1.1', '--again', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] the page is blue', '--with', '3']);
  e.ok(['retire', '2', '--in', 'C1', '--into', '1']);
  e.ok(['edit', '3', '--under', '1.2']);
  e.ok(['change', 'agree', 'C1', '--words', 'make it one page']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'page.txt', 'blue\n', 'the page');
  e.ok(['land', '--here', '3', '--since', start]);
  e.ok(['decide', 'prices are whole', '--scope', 'all', '--words', 'whole prices']);
  e.ok(['decide', 'prices have cents', '--scope', 'all', '--replaces', 'D1']);
  e.ok(['decide', 'prices are round', '--scope', 'all', '--replaces', 'D1']);
  e.ok(['change', 'account', 'C2', 'C3', '--as', 'untouched', '--why', 'one of them holds']);
  e.ok(['change', 'apply', 'C2', '--words', 'cents again']);
  e.ok(['change', 'drop', 'C3', '--why', 'D1 has ended', '--words', 'not round']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.matter('one', ['--ref', 'jira:A-1']);
  e.ok(['duty', 'done', 'O1', '--note', 'selected in the tracker']);
  assert.deepEqual(folder(e, 'duties'), []);
  const last = (label) => ended(e.ok(['show', label]));
  assert.match(last('C2'), endedBy('owner', '\\S+', '\\(\\S+\\): "cents again"'));
  assert.match(last('C3'), endedBy('owner', '\\S+', '\\(change\\.drop\\): "not round"'));
  for (const label of ['C1', '2']) assert.match(last(label), endedBy('lead', '\\S+', '\\(batch\\.land\\)'), 'both ended when the last card of the change landed');
  assert.match(last('O1'), endedBy('\\S+', '\\S+', '\\(duty\\.done\\)'));
  assert.match(e.ok(['show', 'O1']), /^owed outside: Select A-1$/m);
}));

test('what names a question, a rule or a duty that has gone is answered with what became of it, and not that there is none', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page'));
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
  answered(e, e.dir, 'Q1', '--pick', '2', '--words', 'to the right');
  e.ok(['ask', 'Which side is it?', '--to', 'lead', '--blocks', page]);
  assert.deepEqual(folder(e, 'questions'), ['questions/0/2.json']);
  const passed = e.run(['answer', 'Q2', 'asked the owner: Q1']);
  assert.equal(passed.code, 1);
  assert.match(passed.err, /^minions: Q2 is passed only to an open question to the owner, and Q1 is answered: "right"; nothing is recorded$/m);

  e.ok(['decide', 'prices are whole', '--scope', 'all', '--words', 'whole prices']);
  e.ok(['overturn', 'D2', '--words', 'no more']);
  const b = engineCtx(e.dir, e.env()).board();
  for (const [owner, quote] of [['D2', 'whole prices'], ['Q1', 'to the right']]) {
    const { breaks } = breaksOf(b, { breaks: { owner, quote } });
    assert.equal(breaksText(b, { breaks }), `breaks the owner's words in ${owner}: "${quote}"`);
    assert.deepEqual(breaksJson(b, { breaks }), { breaks: { owner, quote } });
  }

  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.matter('one', ['--ref', 'jira:A-1']);
  e.ok(['duty', 'done', 'O1', '--note', 'selected in the tracker']);
  const twice = e.run(['duty', 'done', 'O1', '--note', 'again']);
  assert.equal(twice.code, 1);
  assert.match(twice.err, /^minions: O1 is done already, by /m);
}));

test('filed --all prints his sentences since the start of today with what each made, on a board where all of it has ended, from the lines of the history', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page', ['--words', 'I want an export page']));
  e.ok(['decide', 'the page is blue', '--scope', `card:${page}`, '--words', 'a blue page']);
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
  answered(e, e.dir, 'Q1', '--pick', '2', '--words', 'to the right');
  e.ok(['drop', page, '--why', 'not needed', '--words', 'drop the page']);
  assert.deepEqual([folder(e, 'questions'), folder(e, 'rules'), e.json(['list', 'cards', '--column', 'ready']).cards], [[], [], []]);

  const said = () => e.json(['filed', '--all']).sentences.slice(1);
  const today = said();
  assert.deepEqual(today.map((s) => s.words), ['I want an export page', 'a blue page', 'to the right', 'drop the page']);
  assert.deepEqual(today[0].cards.map((c) => [String(c.no), c.title, c.column]), [[page, 'the export page', 'dropped']]);
  assert.deepEqual(today[1].rules.map((d) => [d.label, d.text, d.inForce]), [['D1', 'the page is blue', false]]);
  assert.deepEqual([today[2].rules.map((d) => d.label), today[2].also], [['D2'], ['Q1 answered: right']]);
  assert.deepEqual(today[3].changes.map((c) => [String(c.no), c.what]), [[page, 'dropped: not needed']]);
  assert.match(e.ok(['filed', '--words', 'a blue']), /^"a blue page" .*\nrules:\n {2}D1: the page is blue\n {5}scope card:\d+ · ended$/m);

  e.clock.shift(2 * 86_400_000);
  assert.deepEqual(e.json(['filed', '--all']).sentences, [], 'what he said two days ago is not of today');
}));

test('what another machine sent today is of the day he said it: filed --all and today keep his acts of this morning and leave out one from before midnight', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e, undefined, (m) => m.files('the export page'));
  const said = (m) => m.json('filed', '--all').sentences.map((s) => s.words);
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  e.clock.shift(midnight - Date.now() - 15 * 60_000);
  two.goesAway();
  two.ok('decide', 'locks are brass', '--scope', 'all', '--words', 'late last night');
  two.files('the back door');
  e.clock.shift(9 * 3_600_000);
  one.ok('decide', 'floors are oak', '--scope', 'all', '--words', 'this morning');
  one.files('the front door');
  const before = [said(one), one.json('today')];
  two.comesBack();
  two.ok('sync');
  one.ok('sync');
  assert.equal(one.json('list', 'decisions').decisions.length, 2, 'the act of last night has come');
  for (const m of [one, two]) {
    assert.deepEqual(said(m), before[0]);
    const { others, counts, cards } = m.json('today');
    assert.deepEqual([others, counts, cards.map((c) => m.json('show', String(c.no)).title)], [before[1].others, before[1].counts, ['the front door']]);
  }
  assert.ok(before[0].includes('this morning') && !before[0].includes('late last night'));
  assert.deepEqual(before[1].others, { rules: 1 });
  assert.match(one.ok('filed', '--words', 'late last'), /^"late last night" /);
  assert.doesNotMatch(one.ok('filed'), /late last night/, 'the last thing he said is not what came last');
}));

test('a rule and a pruning that were parts of a dropped change say who dropped it, and a rule names no later decision', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop', e.passing('node -e 0'));
  const yes = ['--words', 'yes'];
  e.ok(['add', 'the page', '--kind', 'requirement', '--plain', 'The page.', '--c', '[see] the page works', ...yes]);
  e.ok(['add', '--under', '1.1', '--again', ...yes]);
  e.ok(['decide', 'prices are whole', '--scope', 'all', ...yes]);
  e.ok(['edit', '1', '--add-c', '[see] the page is blue', '--with', '2']);
  e.ok(['decide', 'prices have cents', '--scope', 'all', '--replaces', 'D1', '--in', 'C1']);
  assert.equal(ended(e.ok(['show', 'D2'])), undefined, 'a rule that waits with its change has not ended');
  e.ok(['change', 'drop', 'C1', '--why', 'not now', '--words', 'leave it']);
  const rule = e.ok(['show', 'D2']);
  assert.match(ended(rule), endedBy('owner', '\\S+', '\\(change\\.drop\\): "leave it"'));
  assert.match(rule, /^ended with C1, which it was a part of and which was dropped$/m);
  assert.doesNotMatch(rule, /later decision|in its place/);
  const { person, act, words } = e.json(['show', 'D2']).ended;
  assert.deepEqual([person, act, words], ['owner', 'change.drop', 'leave it']);
  assert.equal(ended(e.ok(['show', 'D1'])), undefined, 'the rule it was to replace holds');
}));

test('a rule with a last day that went earlier with its card says so after that day too, and one that came back with the card and reached the day ran out by itself', withEnv({ env: { MINIONS_TEST_PRESENT: '1' } }, (e) => {
  e.board('a shop');
  const until = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const [page, door] = ['the export page', 'the front door'].map((title) => String(e.matter(title)));
  e.ok(['decide', 'the page is blue', '--scope', `card:${page}`, '--until', until, '--words', 'a blue page']);
  e.ok(['decide', 'the door is red', '--scope', `card:${door}`, '--until', until, '--words', 'a red door']);
  for (const no of [page, door]) e.ok(['drop', no, '--why', 'not needed', '--words', 'drop it']);
  e.ok(['reopen', door, '--words', 'we need it']);
  const last = (label) => e.ok(['show', label]).trim().split('\n').at(-1);
  const before = last('D1');
  assert.match(before, endedBy('owner', '\\S+', `\\(card\\.mark\\), with card ${page}: "drop it"`));
  e.clock.shift(10 * 86_400_000);
  assert.equal(last('D1'), before);
  assert.equal(last('D2'), `ran out by itself on ${until}`);
  e.matter('the window');
  assert.deepEqual(folder(e, 'rules'), []);
  assert.equal(last('D2'), `ran out by itself on ${until}`, 'also once it has left the board');
}));
