import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, SCRIPT, stopServer, track, wtOf, commitFile } from './helpers.mjs';
import { append, NEXT } from '../lib/store.mjs';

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
  e.older(['add', 'the tax line', '--from', '2', '--c', '[see] ok', '--plain', 'The invoice shows the tax.', ...words]);
  const wt = wtOf(e.ok(['dispatch', '6']));
  commitFile(wt, 'tax.txt', '6\n', '6: tax');
  e.ok(['report', e.json(['show', '6']).batch, '--done', 'all'], { cwd: wt });
  e.ok(['land', e.json(['show', '6']).batch]);
  e.older(['add', 'the rounding', '--from', '2', '--c', '[see] ok', '--plain', 'Totals round the same way everywhere.', ...words]);
  e.older(['add', 'the cent is lost', '--from', '7', '--kind', 'defect', '--c', '[run] it adds up', '--plain', 'A cent goes missing on long invoices.', '--why', 'rounding per line', '--area', 'money']);
  e.older(['add', 'a dark receipt', '--from', '3', '--kind', 'idea', '--plain', 'Receipts could print darker.', '--why', 'faint']);
  e.older(['add', 'a newsletter', '--c', '[see] it goes out', '--plain', 'Customers get a monthly newsletter.']);
}

// the board with a change on its way to requirement 2, built by card 11
function boardChanging(e) {
  board(e);
  e.older(['add', 'credit notes', '--c', '[see] ok', '--plain', 'Credit notes add up too.']);
  e.ok(['edit', '2', '--add-c', '[owner] every credit note adds up', '--plain', 'Every invoice and credit note adds up.', '--with', '11', ...words]);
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
  boardChanging(e);
  const before = e.events().length;
  const { child, url } = await serve(e);
  const { browser, page, sent, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wall"]', { timeout: 15000 }).catch(async () => assert.fail(`no wall: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    assert.match(page.url(), /#\/wall$/, 'the page opens on the wall');
    assert.deepEqual(await page.$$eval('[data-k="wl-tiles"] .wl-tile .wl-num', (l) => l.map((x) => x.textContent)), ['1', '4', '']);
    assert.equal(await page.textContent('[data-k="wl-tile-none"] .wl-name'), 'No place yet');
    assert.equal(await page.textContent('[data-k="wl-tile-1"] .wl-name'), 'money is right', 'a tile is named by its requirement, not by the first sentence of its owner\'s line');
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
    // one read inside the page: a lookup and a read in two steps can meet the sheet that a redraw has just taken off the page
    const sheet = await page.evaluate(() => { const x = document.querySelector('[data-k="wl-sheet"]'); return { top: x.getBoundingClientRect().top, display: getComputedStyle(x).display, head: document.querySelector('.wl-head').getBoundingClientRect().bottom }; });
    assert.ok(sheet.top >= sheet.head, `the sheet leaves the header in sight: sheet top ${sheet.top}, header bottom ${sheet.head}; at that read the card sheet has display '${sheet.display}'`);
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
    await page.waitForFunction(() => location.hash === '#/wall/3?open=card:9');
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

const SHEET_DOC = [
  '# The receipt',
  '',
  'It prints **two** lines for each item.',
  '',
  '- a line of the receipt',
  '- a total',
  '',
  '> the owner reads it first',
  '',
  '| item | cents |',
  '|---|---|',
  '| tea | 300 |',
  '',
  '```',
  'TOTAL 300',
  '```',
  '',
  'See [the rules](https://example.com/rules), <img src=x onerror="window.__ran = 1">, <script>window.__ran = 2</script> and [a trap](javascript:window.__ran = 3).',
].join('\n');

test('a card\'s sheet folds its document under one line, renders it as formatted text, and runs nothing in it', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'a receipt prints', '--kind', 'requirement', '--plain', 'A receipt prints.', '--c', '[see] it prints', '--doc', '-', ...words], { input: SHEET_DOC });
  const before = e.events().length;
  const { child, url } = await serve(e);
  const { browser, page, sent, errors } = await open(url);
  try {
    await page.goto(url + '#/wall?open=card:1');
    await page.waitForSelector('[data-k="wl-d-card"]');
    await page.waitForSelector('[data-act="wlfold"][data-arg="doc:1"]');
    assert.equal(await page.$('[data-k="wl-d-doc"]'), null, 'the document waits behind its line');
    await page.click('[data-act="wlfold"][data-arg="doc:1"]');
    await page.waitForSelector('[data-k="wl-d-doc"]');
    const shown = await page.$eval('[data-k="wl-d-doc"]', (x) => ({
      heading: x.querySelector('h4')?.textContent,
      items: [...x.querySelectorAll('li')].map((l) => l.textContent),
      quote: x.querySelector('blockquote')?.textContent,
      cells: [...x.querySelectorAll('td')].map((t) => t.textContent),
      code: x.querySelector('pre code')?.textContent,
      links: [...x.querySelectorAll('a')].map((a) => a.getAttribute('href')),
      elements: x.querySelectorAll('script, img').length,
      text: x.textContent,
    }));
    assert.equal(shown.heading, 'The receipt');
    assert.deepEqual(shown.items, ['a line of the receipt', 'a total']);
    assert.equal(shown.quote, 'the owner reads it first');
    assert.deepEqual(shown.cells, ['tea', '300']);
    assert.equal(shown.code, 'TOTAL 300');
    assert.deepEqual(shown.links, ['https://example.com/rules']);
    assert.equal(shown.elements, 0, 'no tag written in the document became an element');
    assert.match(shown.text, /<img src=x onerror="window\.__ran = 1">, <script>window\.__ran = 2<\/script>/, 'the tags show as text');
    assert.equal(await page.evaluate(() => window.__ran ?? null), null, 'nothing written in the document ran');
    assert.deepEqual(sent, [], 'the card sheet sends nothing but reads');
    assert.deepEqual(errors, [], 'the page met no error');
    assert.equal(e.events().length, before, 'nothing on the wall records anything');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

// a rule on a card of branch 2, a rule on the whole board, and a tag with a card
function rules(e) {
  e.ok(['decide', 'totals keep every cent', '--scope', 'card:7', ...words]);
  e.ok(['decide', 'answers stay short', '--scope', 'worker', ...words]);
  e.ok(['tag', 'release:1', '--title', 'One', ...words]);
  e.older(['add', 'a receipt footer', '--tag', 'release:1', '--c', '[see] ok', '--plain', 'A receipt footer.']);
}

const OLD = [
  ['#/work', '#/wall'],
  ['#/work/-/7', '#/wall/2?open=card:7'],
  ['#/work/release:1', '#/wall?open=tag:release:1'],
  ['#/work?view=waiting', '#/wall?open=wait'],
  ['#/work?now', '#/wall?open=live'],
  ['#/work?view=changed', '#/wall'],
  ['#/turn', '#/wall?open=wait'],
  ['#/turn/9', '#/wall?open=wait'],
  ['#/requirements', '#/wall'],
  ['#/requirements/-/2', '#/wall/2'],
  ['#/requirements/release:1', '#/wall?open=tag:release:1'],
  ['#/rules', '#/wall?open=board'],
  ['#/rules/-/D1', '#/wall/2'],
  ['#/rules/D2', '#/wall?open=board'],
  ['#/health', '#/wall?open=board'],
  ['#/health/protection', '#/wall?open=board:protection'],
  ['#/plan', '#/wall'],
  ['#/series/release:1', '#/wall?open=tag:release:1'],
  ['#/board/7', '#/wall/2?open=card:7'],
  ['#/live', '#/wall?open=live'],
  ['#/live/card/10', '#/wall?open=card:10'],
  ['#/no-such-screen', '#/wall'],
];

const PLACES = [
  ['#/wall', '[data-k="wl-tiles"]'],
  ['#/wall/1', '[data-k="wl-subs"]'],
  ['#/wall/2', '.wl-crumb-up'],
  ['#/wall/none', '[data-k="wall"]'],
  ['#/wall/2?open=card:7', '[data-k="wl-d-card"]'],
  ['#/wall?open=card:10', '[data-k="wl-d-card"]'],
  ['#/wall?open=wait', '[data-k="wl-w-9"]'],
  ['#/wall?open=live', '[data-k="wl-sheet"]'],
  ['#/wall?open=grew', '[data-k="wl-sheet"]'],
  ['#/wall?open=tags', '[data-k="wl-sheet"]'],
  ['#/wall?open=tag:release:1', '[data-k="wl-sheet"] .wl-row[data-arg="card:11"]'],
  ['#/wall?open=board', '[data-k="wl-d-board"]'],
  ['#/wall?open=board:protection', '[data-k="wl-hd-protection"]'],
];

test('Every address of the five old screens opens the nearest place of the wall, and every place of the wall and every sheet opens from an address of its own, which stays as it is', { skip }, withEnv({}, async (e) => {
  board(e);
  rules(e);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wall"]', { timeout: 15000 });
    const got = [];
    for (const [from] of OLD) {
      await page.goto('about:blank');
      await page.goto(url + from);
      await page.waitForSelector('[data-k="wall"]', { timeout: 15000 });
      got.push([from, await page.evaluate(() => location.hash)]);
    }
    assert.deepEqual(got, OLD);
    for (const [at, sel] of PLACES) {
      await page.goto('about:blank');
      await page.goto(url + at);
      await page.waitForSelector(sel, { timeout: 15000 }).catch(() => assert.fail(`${at}: no ${sel}`));
      assert.equal(await page.evaluate(() => location.hash), at, `${at} stays as it is`);
    }
    await page.goto(url + '#/wall/2');
    await page.waitForSelector('.wl-row[data-arg="card:7"]');
    await page.click('.wl-row[data-arg="card:7"]');
    await page.waitForFunction(() => location.hash === '#/wall/2?open=card:7');
    await page.click('[data-act="wlclose"]');
    await page.waitForFunction(() => location.hash === '#/wall/2');
    await page.goBack();
    await page.waitForSelector('[data-k="wl-d-card"]');
    assert.equal(await page.evaluate(() => location.hash), '#/wall/2?open=card:7', 'Back opens the sheet again');
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('The board sheet opens from the board\'s name and holds every health indicator with its level, what the engine runs with, the last landings and events, and the rules that hang on no branch; at 390 px it cuts nothing and holds no control under 44 px', { skip }, withEnv({}, async (e) => {
  board(e);
  rules(e);
  const count = () => e.events().length;
  const { child, url } = await serve(e);
  const { browser, page, sent, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wl-board"]', { timeout: 15000 });
    const before = count();
    await page.click('[data-k="wl-board"]');
    await page.waitForSelector('[data-k="wl-d-board"]');
    assert.equal(await page.evaluate(() => location.hash), '#/wall?open=board');
    const parts = await page.$$eval('[data-k="wl-d-board"] .wl-sec', (l) => l.map((x) => x.dataset.k));
    assert.deepEqual(parts, ['wl-b-engine', 'wl-b-health', 'wl-b-landings', 'wl-b-feed', 'wl-b-rules', 'wl-b-words']);
    const health = await page.$$eval('[data-k="wl-b-health"] [data-act="hfold"]', (l) => l.map((x) => ({ k: x.dataset.k, level: x.querySelector('.wl-lv')?.className.replace('wl-lv', '').trim() })));
    assert.deepEqual(health.map((h) => h.k), ['outside', 'protection', 'debt', 'probes', 'letin', 'defaults', 'red', 'stalled', 'checkouts', 'record'].map((id) => `wl-h-${id}`), 'every indicator, and the damaged lines, the seats and the push only where the board has them');
    assert.match(await page.textContent('[data-k="wl-h-record"]'), /Where the record is kept.*this machine only.*Local, on this machine alone: it sits in .*, the repository the board's cards land in when they name none, which never carries its record/, 'the record of this board, at the top of the code repository its cards land in, is local, and stays so');
    assert.doesNotMatch(await page.textContent('[data-k="wl-h-record"]'), /share --words/, 'the page offers no share there');
    assert.equal(await page.$('[data-k="wl-record"]'), null);
    assert.ok(health.every((h) => /^(ok|warn|bad|you|plain)$/.test(h.level)), `each indicator carries its level: ${JSON.stringify(health)}`);
    assert.match(await page.textContent('[data-k="wl-engine-runs"]'), /Engine tags.*Worker slots.*Reviews running.*Attempts per batch.*Review mode.*Landing check.*Push after landing.*Agents started today.*Today/);
    const landed = await page.textContent('[data-k="wl-b-landings"]');
    assert.match(landed, /B1.*the tax line.*landed/, `the landing of card 6: ${landed}`);
    assert.ok((await page.$$('[data-k="wl-b-feed"] .wl-row')).length > 0, 'the last events');
    assert.ok(await page.$('[data-k="wl-rule-D2"]'), 'the rule on the whole board');
    assert.equal(await page.$('[data-k="wl-rule-D1"]'), null, 'the rule of a card hangs on its branch');
    assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, 'the board sheet');
    const shots = process.env.MINIONS_SHOT_DIR;
    if (shots) await page.screenshot({ path: path.join(shots, 'board-sheet-390.png'), fullPage: true });
    await page.click('[data-k="wl-h-letin"]');
    await page.waitForFunction(() => location.hash === '#/wall?open=board:letin');
    await page.waitForSelector('[data-k="wl-hd-letin"] > :not(.skel)');
    assert.deepEqual(await measure(page), { cut: [], small: [], wide: false }, 'an indicator open');
    if (shots) await page.screenshot({ path: path.join(shots, 'board-sheet-indicator-390.png'), fullPage: true });
    await page.click('[data-k="wl-h-letin"]');
    await page.waitForFunction(() => location.hash === '#/wall?open=board');
    await page.goto(url + '#/wall/2');
    await page.waitForSelector('.wl-row[data-arg="card:7"]');
    assert.match(await page.textContent('.wl'), /totals keep every cent/, 'the rule of card 7 stands in its branch');
    assert.deepEqual(sent, [], 'reading the board sheet sends nothing');
    assert.equal(count(), before, 'and records nothing');
    assert.deepEqual(errors, [], 'the page met no error');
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
    e.older(['add', `shop part ${n}`, '--tag', `rel${n}`, '--plain', 'A part of the shop ships.']);
  }
}

// the long board with two landings, a file nobody claims and a change on its way: a tile then carries every mark it can
function longBoardMarked(e) {
  longBoard(e);
  e.ok(['set', 'surface.cmd', script(e, 'surface.mjs', "console.log('shop --export-ledger');\n"), ...words]);
  commitFile(e.dir, 'shop/loose.txt', 'loose\n', 'a file nobody claims');
  const land = (no, file) => {
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
    e.ok(['report', e.json(['show', String(no)]).batch, '--done', 'all'], { cwd: wt });
    e.ok(['land', e.json(['show', String(no)]).batch]);
  };
  e.older(['add', 'the total line', '--from', '2', '--c', '[see] ok', '--plain', 'The total is there.', ...words]);
  land(9, 'shop/total.txt');
  e.ok(['see', '9', '--note', 'the total is there', '--by', 'tester']);
  e.older(['add', 'the tax line', '--from', '2', '--c', '[see] ok', '--plain', 'The tax is there.', ...words]);
  land(10, 'shop/tax.txt');
  e.older(['add', 'credit notes', '--c', '[see] ok', '--plain', 'Credit notes add up too.']);
  e.ok(['edit', '2', '--add-c', '[owner] credit notes add up', '--with', '11', ...words]);
}

test('The wall keeps its shape on a board with a 300-character line for the owner and six open tags: at 390 px every tile is under 160 px high and the header, its pills in two rows of buttons, under 180 px', { skip }, withEnv({}, async (e) => {
  longBoardMarked(e);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('[data-k="wl-tiles"] .wl-tile', { timeout: 15000 }).catch(async () => assert.fail(`no tiles: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    const marks = await page.textContent('[data-k="wl-tile-1"] .wl-marks');
    assert.match(marks, /1 on its way/, `the tile carries the mark of a change on its way: ${marks}`);
    assert.match(marks, /\d+ not in the tree/, `the tile carries the count of what is not in the tree: ${marks}`);
    const tiles = await page.$$eval('[data-k="wl-tiles"] .wl-tile', (l) => l.map((x) => Math.round(x.getBoundingClientRect().height)));
    assert.ok(tiles.every((h) => h < 160), `every tile is under 160 px high: ${tiles}`);
    const shots = process.env.MINIONS_SHOT_DIR;
    if (shots) await page.screenshot({ path: path.join(shots, 'wall-marks-390.png'), fullPage: true });
    const head = Math.round(await page.$eval('.wl-head', (x) => x.getBoundingClientRect().height));
    assert.ok(head < 180, `the header, its pills in two rows of buttons, is under 180 px high: ${head}`);
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('At 390 px the tag pills of the wall stay whole: each release the engine takes and the count of the other tags lie inside the screen, the pills wrap onto further rows, and the header does not scroll sideways', { skip }, withEnv({}, async (e) => {
  longBoard(e);
  e.ok(['set', 'engine.tags', 'rel1 rel2 rel3', ...words]);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('.wl-r2 .wl-pill', { timeout: 15000 }).catch(async () => assert.fail(`no header pills: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    const pills = await page.$$eval('.wl-r2 .wl-pill', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(pills.filter((t) => /^Release|more tags$/.test(t)).map((t) => t.replace(/ \d+\/\d+$/, '')), ['Release 1', 'Release 2', 'Release 3', '3 more tags']);
    const cut = await page.$$eval('.wl-r2 > *', (l) => l.filter((x) => { const r = x.getBoundingClientRect(); return r.right > window.innerWidth || r.left < 0; }).map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(cut, [], 'no pill of the header runs past the edge of the screen');
    assert.equal(await page.$eval('.wl-r2', (x) => x.scrollWidth > x.clientWidth), false, 'the header does not scroll sideways');
    const head = Math.round(await page.$eval('.wl-head', (x) => x.getBoundingClientRect().height));
    assert.ok(head < 230, `the header, its pills in as many rows as they need, is under 230 px high: ${head}`);
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('At 390 px the line under the board\'s name shows the chosen period\'s name in full, with the default period', { skip }, withEnv({}, async (e) => {
  board(e);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url);
    await page.waitForSelector('.wl-stat', { timeout: 15000 }).catch(async () => assert.fail(`no line under the board's name: ${errors.join('\n')}\n${(await page.content()).slice(0, 3000)}`));
    const line = await page.$eval('.wl-stat', (x) => ({ text: x.textContent.replace(/\s+/g, ' ').trim(), cut: x.scrollWidth > x.clientWidth + 1 }));
    assert.ok(line.text.includes('7 days'), `the line names the default period: ${line.text}`);
    assert.equal(line.cut, false, `the line under the board's name is not cut short: ${line.text}`);
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('A requirement reworded after a card cut from it was done says on its sheet that the card was built to its earlier text, and the card\'s sheet says so too', { skip }, withEnv({ git: false }, async (e) => {
  e.ok(['init', 'An invoicing shop', ...words]);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows it', '--doc', '-', ...words], { input: '# Tax\nThe rate is 23%.\n' });
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', ...words]);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', ...words]);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['edit', '1', '--doc', '-', '--words', 'the new rate holds'], { input: '# Tax\nThe rate is 8%.\n' });
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    const sheet = async (no) => {
      await page.goto('about:blank');
      await page.goto(url + '#/wall?open=card:' + no);
      await page.waitForSelector('[data-k="wl-d-card"]', { timeout: 15000 });
      return page.evaluate(() => [...document.querySelectorAll('[data-k^="wl-d-earlier"]')].map((x) => x.textContent));
    };
    assert.deepEqual(await sheet(1), ['Card 2 was built to its earlier text, until someone confirms it.']);
    assert.deepEqual(await sheet(2), ['Built to the earlier text of requirement 1, until someone confirms it.']);
    assert.deepEqual(await sheet(3), [], 'a card not done before the change says nothing of it');
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('The pill of who is at work counts a batch a session handed out and a card carried outside a batch, and its sheet lists both with who leads or carries them', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', ...words]);
  e.ok(['add', 'number the invoices', '--c', '[see] each invoice has a number', '--plain', 'Each invoice gets its own number.', ...words]);
  e.ok(['add', 'the tax line', '--c', '[see] the tax shows', '--plain', 'The invoice shows the tax.', ...words]);
  e.ok(['dispatch', '1']);
  e.ok(['carry', '2', '--carrier', 'thread 7f3a', '--progress', 'tax progress.md']);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url + '#/wall');
    await page.waitForSelector('[data-k="wl-live"]', { timeout: 15000 });
    assert.equal((await page.textContent('[data-k="wl-live"]')).replace(/\s+/g, ' ').trim(), '2 at work');
    await page.goto('about:blank');
    await page.goto(url + '#/wall?open=live');
    await page.waitForSelector('[data-k="wl-live-B1"]', { timeout: 15000 });
    assert.match(await page.textContent('[data-k="wl-live-B1"]'), /Each invoice gets its own number\..*worker.*B1 · led by the session /);
    assert.match(await page.textContent('[data-k="wl-live-card 2"]'), /The invoice shows the tax\..*worker · since .* · carried by thread 7f3a/);
    assert.equal(await page.$('[data-k="wl-live-card 2"] [data-k="wl-live-thread"]'), null, 'a card carried outside the board has no thread of the board to open');
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('A lead raised on a question about a card counts in the pill of who is at work, and its sheet lists it under the card the question is about', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', ...words]);
  e.ok(['add', 'number the invoices', '--c', '[see] each invoice has a number', '--plain', 'Each invoice gets its own number.', ...words]);
  e.ok(['ask', 'Should invoice numbers restart every year?', '--context', 'Each invoice gets a number, and the shop has to choose whether numbering starts again at 1 each January.',
    '--option', 'restart each year => numbers start at 1 in January', '--option', 'never restart => one number line for ever',
    '--recommend', '1', '--because', 'most shops restart each year', '--meanwhile', '1', '--card', '1'], { env: { MINIONS_BY: 'w1' } });
  const q = e.events().find((x) => x.do === 'question');
  append(e.dir, { by: 'engine' }, [{ do: 'lead.open', no: NEXT, situation: 'stuck', ref: q.id }]);
  const lead = e.events().filter((x) => x.do === 'lead.open').pop();
  append(e.dir, { by: 'engine' }, [{ do: 'agent.start', no: NEXT, role: 'lead', ref: lead.id, runner: 'test', pid: process.pid, attempt: 1 }]);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url + '#/wall');
    await page.waitForSelector('[data-k="wl-live"]', { timeout: 15000 });
    assert.equal((await page.textContent('[data-k="wl-live"]')).replace(/\s+/g, ' ').trim(), '1 at work');
    await page.goto('about:blank');
    await page.goto(url + '#/wall?open=live');
    await page.waitForSelector('[data-k="wl-live-A1"]', { timeout: 15000 });
    assert.match(await page.textContent('[data-k="wl-live-A1"]'), /Each invoice gets its own number\..*lead A1 · since .* · L1/);
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('The list of what waits on the owner lists each question\'s options and marks only the one its agent recommends', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'An invoicing shop', ...words]);
  e.ok(['ask', '--scope', 'once', 'Should the receipt print in colour?', '--context', 'Receipts print in grey today.', '--option', 'colour => the receipt matches the logo', '--option', 'grey => the receipt stays as it is', '--recommend', '2', '--because', 'grey prints cleanly on every printer', '--nothing-waits']);
  const { child, url } = await serve(e);
  const { browser, page, errors } = await open(url);
  try {
    await page.goto(url + '#/wall');
    await page.waitForSelector('[data-k="wl-wait"]', { timeout: 15000 });
    await page.click('[data-k="wl-wait"]');
    await page.waitForSelector('.wl-opts');
    assert.deepEqual(await page.$$eval('.wl-opts li', (l) => l.map((x) => [x.className, x.querySelector('.wl-opt-n').textContent, x.querySelector('.wl-opt-l').textContent, x.querySelector('.wl-opt-why')?.textContent ?? null])), [
      ['', '1. colour', 'the receipt matches the logo', null],
      ['rec', '2. grey recommended', 'the receipt stays as it is', 'Recommended because grey prints cleanly on every printer'],
    ]);
    assert.equal(await page.textContent('.wl-mean'), 'Nothing waits for your answer, and nothing is done about it.');
    assert.deepEqual(errors, [], 'the page met no error');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
