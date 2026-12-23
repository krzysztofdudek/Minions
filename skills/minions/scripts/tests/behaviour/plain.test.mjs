import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, parts, inlineScript, skillPart, wtOf } from '../board.mjs';
import { plainProblem, readsEnglish } from '../../lib/plain.mjs';

const PLAIN = 'Twoje zdjęcia znikają po powrocie do listy, więc ich szukasz od nowa.';
const tryLine = (r) => r.err.split('\n').find((l) => l.startsWith('try: ') || l.startsWith('do: ')) ?? '';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--words', HIS, '--check', `fast=${chk}`]);
}

const HIS = 'Chcę, żeby zdjęcia zostawały na miejscu po powrocie';
const cards = (e) => e.json(['list']).cards;
const filedAs = (out) => String(out.match(/^(\d+) /m)[1]);

test('an agent\'s card without a plain line is refused with the corrected command, and nothing is recorded', withEnv({ git: false }, (e) => {
  e.board('g');
  let r;
  assert.equal(e.wrote(() => { r = e.run(['add', 'photos vanish', '--result', 'record', '--why', 'the list cache drops them', '--c', '[see] they stay']); }), false);
  assert.equal(r.code, 1);
  assert.match(r.err, /a card filed without the owner's words needs a plain line for the owner, and it is missing: write 1 to 3 sentences for the owner/);
  assert.match(r.err, /no file, function or setting names, no card or batch numbers, no terms of the tool; nothing is recorded/);
  assert.equal(tryLine(r), 'try: minions add "photos vanish" --result record --why "the list cache drops them" --c "[see] they stay" --plain "<what goes wrong for the owner, and what he loses>"');
  assert.match(e.ok(['add', 'photos vanish', '--result', 'record', '--why', 'the list cache drops them', '--c', '[see] they stay', '--plain', PLAIN]), /^1 ideas/m);
  assert.equal(e.json(['show', '1']).plain, PLAIN);
}));

test('a plain line that speaks to agents is refused, naming what it holds', withEnv({ git: false }, (e) => {
  e.board('g');
  for (const [text, what] of [
    ['fileCards drops `plain` here', /a backtick/],
    ['It comes back from B12 every time.', /a label such as B12/],
    ['Like card 40, it loses the photos.', /a card or batch number/],
    ['The page in views.mjs is wrong.', /a file name/],
    ['Set --wip to two and it breaks.', /a command flag/],
    ['When fileCards() runs twice it breaks.', /a function call/],
    ['...', /no letter or digit/],
    ['x'.repeat(501), /501 characters/],
  ]) {
    const r = e.run(['add', 'a card', '--result', 'record', '--plain', text]);
    assert.equal(r.code, 1, text);
    assert.match(r.err, what, text);
  }
  assert.equal(plainProblem('You lose your photos when you go back to the list (on the phone too).'), null);
  assert.equal(cards(e).length, 0);
}));

test('the owner\'s own cards need no plain line; a list of an agent names the card that lacks one and files nothing', withEnv({ git: false }, (e) => {
  e.board('g');
  assert.match(e.ok(['add', 'his card', '--result', 'record', '--words', 'add it']), /^1 ready \(owner\)/m);
  fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify([{ title: 'one', plain: PLAIN, result: 'record' }, { title: 'two', result: 'record' }]));
  const r = e.run(['add', '--file', 'cards.json']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 2 of the list \("two"\) needs a plain line for the owner, and it is missing/);
  assert.equal(tryLine(r), 'do: give that card "plain": "<what goes wrong for the owner, and what he loses>" in the list, then minions add --file cards.json');
  assert.equal(cards(e).length, 1);
}));

test('an agent sets --plain alone on a card that exists, accepted or in an open batch, without the owner\'s words', withEnv({}, (e) => {
  setup(e);
  e.matter('photos', ['--why', 'the list cache drops them', '--c', '[see] they stay', '--area', 'ui', '--words', 'zrób to']);
  assert.match(e.ok(['show', '1']), /^why: the list cache drops them$/m);
  assert.doesNotMatch(e.ok(['show', '1']), /for the owner|for agents/);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.run(['edit', '1', '--why', 'x'], { cwd: wt }).err, /its worker does not edit its cards/);
  assert.match(e.run(['edit', '1', '--plain', PLAIN], { cwd: wt }).err, /its worker does not edit its cards/);
  assert.match(e.ok(['edit', '1', '--plain', PLAIN]), /^1 edited: plain/m);
  const shown = e.ok(['show', '1']).split('\n');
  assert.equal(shown[2], `for the owner: ${PLAIN}`);
  assert.equal(shown[3], 'why, for agents: the list cache drops them');
  assert.match(e.run(['edit', '1', '--plain', 'see B1']).err, /a label such as B12/);
}));

