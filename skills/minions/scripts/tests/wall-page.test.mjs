import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, SCRIPT, stopServer, track, wtOf, commitFile } from './helpers.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';
const words = ['--words', 'yes'];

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

// two top branches, one with a long sentence of the owner's; work landed under one, an idea waiting, a card ready, a defect open
function board(e) {
  e.ok(['init', 'An invoicing shop', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['set', 'land.auto', 'false', ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Every amount the shop shows, sends or keeps adds up to the cent, on every invoice, receipt, refund and monthly statement it makes.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--why', 'customers stop trusting a shop whose totals are off', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt comes out.', '--c', '[run] a receipt prints', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '4', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
  e.ok(['add', 'the tax line', '--from', '2', '--c', '[see] ok', '--plain', 'The invoice shows the tax.', ...words]);
  const wt = wtOf(e.ok(['dispatch', '6']));
  commitFile(wt, 'tax.txt', '6\n', '6: tax');
  e.ok(['report', e.json(['show', '6']).batch, '--done', 'all'], { cwd: wt });
  e.ok(['land', e.json(['show', '6']).batch]);
  e.ok(['add', 'the rounding', '--from', '2', '--c', '[see] ok', '--plain', 'Totals round the same way everywhere.', ...words]);
  e.ok(['add', 'the cent is lost', '--from', '7', '--kind', 'defect', '--c', '[run] it adds up', '--plain', 'A cent goes missing on long invoices.', '--why', 'rounding per line', '--area', 'money']);
  e.ok(['add', 'a dark receipt', '--from', '3', '--kind', 'idea', '--plain', 'Receipts could print darker.', '--why', 'faint']);
  e.ok(['add', 'a newsletter', '--c', '[see] it goes out', '--plain', 'Customers get a monthly newsletter.', ...words]);
}

async function open(url) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
  const page = await context.newPage();
  const sent = [];
  const errors = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`); });
  page.on('pageerror', (x) => errors.push(String(x.stack || x)));
  return { browser, page, sent, errors };
}

// names cut short, and controls smaller than a finger
const measure = (page) => page.evaluate(() => {
  const wall = document.querySelector('.wl');
  const cut = [...wall.querySelectorAll('.wl-crumb-here, .wl-big, .wl-look-t, .wl-row-t')].filter((x) => x.offsetParent && (x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1)).map((x) => x.textContent);
  // a tile's name is cut at four lines by design: it is cut short only when it runs taller than four lines
  cut.push(...[...wall.querySelectorAll('.wl-name')].filter((x) => x.offsetParent && x.getBoundingClientRect().height > 4 * 16 + 1).map((x) => x.textContent));
  const small = [...wall.querySelectorAll('a, button, input')].filter((x) => x.offsetParent).map((x) => [x, x.getBoundingClientRect()]).filter(([, r]) => r.height < 44 || r.width < 44).map(([x, r]) => `${x.textContent.trim() || x.outerHTML.slice(0, 60)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  const wide = document.documentElement.scrollWidth > window.innerWidth;
  return { cut, small, wide };
});

test('The board page opens on the wall; at 390 px, for each period, its tiles, a branch, a branch under it and the details of a row cut no name and hold no control under 44 px, and nothing on them records anything', { skip }, withEnv({}, async (e) => {
  board(e);
  const before = e.events().length;
  const { child, url } = await serve(e);
  const { browser, page, sent, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wall"]', { timeout: 15000 }).catch(async () => assert.fail(`no wall: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    assert.match(page.url(), /#\/wall$/, 'the page opens on the wall');
    assert.deepEqual(await page.$$eval('[data-k="wl-tiles"] .wl-tile .wl-num', (l) => l.map((x) => x.textContent)), ['1', '4', '']);
    assert.equal(await page.textContent('[data-k="wl-tile-none"] .wl-name'), 'No place yet');
    assert.match(await page.textContent('[data-k="wl-tile-1"] .wl-name'), /^Every amount the shop shows/);
    const heights = await page.$$eval('[data-k="wl-tiles"] .wl-tile', (l) => [...new Set(l.map((x) => Math.round(x.getBoundingClientRect().height)))]);
    assert.equal(heights.length, 1, `all tiles are of one height: ${heights}`);
    for (const p of ['day', 'week', 'all']) {
      await page.click(`[data-act="wlperiod"][data-arg="${p}"]`);
      await page.waitForSelector(`[data-act="wlperiod"][data-arg="${p}"][aria-pressed="true"]`);
      assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, `the wall, ${p}`);
      await page.click('[data-k="wl-tile-1"]');
      await page.waitForSelector('[data-k="wl-subs"]');
      assert.match(await page.textContent('[data-k="wl-sentence"]'), /of agent time.*open fault/);
      assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, `branch 1, ${p}`);
      await page.click('[data-k="wl-tile-2"]');
      await page.waitForSelector('.wl-crumb-up');
      assert.equal(await page.textContent('.wl-crumb-up'), 'Wall › 1');
      assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, `branch 2, ${p}`);
      await page.click('[data-k="wl-back"]');
      await page.click('[data-k="wl-back"]');
      await page.waitForSelector('[data-k="wl-tiles"]');
    }
    await page.goto(url + '#/wall/2');
    await page.waitForSelector('.wl-row[data-arg="card:2"]');
    assert.match(await page.textContent('.wl-row[data-arg="card:2"]'), /Every invoice adds up\..*not delivered yet/);
    await page.click('.wl-row[data-arg="card:7"]');
    await page.waitForSelector('[data-k="wl-d-card"]');
    assert.match(await page.textContent('[data-k="wl-d-card"]'), /Totals round the same way everywhere\..*What grew from it.*A cent goes missing on long invoices\./);
    const sheet = await page.$eval('[data-k="wl-sheet"]', (x) => x.getBoundingClientRect().top);
    const head = await page.$eval('.wl-head', (x) => x.getBoundingClientRect().bottom);
    assert.ok(sheet >= head, `the sheet leaves the header in sight: ${sheet} under ${head}`);
    assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, 'the details of a card');
    await page.click('[data-act="wlclose"]');
    await page.click('.wl-row[data-arg="card:2"]');
    await page.waitForSelector('[data-k="wl-d-why"]');
    assert.match(await page.textContent('[data-k="wl-d-card"]'), /Requirement 2.*Why.*customers stop trusting a shop whose totals are off.*How it is proven.*not delivered yet.*\[owner\] every invoice adds up/);
    assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, 'the details of a requirement');
    await page.click('[data-k="wl-wait"]');
    await page.waitForSelector('[data-k^="wl-w-"]');
    assert.ok((await page.$$eval('[data-k^="wl-w-"]', (l) => l.map((x) => x.dataset.k))).includes('wl-w-9'), 'the idea waits on him');
    assert.match(await page.textContent('[data-k="wl-w-9"]'), /Receipts could print darker\..*Tell an agent: 9: accept/);
    await page.fill('[data-k="wl-go"] input', '9');
    await page.press('[data-k="wl-go"] input', 'Enter');
    await page.waitForFunction(() => location.hash === '#/wall/3');
    await page.waitForSelector('[data-k="wl-d-card"]');
    for (const sel of ['[data-k="wl-live"]', '[data-act="wlfold"]', '[data-k="wl-back"]', '[data-k="wl-grew"]']) {
      const el = await page.$(sel);
      if (el) await el.click().catch(() => {});
    }
    await page.waitForTimeout(500);
    assert.deepEqual(sent, [], 'the wall sends nothing but reads');
    assert.deepEqual(errors, [], 'the page met no error');
    assert.equal(e.events().length, before, 'nothing on the wall records anything');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

const LONG = 'Every amount the shop shows, sends or keeps adds up to the cent, on every invoice, receipt, refund and monthly statement it makes, under every rounding rule, discount and currency the shop uses, and it tells the customer in plain words, on the same page, when a total cannot be made to add up at all.';

function longBoard(e) {
  assert.equal(LONG.length, 300);
  e.ok(['init', 'An invoicing shop', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['set', 'land.auto', 'false', ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', LONG, ...words]);
  e.ok(['add', 'totals add up', '--kind', 'requirement', '--from', '1', '--plain', 'Totals add up.', '--why', 'customers stop trusting a shop whose totals are off', '--c', '[owner] totals add up', ...words]);
  for (let n = 1; n <= 6; n++) {
    e.ok(['tag', `rel${n}`, '--title', `Release ${n}`, ...words]);
    e.ok(['add', `shop part ${n}`, '--tag', `rel${n}`, '--plain', 'A part of the shop ships.', ...words]);
  }
}

test('The wall keeps its shape on a board with a 300-character line for the owner and six open tags: at 390 px every tile is under 160 px high and the header under 130 px', { skip }, withEnv({}, async (e) => {
  longBoard(e);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wl-tiles"] .wl-tile', { timeout: 15000 }).catch(async () => assert.fail(`no tiles: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    const tiles = await page.$$eval('[data-k="wl-tiles"] .wl-tile', (l) => l.map((x) => Math.round(x.getBoundingClientRect().height)));
    assert.ok(tiles.every((h) => h < 160), `every tile is under 160 px high: ${tiles}`);
    const head = Math.round(await page.$eval('.wl-head', (x) => x.getBoundingClientRect().height));
    assert.ok(head < 130, `the header is under 130 px high: ${head}`);
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
