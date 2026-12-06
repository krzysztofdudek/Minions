import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE_FILE } from '../lib/server.mjs';

function pageCode(html, name) {
  const lines = html.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`function ${name}(`) || l.startsWith(`const ${name} = `));
  assert.ok(at >= 0, `the page has no ${name}`);
  if (!lines[at].endsWith('{')) return lines[at];
  return lines.slice(at, lines.findIndex((l, i) => i > at && l === '}') + 1).join('\n');
}

const NAMES = ['natural', 'byCardNo', 'PLAN_REST', 'PLAN_REQ', 'PLAN_AREA', 'PLAN_JOIN', 'PLAN_LEVELS', 'PLAN_DONE', 'PLAN_AWAY', 'PLAN_WORDS',
  'planOf', 'planBys', 'planLevels', 'planRestName', 'planKeys', 'planBuild', 'planGroups', 'planLeaves', 'planAll', 'planFind', 'planTopo', 'planShape', 'planParam'];

function plan(st, by) {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const body = NAMES.map((n) => pageCode(html, n)).join('\n');
  const S = { planBy: by, hideWords: false };
  const L = { st };
  return new Function('S', 'L', `const M = () => L;\n${body}\nreturn { planGroups, planLeaves, planAll, planFind, planBys, planParam };`)(S, L);
}

const card = (no, o = {}) => Object.assign({ no, column: 'ready', word: 'ready', tags: [], refs: [], area: null, after: [], from: [], to: [], waits: [], look: 0, kind: 'task', plain: null }, o);
const state = (cards, tags = []) => ({ titles: Object.fromEntries(cards.map((c) => [c.no, `card ${c.no}`])), plan: { tags, cards, changes: { cards: [], counts: {}, others: {} } } });
const tag = (t, o = {}) => Object.assign({ tag: t, family: t.includes(':') ? t.split(':')[0] : null, title: null, state: 'open', criteria: 0, hold: 0 }, o);
const names = (gs) => gs.map((g) => g.name);
const nos = (g) => g.entries.map((e) => e.row.no);

const TAGS = [tag('release:1'), tag('release:2'), tag('epic:paper')];
const CARDS = [
  card(1, { tags: ['release:1', 'epic:paper'], refs: ['jira:A-1'], area: 'print' }),
  card(2, { tags: ['release:1'], refs: ['jira:A-1', 'jira:A-2'], area: 'print' }),
  card(3, { tags: ['release:2', 'release:1'], area: 'mail' }),
  card(4, { tags: [], area: null }),
  card(5, { tags: ['release:2'], refs: ['jira:A-2'], area: 'mail', kind: 'requirement', column: 'agreed', word: 'agreed', to: [6] }),
  card(6, { tags: ['release:2'], area: 'mail', from: [5] }),
];

test('plan levels: up to three, in the order ticked; a name that is no family, and a fourth level, are dropped', () => {
  const p = plan(state(CARDS, TAGS), ['epic', '~area', 'release', '~request', 'nothing']);
  assert.deepEqual(p.planBys(), ['epic', '~area', 'release']);
  assert.equal(p.planParam(), '?by=epic,~area,release');
  assert.deepEqual(plan(state(CARDS, TAGS), ['nothing']).planBys(), []);
  assert.equal(plan(state(CARDS, TAGS), []).planParam(), '');
});

test('plan levels: a card with nothing of a level stands in a last group named for it', () => {
  const p = plan(state(CARDS, TAGS), ['release']);
  const gs = p.planGroups();
  assert.deepEqual(names(gs), ['release:1', 'release:2', 'No release']);
  assert.deepEqual(nos(gs[2]), [4]);
  assert.deepEqual(names(plan(state(CARDS, TAGS), ['~request']).planGroups()).slice(-1), ['No request']);
  assert.deepEqual(names(plan(state(CARDS, TAGS), ['~area']).planGroups()).slice(-1), ['No area']);
});

test('plan levels: Request is one group per reference, and a card with two references stands under each and says so', () => {
  const gs = plan(state(CARDS, TAGS), ['~request']).planGroups();
  assert.deepEqual(names(gs), ['jira:A-1', 'jira:A-2', 'No request']);
  assert.deepEqual(nos(gs[0]), [1, 2]);
  assert.deepEqual(nos(gs[1]), [2, 5]);
  assert.deepEqual(gs[0].entries.find((e) => e.row.no === 2).also, ['jira:A-2']);
  assert.deepEqual(gs[1].entries.find((e) => e.row.no === 2).also, ['jira:A-1']);
  assert.deepEqual(nos(gs[2]), [3, 4, 6]);
});

test('plan levels: two tags of one family put a card under each, and each names the other', () => {
  const gs = plan(state(CARDS, TAGS), ['release']).planGroups();
  const e1 = gs[0].entries.find((e) => e.row.no === 3);
  const e2 = gs[1].entries.find((e) => e.row.no === 3);
  assert.deepEqual(e1.also, ['release:2']);
  assert.deepEqual(e2.also, ['release:1']);
});

test('plan levels: three levels nest, each group keyed by its path, and the leaves are the innermost groups', () => {
  const p = plan(state(CARDS, TAGS), ['release', '~request', '~area']);
  const gs = p.planGroups();
  const r1 = gs[0];
  assert.equal(r1.leaf, false);
  assert.deepEqual(names(r1.children), ['jira:A-1', 'jira:A-2', 'No request']);
  const a1 = r1.children[0];
  assert.equal(a1.key, 'release:1 › ~ref:jira:A-1');
  assert.deepEqual(names(a1.children), ['print']);
  assert.equal(a1.children[0].leaf, true);
  assert.deepEqual(nos(a1.children[0]), [1, 2]);
  assert.equal(p.planFind(gs, a1.children[0].key), a1.children[0]);
  assert.ok(p.planLeaves(gs).every((g) => g.leaf && g.depth === 2));
  assert.deepEqual(names(gs).slice(-1), ['No release']);
  assert.deepEqual(names(gs[gs.length - 1].children), ['No request']);
});

test('plan levels: as the innermost level Area is one flat list, with no requirement standing over the cards cut from it', () => {
  const area = plan(state(CARDS, TAGS), ['~area']).planGroups().find((g) => g.name === 'mail');
  assert.deepEqual(area.reqs, []);
  assert.deepEqual(area.others.map((e) => e.row.no), [3, 5, 6]);
  const tagged = plan(state(CARDS, TAGS), ['release']).planGroups().find((g) => g.name === 'release:2');
  assert.deepEqual(tagged.reqs.map((x) => x.e.row.no), [5]);
  assert.deepEqual(tagged.reqs[0].cut.map((e) => e.row.no), [6]);
});

test('plan levels: a group stands where its first unfinished row stands, and a group with nothing unfinished comes after those', () => {
  const cards = [card(1, { area: 'b' }), card(2, { area: 'a' }), card(3, { area: 'c', column: 'done', word: 'done' })];
  const gs = plan(state(cards), ['~area']).planGroups();
  assert.deepEqual(names(gs), ['b', 'a', 'c']);
});
