import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, commitFile, parts, SCRIPT, stopServer, track, until, PATIENCE } from './helpers.mjs';
import { append, NEXT } from '../lib/store.mjs';
import { act } from '../lib/server.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';

function serve(e) {
  const child = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`serve ended with ${code}: ${out}`)));
  });
}

async function open(url, width, height) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
  const page = await context.newPage();
  // a busy machine can take longer than Playwright's 30 s default to show what a click changed
  page.setDefaultTimeout(PATIENCE);
  context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  return { browser, page };
}

async function work(page, url, rest = '') {
  await page.goto(url + '#/work' + rest);
  await page.waitForSelector('#plan-b .tree, #plan-b .empty');
}

// read only an element that is drawn: a redraw after the address changed can leave a detached node, whose innerText has no layout
const text = async (page, sel) => (await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.isConnected && el.getClientRects().length ? el.innerText.replace(/\s+/g, ' ').trim() : null; }, sel)).jsonValue();

// A release of five levels with 300 open cards, a second release, cards with no tag, cards done, cards put away, one card that
// waits on the owner, one batch that came back and one agent at work.
const LEVELS = [['release:1', null], ['feature:a', 'release:1'], ['part:a1', 'feature:a'], ['piece:a1x', 'part:a1'], ['bit:a1x1', 'piece:a1x'], ['part:a2', 'feature:a'], ['release:2', null], ['feature:b', 'release:2']];
const SPREAD = { 'bit:a1x1': 60, 'piece:a1x': 40, 'part:a1': 30, 'part:a2': 30, 'feature:a': 20, 'release:1': 10, 'feature:b': 105 };

function deep(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  for (const [tag, parent] of LEVELS) e.ok(['tag', tag, ...(parent ? ['--parent', parent] : []), '--title', `The ${tag.split(':')[0]} ${tag.split(':')[1]}`, '--words', 'w']);
  const cards = [];
  for (const [tag, n] of Object.entries(SPREAD)) for (let i = 1; i <= n; i++) cards.push({ title: `${tag} step ${i}`, c: ['[run] green'], tags: [tag] });
  cards[0].tags.push('part:a2');
  for (let i = 1; i <= 10; i++) cards.push({ title: `loose step ${i}`, c: ['[run] green'], tags: [] });
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify({ cards }));
  e.ok(['add', '--file', file, '--words', 'the plan']);
  return cards.length;
}

function lands(e, no) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = out.match(/^B\d+ open: .* · (.+)$/m)[1];
  const label = out.match(/^(B\d+) open/m)[1];
  commitFile(wt, `c${no}.txt`, `${no}\n`, `${no}: done`);
  e.ok(['report', label, '--done', 'all'], { cwd: wt });
  e.ok(['land', label]);
  return label;
}

// Card 1 sits under bit:a1x1 and part:a2: feature:a holds it once.
function world(e) {
  const n = deep(e);
  e.ok(['decide', 'Everything stays in English', '--scope', 'all', '--words', 'English everywhere']);
  e.ok(['decide', 'No new sign-in screens in this release', '--scope', 'tag:release:1', '--words', 'no new sign-in']);
  e.ok(['decide', 'Feature a keeps the old layout', '--scope', 'tag:feature:a', '--words', 'keep the layout']);
  e.ok(['decide', 'Pieces are drawn small', '--scope', 'tag:piece:a1x', '--by', 'lead']);
  e.ok(['decide', 'Never touch the payments', '--boundary', '--scope', 'all', '--words', 'never the payments']);
  const piece = 61;
  e.ok(['ask', 'Which size should the piece be?', ...parts({ blocks: String(piece) })]);
  const dones = [281, 282, 283, 284, 285].map((no) => lands(e, no));
  const back = e.ok(['dispatch', '131']).match(/^(B\d+) open/m)[1];
  const work = e.ok(['dispatch', '2']).match(/^(B\d+) open/m)[1];
  const st = e.json(['board']);
  const id = (label) => e.events().find((x) => x.do === 'batch.open' && `B${x.no}` === label).id;
  append(e.dir, 'tester', [{ do: 'batch.fail', batch: id(back), kind: 'red', detail: 'the check was red' }]);
  append(e.dir, 'tester', [{ do: 'agent.start', no: NEXT, role: 'worker', ref: id(work), runner: 'test', pid: process.pid, attempt: 1 }]);
  e.ok(['tag', 'release:2', '--park', '--why', 'later', '--words', 'not now']);
  e.ok(['tag', 'release:2', '--unpark', '--words', 'back']);
  e.ok(['add', 'Put this aside', '--c', '[run] green', '--words', 'w']);
  e.ok(['defer', String(n + 1), '--why', 'later', '--words', 'later']);
  return { piece, dones, st };
}

