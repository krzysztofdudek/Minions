import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { withEnv } from './helpers.mjs';
import { pagePiece } from '../lib/hub.mjs';

const PAGE = (file) => fileURLToPath(new URL(`../page/${file}`, import.meta.url));
const LEAD = { env: { MINIONS_BY: 'lead' } };
const LINE_TAKEN = 'Wziąłem błąd w pierwszej karcie do Gotowych, bo dotyczy pracy, którą zleciłeś.';
const LINE_PUT = 'Odłożyłem pomysł o wyszukiwarce na później.';
const LINE_UNSHOWN = 'Wziąłem do realizacji błąd, którego żadne polecenie nie pokaże, bo dotyczy pracy, którą zleciłeś.';
const LABEL = "the lead's intake of the last day";

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the first card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'a search box', '--kind', 'idea', '--plain', 'You would wait less.']);
}

function decided(e) {
  e.ok(['accept', '2', '--note', 'it is about the first card', '--line', LINE_TAKEN], LEAD);
  e.ok(['defer', '3', '--why', 'not now', '--line', LINE_PUT], LEAD);
}

function pageContext(file) {
  const html = fs.readFileSync(PAGE(file), 'utf8').replace(/\r\n/g, '\n');
  const start = html.indexOf('\n', html.indexOf('<script>', html.indexOf('picker.js'))) + 1;
  const blocks = [];
  for (const l of html.slice(start, html.indexOf('</script>', start)).split('\n')) {
    if (/^[^\s})\]]/.test(l)) blocks.push([l]);
    else if (blocks.length) blocks[blocks.length - 1].push(l);
  }
  const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub), apply: () => stub, construct: () => stub });
  const ctx = vm.createContext({ document: stub, window: stub, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', pathname: '/' }, matchMedia: () => ({ matches: false, addEventListener() {} }), navigator: {}, console });
  for (const b of blocks.filter((x) => /^(function|const|let|var) /.test(x[0]))) {
    try { vm.runInContext(b.join('\n'), ctx); } catch { /* a block that needs the browser is not needed here */ }
  }
  return ctx;
}

test('the day line carries the sentence the lead wrote with each decision, as written, and the cards with their undo', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const day = e.json(['board']).intake;
  assert.equal(day.label, LABEL);
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[2, 'taken', 'drop'], [3, 'put', 'bring back']]);
  assert.deepEqual(day.lines, [{ text: LINE_TAKEN, cards: [2] }, { text: LINE_PUT, cards: [3] }]);
  const next = e.ok(['next']);
  assert.match(next, /the lead's intake of the last day: 1 card taken into Ready \(2\) · 1 card put away \(3\)/);
  assert.ok(next.split('\n').includes(`  ${LINE_TAKEN}`));
  assert.ok(next.split('\n').includes(`  ${LINE_PUT}`));
}));

test('owner prints the lead\'s intake of the last day as one line, with the sentences he wrote under it', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const lines = e.ok(['owner']).split('\n');
  const head = lines.filter((l) => l.startsWith(`${LABEL}: `));
  assert.equal(head.length, 1);
  assert.match(head[0], /^the lead's intake of the last day: 1 card taken into Ready \(2\) · 1 card put away \(3\) · undo with \S+ reopen <card> --why "…", or for one taken in \S+ drop <card> --why "…" --words "…"$/);
  assert.ok(lines.indexOf(`  ${LINE_TAKEN}`) > lines.indexOf(head[0]));
  assert.ok(lines.indexOf(`  ${LINE_PUT}`) > lines.indexOf(head[0]));
}));

test('a card the lead took and the owner then changed has no undo left to offer', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  e.ok(['drop', '2', '--why', 'not wanted', '--words', 'nie']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.undo]), [[2, null], [3, 'bring back']]);
}));

test('a card the lead put away and the owner then dropped himself keeps no undo: the drop is his', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  e.ok(['drop', '3', '--why', 'never', '--words', 'nigdy']);
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[2, 'taken', 'drop'], [3, 'put', null]]);
  e.ok(['reopen', '3', '--why', 'again', '--words', 'jednak']);
  e.ok(['defer', '3', '--why', 'not now after all', '--line', LINE_PUT], LEAD);
  assert.deepEqual(e.json(['board']).intake.cards.map((c) => [c.no, c.undo]), [[2, 'drop'], [3, 'bring back']], 'the lead\'s own later act is its to undo again');
}));

test('a line goes only with the lead\'s intake: the owner\'s own accept refuses one and records nothing', withEnv({ git: false }, (e) => {
  setUp(e);
  const r = e.run(['accept', '2', '--words', 'go', '--line', LINE_TAKEN]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line goes with the lead's intake/);
  assert.equal(e.json(['board']).intake, null);
}));

test('a line that holds no words is refused, and a day with no intake by the lead shows no day line', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.equal(e.json(['board']).intake, null);
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/);
  const r = e.run(['accept', '2', '--note', 'it is about the first card', '--line', '  '], LEAD);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /--line holds no words/);
  assert.equal(e.json(['board']).intake, null);
}));

