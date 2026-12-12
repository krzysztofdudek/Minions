import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, git, wtOf, PROCESSES } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';

function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function land(e, no, file, { review = false } = {}) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  const batch = e.json(['show', String(no)]).batch;
  const brief = review ? (e.ok(['review', batch]), e.ok(['brief', e.json(['board']).reviews.at(-1).label])) : null;
  return { out: e.ok(['land', batch]), brief, batch };
}

const tip = (e) => git(e.dir, 'rev-parse', 'main').trim();
const DAY = /\d{4}-\d{2}-\d{2}/.source;

test('a landing that changes a delivered requirement\'s places, or any landing for one with no places, marks it to re-prove; the gate and the review brief name it, and a fresh proof clears it', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--words', 'what the app does already']);
  e.ok(['tick', '3', '--words', 'it does']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax rounding', '--c', '[see] ok', '--words', 'w']);

  const other = land(e, 4, 'footer.txt');
  assert.match(other.out, /^delivered requirements to re-prove: 3 \(no places in code: every landing reaches it\)$/m);
  assert.equal(e.json(['show', '1']).delivery.reprove, null, 'a landing that leaves its places alone asks nothing of it');
  assert.equal(e.json(['show', '3']).delivery.reprove.batch, other.batch);

  const touching = land(e, 5, 'tax.txt', { review: true });
  assert.match(touching.out, /^delivered requirements to re-prove: 1 \(it changed its places\); 3 \(no places in code: every landing reaches it\)$/m);
  assert.match(touching.brief, /^## Delivered requirements this work reaches, to re-prove\n- requirement 1 · invoices show the tax: delivered, and this work changes tax\.txt, one of its places\.\n- with no places in code, so every landing reaches them: requirement 3\.\nEach is to be proven again once this lands/m);

  const one = e.json(['show', '1']);
  assert.equal(one.column, 'delivered');
  assert.deepEqual({ batch: one.delivery.reprove.batch, cards: one.delivery.reprove.cards, files: one.delivery.reprove.files, commit: one.delivery.reprove.commit, waits: one.delivery.reprove.waits }, { batch: touching.batch, cards: [5], files: ['tax.txt'], commit: tip(e), waits: ['a fresh look ([see] 1)'] });
  assert.match(e.ok(['show', '1']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at [0-9a-f]{7} · to re-prove: ${touching.batch} \\(card 5\\) changed tax\\.txt, one of its places on ${DAY} at ${tip(e).slice(0, 7)}; waits for a fresh look \\(\\[see\\] 1\\) · `, 'm'));

  const gate = e.run(['gate']);
  assert.equal(gate.code, 1, gate.all);
  assert.match(gate.out, /^to re-prove: 2, each changed by a landing after it was delivered/m);
  assert.match(gate.out, new RegExp(`^  1 · invoices show the tax · ${touching.batch} \\(card 5\\) changed tax\\.txt, one of its places · waits for a fresh look \\(\\[see\\] 1\\)$`, 'm'));
  assert.match(gate.out, /^ {2}3 · the app opens · B\d+ \(card 5\) reached it, since it has no places in code · waits for the owner's tick$/m);
  assert.match(gate.out, /^not ready: .*2 delivered requirements to re-prove/m);

  e.ok(['see', '1', '--note', 'the rounding keeps the tax line', '--by', 'tester']);
  e.ok(['tick', '3', '--words', 'still opens']);
  for (const no of ['1', '3']) {
    const d = e.json(['show', no]).delivery;
    assert.equal(d.reprove, null);
    assert.equal(d.reproven.commit, tip(e));
  }
  assert.match(e.ok(['show', '1']), new RegExp(`· proven again on ${DAY} at ${tip(e).slice(0, 7)} ·`));
  assert.doesNotMatch(e.run(['gate']).out, /re-prove/);
}));

test('every requirement shows the day and the target commit it was delivered at, in text and in JSON', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  const proven = tip(e);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--words', 'what the app does already']);
  commitFile(e.dir, 'readme.txt', 'by hand\n', 'a commit by hand');
  const ticked = tip(e);
  e.ok(['tick', '3', '--words', 'it does']);

  const one = e.json(['show', '1']).delivery;
  assert.equal(one.by, 'proof');
  assert.equal(one.delivered.commit, proven);
  assert.match(one.delivered.day, new RegExp(`^${DAY}$`));
  const three = e.json(['show', '3']).delivery;
  assert.equal(three.by, 'tick');
  assert.equal(three.delivered.commit, ticked);

  assert.match(e.ok(['show', '1']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${proven.slice(0, 7)} · 1 card came from it, all done$`, 'm'));
  assert.match(e.ok(['show', '3']), new RegExp(`^requirement: delivered · by the owner's tick on ${DAY} at ${ticked.slice(0, 7)} · nothing cut from it yet$`, 'm'));
  assert.match(e.ok(['requirements']), new RegExp(`^3 · the app opens · requirement, delivered on ${DAY} at ${ticked.slice(0, 7)}$`, 'm'));
  assert.match(e.ok(['board']), new RegExp(`by the owner's tick on ${DAY} at ${ticked.slice(0, 7)}`));

  const rows = Object.fromEntries(e.json(['board']).requirements.map((r) => [r.no, r.delivery.delivered]));
  assert.equal(rows[1].commit, proven);
  assert.equal(rows[3].commit, ticked);
  const tree = e.json(['requirements']).tree;
  assert.equal(tree.find((n) => n.card === 3).delivery.delivered.commit, ticked);
}));

