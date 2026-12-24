import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, readSpec, withEnv } from '../board.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { actsIn, afterEach, boardOf, goneOnFrom, heardByLead, keptBy, settledAfterEach, withEveryField, writeBoard } from '../Board on files kit.mjs';

const onTrial = { env: { MINIONS_TEST_PRESENT: '1' } };
const LEAD = 'Shop • Lead';
const led = (e, kept) => fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify(kept));
const TWO_WAYS = ['--context', 'There are two ways.', '--option', 'left => they go left', '--option', 'right => they go right', '--recommend', '1', '--because', 'it is shorter'];
const folder = (files, name) => Object.keys(files).filter((file) => file.startsWith(`${name}/`));

test('an answered question leaves no file: the rule it made names it with what was shown, and the line that takes it away says so', withEnv(onTrial, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page'));
  led(e, { thread: 't1', title: LEAD });
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
  const open = keptBy(e).files['questions/0/1.json'];
  assert.deepEqual([open.waits.asks, open.waits.shown, open.said, open.holds], [LEAD, undefined, undefined, { cards: [page] }]);
  led(e, { thread: 't1', title: 'Shop • New lead' });
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'to the right'], { env: { T3CODE_THREAD_ID: 't1' } });
  const { files, lines, first } = keptBy(e);
  const whole = first()['questions/0/1.json'];
  assert.equal(whole.waits.asks, LEAD, 'who asked stays as it was at the moment of asking');
  assert.deepEqual([whole.waits.shown.text, whole.waits.shown.options.map((o) => o.choice)], ['Which way does the page go?', ['left', 'right']]);
  assert.deepEqual([whole.said.pick, whole.said.words, whole.said.signed, whole.said.doubt, whole.said.held_for], [2, 'to the right', null, null, null]);
  assert.match(whole.said.print, /^1:[0-9a-f]{64}$/);
  assert.deepEqual(folder(files, 'questions'), []);
  assert.deepEqual(files['rules/0/1.json'].said.answer, ['Q1', whole.said.print]);
  assert.match(lines.at(-1), / · gone: Q1$/);
  e.ok(['ask', 'How wide is it?', ...TWO_WAYS, '--blocks', page]);
  e.ok(['answer', 'Q2', '--pick', '1', '--words', 'narrow']);
  assert.equal(keptBy(e).files['questions/0/2.json'].said.taken, null, 'it waits until the lead has heard the answer');
}));

test('a rule leaves no file once it is replaced, and one that reaches only cards goes in the act that ends the last of them and is back as it was when one is open again', withEnv(onTrial, (e) => {
  e.board('a shop');
  const [page, till] = ['the export page', 'the till'].map((title) => String(e.matter(title)));
  e.ok(['decide', 'prices are whole', '--scope', 'all', '--words', 'whole prices']);
  e.ok(['decide', 'prices have cents', '--scope', 'all', '--replaces', 'D1', '--words', 'cents again']);
  assert.deepEqual(folder(keptBy(e).files, 'rules'), ['rules/0/2.json']);
  assert.match(keptBy(e).lines.at(-1), / · gone: D1$/);
  e.ok(['decide', 'both keep their names', '--scope', `card:${page}`, '--scope', `card:${till}`, '--words', 'keep the names']);
  const rule = keptBy(e).files['rules/0/3.json'];
  e.ok(['drop', page, '--why', 'not needed', '--words', 'drop it']);
  assert.deepEqual(folder(keptBy(e).files, 'rules'), ['rules/0/2.json', 'rules/0/3.json']);
  e.ok(['drop', till, '--why', 'not needed', '--words', 'drop it']);
  assert.deepEqual(folder(keptBy(e).files, 'rules'), ['rules/0/2.json']);
  assert.match(keptBy(e).lines.at(-1), new RegExp(` · gone: D3 with ${page} ${till}$`));
  e.ok(['reopen', till, '--words', 'we need it']);
  assert.deepEqual(keptBy(e).files['rules/0/3.json'], rule);
  e.ok(['decide', 'the till is grey', '--scope', 'all', '--words', 'grey']);
  assert.ok(keptBy(e).files['rules/0/4.json'], 'no number is given twice');
}));

