const { chromium } = require('playwright');

const BASE = process.env.BASE;
const ORACLE = process.env.ORACLE;
const [W, H] = (process.env.SIZE || '1440x900').split('x').map(Number);
const SHOTS = (process.env.SHOTS || '/tmp') + '/';
const tag = W + 'x' + H;
const phone = W < 760;
const KIND = process.env.EMPTY ? 'empty' : process.env.WAITS ? 'waits' : process.env.BRING ? 'bring' : process.env.STALLED ? 'stalled' : process.env.TREE ? 'tree' : 'demo';

let pass = 0;
let fail = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) pass++;
  else { fail++; fails.push(msg); console.log('FAIL', tag, msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ask(...args) {
  const u = new URL(ORACLE);
  for (const a of args) u.searchParams.append('a', String(a));
  return (await (await fetch(u)).json()).json;
}
async function until(fn, ms = 12000, step = 300) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = null; }
    await sleep(step);
  }
  return last;
}
const hash = (page) => page.evaluate(() => location.hash);
const state = (page) => page.evaluate(() => fetch('/state').then((r) => r.json()));
async function noSideways(page, label) {
  const r = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: innerWidth }));
  ok(r.sw <= r.iw, label + ': the page scrolls sideways ' + JSON.stringify(r));
}
async function shot(page, name) { await page.screenshot({ path: SHOTS + tag + '-' + KIND + '-' + name + '.png' }); }
async function key(page, k) { await page.keyboard.press(k); await sleep(160); }
async function settle(page, ms = 600) { await sleep(ms); }
async function go(page, h) { await page.evaluate((x) => { location.hash = x; }, h); await settle(page, 500); }
async function sheet(page, open, sel) {
  await go(page, '#/wall?open=' + open);
  return until(() => page.$(sel || '[data-k="wl-sheet"]'), 6000);
}
async function confirmText(page) { const b = await until(() => page.$('#layer.on [data-k="confirm-yes"]'), 4000); return b ? b.textContent() : ''; }
async function confirmFocus(page) { return page.evaluate(() => (document.activeElement && document.activeElement.textContent || '').trim()); }
async function confirmYes(page) { await page.click('#layer.on [data-k="confirm-yes"]'); await settle(page, 500); }
async function confirmNo(page) { await page.click('#layer.on [data-k="confirm-no"]'); await settle(page, 300); }
const engineOn = async (page) => (await state(page)).board.engine.on;
const engineLine = (page) => page.textContent('[data-k="wl-engine-state"]');

// The switch is the one act the page keeps: it asks first, Cancel sends nothing, and a confirmed pause or resume reaches the board.
async function engineSwitch(page, label) {
  await sheet(page, 'board', '[data-k="wl-d-board"]');
  const was = await engineOn(page);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key(page, 'Shift+P');
  await settle(page, 400);
  ok((await engineOn(page)) === was && !(await page.$('#layer.on')), label + ': Shift P switches nothing');
  await page.click('[data-act="engine"]');
  const first = await confirmText(page);
  ok(was ? /^Pause · /.test(first) && /nothing new starts/.test(first) : /^Resume · \d+ ready cards?, up to \d+ at once$/.test(first), label + ': the switch asks first and names what it does: ' + first);
  ok(/^Cancel/.test(await confirmFocus(page)), label + ': the question starts on Cancel');
  await confirmNo(page);
  ok((await engineOn(page)) === was, label + ': Cancel leaves the engine as it was');
  await page.click('[data-act="engine"]');
  await confirmText(page);
  await confirmYes(page);
  ok(!!(await until(async () => (await engineOn(page)) === !was)), label + ': a confirmed switch reaches the board');
  ok(!!(await until(async () => (was ? /Engine off|Led by the session/ : /^(?!Engine off)/).test(await engineLine(page)))), label + ': the board sheet shows the engine as it is now: ' + (await engineLine(page)));
}

