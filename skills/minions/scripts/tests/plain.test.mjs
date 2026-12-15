import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, parts, probeScript } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { plainProblem, readsEnglish, ownerReadsEnglish } from '../lib/plain.mjs';
import { append } from '../lib/store.mjs';
import { boardSummary } from '../lib/hub.mjs';

const PLAIN = 'Twoje zdjęcia znikają po powrocie do listy, więc ich szukasz od nowa.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const tryLine = (r) => r.err.split('\n').find((l) => l.startsWith('try: ') || l.startsWith('do: ')) ?? '';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'Chcę, żeby zdjęcia zostawały na miejscu po powrocie', '--check', `fast=${chk}`]);
}

test('an agent\'s card without a plain line is refused with the corrected command, and nothing is recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const r = e.run(['add', 'photos vanish', '--why', 'the list cache drops them', '--c', '[see] they stay']);
  assert.equal(r.code, 1);
  assert.match(r.err, /a card filed without the owner's words needs a plain line for the owner, and it is missing: write 1 to 3 sentences for the owner/);
  assert.match(r.err, /no file, function or setting names, no card or batch numbers, no terms of the tool; nothing is recorded/);
  assert.equal(tryLine(r), 'try: minions add "photos vanish" --why "the list cache drops them" --c "[see] they stay" --plain "<what goes wrong for the owner, and what he loses>"');
  assert.equal(e.events().length, before);
  assert.match(e.ok(['add', 'photos vanish', '--why', 'the list cache drops them', '--c', '[see] they stay', '--plain', PLAIN]), /^1 ideas/m);
  assert.equal(e.json(['show', '1']).plain, PLAIN);
}));

test('a plain line that speaks to agents is refused, naming what it holds', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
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
    const r = e.run(['add', 'a card', '--plain', text]);
    assert.equal(r.code, 1, text);
    assert.match(r.err, what, text);
  }
  assert.equal(plainProblem('You lose your photos when you go back to the list (on the phone too).'), null);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0);
}));

test('the owner\'s own cards need no plain line; a list of an agent names the card that lacks one and files nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.ok(['add', 'his card', '--words', 'add it']), /^1 ready \(owner\)/m);
  fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify([{ title: 'one', plain: PLAIN }, { title: 'two' }]));
  const r = e.run(['add', '--file', 'cards.json']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 2 of the list \("two"\) needs a plain line for the owner, and it is missing/);
  assert.equal(tryLine(r), 'do: give that card "plain": "<what goes wrong for the owner, and what he loses>" in the list, then minions add --file cards.json');
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
}));

test('an agent sets --plain alone on a card that exists, accepted or in an open batch, without the owner\'s words', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'photos', '--why', 'the list cache drops them', '--c', '[see] they stay', '--area', 'ui', '--words', 'zrób to']);
  assert.match(e.ok(['show', '1']), /^why: the list cache drops them$/m);
  assert.doesNotMatch(e.ok(['show', '1']), /for the owner|for agents/);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.run(['edit', '1', '--why', 'x'], { cwd: wt }).err, /its worker does not edit its cards/);
  assert.match(e.ok(['edit', '1', '--plain', PLAIN], { cwd: wt }), /^1 edited: plain/m);
  const shown = e.ok(['show', '1']).split('\n');
  assert.equal(shown[2], `for the owner: ${PLAIN}`);
  assert.equal(shown[3], 'why, for agents: the list cache drops them');
  assert.match(e.run(['edit', '1', '--plain', 'see B1']).err, /a label such as B12/);
}));