test('the release gate proves every delivered requirement\'s [run] criteria again with the runs of their own tests at the tip, adds no run of a check for them, and lists one whose test is red there as no longer proven', withEnv({}, (e) => {
  const reads = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('state.txt') && fs.readFileSync('state.txt', 'utf8').trim() === 'red' ? 1 : 0);\n";
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', reads)}`]);
  const test = probeScript(e, 'tax.mjs', reads);
  for (const [title, from] of [['invoices show the tax', 1], ['the app starts', 3]]) {
    e.ok(['add', title, '--kind', 'requirement', '--c', '[run] its tests pass', '--words', 'agreed']);
    e.ok(['probe', String(from), test]);
    e.ok(['add', `a card of ${title}`, '--from', String(from), '--c', '[see] ok', '--words', 'w']);
    e.ok(['done', String(from + 1), '--note', 'built']);
    e.ok(['see', String(from + 1), '--note', 'looked', '--by', 'tester']);
    e.ok(['cut', String(from), '--finished', '--note', 'all of it']);
  }
  e.run(['gate']);
  assert.deepEqual(['1', '3'].map((no) => e.json(['show', no]).column), ['delivered', 'delivered']);
  const fastRuns = () => e.events().filter((x) => x.do === 'run' && x.check === 'fast').length;

  let before = fastRuns();
  const green = e.run(['gate']);
  assert.equal(green.code, 0, green.all);
  assert.match(green.out, new RegExp(`^delivered requirements proven again at ${tip(e).slice(0, 7)} by the runs of this gate: 1 3$`, 'm'));
  assert.equal(fastRuns(), before, 'the gate at the same tip runs no check again');

  commitFile(e.dir, 'state.txt', 'red\n', 'the tax breaks');
  before = fastRuns();
  const red = e.run(['gate']);
  assert.equal(red.code, 1, red.all);
  assert.equal(fastRuns(), before + 1, 'one run of fast at the new tip, none added for the requirements');
  assert.match(red.out, new RegExp(`^no longer proven at ${tip(e).slice(0, 7)}: 2, a test or check of their own red there$`, 'm'));
  assert.match(red.out, /^ {2}1 · invoices show the tax · \[run\] 1: P1 red \(R\d+\)$/m);
  assert.match(red.out, /^ {2}3 · the app starts · \[run\] 1: P2 red \(R\d+\)$/m);
  assert.match(red.out, /^not ready: .*2 delivered requirements no longer proven/m);
  assert.doesNotMatch(red.out, /proven again/);
}));