test('a found entry of a report needs a plain line, is refused before anything is recorded, and its card keeps it', withEnv({}, (e) => {
  setup(e);
  const page = e.card('page', '[see] ok', ['--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  let bad;
  assert.equal(e.wrote(() => { bad = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [page]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the list forgets', why: 'cache' }] }) }); }), false);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /found entry 1 \("the list forgets"\) needs a plain line for the owner, and it is missing/);
  assert.match(tryLine(bad), /^do: give it "plain": "<what goes wrong for the owner, and what he loses>" in the report, then minions report B1 -$/);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [page]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the list forgets', why: 'cache', plain: PLAIN }] }) });
  assert.equal(e.thing(cards(e).find((c) => c.title === 'the list forgets').no).plain, PLAIN);
}));

test('a finding of a verdict needs a plain line, refused before its probe runs', withEnv({}, (e) => {
  setup(e);
  const auth = e.card('auth', 'works', ['--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(auth)]));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const fail = inlineScript('process.exit(1)\n');
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, title: 'a nicer word', why: 'reads oddly', blocks: false, plain: 'Words on the page read better.' }, { breaks: { card: auth, quote: 'works' }, title: 'auth stays open', why: 'anyone gets in', blocks: true, probe: fail, about: auth }] });
  let bad;
  assert.equal(e.wrote(() => { bad = e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt }); }), false);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /finding 2 \("auth stays open"\), which becomes a card unless it is confirmed, needs a plain line for the owner/);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, title: 'a nicer word', why: 'reads oddly', blocks: false, plain: 'Words on the page read better.' }, { breaks: { card: auth, quote: 'works' }, title: 'auth stays open', why: 'anyone gets in', blocks: true, probe: fail, about: auth, plain: 'Anyone can get in without a password.' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt }), /V1 changes/);
  assert.equal(e.thing(cards(e).find((c) => c.title === 'a nicer word').no).plain, 'Words on the page read better.');
  assert.equal(e.thing('V1').verdict.findings[1].plain, 'Anyone can get in without a password.');
}));