const CONTROLS = '#hdr :is(a, button, summary), #body :is(a, button, summary, input, [data-act])';

const allOpen = (page) => page.evaluate(() => {
  const { S, M, render } = window.__minions;
  const st = M().st;
  for (const t of st.tree.tags) { S.treeOpen.add(t.tag); S.treeMore.add(t.tag); }
  for (const k of ['~notag', '~away', '~finished']) { S.treeOpen.add(k); S.treeMore.add(k); }
  for (const c of st.plan.cards) if (c.kind === 'requirement') S.treeOpen.add('~req:' + c.no);
  render();
});

test('a board of 300 open cards in a tree five levels deep opens with its root branches alone, one line each; a branch opened stays open after a reload; every card not done, dropped or put away is in the tree, a card with two tags once in their common ancestor', { skip }, withEnv({}, async (e) => {
  world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    const roots = await page.$$eval('#plan-b .tree > .tb', (l) => l.map((x) => x.dataset.branch));
    assert.deepEqual(roots, ['release:1', 'release:2', '~notag', '~away']);
    assert.equal(await page.$$eval('#plan-b .kids', (l) => l.length), 0, 'every branch starts closed');
    const heights = await page.$$eval('#plan-b .tree > .tb > .rw', (l) => l.map((x) => x.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h <= 44), `one line each: ${heights}`);
    assert.equal(await text(page, '#h1'), '300 cards left');
    await page.click('[data-k="tb-release:1"]');
    await page.waitForSelector('.tb.open[data-branch="release:1"] [data-k="tb-feature:a"]');
    await page.reload();
    await page.waitForSelector('#plan-b .tree');
    assert.equal(await page.$$eval('.tb.open[data-branch="release:1"]', (l) => l.length), 1, 'release:1 stays open after a reload');
    await allOpen(page);
    const shown = new Set(await page.$$eval('#plan-b .cd > .rw > [data-act="tcard"]', (l) => l.map((b) => Number(b.dataset.arg.split('|').pop()))));
    const st = await (await fetch(url + 'state')).json();
    const open = st.plan.cards.filter((c) => !['done', 'delivered', 'dropped', 'parked'].includes(c.column)).map((c) => c.no);
    assert.equal(open.length, 300);
    assert.deepEqual([...shown].filter((n) => open.includes(n)).sort((a, b) => a - b), open.sort((a, b) => a - b), 'every open card stands in the tree');
    const parked = st.plan.cards.filter((c) => c.column === 'parked').map((c) => c.no);
    assert.equal(await page.$$eval('[data-branch="~away"] [data-act="tcard"]', (l) => l.length), parked.length, 'a card put away stands under Put away');
    assert.equal(await page.$$eval('[data-k="tc-bit:a1x1-1"], [data-k="tc-part:a2-1"]', (l) => l.length), 2, 'card 1 stands under each of its tags');
    assert.match(await text(page, '[data-k="tc-part:a2-1"]'), /also under bit:a1x1/);
    assert.equal(await text(page, '[data-k="tb-feature:a"] .ct'), '0/180', 'feature:a holds 180 cards: card 1 counts once');
    assert.equal(await text(page, '[data-k="tb-release:1"] .ct'), '0/190');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('a closed branch shows how many cards below wait on the owner, how many agents came back and how many are at work; a branch of more than twelve cards lists twelve and Show n more; its done cards open from n done · show', { skip }, withEnv({}, async (e) => {
  world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    const marks = async (k) => page.$eval(`[data-k="${k}"]`, (b) => ({
      you: b.querySelector('.mk-you')?.textContent ?? null, back: b.querySelector('.mk-fx')?.textContent ?? null, work: b.querySelector('.mk-wk')?.textContent ?? null,
    }));
    assert.deepEqual(await marks('tb-release:1'), { you: '1', back: '✕ 1', work: '1' });
    assert.deepEqual(await marks('tb-release:2'), { you: null, back: null, work: null });
    for (const k of ['release:1', 'feature:a', 'part:a1', 'piece:a1x']) {
      await page.click(`[data-k="tb-${k}"]`);
      await page.waitForSelector(`.tb.open[data-branch="${k}"]`);
    }
    assert.deepEqual(await marks('tb-part:a2'), { you: null, back: '✕ 1', work: null });
    assert.deepEqual(await marks('tb-bit:a1x1'), { you: null, back: null, work: '1' });
    await page.click('[data-k="tb-bit:a1x1"]');
    await page.waitForSelector('.tb.open[data-branch="bit:a1x1"] [data-k="tm-bit:a1x1"]');
    const own = () => page.$$eval('.tb[data-branch="bit:a1x1"] > .kids > .cd', (l) => l.length);
    assert.equal(await own(), 12);
    assert.equal(await text(page, '[data-k="tm-bit:a1x1"]'), 'Show 48 more');
    await page.click('[data-k="tm-bit:a1x1"]');
    await page.waitForFunction(() => document.querySelectorAll('.tb[data-branch="bit:a1x1"] > .kids > .cd').length === 60);
    await page.click('[data-k="tb-release:2"]');
    await page.click('[data-k="tb-feature:b"]');
    await page.waitForSelector('[data-k="td-feature:b"]');
    assert.equal(await text(page, '[data-k="td-feature:b"]'), '5 done · show');
    assert.equal(await page.$$eval('.tb[data-branch="feature:b"] .cd.done', (l) => l.length), 0);
    await page.click('[data-k="td-feature:b"]');
    await page.waitForFunction(() => document.querySelectorAll('.tb[data-branch="feature:b"] .cd.done').length === 5);
    await page.waitForFunction(() => /landed [0-9a-f]{7}/.test(document.querySelector('[data-k="tc-feature:b-281"]').innerText));
    assert.equal(await text(page, '[data-k="td-feature:b"]'), '5 done · hide');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('a chosen card shows its plain line, who works it or what it waits for, and the rules that reach it nearest first with where each hangs; a chosen branch shows what is left, the rules on it and from above; a done card shows the rules it was built under', { skip }, withEnv({}, async (e) => {
  const { piece } = world(e);
  e.ok(['edit', String(piece), '--plain', 'The piece shows at its real size.', '--words', 'w']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url, `/-/${piece}`);
    await page.waitForSelector('#insp [data-k="t-rules"]');
    assert.equal(await text(page, '#insp h2'), 'The piece shows at its real size.');
    assert.match(await text(page, '#insp [data-k="t-now"]'), /^NOW WAITS FOR your answer to Q1 · read it in For you$/i);
    assert.equal(await page.$eval(`[data-k="tc-piece:a1x-${piece}"]`, (b) => b.getAttribute('aria-current')), 'true', 'the branches above the card opened by themselves');
    const groups = await page.$$eval('#insp [data-k="t-rules"] .rgrp > summary', (l) => l.map((s) => s.innerText.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(groups, ['Boundary 1', 'From piece:a1x 1', 'From feature:a 1', 'From release:1 1', 'Everywhere 1']);
    assert.match(await text(page, '#insp [data-k="t-rules"]'), /Nearest first\. When two disagree, the nearer one holds\. A boundary always holds\./);
    assert.match(await text(page, '#insp [data-rule="D4"]'), /^Pieces are drawn small D4 · by the lead$/);
    assert.match(await text(page, '#insp [data-rule="D3"]'), /^“ ?Feature a keeps the old layout D3 · your words$/);
    await page.click('#insp [data-k="rl-D3"]');
    assert.match(await text(page, '#insp [data-rule="D3"] .rmore'), /keep the layout.*hangs on tag release:1 › feature:a/);
    assert.match(await text(page, '#insp [data-k="t-ro"]'), /^Read only\. To change it, tell an agent: card 61\. Copy link$/);

    await work(page, url, '/-/2');
    await page.waitForSelector('#insp [data-k="t-now"]');
    assert.match(await text(page, '#insp [data-k="t-now"]'), /^NOW A worker builds it for \d+ min/i);
    assert.match(await text(page, '[data-k="tc-bit:a1x1-2"]'), /in work · \d+ min/);

    await work(page, url, '?branch=feature:a');
    await page.waitForSelector('#insp [data-k="t-here"]');
    assert.equal(await text(page, '#insp h2'), 'feature:a');
    assert.match(await text(page, '#insp [data-k="t-left"]'), /^0 OF 180 DONE /i);
    assert.match(await text(page, '#insp [data-k="t-atwork"]'), /^AT WORK IN IT · 1 Worker A\d+ on card 2$/i);
    assert.match(await text(page, '#insp [data-k="t-here"]'), /^“ ?Feature a keeps the old layout D3 · your words$/);
    const above = await page.$$eval('#insp [data-k="t-rules"] .rgrp > summary', (l) => l.map((s) => s.innerText.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(above, ['Boundary 1', 'From release:1 1', 'Everywhere 1']);
    assert.match(await text(page, '#insp [data-k="t-below"]'), /^Below it: 1 rule on its branches\. Show them in Rules$/);

    await work(page, url, '/-/281');
    await page.waitForSelector('#insp [data-k="t-rules"]');
    assert.match(await text(page, '#insp [data-k="t-rules"]'), /^RULES IT WAS BUILT UNDER · 2 As its worker was told them\. One that has ended since is marked\./i);
    const built = await page.$$eval('#insp [data-k="t-rules"] .rgrp > summary', (l) => l.map((s) => s.innerText.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(built, ['Boundary 1', 'Everywhere 1']);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('on a board where no tag has a parent the tree is the flat list of tags under the line that says so, an empty board says No cards yet., the address of changes shows only the cards changed since the owner last looked, and a tag put away stands under Put away with its branches', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', '--words', 'go']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    assert.equal(await text(page, '#plan-b .empty'), 'No cards yet. Tell an agent in the chat what you want built. Its cards show here.');
    assert.equal(await text(page, '#h1'), 'No cards yet');
    for (const t of ['release:1', 'release:2', 'bugfixes']) e.ok(['add', `Work on ${t}`, '--c', '[see] it shows', '--tag', t, '--words', 'w']);
    e.ok(['add', 'Work on nothing', '--c', '[see] it shows', '--words', 'w']);
    await page.evaluate(() => window.__minions.reload());
    await page.waitForSelector('#plan-b .tree');
    assert.equal(await text(page, '[data-k="tree-flat"]'), 'No tag has a parent yet, so this is a flat list. Ask an agent to arrange them: a release, its features, their parts.');
    assert.deepEqual(await page.$$eval('#plan-b .tree > .tb', (l) => l.map((x) => x.dataset.branch)), ['release:1', 'release:2', 'bugfixes', '~notag']);
    e.ok(['tag', 'release:1', '--parent', 'bugfixes', '--words', 'w']);
    await page.evaluate(() => window.__minions.reload());
    await page.waitForFunction(() => !document.querySelector('[data-k="tree-flat"]'));
    assert.equal((await act(e.dir, { do: 'seen' })).ok, true);
    e.ok(['edit', '2', '--plain', 'Work on the second release.', '--words', 'w']);
    await page.evaluate(() => window.__minions.reload());
    await work(page, url, '?view=changed');
    assert.equal(await text(page, '[data-k="tree-changed"]'), 'Only what changed since you last looked: 1 card. Show all the work');
    assert.deepEqual(await page.$$eval('#plan-b [data-act="tcard"]', (l) => l.map((b) => b.dataset.arg)), ['release:2|2']);
    await page.click('[data-k="tc-release:2-2"]');
    await page.waitForFunction(() => location.hash === '#/work/-/2?view=changed');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/work?view=changed');
    e.ok(['tag', 'bugfixes', '--park', '--why', 'not now', '--words', 'w']);
    await page.evaluate(() => window.__minions.reload());
    await work(page, url);
    await page.waitForFunction(() => [...document.querySelectorAll('#plan-b .tree > .tb')].map((x) => x.dataset.branch).join(' ') === 'release:2 ~notag ~away', null, { timeout: PATIENCE }).catch(async () => { throw new Error('roots: ' + await page.evaluate(() => location.hash + ' ' + [...document.querySelectorAll('#plan-b .tree > .tb')].map((x) => x.dataset.branch).join(' '))); });
    await page.click('[data-k="tb-~away"]');
    await page.waitForSelector('.tb[data-branch="~away"] > .kids [data-k="tb-bugfixes"]');
    assert.equal(await text(page, '[data-k="tb-~away"]'), '› Put away 1 tag that nobody works now 0/2');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('the tree records nothing: the test presses every control of the screen and the record holds the same number of events as before', { skip }, withEnv({}, async (e) => {
  const { piece } = world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    const before = e.events().length;
    const places = ['', '?branch=release:1', `/-/${piece}`, '/-/281', '?branch=~away', '/-/2', '/release:1', '?now'];
    let pressed = 0;
    for (const at of places) {
      await work(page, url, at);
      await page.waitForTimeout(300);
      const home = await page.evaluate(() => location.hash);
      const kinds = await page.$$eval(CONTROLS, (l) => {
        const seen = new Map();
        l.forEach((el, i) => {
          const sig = [el.tagName, el.dataset.act ?? '', (el.getAttribute('href') ?? '').replace(/\d+/g, 'n'), el.closest('section')?.dataset.k ?? '', el.closest('.tb')?.dataset.branch ?? ''].join(' ');
          if (!seen.has(sig)) seen.set(sig, i);
        });
        return [...seen.values()];
      });
      for (const i of kinds) {
        await page.evaluate((h) => { if (location.hash !== h) location.hash = h; }, home);
        await page.waitForSelector('#plan-b .tree');
        pressed += await page.evaluate(([q, k]) => { const el = document.querySelectorAll(q)[k]; if (!el) return 0; el.click(); return 1; }, [CONTROLS, i]);
        await page.waitForTimeout(30);
        await page.keyboard.press('Escape');
      }
    }
    assert.ok(pressed > 40, `pressed ${pressed} controls`);
    await page.waitForTimeout(1500);
    assert.equal(e.events().length, before, 'the record holds the same number of events');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('a refresh the owner asks for applies at once, even when a background refresh is under way', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', '--words', 'go']);
  e.ok(['add', 'Work on release one', '--c', '[see] it shows', '--tag', 'release:1', '--words', 'w']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    await page.waitForSelector('#plan-b .tree');
    // a pointer resting over the list holds it: a change from outside waits there, as it does while someone reads
    await page.hover('#plan-b .tree');
    let armed = false;
    let held = false;
    let release;
    await page.route((u) => u.pathname === '/state', async (route) => {
      if (!armed || held) return route.continue();
      held = true;
      await new Promise((r) => (release = r));
      return route.continue();
    });
    armed = true;
    e.ok(['tag', 'release:1', '--park', '--why', 'not now', '--words', 'w']);
    await until('the refresh that the change sets off', () => held);
    await page.evaluate(() => { window.__minions.reload(); });
    release();
    await page.waitForFunction(() => [...document.querySelectorAll('#plan-b .tree > .tb')].some((x) => x.dataset.branch === '~away'), null, { timeout: 60000 });
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