test('For you and next list each delivered requirement to re-prove that waits for the owner\'s tick or a look, with what it waits for; one its own [run] check proves again is not his', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--plain', 'The app opens when you tap it.', '--words', 'agreed']);
  e.ok(['tick', '1', '--words', 'it opens']);
  e.ok(['add', 'the logo shows', '--kind', 'requirement', '--c', '[see] the logo is in the corner', '--plain', 'Your logo is in the corner of every page', '--words', 'agreed']);
  e.ok(['tick', '2', '--words', 'it shows']);
  e.ok(['add', 'the app builds', '--kind', 'requirement', '--c', '[run] its tests pass', '--words', 'agreed']);
  e.ok(['tick', '3', '--words', 'it builds']);
  e.ok(['add', 'the header', '--c', '[see] ok', '--words', 'w']);
  land(e, 4, 'header.txt');
  for (const no of ['1', '2']) assert.ok(e.json(['show', no]).delivery.reprove, `requirement ${no} is to re-prove`);

  const unwritten = e.json(['owner']);
  assert.deepEqual(unwritten.waiting.filter((x) => x.kind === 'reprove'), [], 'the work that reached them has no line for the owner, so nothing is told to him yet');
  assert.deepEqual([...new Set(unwritten.to_write_up.filter((x) => x.kind === 'plain').flatMap((x) => x.cards))], [4], 'the lead is asked for the line of the card that has none');
  assert.doesNotMatch(e.ok(['next']), /to re-prove by your tick/, 'the count of the session start leaves out what he is not told yet');
  assert.match(e.ok(['owner']), /^- 1, a delivered requirement to prove again, waits on the owner and is told to him from the line for him of card 4 the header, which has none: he does not see it until it has one {3}→ \S.* edit 4 --plain "/m);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'go']);
  e.ok(['_engine', '--once']);
  const calls = e.events().filter((x) => x.do === 'lead.open' && x.situation === 'plain');
  assert.equal(calls.length, 1, 'the engine raises the lead once, for the one line the owner is told from');
  const call = calls[0];
  assert.match(e.ok(['brief', `L${call.no}`]), /4 the header is part of something that waits on the owner \(1\), and the owner is told about that thing from the lines for him of its cards\. This card has none/);
  e.ok(['edit', '4', '--plain', 'Every page now has a header with your name.', '--words', 'tak']);

  const owner = e.ok(['owner']);
  assert.match(owner, /^\d+\. 1 {3}→ \S.* tick 1 --words "…"\n {3}A requirement you agreed was delivered, and it now has to be proven again: The app opens when you tap it\.\n {3}Since it was delivered, this work reached it: Every page now has a header with your name\.\n {3}It waits for your tick\.\n {3}If you say "tick", it still holds: it is proven again\.\n {3}If you say "back <what is wrong>", it is no longer delivered, and goes back with your words\.$/m);
  assert.match(owner, /^\d+\. 2 {3}→ \S.* see 2 --note "<what you looked at>"\n {3}A requirement you agreed was delivered, and it now has to be proven again: Your logo is in the corner of every page\.\n {3}Since it was delivered, this work reached it: Every page now has a header with your name\.\n {3}It waits for a fresh look at it\.\n {3}If you say "looked", /m);
  for (const x of e.json(['owner']).waiting.filter((y) => y.kind === 'reprove')) assert.doesNotMatch(x.told.join(' '), /\b[BPQVX]\d+\b|\[(?:owner|see|run)\]|\b(?:card|requirement) \d|\.txt\b/, 'no number, label or file name in the sentences');
  assert.match(owner, /^ {3}he answers an agent with: 1: tick · 1: back <what is wrong>$/m);
  assert.match(owner, /^ {3}he answers an agent with: 2: looked · 2: back <what is wrong>$/m);
  assert.doesNotMatch(owner, /the app builds/, 'a requirement whose own [run] check proves it again waits on nobody');

  const waiting = e.json(['owner']).waiting.filter((x) => x.kind === 'reprove');
  assert.deepEqual(waiting.map((x) => [x.card, x.needs, x.waitsFor]), [[1, ['tick'], 'your tick'], [2, ['look'], 'a look']]);

  const next = e.ok(['next']);
  assert.match(next, /^on the owner: .*2 delivered requirements to re-prove by your tick or a look/m);
  assert.match(next, /1 requirement to re-prove "The app opens when you tap it\." \(waits for your tick\)/);
  assert.match(next, /2 requirement to re-prove "Your logo is in the corner of every page" \(waits for a look\)/);

  e.ok(['tick', '1', '--words', 'still opens']);
  e.ok(['see', '2', '--note', 'the logo is still in the corner', '--by', 'tester']);
  assert.doesNotMatch(e.ok(['owner']), /to re-prove/);
  assert.doesNotMatch(e.ok(['next']), /to re-prove/);
}));

