import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withEnv, readSpec, pagePiece } from './helpers.mjs';
import { PAGE_FILE } from '../lib/server.mjs';
import { hubPage, HUB_PAGE } from '../lib/hub.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };
// cards a worker files are findings, and a finding carries no release tag, so the cards of a branch are filed by the board's lead session
const LEAD = { env: { MINIONS_BY: 'lead' } };

function ask(e, extra) {
  return e.run(['ask', '--scope', 'once', 'Which of the planned invoice work goes to work?', '--context', 'Three ideas of the release wait for you.',
    '--option', 'all three => all the proposed cards go to work', '--option', 'only the first => the first part goes to work, the rest waits', '--option', 'none => nothing starts',
    '--recommend', '2', '--because', 'the page unlocks the rest', '--nothing-waits', ...extra], AGENT);
}

function board(e) {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  e.ok(['add', 'start', '--plain', 'Already planned.', '--c', '[see] it works', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['add', 'invoice page', '--plain', 'The invoice page.', '--c', '[see] it works', '--tag', 'release:0.2'], LEAD);
  for (const t of ['invoice mail', 'invoice print']) e.ok(['add', t, '--plain', `The ${t}.`, '--c', '[see] it works', '--tag', 'release:0.2'], LEAD);
}

test('a question names a tag\'s branch on the wall or the changes on the board as what to look at', withEnv({ git: false }, (e) => {
  board(e);
  const r = ask(e, ['--look', 'plan:release:0.2', '--look', 'plan-changes']);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(e.events().find((x) => x.do === 'question').look, ['plan:release:0.2', 'plan-changes']);
  const look = e.json(['show', 'Q1']).parts.look;
  assert.equal(look[0].plan, 'release:0.2');
  assert.deepEqual(look[0].cards.map((c) => [c.no, c.title, c.word]), [[1, 'start', 'ready'], [2, 'invoice page', 'idea'], [3, 'invoice mail', 'idea'], [4, 'invoice print', 'idea']]);
  assert.equal(look[0].accepted, 1);
  assert.equal(look[1].changes, true);
  assert.deepEqual(look[1].cards.map((c) => c.no).sort(), [1, 2, 3, 4]);
  assert.deepEqual(e.json(['board']).waiting[0].parts.look, look);
  assert.match(e.ok(['show', 'Q1']), /^to look at: the branch release:0\.2 on the wall · the changes on the board$/m);
  const before = e.events().length;
  for (const [what, said] of [['plan:nothere', /there is no tag nothere with a plan to look at/], ['plan', /--look takes an exhibit of a card .* plan:<tag>/]]) {
    const bad = ask(e, ['--look', what]);
    assert.equal(bad.code, 1, what);
    assert.match(bad.all, said);
  }
  assert.equal(e.events().length, before);
}));

test('a tag\'s branch opened from a question follows the board, and the changes list what changed since he last saw it', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--look', 'plan:release:0.2', '--look', 'plan-changes']);
  e.ok(['add', 'invoice export', '--plain', 'The export.', '--c', '[see] it works', '--tag', 'release:0.2'], LEAD);
  const look = e.json(['show', 'Q1']).parts.look;
  assert.deepEqual(look[0].cards.map((c) => c.no), [1, 2, 3, 4, 5]);
  assert.ok(look[1].cards.find((c) => c.no === 5).kinds.includes('new'));
}));

test('picking an option accepts exactly the cards it named when it was asked, and the answer line says how many', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--look', 'plan:release:0.2', '--act', '1 accept 2 3 4', '--act', '2 accept 2']);
  e.ok(['add', 'invoice export', '--plain', 'The export.', '--c', '[see] it works', '--tag', 'release:0.2'], LEAD);
  e.ok(['accept', '4', '--words', 'this one is fine']);
  const line = e.ok(['answer', 'Q1', '--pick', '1', '--words', 'all of them']);
  assert.match(line, /option 1 accepts “The invoice page”, “The invoice mail” and “The invoice print”: 2 of the 3 it named let in, 1 accepted already/);
  const col = (n) => e.json(['show', String(n)]).column;
  assert.deepEqual([2, 3, 4, 5].map(col), ['ready', 'ready', 'ready', 'ideas']);
}));

test('the question stage of the hub opens a branch in place, with a link to its tag on the board\'s wall', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--look', 'plan:release:0.2', '--look', 'plan-changes']);
  const look = e.json(['show', 'Q1']).parts.look;
  const source = fs.readFileSync(HUB_PAGE, 'utf8').replace(/\r\n/g, '\n');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many ?? `${one}s`}`;
  const lookItem = new Function('esc', 'plural', `${pagePiece(source, 'lookItem')}\nreturn lookItem;`)(esc, plural);
  const html = lookItem(look[0], { boardUrl: '/b/x/' }, () => '');
  assert.match(html, /<details open>/);
  assert.match(html, /The branch release:0\.2/);
  assert.match(html, /4 cards · 1 already accepted/);
  for (const n of [1, 2, 3, 4]) assert.match(html, new RegExp(`data-k="look-card-${n}"`));
  assert.match(html, /href="#\/b\/x\/wall\?open=tag:release:0\.2"/);
  const changes = lookItem(look[1], {}, () => '');
  assert.match(changes, /What changed on the board/);
  assert.match(changes, /4 cards changed since the board started/);
  assert.match(changes, /href="#\/wall"/);
  assert.ok(hubPage('t').includes('function lookItem('), 'the hub page carries it');
  assert.doesNotMatch(fs.readFileSync(PAGE_FILE, 'utf8'), /function lookItem\(/, 'the board page has no question stage');
  assert.match(pagePiece(source, 'lookHtmlOf'), /lookItem\(l, w, exUrl\)/);
}));

test('the skill and the spec say how a plan made without the owner is closed', () => {
  const root = new URL('../../../../', import.meta.url);
  const skill = fs.readFileSync(new URL('skills/minions/references/Shaping the board.md', root), 'utf8');
  assert.match(fs.readFileSync(new URL('skills/minions/SKILL.md', root), 'utf8'), /A plan made without him is closed with one question per tag he plans by/);
  assert.match(skill, /A plan made without him is closed with one question per tag he plans by/);
  assert.match(skill, /--look plan:<tag>/);
  assert.match(skill, /--act "<n> accept <cards>"/);
  const spec = readSpec();
  assert.match(spec, /`plan:<tag>`, a tag's cards, or `plan-changes`/);
  assert.match(spec, /picking the option accepts exactly those: a card filed after that is not let in by it/);
  assert.match(spec, /a branch \(`--look plan:<tag>`\) and the changes \(`--look plan-changes`\) open in place/);
});
