const { chromium } = require('playwright');

const BASE = process.env.BASE;
const HUB = process.env.HUB;
const KIND = process.env.TOUCH || 'crowded';
const [W, H] = process.env.SIZE.split('x').map(Number);
const SHOTS = (process.env.SHOTS || '/tmp') + '/';
const tag = W + 'x' + H;
const phone = W < 760;
const compact = W < 1000;
const TARGET = 44;

let pass = 0;
let fail = 0;
let swipes = 0;
function ok(cond, msg) {
  if (cond) pass++;
  else { fail++; console.log('FAIL', tag, msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(200); } return null; }

async function swipe(cdp, x, y, dx, dy) {
  const steps = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / steps, y: y + dy * i / steps }] });
    await sleep(16);
  }
  await sleep(120);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(350);
}

function findRegions() {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert],[hidden]'); };
  const root = document.scrollingElement;
  const over = (e, ax) => (ax === 'y' ? e.scrollHeight - (e === root ? innerHeight : e.clientHeight) : e.scrollWidth - (e === root ? innerWidth : e.clientWidth));
  const can = (e, ax) => {
    if (over(e, ax) <= 8) return false;
    const prop = ax === 'y' ? 'overflowY' : 'overflowX';
    if (e === root) return ![document.documentElement, document.body].some((x) => getComputedStyle(x)[prop] === 'hidden');
    return /auto|scroll/.test(getComputedStyle(e)[prop]);
  };
  const name = (e) => e === root ? 'the page' : e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '') + (e.dataset.scroll ? '[' + e.dataset.scroll + ']' : '');
  const out = [];
  let id = 0;
  document.querySelectorAll('[data-tc]').forEach((e) => e.removeAttribute('data-tc'));
  for (const e of [root, ...document.querySelectorAll('body *')]) {
    if (e !== root && !seen(e)) continue;
    for (const ax of ['y', 'x']) {
      if (!can(e, ax)) continue;
      const r = e === root ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : e.getBoundingClientRect();
      const box = { l: Math.max(r.left, 0), t: Math.max(r.top, 0), r: Math.min(r.right, innerWidth), b: Math.min(r.bottom, innerHeight) };
      if (box.r - box.l < 20 || box.b - box.t < 20) continue;
      let point = null;
      for (const fy of ax === 'y' ? [0.75, 0.6, 0.9, 0.4] : [0.5, 0.3, 0.8]) {
        for (const fx of ax === 'x' ? [0.8, 0.6, 0.9] : [0.5, 0.3, 0.8, 0.1]) {
          const x = box.l + (box.r - box.l) * fx;
          const y = box.t + (box.b - box.t) * fy;
          let hit = document.elementFromPoint(x, y);
          if (!hit || hit.tagName === 'IFRAME') continue;
          while (hit && hit !== root && !can(hit, ax)) hit = hit.parentElement;
          if ((hit || root) === e) { point = { x, y }; break; }
        }
        if (point) break;
      }
      if (!point) continue;
      const mark = (e.getAttribute('data-tc') || '' + (++id));
      e.setAttribute('data-tc', mark);
      out.push({ mark, ax, name: name(e), point, size: ax === 'y' ? box.b - box.t : box.r - box.l, tall: ax === 'y' ? (e === root ? innerHeight : e.clientHeight) : 0 });
    }
  }
  return out;
}