test('A delivered requirement to re-prove tells the owner every piece of work that reached it since he last proved it, not only the last one', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--plain', 'The app opens when you tap it.', '--words', 'agreed']);
  e.ok(['tick', '1', '--words', 'it opens']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Every page gets a footer with the shop address.', '--words', 'w']);
  e.ok(['add', 'the header', '--c', '[see] ok', '--plain', 'Every page gets a header with the shop name.', '--words', 'w']);
  e.ok(['add', 'the logo', '--c', '[see] ok', '--plain', 'Every page shows the shop logo.', '--words', 'w']);
  land(e, 2, 'footer.txt');
  land(e, 3, 'header.txt');
  const told = () => e.json(['owner']).waiting.find((x) => x.kind === 'reprove' && x.card === 1).told;
  assert.equal(told()[1], 'Since it was delivered, this work reached it: Every page gets a footer with the shop address. Every page gets a header with the shop name.');

  e.ok(['tick', '1', '--words', 'still opens']);
  land(e, 4, 'logo.txt');
  assert.equal(told()[1], 'Since it was last proven, this work reached it: Every page shows the shop logo.', 'what he proved again is not told to him a second time');
}));

test('A delivered requirement that many pieces of work reached tells how many and only the latest three of them', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--plain', 'The app opens when you tap it.', '--words', 'agreed']);
  e.ok(['tick', '1', '--words', 'it opens']);
  const parts = ['footer', 'header', 'logo', 'menu', 'search'];
  parts.forEach((p) => e.ok(['add', `the ${p}`, '--c', '[see] ok', '--plain', `Every page gets a ${p}.`, '--words', 'w']));
  parts.forEach((p, i) => land(e, i + 2, `${p}.txt`));
  const item = e.json(['owner']).waiting.find((x) => x.kind === 'reprove' && x.card === 1);
  assert.equal(item.told[1], 'Since it was delivered, 5 pieces of work reached it; the latest 3: Every page gets a logo. Every page gets a menu. Every page gets a search.');
}));

const PHRASES = {
  'A requirement you agreed was delivered, and it now has to be proven again: {1}': 'Wymaganie, które uznałeś za dostarczone, trzeba potwierdzić jeszcze raz: {1}',
  'Since it was delivered, this work reached it: {1}': 'Od dostarczenia dotknęła go ta praca: {1}',
  'It waits for your tick': 'Czeka na Twoje potwierdzenie',
  'If you say "{1}", it still holds: it is proven again.': 'Gdy powiesz „{1}”, wymaganie nadal obowiązuje i jest potwierdzone na nowo.',
  'If you say "{1}", it is no longer delivered, and goes back with your words.': 'Gdy powiesz „{1}”, przestaje być dostarczone i wraca z Twoimi słowami.',
};