test("the worker and reviewer briefs say how to write the plain line and quote the owner's words, and neither tells the agent to write to him as to a stranger", withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const leaf = e.leaf('x', '[see] y', ['--words', HIS]);
  const x = filedAs(e.ok(['add', '--under', `${leaf}.1`, '--area', 'a', '--words', HIS]));
  const wt = wtOf(e.ok(['dispatch', x]));
  const stranger = /Write to (?:the owner|him) as to a stranger who knows only the product: what the thing is, why now, what each choice costs him; no card number, label, file, command or setting name\. Not "Keep P12 of card 1482\?" but "A slow invoice test runs on every change: keep it, or only before releases\?"/;
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(wb, stranger);
  assert.match(wb, /"found": \[\{"under": "<requirement>\.<n>", "test": "…", "difficulty": "…"\}, \{"requirement": <n>, "title": "…", "plain": "…"/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /Every finding carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(rb, stranger);
  assert.match(rb, /\{"findings": \[\{"title": "…", "plain": "…"/);
}));

test('how a question to the owner is written, for a person who has read nothing, stands in the skill of the session that leads and in the brief of a debt reviewer', withEnv({}, (e) => {
  const ask = skillPart('The commands').split('\n#### `ask`\n')[1].split('\n#### ')[0];
  assert.match(ask, /Write it for a person who knows only the product: say what each thing is and what each option gives or costs him, and name no card, batch, file or command\./);
  setup(e);
  const x = e.card('x', '[see] y', ['--area', 'a', '--words', HIS]);
  const wt = wtOf(e.ok(['dispatch', String(x)]));
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^# Reviewer brief · review V1 of everything landed since /m);
  assert.match(brief, /A drift entry may reach the owner as a question: write each of its parts the same way\. Write to him as to a stranger who knows only the product: what the thing is, why now, what each choice costs him; no card number, label, file, command or setting name\./);
}));

test("an idea waiting for the owner carries its plain line to the owner's list and the board", withEnv({ git: false }, (e) => {
  e.board('g', ['--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--result', 'record', '--why', 'cache', '--plain', PLAIN]);
  assert.deepEqual(e.owner().waiting.find((w) => w.kind === 'idea').plains, { 1: PLAIN });
  assert.deepEqual(e.state().waiting.find((w) => w.kind === 'idea').plains, { 1: PLAIN });
}));

test("an idea on For you carries the reason its agent gave, from the owner list to the state", withEnv({ git: false }, (e) => {
  e.board('g', ['--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--result', 'record', '--why', 'the list forgets them', '--plain', PLAIN]);
  for (const { waiting } of [e.owner(), e.state()]) {
    const idea = waiting.find((w) => w.kind === 'idea');
    assert.equal(idea.why, 'the list forgets them');
    assert.deepEqual(idea.say.map((x) => x.said), ['1: accept', '1: put away', '1: drop']);
  }
}));

test('a plural in brackets is an ordinary word; a call with an argument is still a function call', () => {
  assert.equal(plainProblem('Every photo(s) and file(ies) you add is lost when the page reloads.'), null);
  assert.equal(plainProblem('Po powrocie do listy tracisz wybrany plik(i) i szukasz go od nowa.'), null);
  assert.match(plainProblem('When fileCards() runs twice it breaks.'), /^it holds a function call \("fileCards\(\)"\)/);
  assert.match(plainProblem('Each refuse(card) call drops the list.'), /^it holds a function call \("refuse\(card\)"\)/);
});

test('a list whose plain line is not one string is refused for an agent and for the owner, and files nothing', withEnv({ git: false }, (e) => {
  e.board('g');
  fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify([{ title: 'photos vanish', result: 'record', plain: { pl: PLAIN } }]));
  assert.equal(plainProblem({ pl: PLAIN }), 'it is not one string');
  const agent = e.run(['add', '--file', 'cards.json']);
  assert.equal(agent.code, 1);
  assert.match(agent.err, /card 1 of the list \("photos vanish"\) needs a plain line for the owner, and it is not one string/);
  const owner = e.run(['add', '--file', 'cards.json', '--words', 'add them']);
  assert.equal(owner.code, 1);
  assert.match(owner.err, /card 1 of the list \("photos vanish"\) needs a plain line for the owner, and it is not one string/);
  assert.equal(cards(e).length, 0);
}));

test('an agent\'s question to the owner is written for him: each of its parts; to the lead and from the owner it is free', withEnv({ git: false }, (e) => {
  e.board('g');
  for (const [args, what] of [
    [['Card 62 lost its section, keep it?', ...parts()], /the question does not stand: it holds a card or batch number/],
    [['Keep it?', ...parts({ context: 'It is in views.mjs now.' })], /the context does not stand: it holds a file name/],
    [['Which one?', ...parts({ options: ['the old one', 'what B12 did'] })], /option 2 does not stand: it holds a label such as B12/],
  ]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['ask', ...args]); }), false, args[0]);
    assert.equal(r.code, 1, args[0]);
    assert.match(r.err, what);
    assert.match(r.err, /the owner reads a question to him, and .+ does not stand: .+ each part is written in the language of his own words here.+nothing is recorded/s);
    assert.match(tryLine(r), /^try: minions ask /);
  }
  e.ok(['ask', 'Is the part in views.mjs frozen?', '--to', 'lead']);
  e.ok(['ask', 'Does card 3 matter to the bank?', '--to', 'outside', '--who', 'Anna', '--default', 'no']);
  e.ok(['ask', '--scope', 'once', 'Zostawić #3?', '--words', 'zapytaj o #3']);
}));