test('the owner\'s list holds each idea with a plain line; one without it waits for the session that leads the board, which next names', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--why', 'cache', '--plain', PLAIN]);
  e.ok(['add', 'old idea', '--kind', 'idea', '--why', 'older', '--plain', 'Older ideas wait for you too.']);
  append(e.dir, { by: 'w1' }, [{ do: 'card.add', no: '+', title: 'filed before plain lines', kind: 'idea', why: 'legacy', criteria: [], tags: [], after: [], caused_by: [] }]);
  assert.match(e.ok(['owner']), new RegExp(`^1\\. 1 {3}→ minions accept 1 --words "…"\\n {3}A new idea, not agreed yet: ${PLAIN.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(e.ok(['owner']), /^2\. 2 {3}→ minions accept 2 --words "…"\n {3}A new idea, not agreed yet: Older ideas wait for you too\.$/m);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2']]);
  assert.match(e.ok(['next']), /^\d+\. 1 idea in Ideas has no plain line, and only the owner's words take it in: give it one so that he can read it: 3 → minions edit 3 --plain "…"$/m);
  assert.doesNotMatch(e.ok(['next']), /accept 3 --note/, 'the session is not offered an accept it would be refused');
  assert.match(e.ok(['show', '3']), /^held by: the session that leads the board, which writes its plain line so that the owner can take it in$/m);
}));

test('a found entry of a report needs a plain line, is refused before anything is recorded, and its card keeps it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'page', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  const before = e.events().length;
  const bad = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the list forgets', why: 'cache' }] }) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /found entry 1 \("the list forgets"\) needs a plain line for the owner, and it is missing/);
  assert.match(tryLine(bad), /^do: give it "plain": "<what goes wrong for the owner, and what he loses>" in the report, then minions report B1 -$/);
  assert.equal(e.events().length, before);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the list forgets', why: 'cache', plain: PLAIN }] }) });
  assert.equal(e.json(['show', '2']).plain, PLAIN);
}));

test('a finding of a verdict needs a plain line, refused before its probe runs', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'auth', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, title: 'a nicer word', why: 'reads oddly', blocks: false, plain: 'Words on the page read better.' }, { breaks: { card: 1, quote: 'works' }, title: 'auth stays open', why: 'anyone gets in', blocks: true, probe: fail, about: 1 }] });
  const before = e.events().length;
  const bad = e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /finding 2 \("auth stays open"\), which becomes a card unless its probe confirms it, needs a plain line for the owner/);
  assert.equal(e.events().length, before);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, title: 'a nicer word', why: 'reads oddly', blocks: false, plain: 'Words on the page read better.' }, { breaks: { card: 1, quote: 'works' }, title: 'auth stays open', why: 'anyone gets in', blocks: true, probe: fail, about: 1, plain: 'Anyone can get in without a password.' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt }), /V1 changes/);
  assert.equal(e.json(['show', '2']).plain, 'Words on the page read better.');
  assert.equal(e.events().find((x) => x.do === 'review.verdict').findings[1].plain, 'Anyone can get in without a password.');
}));

test("the worker, reviewer and lead briefs say how to write the plain line and quote the owner's words, and the lead brief, which writes him questions, says to write to him as to a stranger, with a question that fails and the same one written right", withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const how = /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./;
  const stranger = /Write to (?:the owner|him) as to a stranger who knows only the product: what the thing is, why now, what each choice costs him; no card number, label, file, command or setting name\. Not "Keep P12 of card 1482\?" but "A slow invoice test runs on every change: keep it, or only before releases\?"/;
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(wb, stranger);
  assert.match(wb, /"found": \[\{"title": "…", "plain": "…", "why": "…"/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /Every finding carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(rb, stranger);
  assert.match(rb, /\{"findings": \[\{"title": "…", "plain": "…"/);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = openLead(ctx, 'shape', null);
  assert.match(e.ok(['brief', `L${lead.no}`]), how);
  assert.match(e.ok(['brief', `L${lead.no}`]), stranger);
}));

test('an idea waiting for the owner carries its plain line to the owner\'s list, the board and the hub', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--why', 'cache', '--plain', PLAIN]);
  assert.deepEqual(e.json(['owner']).waiting.find((w) => w.kind === 'idea').plains, { 1: PLAIN });
  assert.deepEqual(boardSummary(e.dir).items.find((w) => w.kind === 'idea').plains, { 1: PLAIN });
  const page = fs.readFileSync(path.join(import.meta.dirname, '..', 'page', 'index.html'), 'utf8');
  assert.match(page, /if \(w\.kind === 'idea'\) return \(\(w\.plains \|\| \{\}\)\[w\.card\]\) \|\| w\.title;/, 'the plain line is the title of the idea in what waits on him');
  assert.match(fs.readFileSync(path.join(import.meta.dirname, '..', 'page', 'hub.html'), 'utf8'), /if \(w\.kind === 'idea'\) return \(\(w\.plains \|\| \{\}\)\[w\.card\]\) \|\| w\.title;/, 'the hub takes the same title');
}));

test('the board page shows a card\'s plain line first and its title under it, marked for agents; the hub shows an idea\'s why under its plain line', () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'page', 'index.html'), 'utf8');
  assert.match(html, /<div class="wl-big">' \+ esc\(c\.plain \|\| c\.title\) \+ '<\/div>' \+\n\s*\(c\.plain && c\.title \? '<p class="wl-sub">For agents: ' \+ esc\(c\.title\) \+ '<\/p>' : ''\)/);
  const hub = fs.readFileSync(path.join(import.meta.dirname, '..', 'page', 'hub.html'), 'utf8');
  assert.match(hub, /if \(w\.kind === 'idea'\) return '<section class="sec"><h3 class="lbl">Why<\/h3><p data-k="idea-title">Card ' \+ esc\(w\.card\) \+ ': ' \+ esc\(w\.title\) \+ '<\/p>' \+ \(w\.why \? '<p class="muted" data-k="idea-why">' \+ esc\(w\.why\)/);
});

test('an idea on For you carries the reason its agent gave, from the owner list to the row and to the hub', () => {
  const root = path.join(import.meta.dirname, '..');
  const views = fs.readFileSync(path.join(root, 'lib', 'views.mjs'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'lib', 'hub.mjs'), 'utf8');
  const page = fs.readFileSync(path.join(root, 'page', 'index.html'), 'utf8');
  const hubPage = fs.readFileSync(path.join(root, 'page', 'hub.html'), 'utf8');
  assert.match(views, /kind: 'idea', item: `\${c\.no}`, label: `\${c\.no}`, name: `\${c\.no}`, say, title: c\.title, why: c\.why \?\? null,/);
  assert.match(views, /const say = ideaSay\(`\${c\.no}`, isProposal\(c\), !refused\);/);
  assert.match(views, /lookParts: seen, why, plains, touches, today, will, alters, builds, branches, meets, branch, links, needs, waitsFor, cause, told, about, gist \}\) => \(\{/);
  assert.match(views, /\.\.\.\(kind === 'idea' \? \{ why, plains \} : \{\}\)/);
  assert.match(hub, /lookParts, branch, why, plains, touches, today, will, alters, builds, branches, needs, waitsFor, cause, told, about, gist \}\) => \(/);
  assert.match(hub, /\.\.\.\(kind === 'idea' \? \{ why, plains \} : \{\}\)/);
  assert.ok(page.length > 0);
  assert.match(hubPage, /\.\.\.\(w\.kind === 'idea' \? \{ whys: \{ \[w\.cards\[0\]\]: w\.why \} \} : \{\}\)/);
  assert.match(hubPage, /<p class="muted" data-k="idea-why">' \+ esc\(w\.why\)/, 'the hub shows the reason with its own code');
});

test('a plural in brackets is an ordinary word; a call with an argument is still a function call', () => {
  assert.equal(plainProblem('Every photo(s) and file(ies) you add is lost when the page reloads.'), null);
  assert.equal(plainProblem('Po powrocie do listy tracisz wybrany plik(i) i szukasz go od nowa.'), null);
  assert.match(plainProblem('When fileCards() runs twice it breaks.'), /^it holds a function call \("fileCards\(\)"\)/);
  assert.match(plainProblem('Each refuse(card) call drops the list.'), /^it holds a function call \("refuse\(card\)"\)/);
});

test('a list whose plain line is not one string is refused for an agent and for the owner, and files nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify([{ title: 'photos vanish', plain: { pl: PLAIN } }]));
  assert.equal(plainProblem({ pl: PLAIN }), 'it is not one string');
  const agent = e.run(['add', '--file', 'cards.json']);
  assert.equal(agent.code, 1);
  assert.match(agent.err, /card 1 of the list \("photos vanish"\) needs a plain line for the owner, and it is not one string/);
  const owner = e.run(['add', '--file', 'cards.json', '--words', 'add them']);
  assert.equal(owner.code, 1);
  assert.match(owner.err, /card 1 of the list \("photos vanish"\) needs a plain line for the owner, and it is not one string/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0);
}));

test('an agent\'s question to the owner is written for him: each of its parts; to the lead and from the owner it is free', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  for (const [args, what] of [
    [['Card 62 lost its section, keep it?', ...parts()], /the question does not stand: it holds a card or batch number/],
    [['Keep it?', ...parts({ context: 'It is in views.mjs now.' })], /the context does not stand: it holds a file name/],
    [['Which one?', ...parts({ options: ['the old one', 'what B12 did'] })], /option 2 does not stand: it holds a label such as B12/],
  ]) {
    const r = e.run(['ask', ...args]);
    assert.equal(r.code, 1, args[0]);
    assert.match(r.err, what);
    assert.match(r.err, /the owner reads a question to him, and .+ does not stand: .+ each part is written in the language of his own words here.+nothing is recorded/s);
    assert.match(tryLine(r), /^try: minions ask /);
  }
  assert.equal(e.events().length, before);
  e.ok(['ask', 'Is the part in views.mjs frozen?', '--to', 'lead']);
  e.ok(['ask', 'Does card 3 matter to the bank?', '--to', 'outside', '--who', 'Anna', '--default', 'no']);
  e.ok(['ask', 'Zostawić #3?', '--words', 'zapytaj o #3']);
}));

test('a question to the owner is refused for a card number after a word of his language, a label, a file, a command or a setting in any part, and the refusal lists every one', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const r = e.run(['ask', 'Czy zatwierdzasz zmianę z X3?', '--context', 'Chodzi o jedną zmianę w review.clears i w pliku views.mjs.', '--option', 'Tak => praca rusza, minions report', '--option', 'Nie => C7 zostaje', '--recommend', '1', '--because', 'Tak jest bezpieczniej, jak zapisaliśmy w karcie 1482 i w partii 12.', '--meanwhile', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /the question does not stand: it holds a label such as B12 or V3 \("X3"\): the owner reads it, not an agent/);
  assert.match(r.err, /the context does not stand: it holds a setting name \("review\.clears"\), a file name \("views\.mjs"\)/);
  assert.match(r.err, /option 1 does not stand: it holds a command \("minions report"\)/);
  assert.match(r.err, /option 2 does not stand: it holds a label such as B12 or V3 \("C7"\)/);
  assert.match(r.err, /the reason does not stand: it holds a card or batch number \("karcie 1482"\), a card or batch number \("partii 12"\)/);
  assert.match(r.err, /nothing is recorded/);
  assert.equal(e.events().length, before, 'nothing is recorded');
  for (const [text, what] of [
    ['Jak w zadaniu nr 7.', /a card or batch number \("zadaniu nr 7"\)/], ['Wie auf der Karte 12.', /a card or batch number \("Karte 12"\)/], ['Comme la carte 40.', /a card or batch number \("carte 40"\)/],
    ['Run git push first.', /a command \("git push"\)/], ['Set engine.tags there.', /a setting name \("engine\.tags"\)/], ['It came from R1003.', /a label such as B12 or V3 \("R1003"\)/],
  ]) assert.match(plainProblem(text), what, text);
  for (const text of ['Wydanie 0.5.0 wychodzi w grudniu 2026 roku, z 56 gałęziami.', 'Ta karta trzyma 3 pytania.', 'Zostało 12 kart do sprawdzenia.', 'Pick the example.com address, e.g. the old one.', 'Minions shows your list.', 'Version 2.1 keeps your page.']) assert.equal(plainProblem(text), null, text);
  e.ok(['ask', 'Czy zatwierdzasz zmianę?', '--context', 'Chodzi o jedną zmianę, która zmienia 3 ekrany.', '--option', 'Tak => praca rusza', '--option', 'Nie => nic się nie zmienia', '--recommend', '1', '--because', 'Tak jest bezpieczniej.', '--meanwhile', '1']);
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
  assert.equal(ownerReadsEnglish({ ownerActs: [{ words: 'I deploy it myself', via: 'chat' }] }), true);
  for (const said of ['Bitte macht das schneller fertig', 'das ist gut so, weiter', 'zrob to do jutra', 'dzial IT musi to zatwierdzic', 'my to zrobimy by go nie bylo', 'la page a un bug', 'het is een test of niet', 'vi har brug for at se den', 'Сделай это до завтра', 'zmien napis "Add new card" na polski', 'Zmień napis Add a new card na polski, żeby było jasne']) assert.equal(readsEnglish(said), false, said);
});

test('a short English sentence made only of words English shares with other languages and of ordinary words reads as English, unless it holds a word of another language', () => {
  for (const said of ['Go for option 2', 'Option 1 is fine', 'I test it on staging', 'Write tests for it', 'I review it on my phone', 'it is on example.com']) {
    assert.equal(readsEnglish(said), true, said);
    assert.equal(ownerReadsEnglish({ ownerActs: [{ words: said, via: 'chat' }] }), true, said);
  }
  for (const said of ['my to zrobimy by go nie bylo', 'zrob to do jutra', 'dodaj to do listy', 'go na produkcje', 'das ist so', 'het is een test', 'la page a un bug', 'alles so lassen', 'no cambies nada', 'it to przerzuci']) assert.equal(readsEnglish(said), false, said);
});
