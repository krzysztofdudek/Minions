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

async function compactLaneSwipes(cdp, page, frame, label) {
  const ready = '#cols .col[data-colid="ready"]';
  const down = () => frame.evaluate(() => document.scrollingElement.scrollTop);
  const view = await frame.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const at = () => frame.locator('.coltabs [aria-selected="true"]').getAttribute('data-arg');
  await frame.evaluate(() => scrollTo(0, 0));
  await sleep(300);
  const cards = await frame.locator(ready + ' .card').count();
  ok(cards >= 50, label + ': Ready holds fifty cards (' + cards + ')');
  const frameAt = frame === page.mainFrame() ? { x: 0, y: 0 } : await page.locator('#board').boundingBox();
  const x = frameAt.x + view.w / 2, y = frameAt.y + view.h * 0.75;
  await swipe(cdp, x, y, 0, -220);
  ok((await down()) > 80, label + ': a finger that starts on a card scrolls the page (' + (await down()) + ')');
  ok(!(await has(frame, '.ghost')), label + ': the swipe picks up no card');
  const header = await frame.locator('#hdr').evaluate((e) => e.getBoundingClientRect().bottom);
  ok(header < 80, label + ': the page header slides away with the page (' + Math.round(header) + ')');
  const end = () => frame.evaluate(() => { const e = document.scrollingElement; return e.scrollHeight - e.scrollTop - innerHeight < 4; });
  for (let i = 0; i < 60 && !(await end()); i++) await swipe(cdp, x, frameAt.y + view.h * 0.8, 0, -view.h * 0.6);
  ok(await frame.locator(ready).evaluate((e) => { const r = e.querySelector('.ci:last-child .card').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0; }), label + ': swiping reaches the last card of Ready');
  ok(await frame.locator('.coltabs').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= -1 && r.bottom < innerHeight / 2; }), label + ': the lane tabs stay at the top');
  await shot(page, label.replace(/\W+/g, '-') + '-ready-end');
  await frame.evaluate(() => scrollTo(0, 0));
  await sleep(300);
  await swipe(cdp, frameAt.x + view.w * 0.85, frameAt.y + view.h * 0.7, -view.w * 0.55, 0);
  ok((await at()) === 'doing', label + ': a swipe across a card goes to the next lane, and the tabs follow (' + (await at()) + ')');
  await shot(page, label.replace(/\W+/g, '-') + '-next-lane');
  await click(frame, '[data-k="pc-ready"]');
  ok((await at()) === 'ready' && await frame.locator(ready + ' .card').first().isVisible(), label + ': a tab brings its lane back');
}

async function laneSwipes(cdp, page, frame, off, label) {
  if (compact) return compactLaneSwipes(cdp, page, frame, label);
  const ready = '#cols .col[data-colid="ready"] .col-b';
  await frame.locator(ready).evaluate((e) => { e.scrollTop = 0; e.scrollIntoView({ block: 'nearest', inline: 'start' }); });
  await sleep(500);
  const cards = await frame.locator('#cols .col[data-colid="ready"] .card').count();
  ok(cards >= 50, label + ': Ready holds fifty cards (' + cards + ')');
  const box = await frame.locator('#cols .col[data-colid="ready"] .card').nth(2).boundingBox();
  await swipe(cdp, box.x + box.width / 2, box.y + box.height / 2, 0, -220);
  const top = await frame.locator(ready).evaluate((e) => e.scrollTop);
  ok(top > 80, label + ': a finger that starts on a card scrolls the lane (' + top + ')');
  ok(!(await has(frame, '.ghost')), label + ': the swipe picks up no card');
  for (let i = 0; i < 40; i++) {
    const done = await frame.locator(ready).evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight < 4);
    if (done) break;
    const b = await frame.locator(ready).boundingBox();
    await swipe(cdp, b.x + b.width / 2, b.y + b.height * 0.85, 0, -b.height * 0.7);
  }
  ok(await frame.locator(ready).evaluate((e) => { const last = e.querySelector('.ci:last-child .card').getBoundingClientRect(); const r = e.getBoundingClientRect(); return last.bottom <= r.bottom + 1 && last.top >= r.top; }), label + ': swiping reaches the last card of Ready');
  await shot(page, label.replace(/\W+/g, '-') + '-ready-end');
  await frame.locator(ready).evaluate((e) => { e.scrollTop = 0; });
  await sleep(300);

  const left = () => frame.locator('#cols').evaluate((e) => e.scrollLeft);
  const before = await left();
  const room = await frame.locator('#cols').evaluate((e) => e.scrollWidth - e.clientWidth);
  const way = room - before > 40 ? 1 : -1;
  const b = await frame.locator(ready).boundingBox();
  if (room > 8) {
    await swipe(cdp, b.x + b.width * (way > 0 ? 0.85 : 0.15), b.y + b.height * 0.4, -way * b.width * 0.7, 0);
    await sleep(500);
    const after = await left();
    ok((after - before) * way > 40, label + ': a swipe across a card goes to the ' + (way > 0 ? 'next' : 'previous') + ' lane (' + before + ' to ' + after + ')');
  }
}

