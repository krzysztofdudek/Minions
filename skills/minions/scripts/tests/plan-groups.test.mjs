import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { PAGE_FILE } from '../lib/server.mjs';
import { withEnv } from './helpers.mjs';

function page(st) {
  const html = fs.readFileSync(PAGE_FILE, 'utf8').replace(/\r\n/g, '\n');
  const start = html.indexOf('\n', html.indexOf('<script>', html.indexOf('picker.js'))) + 1;
  const blocks = [];
  for (const l of html.slice(start, html.indexOf('</script>', start)).split('\n')) {
    if (/^[^\s})\]]/.test(l)) blocks.push([l]);
    else if (blocks.length) blocks[blocks.length - 1].push(l);
  }
  const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub), apply: () => stub, construct: () => stub });
  const ctx = vm.createContext({ document: stub, window: stub, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }), navigator: {}, console });
  for (const b of blocks.filter((x) => /^(function|const|let|var) /.test(x[0]))) {
    try { vm.runInContext(b.join('\n'), ctx); } catch { /* a block that needs the browser is not needed here */ }
  }
  ctx.ST = st;
  vm.runInContext('S.MS = { st: ST, cards: {}, requirements: ST.requirements || [], running: [], refs: [], tags: ST.tags || [] }; S.ready = true; S.screen = "plan";', ctx);
  const run = (code) => vm.runInContext(code, ctx);
  run.v = (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, ctx));
  return run;
}

const rowsOf = (run, key) => run.v(`placeRows(${JSON.stringify(key)}, null).map((r) => r.no)`);

test('tree: the branches come from the parents of the tags, not from levels the owner picks', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'release:1', '--title', 'One', '--words', 'w']);
  e.ok(['tag', 'feature:a', '--title', 'A', '--parent', 'release:1', '--words', 'w']);
  e.ok(['tag', 'part:a1', '--title', 'A1', '--parent', 'feature:a', '--words', 'w']);
  e.ok(['add', 'a part', '--c', '[see] ok', '--tag', 'part:a1', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(run.v('treeRoots()'), ['release:1']);
  assert.deepEqual(run.v('treeKids("release:1")'), ['feature:a']);
  assert.deepEqual(run.v('treeKids("feature:a")'), ['part:a1']);
  assert.deepEqual(rowsOf(run, 'part:a1'), [1]);
  assert.equal(run('typeof planBys'), 'undefined', 'no level is left to pick');
}));

test('tree: a card with no tag stands under No tag, the last branch', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'tagged', '--c', '[see] ok', '--tag', 'release:1', '--words', 'w']);
  e.ok(['add', 'loose', '--c', '[see] ok', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(rowsOf(run, '~notag'), [2]);
  const html = run('placesHtml()');
  assert.ok(html.indexOf('data-branch="release:1"') < html.indexOf('data-branch="~notag"'));
}));

test('tree: references are a filter, not branches; a card with two references stands once', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'both', '--c', '[see] ok', '--tag', 'release:1', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(run.v('treeRoots()'), ['release:1']);
  assert.deepEqual(rowsOf(run, 'release:1'), [1]);
}));

test('tree: a card with two tags stands under each, and each names the other', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'twice', '--c', '[see] ok', '--tag', 'release:1', '--tag', 'release:2', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(rowsOf(run, 'release:1'), [1]);
  assert.deepEqual(rowsOf(run, 'release:2'), [1]);
  assert.match(run('placeRel(treeOf(M()).P.rows[1], null)'), /release:1.*·.*release:2/, 'in All work its place names both tags');
  assert.equal(run('placeRel(treeOf(M()).P.rows[1], "release:1")'), '<span class="wa">no area</span>', 'inside release:1 it is only its area');
}));

test('tree: branches nest as deep as the parents go, each keyed by its tag, and an address opens every branch above', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const chain = ['a:1', 'b:1', 'c:1', 'd:1', 'e:1'];
  chain.forEach((t, i) => e.ok(['tag', t, '--title', t, ...(i ? ['--parent', chain[i - 1]] : []), '--words', 'w']));
  e.ok(['add', 'deep', '--c', '[see] ok', '--tag', 'e:1', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(run.v('treeChain("e:1")'), ['a:1', 'b:1', 'c:1', 'd:1']);
  run('treeReveal("e:1", 1)');
  assert.deepEqual(run.v('[...S.treeOpen].sort()'), chain);
}));

test('tree: a requirement is a card row with its mark; the cards cut from it are rows of their own, and no branch hangs under it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows it', '--tag', 'release:1', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--tag', 'release:1', '--words', 'w']);
  const run = page(e.json(['board']));
  const list = run('cardsHtml()');
  const row = (k) => (list.match(new RegExp('<button[^>]*data-k="' + k + '"[\\s\\S]*?</button>')) || [''])[0];
  assert.match(row('tc-~all-1'), /<span class="tchip">requirement<\/span>/);
  assert.match(row('tc-~all-2'), /data-k="tc-~all-2"/);
  assert.doesNotMatch(row('tc-~all-2'), /tchip/);
  assert.doesNotMatch(run('placesHtml()'), /~req:/);
}));

test('tree: a root stands where its first unfinished card stands, and one with nothing unfinished comes after those', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'first', '--c', '[see] ok', '--tag', 'b', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--tag', 'a', '--words', 'w']);
  e.ok(['add', 'third', '--c', '[see] ok', '--tag', 'c', '--words', 'w']);
  e.ok(['drop', '3', '--why', 'not needed', '--words', 'w']);
  const run = page(e.json(['board']));
  assert.deepEqual(run.v('treeRoots()'), ['b', 'a', 'c']);
}));