function findFaults(target) {
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('[inert],[hidden],.sr'); };
  const say = (e) => (e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '') + ' "' + (e.getAttribute('aria-label') || e.textContent || e.value || '').trim().slice(0, 28) + '"');
  // A row that has just arrived, as in Live output, fades in from opacity 0 and reads 0 until the first frame of its animation: no control a hover shows.
  const transparent = (e) => getComputedStyle(e).opacity === '0' && !e.getAnimations().some((a) => a.effect && a.effect.getKeyframes().some((k) => 'opacity' in k));
  const small = [];
  const off = [];
  const hidden = [];
  const trapped = [];
  const blocking = [];
  const keys = [];
  const zooms = [];
  for (const e of document.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, summary, [role="tab"], tr[data-act]')) {
    if (e.closest('[inert],[hidden],.sr,.toast:not(.on)')) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') continue;
    const s = getComputedStyle(e);
    if (transparent(e) || s.pointerEvents === 'none' || (e.parentElement && transparent(e.parentElement))) { hidden.push(say(e)); continue; }
    if (e.matches('input[type=checkbox]') && e.closest('label')) {
      const l = e.closest('label').getBoundingClientRect();
      if (l.width < target - 0.5 || l.height < target - 0.5) small.push(say(e) + ' ' + Math.round(l.width) + 'x' + Math.round(l.height));
      continue;
    }
    if (e.matches('input') && e.closest('label.srch')) continue;
    const prose = e.matches('a, button.lnk') && s.display === 'inline' && Array.from(e.parentElement.childNodes).some((n) => n !== e && n.nodeType === 3 && n.textContent.trim().length > 1);
    if (prose) continue;
    if (r.width < target - 0.5 || r.height < target - 0.5) small.push(say(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    let scroller = e.parentElement;
    while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowX) && scroller.scrollWidth > scroller.clientWidth + 1)) scroller = scroller.parentElement;
    if (!scroller && (r.right > innerWidth + 1 || r.left < -1)) off.push(say(e));
  }
  for (const e of document.querySelectorAll('body *')) {
    if (!seen(e)) continue;
    const s = getComputedStyle(e);
    if (s.touchAction === 'none') blocking.push(say(e));
    if (/hidden|clip/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 6 && s.webkitLineClamp === 'none' && s.textOverflow !== 'ellipsis' && !e.matches('svg *, .meter, .cm, .skel, .tv2, .f, input, select')) {
      trapped.push(say(e) + ' holds ' + e.scrollHeight + ' in ' + e.clientHeight);
    }
  }
  for (const k of document.querySelectorAll('kbd')) if (seen(k)) keys.push(k.textContent + ' in ' + say(k.parentElement));
  for (const e of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea, select')) {
    if (seen(e) && parseFloat(getComputedStyle(e).fontSize) < 16) zooms.push(say(e) + ' ' + getComputedStyle(e).fontSize);
  }
  const wide = document.scrollingElement.scrollWidth - innerWidth;
  return { zooms, off, small: [...new Set(small)], hidden: [...new Set(hidden)], trapped, blocking: blocking.slice(0, 5), keys: keys.slice(0, 5), wide };
}

async function swipeRegions(cdp, frame, off, label) {
  const regions = await frame.evaluate(findRegions);
  for (const r of regions) {
    const el = '[data-tc="' + r.mark + '"]';
    const read = () => frame.evaluate(({ el, ax }) => { const e = document.querySelector(el); return e ? (ax === 'y' ? e.scrollTop : e.scrollLeft) : null; }, { el, ax: r.ax });
    const put = (v) => frame.evaluate(({ el, ax, v }) => { const e = document.querySelector(el); if (e) e[ax === 'y' ? 'scrollTop' : 'scrollLeft'] = v; }, { el, ax: r.ax, v });
    const was = await read();
    if (was === null) continue;
    await put(0);
    await sleep(100);
    const from = await read();
    const reach = r.ax === 'x' ? r.size * 0.7 : Math.min(160, r.size * 0.6);
    await swipe(cdp, r.point.x + off.x, r.point.y + off.y, r.ax === 'x' ? -reach : 0, r.ax === 'y' ? -reach : 0);
    const to = await read();
    swipes++;
    ok(to === null || to > from + 4, label + ': a swipe ' + (r.ax === 'y' ? 'up' : 'left') + ' moves ' + r.name + ' (' + from + ' to ' + to + ')');
    if (r.ax === 'y' && r.name !== 'the page') ok(r.tall >= 96 || /textarea|raw|\.md|cmdl/.test(r.name), label + ': ' + r.name + ' is tall enough to read, not ' + r.tall + ' px');
    await put(was);
  }
  return regions.length;
}