for (const [form, given] of [['new', onTrial], ['old', {}]]) {
  test(`a rule that lasts until a requirement is met ends then, and holds again after a revert of the landing that met it, a return of its card, and an edit that rewords its criterion (the ${form} form of the record)`, withEnv(given, (e) => {
    e.board();
    const page = String(e.leaf('the page', ['[see] it opens']));
    const [card] = e.ok(['add', '--under', `${page}.1`]).match(/\d+/);
    e.ok(['decide', 'it stays so', '--scope', 'all', '--until', page, ...WORDS]);
    const holds = () => /D1 /.test(e.ok(['list', 'decisions']));
    const built = (name) => {
      const start = git(e.dir, 'rev-parse', 'HEAD');
      commitFile(e.dir, `${name}.txt`, 'x\n', name);
      e.ok(['land', '--here', card, '--since', start]);
      e.ok(['see', page, '--note', 'there', '--by', 'tester']);
      assert.equal(holds(), false, `the requirement is met after the ${name} landing`);
    };
    assert.equal(holds(), true);
    built('first');
    e.ok(['revert', 'B1', '--why', 'so', ...WORDS]);
    assert.equal(holds(), true, 'after a revert');
    built('second');
    e.ok(['return', card, ...WORDS]);
    assert.equal(holds(), true, 'after a return');
    built('third');
    e.ok(['edit', page, '--replace-c', '[see] it opens wide', ...WORDS]);
    assert.equal(holds(), true, 'after its text changed');
  }));
}

test('on a shared board what ended leaves every machine with the act that ended it, which counts there as one act; its number is given to nothing else, and an act that waited and still needs it is told how it ended and by whom', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e, undefined, (m) => m.ok('decide', 'doors are red', '--scope', 'all', ...WORDS));
  two.goesAway();
  two.ok('decide', 'locks are brass', '--scope', 'all', ...WORDS);
  two.ok('decide', 'doors are blue', '--scope', 'all', '--replaces', 'D1', ...WORDS);
  one.ok('decide', 'floors are oak', '--scope', 'all', ...WORDS);
  one.ok('decide', 'floors are pine', '--scope', 'all', '--replaces', 'D2', ...WORDS);
  one.ok('decide', 'doors are green', '--scope', 'all', '--replaces', 'D1', ...WORDS);
  two.comesBack();
  const said = two.ok('sync');
  assert.match(said, /took in 3 acts from origin/);
  assert.match(said, /renumbered: D2 → D5/);
  assert.match(said, /set aside.*D1 \(doors are red\) is ended since you read it, by one on \S+ at \d{4}-\S+/);
  one.ok('sync');
  const rules = (m) => folder(keptBy(m).files, 'rules').map((file) => `${file} ${keptBy(m).files[file].text}`);
  assert.deepEqual(rules(two), ['rules/0/3.json floors are pine', 'rules/0/4.json doors are green', 'rules/0/5.json locks are brass']);
  assert.deepEqual(rules(one), rules(two));
  assert.deepEqual(keptBy(one).lines.filter((line) => line.includes(' · gone: ')).map((line) => line.split(' · gone: ')[1]), ['D2', 'D1']);
}));

// orders in which questions, rules and what goes with them leave the record each way, and come back
const SEEDS = [26, 30];
const orders = new Map();
const spoken = (e, seed) => {
  if (!orders.has(seed)) orders.set(seed, heardByLead(play(e, dice(seed), 30, { spoken: true }).events, dice(seed)));
  return orders.get(seed);
};

for (const seed of SEEDS) {
  test(`what left the record with an act, and what came back with one, is what a board that kept everything would write, after any act of a random order of questions, answers and rules (seed ${seed})`, withEnv({}, (e) => {
    const acts = spoken(e, seed);
    assert.deepEqual(goneOnFrom(acts, afterEach(acts)), []);
  }));
}