async function watchPicker(frame) {
  await frame.evaluate(() => {
    const w = window.__pk = { opens: 0, closes: 0, on: false };
    new MutationObserver(() => {
      const r = document.querySelector('.pk-root');
      const on = !!r && r.classList.contains('on');
      if (on !== w.on) { w.on = on; if (on) w.opens++; else w.closes++; }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
}
const pk = (frame) => frame.evaluate(() => Object.assign({}, window.__pk));
async function panelFits(frame) {
  return frame.evaluate(() => {
    const p = document.querySelector('.pk-root.on .pk-p');
    if (!p) return 'no panel';
    const r = p.getBoundingClientRect();
    const l = p.querySelector('.pk-l');
    const bad = [];
    if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.push('panel ' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + innerWidth);
    if (r.top < -0.5 || r.bottom > innerHeight + 0.5) bad.push('panel ' + Math.round(r.top) + '..' + Math.round(r.bottom) + ' of ' + innerHeight);
    for (const e of [p, l, p.querySelector('.pk-chips')]) if (e && e.scrollWidth > e.clientWidth + 1) bad.push((e.className || e.tagName) + ' scrolls sideways ' + e.scrollWidth + ' in ' + e.clientWidth);
    return bad.join('; ');
  });
}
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

async function boardPickers(cdp, page) {
  const main = page.mainFrame();
  await go(page, '#/board');
  await watchPicker(main);
  ok(!(await barFits(main)), 'filters: the bar fits the screen: ' + (await barFits(main)));
  await shot(page, 'filter-bar');
  if (compact) {
    ok(await has(main, '[data-k="f-sheet"]:visible'), 'filters: a compact screen folds them behind a Filters button');
    await click(main, '[data-k="f-sheet"]');
  }
  const trig = '[data-pk="area"]:visible';
  await main.locator(trig).first().evaluate((e) => { e.dataset.mark = 'old'; });
  await click(main, trig);
  ok((await pk(main)).opens === 1 && (await pk(main)).on, 'area picker: one tap opens it once ' + JSON.stringify(await pk(main)));
  ok(await main.evaluate((sheet) => !!document.querySelector('.pk-root.on' + (sheet ? '.sheet' : ':not(.sheet)')), phone), 'area picker: ' + (phone ? 'a phone gets a sheet from the bottom' : 'it opens next to its button'));
  await audit(cdp, page, 'area picker');
  await shot(page, 'picker-area');
  for (const v of ['area-1', 'area-2']) { await click(main, '.pk-root.on [data-pkv="' + v + '"]'); }
  for (let i = 0; i < 8; i++) { await page.evaluate(() => window.__minions.reload()); await sleep(350); }
  await sleep(600);
  const st = await pk(main);
  ok(st.on && st.opens === 1 && st.closes === 0, 'area picker: choices and eight redraws of the board leave it open, never closed and opened again ' + JSON.stringify(st));
  ok(await main.evaluate((t) => !document.querySelector(t.replace(':visible', '') + '[data-mark="old"]'), trig), 'area picker: its button was drawn anew meanwhile');
  const chosen = await page.evaluate(() => window.__minions.S.f.areas.join(' '));
  ok(chosen === 'area-1 area-2', 'area picker: the choice survives the redraws: ' + chosen);
  ok(await main.evaluate(() => Array.from(document.querySelectorAll('.pk-root.on [aria-selected="true"]')).map((e) => e.dataset.pkv).join(' ')) === 'area-1 area-2', 'area picker: the list marks both');
  ok(await has(main, '.pk-root.on [data-pkx="area-1"]') && await has(main, '.pk-root.on [data-pkx="area-2"]'), 'area picker: chips show what is chosen');
  const fit = await panelFits(main);
  ok(!fit, 'area picker: nothing in it scrolls sideways or leaves the screen: ' + fit);
  await shot(page, 'picker-area-chosen');
  await click(main, '.pk-root.on .pk-done');
  ok(!(await pk(main)).on, 'area picker: Done closes it');
  if (compact) {
    ok(/2/.test(await main.locator('[data-k="f-sheet"] .badge').textContent()), 'filters: the Filters button counts two active filters');
  } else {
    ok(/2/.test(await main.locator('[data-pk="area"] .pk-n').textContent()), 'filters: the area button counts two');
  }
  ok(!(await barFits(main)), 'filters: with a choice the bar still fits: ' + (await barFits(main)));
  await shot(page, 'filter-bar-chosen');

  await page.reload();
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1200);
  ok(await page.evaluate(() => window.__minions.S.f.areas.join(' ')) === 'area-1 area-2', 'filters: the choice survives a reload');
  await watchPicker(main);
  if (compact) {
    await click(main, '[data-k="f-sheet"]');
    ok(/2/.test(await main.locator('#layer [data-pk="area"] .pk-n').textContent()), 'filters: the area button counts two after a reload');
  }
  await click(main, '[data-pk="tag"]:visible');
  ok((await pk(main)).on, 'tag picker: one tap opens it');
  const sfit = await panelFits(main);
  ok(!sfit, 'tag picker: fourteen tags fit with no sideways scroll: ' + sfit);
  await audit(cdp, page, 'tag picker');
  await shot(page, 'picker-tag');
  const pb = await main.locator('.pk-root.on .pk-p').boundingBox();
  const out = phone ? { x: W / 2, y: Math.max(8, pb.y - 30) } : { x: pb.x + pb.width + 30 < W ? pb.x + pb.width + 30 : 10, y: Math.min(H - 10, pb.y + pb.height + 30) };
  await main.locator('.pk-root.on .pk-back').tap({ position: out });
  await sleep(400);
  ok(!(await pk(main)).on, 'tag picker: a tap outside closes it ' + JSON.stringify(out));
  ok(await page.evaluate(() => window.__minions.S.f.tags.length) === 0, 'tag picker: the tap outside chose nothing');
  await click(main, '[data-pk="area"]:visible');
  await click(main, '.pk-root.on .pk-clear');
  await click(main, '.pk-root.on .pk-done');
  ok(await page.evaluate(() => window.__minions.S.f.areas.length) === 0, 'area picker: Clear all clears the choice');
  if (compact) await shut(page);
}

async function hubPickers(cdp, page) {
  const main = page.mainFrame();
  await page.evaluate(() => scrollTo(0, 0));
  await watchPicker(main);
  ok(!(await barFits(main)), 'hub filters: the bar fits the screen: ' + (await barFits(main)));
  const before = await main.locator('.filters .count').textContent();
  await click(main, '[data-pk="hub-board"]');
  ok((await pk(main)).on, 'hub board picker: one tap opens it');
  await audit(cdp, page, 'hub board picker');
  await shot(page, 'hub-picker');
  await click(main, '.pk-root.on [data-pkv]');
  await sleep(300);
  const st = await pk(main);
  ok(st.on && st.opens === 1 && st.closes === 0, 'hub board picker: the page redraws its list and the picker stays open ' + JSON.stringify(st));
  const fit = await panelFits(main);
  ok(!fit, 'hub board picker: nothing scrolls sideways: ' + fit);
  await click(main, '.pk-root.on .pk-done');
  const after = await main.locator('.filters .count').textContent();
  ok(after !== before, 'hub board picker: the choice filters what waits (' + before + ' to ' + after + ')');
  await shot(page, 'hub-filtered');
  await click(main, '[data-act="clear"]');
  ok((await main.locator('.filters .count').textContent()) === before, 'hub: Show all clears the choice');
}

async function crowded(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(1500);

  await go(page, '#/board');
  if (compact) await click(main, '[data-k="pc-ready"]');
  await audit(cdp, page, 'board');
  await shot(page, 'board');
  await laneSwipes(cdp, page, main, { x: 0, y: 0 }, 'board');
  await boardPickers(cdp, page);
  if (compact) {
    for (const id of ['doing', 'checking', 'done']) {
      if (!(await has(main, '[data-k="pc-' + id + '"]'))) continue;
      await click(main, '[data-k="pc-' + id + '"]');
      await audit(cdp, page, 'lane ' + id);
    }
    await click(main, '[data-k="pc-ready"]');
  }

  const story = await page.evaluate(() => window.__minions.M().ready.find((c) => c.title === 'The card with a long story').no);
  await go(page, '#/board/' + story);
  await main.locator('#insp [data-k="insp-tech"]').first().waitFor({ timeout: 10000 }).catch(() => {});
  ok(await has(main, '#insp [data-k="insp-tech"]'), 'the card panel opens');
  await audit(cdp, page, 'card panel');
  await shot(page, 'card-panel');
  await click(main, '#insp [data-k="insp-tech"]');
  await audit(cdp, page, 'card panel with its technical details');
  await go(page, '#/board');

  if (compact) {
    await click(main, '[data-k="f-sheet"]');
    await audit(cdp, page, 'filters');
    await shot(page, 'filters');
    await shut(page);
  }
  if (phone) {
    await click(main, '[data-k="tb-more"]');
    await audit(cdp, page, 'more');
    await shut(page);
  }
  await click(main, '[data-k="h-pal"]');
  await audit(cdp, page, 'palette');
  await shut(page);
  await click(main, '[data-k="h-primary"]');
  await audit(cdp, page, 'new card');
  await shot(page, 'new-card');
  await shut(page);

  await go(page, '#/turn');
  await audit(cdp, page, 'for you');
  await shot(page, 'turn');
  for (const id of await page.evaluate(() => window.__minions.queue().slice(1, 3).map((w) => w.id))) { await go(page, '#/turn/' + encodeURIComponent(id)); await audit(cdp, page, 'for you ' + id); }
  await go(page, '#/board/around');
  await audit(cdp, page, 'around the board');

  await go(page, '#/live');
  await audit(cdp, page, 'live');
  await shot(page, 'live');
  if (phone) {
    await go(page, '#/live/none');
    await audit(cdp, page, 'live events with many batches');
  }

  await go(page, '#/plan');
  await audit(cdp, page, 'plan');
  await shot(page, 'plan');
  await go(page, '#/plan/line-1');
  await audit(cdp, page, 'a group of the plan with its register');
  await shot(page, 'plan-group');
  await click(main, '#plan-b .prow');
  await audit(cdp, page, 'a card of the plan');
  await go(page, '#/plan/changes');
  await audit(cdp, page, 'what changed in the plan');

  await go(page, '#/rules');
  await audit(cdp, page, 'rules');
  await shot(page, 'rules');
  await click(main, '[data-k="h-primary"]');
  await audit(cdp, page, 'new rule');
  await shut(page);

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
  await hubPickers(cdp, page);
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
  await frame.evaluate(() => { location.hash = '#/board'; });
  await sleep(900);
  if (compact) await click(frame, '[data-k="pc-ready"]');
  await audit(cdp, page, 'hub bar');
  await audit(cdp, page, 'board in the hub', { frame, off });
  await laneSwipes(cdp, page, frame, off, 'board in the hub');
}

async function demo(cdp, page) {
  const main = page.mainFrame();
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await sleep(2500);
  await go(page, '#/live');
  const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
  ok(running.length > 0, 'an agent runs on the demo board');
  await audit(cdp, page, 'live tiles');
  await page.waitForTimeout(6000);
  await go(page, '#/live/' + running[0]);
  for (const t of ['output', 'brief', 'events', 'engine']) {
    if (!(await has(main, '[data-k="lt-' + t + '"]'))) continue;
    await click(main, '[data-k="lt-' + t + '"]');
    await audit(cdp, page, 'live ' + t);
    if (t === 'output') await shot(page, 'live-output');
  }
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
  await go(page, '#/board');
  await sleep(800);
  if (compact) await click(main, '[data-k="pc-ready"]');
  const lane = main.locator('#cols .col[data-colid="ready"] .col-b');
  await lane.waitFor({ state: 'visible', timeout: 10000 });
  const lb = await lane.boundingBox();
  await lane.evaluate((e) => { e.scrollTop = 0; e.dataset.mark = 'kept'; });
  const x = lb.x + lb.width / 2, y = compact ? H * 0.7 : lb.y + lb.height * 0.7;
  const where = () => page.evaluate((c) => { const e = c ? document.scrollingElement : document.querySelector('#cols .col[data-colid="ready"] .col-b'); return { top: e.scrollTop, room: e.scrollHeight - (c ? innerHeight : e.clientHeight) }; }, compact);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 4; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); await sleep(30); }
  await page.evaluate(() => window.__minions.reload());
  await sleep(900);
  const held = await page.evaluate(() => { const e = document.querySelector('#cols .col[data-colid="ready"] .col-b'); return !!e && e.dataset.mark === 'kept'; });
  ok(held, 'a change that comes while a finger is on a lane does not redraw the lane under it');
  for (let i = 5; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] }); await sleep(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const { top: scrolled, room } = await where();
  ok(room < 60 || scrolled > 40, 'the lane followed the whole swipe: ' + scrolled + ' of ' + room);
  const redrawn = await until(() => page.evaluate(() => { const e = document.querySelector('#cols .col[data-colid="ready"] .col-b'); return !!e && e.dataset.mark !== 'kept'; }), 5000);
  ok(!!redrawn, 'once the finger is off and the lane at rest, the change shows');
  const after = (await where()).top;
  ok(after >= scrolled - 4, 'and the lane keeps where it was scrolled to, or where it coasted on to: ' + scrolled + ' then ' + after);
  await go(page, '#/plan/invoicing');
  await audit(cdp, page, 'plan of the demo with the register of a tag');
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