async function audit(cdp, page, label, opts = {}) {
  await sleep(500);
  const frame = opts.frame || page.mainFrame();
  const off = opts.off || { x: 0, y: 0 };
  // A fresh row is still at opacity 0 until its entrance fade ends; measure the settled page, not the fade.
  await frame.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 1500)),
  ]));
  const f = await frame.evaluate(findFaults, TARGET);
  ok(f.small.length === 0, label + ': controls under ' + TARGET + ' px: ' + f.small.slice(0, 8).join(' | ') + (f.small.length > 8 ? ' and ' + (f.small.length - 8) + ' more' : ''));
  ok(f.off.length === 0, label + ': controls off the side of the screen: ' + f.off.slice(0, 5).join(' | '));
  ok(f.zooms.length === 0, label + ': fields that make Safari on iPhone zoom in: ' + f.zooms.slice(0, 4).join(' | '));
  ok(f.hidden.length === 0, label + ': controls only a hover shows: ' + f.hidden.slice(0, 4).join(' | '));
  ok(f.trapped.length === 0, label + ': content cut off with no way to scroll: ' + f.trapped.slice(0, 5).join(' | '));
  ok(f.blocking.length === 0, label + ': touch-action none: ' + f.blocking.join(' | '));
  ok(f.keys.length === 0, label + ': keyboard hints on a touch screen: ' + f.keys.join(' | '));
  ok(f.wide <= 0, label + ': the page is ' + f.wide + ' px wider than the screen');
  return swipeRegions(cdp, frame, off, label);
}

const shot = (page, name) => page.screenshot({ path: SHOTS + 'touch-' + tag + '-' + name + '.png' });
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await sleep(900); };
const click = async (frame, sel) => { await frame.locator(sel).first().tap(); await sleep(500); };
const has = async (frame, sel) => (await frame.locator(sel).count()) > 0;
const shut = async (page) => { await page.keyboard.press('Escape'); await sleep(300); };

async function wallPlaces(cdp, page, frame, opts, label) {
  const tiles = await frame.$$eval('[data-k="wl-tiles"] .wl-tile', (l) => l.map((x) => x.dataset.k));
  ok(tiles.length > 0, label + ': the wall shows its tiles: ' + tiles.join(' '));
  await audit(cdp, page, label, opts);
  if (tiles[0]) {
    await click(frame, '[data-k="' + tiles[0] + '"]');
    await audit(cdp, page, label + ': a branch', opts);
    await frame.evaluate(() => { location.hash = '#/wall'; });
    await sleep(700);
  }
  for (const open of ['wait', 'live', 'board']) {
    await frame.evaluate((o) => { location.hash = '#/wall?open=' + o; }, open);
    await sleep(900);
    ok(await has(frame, '[data-k="wl-sheet"]'), label + ': the sheet ' + open + ' opens');
    await audit(cdp, page, label + ': the sheet ' + open, opts);
  }
  await frame.evaluate(() => { location.hash = '#/wall'; });
  await sleep(700);
}

async function crowded(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1500);
  await go(page, '#/wall');
  await wallPlaces(cdp, page, main, {}, 'the wall');
  await shot(page, 'wall');

  const story = await page.evaluate(async () => (await (await fetch('/state')).json()).columns.ready.find((c) => c.title === 'The card with a long story').no);
  await go(page, '#/wall?open=card:' + story);
  ok(await until(() => has(main, '[data-k="wl-d-card"]'), 5000), 'the card sheet opens');
  await audit(cdp, page, 'card sheet');
  await shot(page, 'card-sheet');
  await shut(page);

  await go(page, '#/wall?open=board');
  await click(main, '[data-k="wl-b-health"] [data-act="hfold"]');
  await audit(cdp, page, 'an indicator open');
  await shot(page, 'board-sheet');
  await shut(page);

  await page.goto(HUB);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1200);
  await audit(cdp, page, 'hub');
  await shot(page, 'hub');
  const reach = async () => page.evaluate(() => { const e = document.scrollingElement; return { top: e.scrollTop, max: e.scrollHeight - innerHeight }; });
  await page.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 80; i++) {
    const r = await reach();
    if (r.max - r.top < 4) break;
    await swipe(cdp, W / 2, H * 0.85, 0, -H * 0.7);
  }
  const end = await reach();
  ok(end.max - end.top < 4, 'hub: swiping reaches the end of the page ' + JSON.stringify(end));
  await shot(page, 'hub-end');
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(300);

  await click(main, '[data-k="tab-release"]');
  await page.waitForSelector('.item .ltext');
  await audit(cdp, page, 'hub to release');
  await shot(page, 'hub-release');
  await click(main, '[data-act="reldown"]');
  await page.waitForSelector('#rel-why');
  await audit(cdp, page, 'turning a text down');
  await shot(page, 'hub-turn-down');
  await click(main, '[data-k="confirm-no"]');

  await click(main, '[data-k="tab-boards"]');
  await sleep(400);
  await audit(cdp, page, 'hub boards');
  await shot(page, 'hub-boards');
  await click(main, '.board[data-key*="crowded"]');
  await page.waitForSelector('#frame:not([hidden])');
  const frame = await (await page.$('#board')).contentFrame();
  await frame.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1500);
  const box = await page.locator('#board').boundingBox();
  const off = { x: box.x, y: box.y };
  ok(box.y + box.height <= H + 1, 'hub: the board fits under the bar of the hub ' + JSON.stringify(box));
  ok(/#\/wall$/.test(frame.url()), 'hub: a board opens on its wall: ' + frame.url());
  await audit(cdp, page, 'hub bar');
  await wallPlaces(cdp, page, frame, { frame, off }, 'board in the hub');
}