async function oldAddresses(page, pairs) {
  for (const [from, to] of pairs) {
    await go(page, from);
    ok((await hash(page)) === to, 'the old address ' + from + ' opens ' + to + ': ' + (await hash(page)));
  }
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await settle(page, 900);
  ok((await hash(page)) === '#/wall', 'the board opens on the wall: ' + (await hash(page)));
  ok(await page.evaluate(() => document.fonts.check('14px Inter') && document.fonts.check('12px "JetBrains Mono"')), 'both fonts load from the server');
  ok(!(await page.$('#rail, #tabbar, #hdr')), 'the page has no menu of screens');
  await noSideways(page, 'the wall');
  await shot(page, 'wall');

  await page.click('[data-k="wl-board"]');
  await settle(page, 600);
  ok((await hash(page)) === '#/wall?open=board' && !!(await page.$('[data-k="wl-d-board"]')), 'the board\'s name opens the board sheet: ' + (await hash(page)));
  const parts = await page.$$eval('[data-k="wl-d-board"] .wl-sec', (l) => l.map((x) => x.dataset.k));
  ok(['wl-b-engine', 'wl-b-health', 'wl-b-landings', 'wl-b-feed', 'wl-b-rules', 'wl-b-words'].every((k) => parts.includes(k)), 'the board sheet holds the engine, health, landings, events, rules and words: ' + parts.join(' '));
  const first = await page.$('[data-k="wl-b-health"] [data-act="hfold"]');
  if (first) {
    const id = (await first.getAttribute('data-arg'));
    await first.click();
    ok(!!(await until(() => page.$('[data-k="wl-hd-' + id + '"] > :not(.skel)'), 8000)), 'an indicator opens its detail: ' + id);
    ok((await hash(page)) === '#/wall?open=board:' + id, 'and the detail has an address of its own: ' + (await hash(page)));
  }
  await noSideways(page, 'the board sheet');
  await shot(page, 'board-sheet');
  await key(page, 'Escape');
  ok((await hash(page)) === '#/wall', 'Esc closes the sheet: ' + (await hash(page)));

  if (KIND === 'empty') {
    ok(/No cards yet\./.test(await page.textContent('[data-k="wall"]')), 'an empty board says it has no cards');
    await sheet(page, 'wait');
    ok(/Nothing waits on you\./.test(await page.textContent('[data-k="wl-sheet"]')), 'what waits on him says nothing waits');
    await sheet(page, 'board', '[data-k="wl-d-board"]');
    ok(/Engine off/.test(await engineLine(page)) && /nothing new starts/.test(await engineLine(page)), 'the board sheet says the engine is off and nothing new starts: ' + (await engineLine(page)));
    await oldAddresses(page, [['#/work', '#/wall'], ['#/turn', '#/wall?open=wait'], ['#/work?now', '#/wall?open=live'], ['#/health', '#/wall?open=board']]);
  }

  if (KIND === 'waits') {
    const st = await state(page);
    const n = st.waiting.filter((w) => w.kind !== 'openpr').length + (st.own || []).length;
    const pill = await page.textContent('[data-k="wl-wait"] b');
    ok(n > 0 && Number(pill) >= n, 'the pill counts what waits on him: ' + pill + ' for ' + n);
    await page.click('[data-k="wl-wait"]');
    await settle(page, 500);
    const rows = await page.$$eval('[data-k="wl-sheet"] [data-k^="wl-w-"]:not([data-k="wl-w-say"]):not([data-k="wl-w-read"])', (l) => l.map((x) => x.innerText));
    ok(rows.length === Number(pill), 'the sheet lists each thing that waits: ' + rows.length + ' for ' + pill);
    ok(rows.every((t) => /Tell an agent: /.test(t)), 'each says what to tell an agent');
    await noSideways(page, 'what waits');
    await shot(page, 'waits');
    await engineSwitch(page, 'waits');
  }

  if (KIND === 'bring') {
    await sheet(page, 'board', '[data-k="wl-d-board"]');
    ok(/Led by the session/.test(await engineLine(page)), 'the board sheet says a session leads this board: ' + (await engineLine(page)));
    ok(!(await page.$('[data-act="engine"]')), 'while a session leads, no switch is offered');
    const st = await state(page);
    const d = st.columns.doing[0] || {};
    ok(d.line === "waits for its worker's checkout" && d.worktree === null && d.bring === true, 'the state says the batch waits for its worker\'s checkout: ' + JSON.stringify({ line: d.line, worktree: d.worktree, bring: d.bring }));
    await go(page, '#/work/-/1');
    ok(/open=card:1$/.test(await hash(page)) && !!(await until(() => page.$('[data-k="wl-d-card"]'), 4000)), 'the old address of the card opens its sheet: ' + (await hash(page)));
    ok(/State: doing/.test(await page.textContent('[data-k="wl-d-card"]')), 'the card is in work');
    await shot(page, 'bring-card');
  }

  if (KIND === 'stalled') {
    await sheet(page, 'wait');
    const ids = await page.$$eval('[data-k="wl-sheet"] .wl-row[data-k^="wl-w-"]', (l) => l.map((x) => x.dataset.k.slice(5)));
    ok(ids.length === 0, 'the stalled review, the card with no checkout and the markers are for whoever leads the board, not for him: ' + (ids.join(' ') || 'nothing'));
    await sheet(page, 'board:stalled', '[data-k="wl-hd-stalled"]');
    ok(/stalled|its reviewer ended/i.test(await page.textContent('[data-k="wl-d-board"]')), 'the board sheet marks the open review as stalled');
    ok(/wait for whoever leads the board/.test(await engineLine(page)), 'the engine line counts what waits for whoever leads the board: ' + (await engineLine(page)));
    await shot(page, 'stalled');
  }

  if (KIND === 'tree') {
    await oldAddresses(page, [['#/plan?by=release', '#/wall'], ['#/series/release:0.1', '#/wall?open=tag:release:0.1'], ['#/work/release:0.9', '#/wall?open=tag:release:0.9']]);
    await sheet(page, 'tags');
    const tags = await page.$$('[data-k="wl-sheet"] .wl-row[data-arg^="tag:"]');
    ok(tags.length > 0 || (await page.$$('.wl-pill[data-arg^="tag:"]')).length > 0, 'the open releases are pills or rows of the tags sheet');
    await sheet(page, 'tag:release:0.1');
    const cards = await page.$$eval('[data-k="wl-sheet"] .wl-row[data-arg^="card:"]', (l) => l.map((x) => x.dataset.arg));
    ok(cards.length > 0, 'a release lists its open cards: ' + cards.length);
    if (cards.length) {
      await page.click('[data-k="wl-sheet"] .wl-row[data-arg="' + cards[0] + '"]');
      await settle(page, 500);
      ok(new RegExp('open=' + cards[0] + '$').test(await hash(page)) && !!(await page.$('[data-k="wl-d-card"]')), 'a card of it opens its sheet with an address: ' + (await hash(page)));
      await key(page, 'Escape');
    }
    const wide = await page.evaluate(() => [...document.querySelectorAll('.wl-row')].filter((r) => r.getBoundingClientRect().right > innerWidth + 1).length);
    ok(wide === 0, 'no row is wider than the screen: ' + wide);
    await noSideways(page, 'a release');
  }

  if (KIND === 'demo') {
    await sheet(page, 'live');
    const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
    const rows = await page.$$eval('[data-k="wl-sheet"] [data-k^="wl-live-A"]', (l) => l.map((x) => x.dataset.k.slice(8)));
    ok(rows.length > 0, 'the sheet of who is at work lists running agents: ' + rows.join(' ') + ' (' + running.join(' ') + ')');
    await shot(page, 'live');
    if (rows.length) {
      const label = rows[0];
      const threadHref = await page.getAttribute('[data-k="wl-live-' + label + '"] [data-k="wl-live-thread"]', 'href');
      ok(threadHref === 'log/' + label + '?as=text', 'an agent opens its thread as text: ' + threadHref);
      const briefHref = await page.getAttribute('[data-k="wl-live-' + label + '"] [data-k="wl-live-brief"]', 'href');
      ok(!briefHref || /^brief\/[BVL]\d+$/.test(briefHref), 'and the brief of what it works on: ' + briefHref);
      const reader = await page.context().newPage();
      const thread = async () => { await reader.goto(new URL(threadHref, BASE).href); return reader.evaluate(() => document.body.innerText); };
      const lines = (t) => t.split('\n').filter((l) => l.trim());
      const firstRead = await until(async () => { const t = await thread(); return lines(t).length > 5 && t; }, 20000) || '';
      ok(lines(firstRead).length > 5 && /minions brief/.test(firstRead), 'the thread shows what ' + label + ' said and did: ' + JSON.stringify(firstRead.slice(0, 200)));
      ok(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'the thread does not scroll sideways');
      if (briefHref) {
        await reader.goto(new URL(briefHref, BASE).href);
        ok(/# (Worker|Reviewer|Lead) brief/.test(await reader.innerText('body')), 'What it was told shows the brief');
      }
      await reader.close();
      await page.bringToFront();
    }
    await engineSwitch(page, 'demo');
    if (ORACLE) ok((await ask('board')).board.engine.on === false, 'the record says the engine is off');
  }

  const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
  ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
  console.log(tag + ' ' + KIND + ': ' + pass + ' passed, ' + fail + ' failed' + (phone ? ' (phone)' : ''));
  if (fails.length) console.log(fails.map((f) => '  - ' + f).join('\n'));
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