test('a question to the owner is refused for a card number after a word of his language, a label, a file, a command or a setting in any part, and the refusal lists every one', withEnv({ git: false }, (e) => {
  e.board('g');
  let r;
  assert.equal(e.wrote(() => { r = e.run(['ask', 'Czy zatwierdzasz zmianę z X3?', '--context', 'Chodzi o jedną zmianę w review.clears i w pliku views.mjs.', '--option', 'Tak => praca rusza, minions report', '--option', 'Nie => C7 zostaje', '--recommend', '1', '--because', 'Tak jest bezpieczniej, jak zapisaliśmy w karcie 1482 i w partii 12.', '--meanwhile', '1', '--allowed-by', 'go on with what you recommend']); }), false, 'nothing is recorded');
  assert.equal(r.code, 1);
  assert.match(r.err, /the question does not stand: it holds a label such as B12 or V3 \("X3"\): the owner reads it, not an agent/);
  assert.match(r.err, /the context does not stand: it holds a setting name \("review\.clears"\), a file name \("views\.mjs"\)/);
  assert.match(r.err, /option 1 does not stand: it holds a command \("minions report"\)/);
  assert.match(r.err, /option 2 does not stand: it holds a label such as B12 or V3 \("C7"\)/);
  assert.match(r.err, /the reason does not stand: it holds a card or batch number \("karcie 1482"\), a card or batch number \("partii 12"\)/);
  assert.match(r.err, /nothing is recorded/);
  for (const [text, what] of [
    ['Jak w zadaniu nr 7.', /a card or batch number \("zadaniu nr 7"\)/], ['Wie auf der Karte 12.', /a card or batch number \("Karte 12"\)/], ['Comme la carte 40.', /a card or batch number \("carte 40"\)/],
    ['Run git push first.', /a command \("git push"\)/], ['Set engine.tags there.', /a setting name \("engine\.tags"\)/], ['It came from R1003.', /a label such as B12 or V3 \("R1003"\)/],
  ]) assert.match(plainProblem(text), what, text);
  for (const text of ['Wydanie 0.5.0 wychodzi w grudniu 2026 roku, z 56 gałęziami.', 'Ta karta trzyma 3 pytania.', 'Zostało 12 kart do sprawdzenia.', 'Pick the example.com address, e.g. the old one.', 'Minions shows your list.', 'Version 2.1 keeps your page.']) assert.equal(plainProblem(text), null, text);
  e.ok(['ask', '--scope', 'once', 'Czy zatwierdzasz zmianę?', '--context', 'Chodzi o jedną zmianę, która zmienia 3 ekrany.', '--option', 'Tak => praca rusza', '--option', 'Nie => nic się nie zmienia', '--recommend', '1', '--because', 'Tak jest bezpieczniej.', '--meanwhile', '1', '--allowed-by', 'go on with what you recommend']);
}));

test('the labels a clone that does not drive the board gives are refused as a number is', () => {
  for (const label of ['Bgaia-b1', 'Vgaia-v1', 'Qgaia-box-q2', 'Rm-r1003', 'Pm-4-p1', 'Dgaia-d7', 'Lgaia-l1', 'Agaia-a12', 'Ogaia-o3']) {
    assert.match(plainProblem(`It comes back from ${label} every time.`), /^it holds a label such as B12 or V3 /, label);
  }
  for (const text of ['Card gaia-3 loses your photos.', 'You lose what batch gaia-box-12 saved.']) assert.match(plainProblem(text), /^it holds a card or batch number /, text);
  assert.match(plainProblem('Your photos vanish again (#gaia-3).'), /^it holds a card number /);
  for (const text of ['Your COVID-19 note and the UTF-8 export are lost.', 'The Build-2 screen forgets your list.', 'Your card USB-3 reader is not found.']) assert.equal(plainProblem(text), null, text);
});

test('short English sentences, also with an accented word or a foreign quote, read as English; words English shares with other languages do not make a sentence English', () => {
  for (const said of ['add dark mode toggle to settings page', 'fix login bug on Safari first', 'looks good, go ahead', 'ship it as soon as possible', 'fix the café page layout', 'don’t touch the billing module', 'we are done for today', 'move “Zażółć gęślą jaźń” to the top', 'I deploy it myself', 'Each invoice gets its own number']) assert.equal(readsEnglish(said), true, said);
  for (const said of ['Bitte macht das schneller fertig', 'das ist gut so, weiter', 'zrob to do jutra', 'dzial IT musi to zatwierdzic', 'my to zrobimy by go nie bylo', 'la page a un bug', 'het is een test of niet', 'vi har brug for at se den', 'Сделай это до завтра', 'zmien napis "Add new card" na polski', 'Zmień napis Add a new card na polski, żeby było jasne']) assert.equal(readsEnglish(said), false, said);
});

test('a short English sentence made only of words English shares with other languages and of ordinary words reads as English, unless it holds a word of another language', () => {
  for (const said of ['Go for option 2', 'Option 1 is fine', 'I test it on staging', 'Write tests for it', 'I review it on my phone', 'it is on example.com']) {
    assert.equal(readsEnglish(said), true, said);
  }
  for (const said of ['my to zrobimy by go nie bylo', 'zrob to do jutra', 'dodaj to do listy', 'go na produkcje', 'das ist so', 'het is een test', 'la page a un bug', 'alles so lassen', 'no cambies nada', 'it to przerzuci']) assert.equal(readsEnglish(said), false, said);
});