async function demo(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(2500);
  await go(page, '#/wall?open=live');
  const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
  ok(running.length > 0, 'an agent runs on the demo board');
  await audit(cdp, page, 'who is at work');
  await shot(page, 'live');
  if (running[0]) {
    await page.goto(BASE + 'log/' + running[0] + '?as=text');
    await sleep(800);
    await audit(cdp, page, 'live thread');
    await shot(page, 'live-thread');
    await page.goto(BASE);
    await page.waitForSelector('html[data-ready]', { timeout: 20000 });
    await sleep(1500);
  }
  await go(page, '#/wall');
  await wallPlaces(cdp, page, main, {}, 'the demo wall');
  const rows = '[data-k="wl-tiles"] .wl-tile';
  await go(page, '#/wall');
  await main.locator(rows).first().waitFor({ state: 'visible', timeout: 10000 });
  const b = await main.locator(rows).first().boundingBox();
  const x = b.x + b.width / 2, y = Math.min(H * 0.7, b.y + b.height / 2);
  const where = () => page.evaluate(() => { const e = document.scrollingElement; return { top: e.scrollTop, room: e.scrollHeight - innerHeight }; });
  await page.evaluate(() => scrollTo(0, 0));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await main.locator(rows).first().evaluate((e) => { e.dataset.mark = 'kept'; });
  let moved = Date.now();
  for (let i = 1; i <= 4; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); moved = Date.now(); await sleep(30); }
  await page.evaluate(() => window.__minions.reload());
  const silent = Date.now() - moved;
  await sleep(900);
  const held = await page.evaluate((sel) => { const e = document.querySelector(sel); return !!e && e.dataset.mark === 'kept'; }, rows);
  ok(held, 'a change that comes while a finger is on the wall does not redraw the tiles under it');
  if (!held) {
    console.log(tag + ' touch ' + KIND + ': the change came ' + silent + ' ms after the finger last moved; the page counts a finger silent for 2500 ms as lifted');
    await shot(page, 'held-fail').catch(() => {});
  }
  for (let i = 5; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); await sleep(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const { top: scrolled, room } = await where();
  ok(room < 60 || scrolled > 40, 'the wall followed the whole swipe: ' + scrolled + ' of ' + room);
  const after = (await where()).top;
  ok(after >= scrolled - 4, 'and the wall keeps where it was scrolled to, or where it coasted on to: ' + scrolled + ' then ' + after);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  const cdp = await ctx.newCDPSession(page);
  try {
    await (KIND === 'demo' ? demo : crowded)(cdp, page);
    ok(logs.length === 0, 'no error on the page: ' + logs.join(' | '));
  } catch (e) {
    ok(false, 'the touch check stopped: ' + e.message);
    await shot(page, 'stopped').catch(() => {});
  }
  console.log(tag + ' touch ' + KIND + ': ' + pass + ' passed, ' + fail + ' failed, ' + swipes + ' regions swiped');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
