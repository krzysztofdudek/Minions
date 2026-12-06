import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PAGE_FILE } from '../lib/server.mjs';
import { readSpec } from './helpers.mjs';

const html = fs.readFileSync(PAGE_FILE, 'utf8');
const hub = fs.readFileSync(path.join(path.dirname(PAGE_FILE), 'hub.html'), 'utf8');
const docs = path.join(path.dirname(PAGE_FILE), '..', '..', '..', '..', 'docs');

function pageCode(name) {
  const lines = html.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`function ${name}(`) || l.startsWith(`const ${name} = `));
  assert.ok(at >= 0, `the page has no ${name}`);
  if (!lines[at].endsWith('{') && !lines[at].endsWith('[')) return lines[at];
  return lines.slice(at, lines.findIndex((l, i) => i > at && (l === '}' || l === '];')) + 1).join('\n');
}

test('navigation: the rail holds For you, Plan, Board and Live, in that order, and Rules and Health open from Board', () => {
  const screens = new Function(`${pageCode('SCREENS')}\nreturn SCREENS;`)();
  assert.deepEqual(screens.map((s) => [s.id, s.label, s.key]), [['turn', 'For you', 't'], ['plan', 'Plan', 'p'], ['board', 'Board', 'b'], ['live', 'Live', 'l']]);
  const from = new Function(`${pageCode('OPENED_FROM_BOARD')}\nreturn OPENED_FROM_BOARD;`)();
  assert.deepEqual(from.map((s) => [s.id, s.key]), [['rules', 'r'], ['health', 'h']]);
  assert.match(html, /href="#\/rules" data-k="h-rules"/);
  assert.match(html, /href="#\/health" data-k="h-health"/);
});

test('navigation: only For you and Live carry a count; Plan, Board, Rules and Health carry none, and nothing in the rail is coloured by health', () => {
  const navInd = pageCode('navInd');
  assert.match(navInd, /id === 'turn'/);
  assert.match(navInd, /id === 'live'/);
  assert.doesNotMatch(navInd, /health|rules|plan|board/);
  assert.match(navInd, /return '';\n}$/);
  const bar = pageCode('renderTabbar');
  assert.doesNotMatch(bar, /dot|level|amber/);
  assert.match(bar, /item\('turn'.*item\('plan'.*item\('board'.*item\('live'/s);
});

test('navigation: the old address of a register opens that tag on Plan, and the old rail screens keep their addresses', () => {
  const route = pageCode('route');
  assert.match(route, /const old = p\[0\] === 'series';\n\s*if \(old\) p\[0\] = 'plan';/);
});

test('no label, message or address of the board page or the hub page says series', () => {
  const left = (src) => src.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /series/i.test(l));
  assert.deepEqual(left(hub), []);
  const lines = left(html).map(([, l]) => l.trim());
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.ok(lines.some((l) => l.startsWith("const old = p[0] === 'series';")), 'the old address is still read');
  assert.ok(lines.some((l) => /^const WHAT = /.test(l) && /series: 'a tag'/.test(l)), 'an act of an earlier page is worded as a tag');
});

test('the docs describe four screens, and where Rules and Health open', () => {
  const ui = fs.readFileSync(path.join(docs, 'board-interface.md'), 'utf8');
  assert.match(ui, /Navigation, four items/);
  assert.doesNotMatch(ui, /^### 4\.5 Series/m);
  assert.match(ui, /^### 4\.5 Rules/m);
  assert.match(ui, /^### 4\.6 Health/m);
  const spec = readSpec();
  assert.match(spec, /The page is an application of four screens/);
  assert.match(spec, /"tags": \[ \{ "tag", "family"/);
});

test('Plan keeps Group by to three levels and offers the families, Request and Area, in the order ticked', () => {
  assert.match(html, /const PLAN_LEVELS = 3;/);
  const pick = html.slice(html.indexOf("Picker.define('planby'"), html.indexOf("const COLNAME"));
  assert.match(pick, /multi: true/);
  assert.match(pick, /label: 'Request'/);
  assert.match(pick, /label: 'Area'/);
  assert.match(pick, /savePlanPrefs\(\)/);
  assert.match(pageCode('planParam'), /\?by=/);
});

test('on a phone the groups of Plan are folded lines that open as pages, the strip of changes stays at the top, and controls reach 44 px', () => {
  const ph = pageCode('planPhoneHtml');
  assert.match(ph, /data-k="pg-back"/);
  assert.match(pageCode('planLink'), /planFacts\(g\)/);
  assert.match(html, /#plan-strip\s*\{[^}]*position: sticky/);
  assert.match(html, /\.pane\.plan-p\s*\{[^}]*overflow: clip/);
  assert.match(html, /\.pg-l\s*\{[^}]*min-height: 4[4-9]px/);
  assert.match(html, /\.pg-bar \.btn[^{]*\{[^}]*min-height: 4[4-9]px/);
});
