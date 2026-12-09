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

async function barFits(frame) {
  return frame.evaluate(() => {
    const b = document.querySelector('.toolbar, .filters');
    if (!b) return 'no bar';
    const bad = [];
    if (b.scrollWidth > b.clientWidth + 1) bad.push('the bar scrolls sideways ' + b.scrollWidth + ' in ' + b.clientWidth);
    for (const e of b.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 0.5 || r.left < -0.5)) bad.push((e.getAttribute('data-k') || e.className) + ' at ' + Math.round(r.left) + '..' + Math.round(r.right)); }
    return bad.slice(0, 4).join('; ');
  });
}

// The tree of Work is the list that holds the cards: on a phone the page scrolls, on a wider screen the list does.
async function treeScroll(cdp, page, frame, label) {
  const view = await frame.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const frameAt = frame === page.mainFrame() ? { x: 0, y: 0 } : await page.locator('#board').boundingBox();
  if (!compact) {
    const list = frame.locator('#plan-b');
    const room = await list.evaluate((e) => e.scrollHeight - e.clientHeight);
    if (room > 80) {
      const b = await frame.locator('#plan-b [data-k^="tc-"]').nth(2).boundingBox();
      await swipe(cdp, b.x + b.width / 2, b.y + b.height / 2, 0, -220);
      const top = await list.evaluate((e) => e.scrollTop);
      ok(top > 80, label + ': a finger that starts on a row scrolls the list (' + top + ')');
      await list.evaluate((e) => { e.scrollTop = 0; });
    }
    return;
  }
  const down = () => frame.evaluate(() => document.scrollingElement.scrollTop);
  await frame.evaluate(() => scrollTo(0, 0));
  await sleep(300);
  const x = frameAt.x + view.w / 2, y = frameAt.y + view.h * 0.75;
  await swipe(cdp, x, y, 0, -220);
  ok((await down()) > 80, label + ': a finger that starts on a row scrolls the page (' + (await down()) + ')');
  ok(!(await has(frame, '.ghost')), label + ': the swipe picks up no row');
  const end = () => frame.evaluate(() => { const e = document.scrollingElement; return e.scrollHeight - e.scrollTop - innerHeight < 4; });
  for (let i = 0; i < 60 && !(await end()); i++) await swipe(cdp, x, frameAt.y + view.h * 0.8, 0, -view.h * 0.6);
  ok(await end(), label + ': swiping reaches the end of the page');
  await frame.evaluate(() => scrollTo(0, 0));
  await sleep(300);
}

// A word typed into the search is offered as an area, tapped, and limits Work; the line above the list says so and takes it off again.
async function searchLimit(cdp, page, label, opts = {}) {
  const frame = opts.frame || page.mainFrame();
  await frame.locator('#bsearch').first().fill('area-1');
  await sleep(500);
  ok(await has(frame, '#wsugg [data-k="ws-area-area-1"]'), label + ': a word that names an area is offered under the search');
  ok(!(await barFits(frame)), label + ': the bar with the search fits the screen: ' + (await barFits(frame)));
  await audit(cdp, page, label + ': suggestions', opts);
  await click(frame, '#wsugg [data-k="ws-area-area-1"]');
  ok(await has(frame, '#wlim [data-k="w-x-area"]'), label + ': a tap on the suggestion limits Work, and the line says so');
  await audit(cdp, page, label + ': limited', opts);
  await click(frame, '#wlim [data-k="w-x-area"]');
  ok(!(await has(frame, '#wlim [data-k="w-x-area"]')), label + ': the limit can be taken off again');
  await frame.locator('#bsearch').first().fill('');
  await sleep(300);
}

async function crowded(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1500);

  await go(page, '#/work');
  const rows = await main.locator('#plan-b [data-k^="tc-"]').count();
  ok(rows >= 50, 'Work lists fifty cards or more at the start (' + rows + ')');
  ok(!(await barFits(main)), 'Work: the bar fits the screen: ' + (await barFits(main)));
  await audit(cdp, page, 'work');
  await shot(page, 'work');
  await treeScroll(cdp, page, main, 'work');
  await searchLimit(cdp, page, 'work');

  await go(page, '#/work/line-3');
  await audit(cdp, page, 'a branch of the tree');
  await go(page, '#/work?view=changed');
  await audit(cdp, page, 'what changed');
  await go(page, '#/work?view=waiting');
  await audit(cdp, page, 'what waits on the owner');
  await shot(page, 'waits');
  await go(page, '#/work?now');
  await audit(cdp, page, 'who is at work');
  await shot(page, 'now');

  const story = await page.evaluate(async () => (await (await fetch('/state')).json()).columns.ready.find((c) => c.title === 'The card with a long story').no);
  await go(page, '#/work/-/' + story);
  ok(await until(() => has(main, '#insp [data-k="t-where"]'), 5000), 'the card sheet opens');
  await audit(cdp, page, 'card sheet');
  await shot(page, 'card-sheet');
  if (compact) await click(main, '[data-k="insp-back"]'); else await shut(page);

  await go(page, '#/work');
  await click(main, '[data-k="h-pal"]');
  await audit(cdp, page, 'palette');
  await shut(page);

  await go(page, '#/turn');
  await audit(cdp, page, 'for you');
  await shot(page, 'turn');
  for (const id of await page.evaluate(() => window.__minions.queue().slice(1, 3).map((w) => w.id))) { await go(page, '#/turn/' + encodeURIComponent(id)); await audit(cdp, page, 'for you ' + id); }

  await go(page, '#/rules');
  await audit(cdp, page, 'rules');
  await shot(page, 'rules');

  await go(page, '#/health');
  await audit(cdp, page, 'health');
  await shot(page, 'health');
  await click(main, '.tile');
  await audit(cdp, page, 'health detail');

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
  await frame.evaluate(() => { location.hash = '#/work'; });
  await sleep(900);
  await audit(cdp, page, 'hub bar');
  await audit(cdp, page, 'board in the hub', { frame, off });
  await treeScroll(cdp, page, frame, 'board in the hub');
  await searchLimit(cdp, page, 'board in the hub', { frame, off });
}