// a shop with one agreed requirement of two [run] criteria, whose tests are read from the check, and a card under the first in work in B1
function shopInWork(e) {
  const suite = script(e, 'suite.mjs', `import fs from 'node:fs';
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s"><testcase classname="s" name="totals"/><testcase classname="s" name="rounding">' + (fs.existsSync('rounding.txt') ? '<failure/>' : '') + '</testcase></testsuite>');
`);
  e.board('a shop that sells', ['--words', HIS, '--check', `fast=${suite}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', HIS]);
  e.ok(['set', 'land.auto', 'false', '--words', HIS]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  const leaf = e.leaf('invoices add up', ['[run] every total adds up', '[run] the tax is rounded once'], ['--words', HIS]);
  const card = filedAs(e.ok(['add', '--under', `${leaf}.1`, '--area', 'till', '--words', HIS]));
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'receipt.txt', 'x\n', 'a receipt');
  return { wt, leaf, card };
}

// the words of the line "try: minions …" as a shell reads them
const wordsOfTry = (line) => [...line.replace(/^try: minions /, '').matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => (m[1] == null ? m[2] : m[1].replace(/\\(.)/g, '$1')));

test('a requirement filed or reworded without the owner\'s words needs a plain line, and the command its refusal prints runs once the line is written in; his own needs none', withEnv({}, (e) => {
  e.board('g', ['--words', HIS]);
  const add = ['add', 'photos stay', '--kind', 'requirement', '--c', '[see] they stay'];
  let r;
  assert.equal(e.wrote(() => { r = e.run(add); }), false);
  assert.equal(r.code, 1);
  assert.match(r.err, /a requirement filed without the owner's words needs a plain line for the owner, and it is missing: write .*; nothing is recorded/);
  assert.equal(e.wrote(() => { assert.match(e.run([...add, '--plain', 'Like card 40.']).err, /a card or batch number/); }), false);
  const filed = filedAs(e.ok(wordsOfTry(tryLine(r)).map((w) => (w.startsWith('<') ? PLAIN : w))));
  assert.equal(e.thing(filed).plain, PLAIN);
  let again;
  assert.equal(e.wrote(() => { again = e.run(['edit', filed, '--plain', 'See B12.']); }), false);
  assert.match(again.err, new RegExp(`requirement ${filed} needs a plain line for the owner, and it holds a label`));
  e.ok(wordsOfTry(tryLine(again)).map((w) => (w.startsWith('<') ? 'Your photos stay.' : w)));
  assert.equal(e.thing(filed).plain, 'Your photos stay.');
  e.ok(['add', 'his own', '--kind', 'requirement', '--c', '[see] ok', '--words', HIS]);
}));

test('a requirement proposed in a report or a verdict needs a plain line, and a defect on an agreed criterion, which holds no text, needs none', withEnv({}, (e) => {
  const { wt, leaf, card } = shopInWork(e);
  const proposal = { title: 'a receipt goes out by mail', criteria: ['[see] a receipt arrives by mail'] };
  const report = (found) => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'receipt.txt', tests: { [`${card}.1`]: ['totals'] } } }, found }) });
  let r;
  assert.equal(e.wrote(() => { r = report([proposal]); }), false);
  assert.match(r.err, /found entry 1 \("a receipt goes out by mail"\) needs a plain line for the owner, and it is missing/);
  assert.equal(report([{ ...proposal, plain: PLAIN }]).code, 0);
  const rv = e.ok(['review', 'B1']);
  commitFile(wt, 'rounding.txt', 'twice\n', 'rounded twice');
  const defect = { title: 'the tax is rounded twice', why: 'seen', blocks: false, breaks: { requirement: Number(leaf), quote: 'the tax is rounded once' }, test: 'rounding' };
  const newer = { title: 'a receipt is kept', why: 'seen', blocks: false, beyond: true, done: ['[see] a receipt is found later'] };
  const verdict = (findings) => {
    inbox(e, 'V1', { findings });
    return e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  };
  let bad;
  assert.equal(e.wrote(() => { bad = verdict([defect, newer]); }), false);
  assert.match(bad.err, /finding 2 \("a receipt is kept"\), which becomes a card unless it is confirmed, needs a plain line for the owner/);
  const good = verdict([defect, { ...newer, plain: PLAIN }]);
  assert.equal(good.code, 0, good.err);
}));