test('An owner who writes in another language is told every sentence of the tool in the board\'s phrase for it in his language: until each has one the thing is held back, and told in English once it has waited too long', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--plain', 'Aplikacja otwiera się po dotknięciu ikony.', '--words', 'to już działa']);
  e.ok(['tick', '1', '--words', 'działa']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Każda strona ma stopkę z adresem sklepu.', '--words', 'dodaj stopkę']);
  land(e, 2, 'footer.txt');
  const item = () => e.json(['owner']).waiting.find((x) => x.kind === 'reprove' && x.card === 1);
  assert.equal(item(), undefined, 'held back while the sentences have no phrase');
  assert.deepEqual(e.json(['phrase']).wanted, Object.keys(PHRASES));
  assert.match(e.json(['owner']).to_write_up.map((x) => x.line).join('\n'), /^1, a delivered requirement to prove again, waits on the owner, who writes in another language, and 5 sentences of the tool it is told in have no phrase in his language yet/m);

  for (const [k, v] of Object.entries(PHRASES).slice(0, 4)) e.ok(['phrase', k, v]);
  assert.equal(item(), undefined, 'one sentence still has none');
  assert.deepEqual(e.json(['phrase']).wanted, ['If you say "{1}", it is no longer delivered, and goes back with your words.']);
  e.ok(['phrase', ...Object.entries(PHRASES)[4]]);
  assert.deepEqual(item().told, [
    'Wymaganie, które uznałeś za dostarczone, trzeba potwierdzić jeszcze raz: Aplikacja otwiera się po dotknięciu ikony.',
    'Od dostarczenia dotknęła go ta praca: Każda strona ma stopkę z adresem sklepu.',
    'Czeka na Twoje potwierdzenie.',
    'Gdy powiesz „tick”, wymaganie nadal obowiązuje i jest potwierdzone na nowo.',
    'Gdy powiesz „back <what is wrong>”, przestaje być dostarczone i wraca z Twoimi słowami.',
  ]);
  assert.deepEqual(item().about, item().told.slice(0, 3), 'what it is, without the answers');
  assert.deepEqual(item().say.map((s) => s.said), ['1: tick', '1: back <what is wrong>'], 'how he answers stays beside the sentences');

  assert.match(e.run(['phrase', 'It waits for your tick', '']).err, /the phrase, and it does not stand: it is missing/);
  assert.equal(item().told[2], 'Czeka na Twoje potwierdzenie.', 'a phrase written is rewritten, never taken off by an empty one');
}));

test('A thing whose sentences have no phrase in the owner\'s language is told to him in English once it has waited as long as stale', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--plain', 'Aplikacja otwiera się po dotknięciu ikony.', '--words', 'to już działa']);
  e.ok(['tick', '1', '--words', 'działa']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Każda strona ma stopkę z adresem sklepu.', '--words', 'dodaj stopkę']);
  land(e, 2, 'footer.txt');
  const item = () => e.json(['owner']).waiting.find((x) => x.kind === 'reprove' && x.card === 1);
  testClock.shift(29 * 60000);
  assert.equal(item(), undefined);
  testClock.shift(2 * 60000);
  assert.deepEqual(item().told.slice(0, 3), ['A requirement you agreed was delivered, and it now has to be proven again: Aplikacja otwiera się po dotknięciu ikony.', 'Since it was delivered, this work reached it: Każda strona ma stopkę z adresem sklepu.', 'It waits for your tick.']);
  assert.equal(e.json(['phrase']).wanted.length, 5, 'the sentences still wait for their phrases');
}));

test('A phrase is refused unless it is for a sentence the tool waits for, keeps its places for values, and reads as text for the owner', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--plain', 'Aplikacja otwiera się po dotknięciu ikony.', '--words', 'to już działa']);
  e.ok(['tick', '1', '--words', 'działa']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Każda strona ma stopkę z adresem sklepu.', '--words', 'dodaj stopkę']);
  land(e, 2, 'footer.txt');
  const before = e.events().length;
  assert.match(e.run(['phrase', 'Hello there', 'Cześć']).err, /"Hello there" is no sentence the tool waits for a phrase of/);
  assert.match(e.run(['phrase', 'Since it was delivered, this work reached it: {1}', 'Od dostarczenia dotknęła go ta praca']).err, /the phrase keeps \{1\} of the sentence, each where its value goes, and holds none/);
  assert.match(e.run(['phrase', 'It waits for your tick', 'Czeka na tick w B12']).err, /a label such as B12/);
  assert.equal(e.events().length, before);
  assert.match(e.ok(['phrase']), /^5 sentences of the tool wait for a phrase in the owner's language/m);
}));
