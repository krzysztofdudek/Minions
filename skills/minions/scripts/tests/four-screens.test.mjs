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

test('navigation: the menu holds the Wall, Work, Requirements, For you, Rules and Health, in that order, and nothing opens from a screen of its own', () => {
  const screens = new Function(`${pageCode('SCREENS')}\nreturn SCREENS;`)();
  assert.deepEqual(screens.map((s) => [s.id, s.label, s.key]), [['wall', 'Wall', 'a'], ['work', 'Work', 'w'], ['requirements', 'Requirements', 'q'], ['turn', 'For you', 't'], ['rules', 'Rules', 'r'], ['health', 'Health', 'h']]);
  assert.doesNotMatch(html, /OPENED_FROM_BOARD|data-k="h-rules"|data-k="h-health"/);
});

test('navigation: only For you carries a count; Work, Requirements, Rules and Health carry none, and nothing in the rail is coloured by health', () => {
  const navInd = pageCode('navInd');
  assert.match(navInd, /id === 'turn'/);
  assert.doesNotMatch(navInd, /health|rules|work|live/);
  assert.match(navInd, /return '';\n}$/);
  const bar = pageCode('renderTabbar');
  assert.doesNotMatch(bar, /dot|level|amber/);
  assert.match(bar, /item\('wall'.*item\('work'.*item\('requirements'.*item\('turn'.*item\('rules'.*item\('health'/s);
});

test('navigation: the old address of a register opens as Plan\'s did, and every address of Plan, Board and Live opens on Work', () => {
  assert.match(pageCode('oldAddress'), /if \(p\[0\] === 'series'\) p = \['plan'\]\.concat\(p\.slice\(1\)\);/);
  assert.match(pageCode('route'), /const was = oldAddress\(p, q\);/);
});

test('no label, message or address of the board page or the hub page says series', () => {
  const left = (src) => src.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /series/i.test(l));
  assert.deepEqual(left(hub), []);
  const lines = left(html).map(([, l]) => l.trim());
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.ok(lines.some((l) => l.startsWith("if (p[0] === 'series') p = ['plan'].concat(p.slice(1));")), 'the old address is still read');
  assert.ok(lines.some((l) => /^const WHAT = /.test(l) && /series: 'a tag'/.test(l)), 'an act of an earlier page is worded as a tag');
});

test('the docs describe five screens: Work, Requirements, For you, Rules and Health', () => {
  const ui = fs.readFileSync(path.join(docs, 'board-interface.md'), 'utf8');
  assert.match(ui, /Navigation, five items/);
  assert.doesNotMatch(ui, /^### 4\.\d (Series|Plan|Board|Live)/m);
  assert.match(ui, /^### 4\.1 Work/m);
  assert.match(ui, /^### 4\.2 For you/m);
  assert.match(ui, /^### 4\.3 Rules/m);
  assert.match(ui, /^### 4\.4 Health/m);
  assert.match(ui, /^### 4\.5 Requirements/m);
  const spec = readSpec();
  assert.match(spec, /The page is an application of five screens/);
  assert.match(spec, /"tags": \[ \{ "tag", "family"/);
});

test('Plan is the tree of tags: no Group by is left, and the branches open are kept per board in that browser, not in the address', () => {
  assert.doesNotMatch(html, /Picker\.define\('planby'/);
  assert.doesNotMatch(html, /const PLAN_LEVELS/);
  assert.match(pageCode('savePlanPrefs'), /JSON\.stringify\(\{ open: Array\.from\(S\.treeOpen\) \}\)/);
  assert.doesNotMatch(pageCode('planPath'), /\?by=/);
});

test('on a phone a chosen card, branch details or agent of Work opens as a page with Back, a chosen place stays above its cards, and the rows of the tree reach 44 px', () => {
  assert.match(pageCode('treeAside'), /how === 'sheet' \? '<button[^']*data-act="closeinsp" data-k="insp-back">/);
  assert.match(pageCode('pageKind'), /S\.screen === 'work'\) return S\.sel != null \|\| S\.details \|\| S\.agentSel \? 'card' : ''/);
  assert.match(html, /#app \.tree \.rb, #app \.tree \.fold, [^{]*\{ min-height: 44px; \}/);
});