test('a defect no command can show, taken into work by the lead, keeps the sentence he wrote for it', withEnv({}, (e) => {
  setUp(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--tag', 'feature:work', '--c', '[see] the search box stays on its row', '--area', 'a', '--words', 'w']);
  e.ok(['accept', '4', '--note', 'no command shows the fault', '--line', LINE_UNSHOWN], LEAD);
  assert.deepEqual(e.json(['board']).intake.lines, [{ text: LINE_UNSHOWN, cards: [4] }]);
}));

test('the board page draws the day line with its sentences and, for each card that still stands, what to tell an agent to undo it', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const ctx = pageContext('index.html');
  ctx.I = e.json(['board']).intake;
  const html = vm.runInContext('dayIntakeHtml(I)', ctx);
  assert.ok(html.includes('intake of the last day'));
  assert.ok(html.includes(LINE_TAKEN) && html.includes(LINE_PUT));
  assert.ok(html.includes('to undo: <code>2: drop</code>'));
  assert.ok(html.includes('to undo: <code>3: bring back</code>'));
  assert.ok(!html.includes('data-act='), 'the day line records nothing');
  assert.equal(vm.runInContext('dayIntakeHtml(null)', ctx), '');
}));

test('the board page draws every card with its words to undo before the lead\'s sentences, as the spec lists them', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const ctx = pageContext('index.html');
  ctx.I = e.json(['board']).intake;
  const html = vm.runInContext('dayIntakeHtml(I)', ctx);
  const lastUndo = html.lastIndexOf('to undo:');
  assert.ok(lastUndo > 0 && lastUndo < html.indexOf('<p class="dl-say">'), 'the last words to undo come before the first sentence');
}));

test('the hub draws the day line of each board with the same words to undo', withEnv({ git: false }, (e) => {
  setUp(e);
  decided(e);
  const ctx = pageContext('index.html');
  vm.runInContext(pagePiece(fs.readFileSync(PAGE('hub.html'), 'utf8'), 'dayBoards'), ctx);
  ctx.B = [{ key: 'minions', name: 'Minions', intake: e.json(['board']).intake }, { key: 'quiet', name: 'Quiet', intake: null }];
  const html = vm.runInContext('dayBoards(B)', ctx);
  assert.ok(html.includes('intake of the last day · Minions'));
  assert.ok(!html.includes('Quiet'));
  assert.ok(html.includes('to undo: <code>2: drop</code>'));
  assert.ok(html.includes('to undo: <code>3: bring back</code>'));
  assert.ok(!html.includes('data-act='), 'the day line records nothing');
}));

test('the board page and the hub name a task given back to the agents in the day line', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--intake', 'open', '--words', 'go']);
  e.ok(['add', 'deploy to production', '--for', 'owner', '--plain', 'Only you can do it.', '--why', 'slip', '--by', 'agentA']);
  e.ok(['edit', '1', '--for', 'agents', '--by', 'agentA']);
  const day = e.json(['board']).intake;
  const ctx = pageContext('index.html');
  ctx.I = day;
  assert.ok(vm.runInContext('dayIntakeHtml(I)', ctx).includes('<span class="dl-what">Given back to the agents</span><span class="dl-card">card 1 · deploy to production</span>'));
  vm.runInContext(pagePiece(fs.readFileSync(PAGE('hub.html'), 'utf8'), 'dayBoards'), ctx);
  ctx.B = [{ key: 'minions', name: 'Minions', intake: day }];
  assert.ok(vm.runInContext('dayBoards(B)', ctx).includes('<span class="dl-what">Given back to the agents</span>'));
}));

test('the board page and the hub still parse as scripts', () => {
  for (const file of ['index.html', 'hub.html']) {
    for (const m of fs.readFileSync(PAGE(file), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1], { filename: file });
  }
});

test('the board page and the hub name a rule of the owner an agent narrowed, its reach before and now, and what to tell an agent to take it back', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['decide', 'answers stay short', '--scope', 'area:a', '--words', 'krótko']);
  e.ok(['narrow', 'D1', '--scope', 'area:a', '--scope', 'worker'], LEAD);
  const day = e.json(['board']).intake;
  const ctx = pageContext('index.html');
  ctx.I = day;
  const html = vm.runInContext('dayIntakeHtml(I)', ctx);
  assert.ok(html.includes('Your rule narrowed'));
  assert.ok(html.includes('D1 · answers stay short'));
  assert.ok(html.includes('by lead, it now reaches workers holding area a or an area under it, where before it reached every brief holding area a or an area under it'));
  assert.ok(html.includes('to undo: <code>D1: take the narrowing back</code>'));
  assert.ok(!html.includes('data-act='), 'the day line records nothing');
  vm.runInContext(pagePiece(fs.readFileSync(PAGE('hub.html'), 'utf8'), 'dayBoards'), ctx);
  ctx.B = [{ key: 'minions', name: 'Minions', intake: day }];
  const hub = vm.runInContext('dayBoards(B)', ctx);
  assert.ok(hub.includes('Your rule narrowed') && hub.includes('to undo: <code>D1: take the narrowing back</code>'));
}));