// the tables of the specification: what stands before each is the name of its kind, in bold
const SECTION = '### 3.6 ';
const tables = () => {
  const text = readSpec();
  const part = text.slice(text.indexOf(SECTION)).split(/^#{2,3} /m)[1];
  return new Map(part.split(/^(?=\*\*)/m).map((one) => [one.match(/^\*\*([^*]+)\*\*/)?.[1], [...one.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1])]).filter(([, fields]) => fields.length));
};
const KINDS = [[/^questions\//, 'A question'], [/^rules\//, 'A rule'], [/^duties\//, 'A text that goes out'], [/^tags\//, 'A tag'], [/^board\.json$/, 'The board']];

const BESIDE = 'What waits and what was put off on a card, a change or a pruning';
// what a file says of a kind: its things, each with its fields
function saidIn(name, text) {
  const kind = KINDS.find(([file]) => file.test(name))?.[1];
  if (kind) return [[kind, JSON.parse(text)]];
  if (!/^(cards|changes|prunings)\//.test(name)) return [];
  const { waits, said, later, later_merge, texts = [] } = JSON.parse(text);
  return [[BESIDE, Object.fromEntries(Object.entries({ waits, said, later, later_merge }).filter(([, value]) => value))], ...texts.map((one) => ['A text that goes out', one])];
}

test('each file of a question, a rule, a text that goes out, a tag and of the board holds the fields its table in the specification names, each of them on some board, and no other', withEnv({}, (e) => {
  const named = tables();
  const start = named.get('The start of every thing');
  const seen = new Map([...named.keys()].map((kind) => [kind, new Set()]));
  const odd = new Set();
  const asked = readSpec().match(/^The fields of `waits\.asked`:.*$/m)[0].match(/`\w+`/g).map((one) => one.slice(1, -1));
  for (const files of [...settledAfterEach(spoken(e, SEEDS[0])), withEveryField()]) {
    for (const [kind, thing] of [...files].flatMap(([name, text]) => saidIn(name, text))) {
      const rows = named.get(kind);
      for (const key of Object.keys((kind === 'A question' && thing.waits.asked) || {})) if (!asked.includes(key)) odd.add(`waits.asked: ${key}`);
      for (const [key, value] of Object.entries(thing)) {
        const inside = rows.some((row) => row.startsWith(`${key}.`));
        for (const field of inside ? Object.keys(value).map((one) => `${key}.${one}`) : [key]) {
          if (rows.includes(field)) seen.get(kind).add(field);
          else if (start.includes(field) && !['A tag', 'The board', BESIDE].includes(kind)) seen.get('The start of every thing').add(field);
          else odd.add(`${kind}: ${field}`);
        }
      }
    }
  }
  assert.deepEqual([...odd], []);
  assert.deepEqual([...named].flatMap(([kind, rows]) => rows.filter((row) => !seen.get(kind).has(row)).map((row) => `${kind}: ${row}`)), [], 'no board has these');
}));

test('a question that was withdrawn leaves no file, and one the answer of which made no rule stays until the card it was asked about has ended', withEnv(onTrial, (e) => {
  e.board('a shop');
  const page = String(e.matter('the export page'));
  e.ok(['ask', 'Which way does the page go?', ...TWO_WAYS, '--blocks', page]);
  e.ok(['withdraw', 'Q1', '--why', 'it is settled', '--words', 'take it back']);
  assert.deepEqual(folder(keptBy(e).files, 'questions'), []);
  e.ok(['ask', 'How wide is the page?', '--to', 'outside', '--who', 'alice', '--blocks', page]);
  e.ok(['answer', 'Q2', 'as wide as the screen', '--who', 'alice']);
  assert.equal(keptBy(e).files['questions/0/2.json'].answer.text, 'as wide as the screen');
  e.ok(['drop', page, '--why', 'not needed', '--words', 'drop it']);
  assert.deepEqual(folder(keptBy(e).files, 'questions'), []);
}));

test('a setting of the board goes to every machine, one of this machine stays here, and one the form does not have is in no file', withEnv({ env: { MINIONS_TEST_PRESENT: '' } }, (e) => {
  e.board('a shop');
  for (const [key, value] of [['land.auto', 'false'], ['wip', '3'], ['sync.push', 'true'], ['sync.keep', '7']]) e.ok(['set', key, value, '--words', 'yes']);
  const { shared, own } = writeBoard(boardOf(actsIn(e)));
  const [board, machine] = [shared, own].map((files) => JSON.parse(files.get('settings.json')).settings);
  assert.deepEqual([board['land.auto'].value, board['land.auto'].words, machine.wip.value], [false, 'yes', 3]);
  assert.deepEqual(['wip', 'intake', 'sync.push', 'sync.keep'].filter((key) => key in board), []);
  assert.deepEqual(['land.auto', 'intake', 'sync.push', 'sync.keep'].filter((key) => key in machine), []);
}));