async function demo(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(2500);
  await go(page, '#/work?now');
  const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
  ok(running.length > 0, 'an agent runs on the demo board');
  await audit(cdp, page, 'who is at work');
  await page.waitForTimeout(6000);
  await go(page, '#/live/' + running[0]);
  await audit(cdp, page, 'an agent at work');
  await shot(page, 'live-agent');
  await page.goto(BASE + 'log/' + running[0] + '?as=text');
  await sleep(800);
  await audit(cdp, page, 'live thread');
  await shot(page, 'live-thread');
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(2500);
  const tick = await page.evaluate(() => (window.__minions.queue().find((w) => w.kind === 'tick') || {}).id);
  if (tick) {
    await go(page, '#/turn/' + tick);
    await sleep(800);
    await audit(cdp, page, 'a tick with an exhibit');
    await shot(page, 'tick');
    if (await has(main, '.exh-v iframe')) {
      await main.locator('.exh-v iframe').evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await sleep(500);
      const inner = await (await page.$('.exh-v iframe')).contentFrame();
      const where = async () => (await main.locator('.stage-wrap').evaluate((e) => e.scrollTop)) + (await page.evaluate(() => document.scrollingElement.scrollTop)) + (await inner.evaluate(() => document.scrollingElement.scrollTop));
      const from = await where();
      const b = await main.locator('.exh-v iframe').boundingBox();
      await swipe(cdp, b.x + b.width / 2, b.y + b.height * 0.7, 0, -Math.min(160, b.height * 0.5));
      const to = await where();
      ok(to > from + 4, 'a tick with an exhibit: a finger on the exhibit scrolls it or the page around it (' + from + ' to ' + to + ')');
    }
  }
  await go(page, '#/work');
  await sleep(800);
  const list = main.locator('#plan-b');
  await list.waitFor({ state: 'visible', timeout: 10000 });
  const lb = await list.boundingBox();
  await list.evaluate((e) => { e.scrollTop = 0; });
  await main.locator('#plan-b [data-k^="tc-"]').first().evaluate((e) => { e.dataset.mark = 'kept'; });
  const x = lb.x + lb.width / 2, y = compact ? H * 0.7 : lb.y + lb.height * 0.7;
  const where = () => page.evaluate((c) => { const e = c ? document.scrollingElement : document.querySelector('#plan-b'); return { top: e.scrollTop, room: e.scrollHeight - (c ? innerHeight : e.clientHeight) }; }, compact);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  let moved = Date.now();
  for (let i = 1; i <= 4; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); moved = Date.now(); await sleep(30); }
  await page.evaluate(() => window.__minions.reload());
  const silent = Date.now() - moved;
  await sleep(900);
  const held = await page.evaluate(() => { const e = document.querySelector('#plan-b [data-k^="tc-"]'); return !!e && e.dataset.mark === 'kept'; });
  ok(held, 'a change that comes while a finger is on the tree does not redraw the rows under it');
  if (!held) {
    console.log(tag + ' touch ' + KIND + ': the change came ' + silent + ' ms after the finger last moved; the page counts a finger silent for 2500 ms as lifted');
    await shot(page, 'held-fail').catch(() => {});
  }
  for (let i = 5; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); await sleep(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const { top: scrolled, room } = await where();
  ok(room < 60 || scrolled > 40, 'the tree followed the whole swipe: ' + scrolled + ' of ' + room);
  const redrawn = await until(() => page.evaluate(() => { const e = document.querySelector('#plan-b [data-k^="tc-"]'); return !!e && e.dataset.mark !== 'kept'; }), 5000);
  ok(!!redrawn, 'once the finger is off and the tree at rest, the change shows');
  const after = (await where()).top;
  ok(after >= scrolled - 4, 'and the tree keeps where it was scrolled to, or where it coasted on to: ' + scrolled + ' then ' + after);
  await go(page, '#/work/invoicing');
  await audit(cdp, page, 'a tag of the tree with its register');
  await go(page, '#/rules');
  await audit(cdp, page, 'rules of the demo');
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
