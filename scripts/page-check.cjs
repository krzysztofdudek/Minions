const { chromium } = require('playwright');

const BASE = process.env.BASE;
const ORACLE = process.env.ORACLE;
const [W, H] = (process.env.SIZE || '1440x900').split('x').map(Number);
const SHOTS = (process.env.SHOTS || '/tmp') + '/';
const tag = W + 'x' + H;
const phone = W < 760;
const desktop = W >= 760;
const compact = W < 1000;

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
async function noScroll(page, label) {
  const r = await page.evaluate(() => ({ sh: document.scrollingElement.scrollHeight, ih: innerHeight, sw: document.scrollingElement.scrollWidth, iw: innerWidth }));
  ok((compact || r.sh <= r.ih) && r.sw <= r.iw, label + ': the window scrolls ' + JSON.stringify(r));
}
async function tapAct(page, sel) {
  const k = /data-k="([^"]+)"/.exec(sel)[1];
  if (await page.isVisible(sel)) return page.click(sel);
  await page.click('[data-k="dock-more"]');
  await page.click('#layer.on [data-k="more-' + k + '"]');
}
async function shot(page, name) { await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' }); }
async function key(page, k) { await page.keyboard.press(k); await sleep(160); }
async function goScreen(page, letter) { await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await key(page, 'g'); await key(page, letter); await sleep(500); }
async function toast(page) { return page.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') ? document.getElementById('toast-t').textContent : ''; }); }
async function settle(page, ms = 600) { await sleep(ms); }
async function pick(page, id, value, done = true) {
  await page.click('[data-pk="' + id + '"]:visible');
  await until(() => page.$('.pk-root.on [data-pkv="' + value + '"]'), 3000);
  await page.click('.pk-root.on [data-pkv="' + value + '"]');
  if (done && await page.$('.pk-root.on')) await page.click('.pk-root.on .pk-done');
}
async function queueIds(page) { return page.evaluate(() => window.__minions.queue().map((w) => w.id)); }
async function confirmText(page) { const b = await until(() => page.$('#layer.on [data-k="confirm-yes"]'), 4000); return b ? b.textContent() : ''; }
async function confirmFocus(page) { return page.evaluate(() => (document.activeElement && document.activeElement.textContent || '').trim()); }
async function confirmYes(page) { await page.click('#layer.on [data-k="confirm-yes"]'); await settle(page, 500); }
async function confirmNo(page) { await page.click('#layer.on [data-k="confirm-no"]'); await settle(page, 300); }
async function undoOn(page) { return page.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') && getComputedStyle(document.getElementById('toast-u')).display !== 'none'; }); }
async function engineSwitch(page) {
  if (phone) { await page.click('[data-k="tb-more"]'); await settle(page, 300); await page.click('#layer.on [data-dlg="eng"]'); }
  else await page.click('[data-k="rail-engine"]');
  await settle(page, 300);
}

const SCREENS = [['turn', 't'], ['plan', 'p'], ['board', 'b'], ['live', 'l'], ['rules', 'r'], ['health', 'h']];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  const asked = [];
  page.on('request', (r) => { if (/\/log\//.test(r.url())) asked.push(new URL(r.url())); });
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page, 1500);
  if (process.env.EMPTY) {
    ok(/#\/turn$/.test(await hash(page)), 'an empty board opens on For you: ' + (await hash(page)));
    ok(await page.isVisible('[data-k="empty-live"]') && !(await page.$('[data-k="stands"], [data-k="done-today"]')), 'it says that nothing needs the owner and links to Live, and nothing else');
    for (const [s, k] of SCREENS) {
      await goScreen(page, k);
      await settle(page, 900);
      await noScroll(page, 'empty ' + s);
      await shot(page, 'empty-' + s);
    }
    await goScreen(page, 't');
    ok(/Nothing needs you/.test(await page.textContent('#body')), 'For you says that nothing needs him');
    await page.evaluate(() => { location.hash = '#/board/around'; });
    await settle(page, 600);
    ok(await page.isVisible('[data-k="done-today"]'), 'what was done here today is under Around the board');
    await goScreen(page, 'l');
    ok(/engine is off/i.test(await page.textContent('#body')), 'Live says the engine is off and nothing is watched');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' empty: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.PLAN) {
    const groups = () => page.$$eval('#plan-b .pg', (x) => x.map((g) => ({ key: g.getAttribute('data-group'), open: g.querySelector('.pg-h').getAttribute('aria-expanded') === 'true', head: g.querySelector('.pg-h').textContent, rows: g.querySelectorAll('.prow').length })));
    const rowsOf = (key) => page.$$eval('#plan-b .pg[data-group="' + key + '"] .plist > .pli:not(.done):not(.away) .prow, #plan-b .pg[data-group="' + key + '"] .pcut .prow', (x) => x.map((r) => ({ no: +r.querySelector('.no').textContent, text: r.textContent, cut: !!r.closest('.pcut') })));
    await goScreen(page, 'p');
    await settle(page, 900);
    ok(/^#\/plan/.test(await hash(page)), 'G then P opens Plan: ' + (await hash(page)));
    if (phone) {
      await page.evaluate(() => { location.hash = '#/plan?by=release'; });
      await settle(page, 900);
      const links = () => page.$$eval('#plan-b .pgl > li > .pg-l', (x) => x.map((a) => ({ key: a.getAttribute('data-group'), text: a.textContent })));
      const ls = await links();
      ok(ls.length === 13 && ls[12].key === '~none' && /No release/.test(ls[12].text), 'on a phone the groups are a list of links, the cards with no release last: ' + ls.map((g) => g.key).join(' '));
      ok(!(await page.$('#plan-b .prow')), 'every group is folded at first: no row of a card is shown');
      const r1 = ls.find((g) => g.key === 'release:0.1');
      ok(r1 && /Release 0\.1: invoices on paper/.test(r1.text) && /2 of 2[78] done/.test(r1.text) && /1 in work/.test(r1.text) && /\d+ ready/.test(r1.text), 'a folded group shows its title and its cards counted by state: ' + (r1 && r1.text));
      const r5 = ls.find((g) => g.key === 'release:0.5');
      ok(r5 && /5 changes/.test(r5.text), 'and its number of changes: ' + (r5 && r5.text));
      await noScroll(page, 'plan groups');
      await shot(page, 'plan-phone');
      await page.evaluate(() => scrollTo(0, 700));
      await settle(page, 300);
      const stuck = await page.$eval('#plan-strip', (e) => Math.round(e.getBoundingClientRect().top));
      ok(stuck >= -1 && stuck <= 2, 'the strip of changes stays at the top while the list scrolls: ' + stuck);
      await page.evaluate(() => scrollTo(0, 0));
      await settle(page, 300);
      const frame = await page.$eval('.plan-p', (e) => { const c = getComputedStyle(e); return { ov: c.overflow, rad: parseFloat(c.borderTopLeftRadius) }; });
      ok(frame.rad > 0 && /clip|hidden/.test(frame.ov), 'the strip of changes does not paint over the rounded corners of the frame around it: ' + JSON.stringify(frame));
      await shot(page, 'plan-phone-frame');
      await page.evaluate(() => scrollTo(0, 0));
      await page.click('#plan-b .pg-l[data-group="release:0.5"]');
      await settle(page, 900);
      ok(/^#\/plan\/release(%3A|:)0\.5\?by=release$/.test(await hash(page)), 'a tap opens the group as a page with its own address: ' + (await hash(page)));
      ok(!!(await page.$('#plan-b .pg.page [data-k="pg-back"]')) && (await page.$$('#plan-b .prow')).length >= 20, 'the page has Back and its rows');
      ok(!!(await page.$('#plan-b [data-k="reg-release:0.5"] .scrit')), 'a tag with criteria shows its register inside the page');
      await noScroll(page, 'plan group page');
      await shot(page, 'plan-phone-group');
      await page.click('#plan-b .prow');
      await settle(page, 900);
      ok(!!(await until(() => page.$('#insp [data-k="insp-state"]'))) && !!(await page.$('[data-k="insp-back"]')), 'a row opens the card as a page with Back');
      await page.click('[data-k="insp-back"]');
      await settle(page, 600);
      ok(/^#\/plan\/release(%3A|:)0\.5\?by=release$/.test(await hash(page)), 'Back returns to the group: ' + (await hash(page)));
      await page.click('[data-k="pg-back"]');
      await settle(page, 600);
      ok(/^#\/plan\?by=release$/.test(await hash(page)) && (await links()).length === 13, 'Back from the group returns to the list of groups: ' + (await hash(page)));
      await page.click('[data-k="plan-only"]');
      await settle(page, 900);
      ok(/^#\/plan\/changes\?by=release$/.test(await hash(page)) && (await page.$$('#plan-b .prow')).length === 5 && !!(await page.$('[data-k="pg-back"]')), 'Show only these opens the flat list as a page with Back: ' + (await hash(page)));
      await page.click('[data-k="pg-back"]');
      await settle(page, 600);
      await page.evaluate(() => { location.hash = '#/series/release:0.1'; });
      await settle(page, 900);
      ok(/^#\/plan\/release(%3A|:)0\.1\?by=release$/.test(await hash(page)), 'the old address of a tag opens it on Plan: ' + (await hash(page)));
      const wide = await page.evaluate(() => [...document.querySelectorAll('#plan-b .prow, #plan-b .pg-l, #plan-strip')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length);
      ok(wide === 0, 'no row is wider than the screen: ' + wide);
      const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
      ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
      console.log(tag + ' plan: ' + pass + ' passed, ' + fail + ' failed');
      if (fails.length) console.log(fails.map((f) => '  - ' + f).join('\n'));
      await browser.close();
      process.exit(fail ? 1 : 0);
    }
    ok(!(await page.$('#plan-b [data-act]:not([data-act="plancard"]):not([data-act="planfold"]):not([data-act="plandone"]):not([data-act="clearf"]):not([data-act="parktag"]):not([data-act="closetag"]):not([data-act="reopentag"])')) && !(await page.$('#hdr .btn.primary')), 'the screen holds no act that changes the board but the ones of a tag\'s register, and each of those asks first');
    if (compact) await page.click('[data-k="f-sheet"]');
    await pick(page, 'planby', 'release');
    if (compact && await page.$('#layer.on [data-dlg="close"]')) await page.click('#layer.on [data-dlg="close"]');
    await settle(page, 900);
    ok(/\?by=release$/.test(await hash(page)), 'the family picked shows in the address: ' + (await hash(page)));
    let gs = await groups();
    ok(gs.length === 13 && gs[12].key === '~none' && /No release/.test(gs[12].head), 'twelve releases and, last, the cards with no release: ' + gs.map((g) => g.key).join(' '));
    const closed = gs.find((g) => g.key === 'release:0.12');
    ok(closed && !closed.open && /closed/.test(closed.head) && closed.rows === 0, 'the closed release is folded and says closed: ' + (closed && closed.head));
    const first = gs.find((g) => g.key === 'release:0.1');
    ok(first && /Release 0\.1: invoices on paper/.test(first.head) && /2 of 2[78] done/.test(first.head) && /1 in work/.test(first.head) && /1 criterion of 1 holds/.test(first.head) && /\d+ ready/.test(first.head) && /1 idea/.test(first.head) && /1 being considered/.test(first.head), 'a group names its title, what is done, what is not by state and its criteria: ' + (first && first.head));
    const r3 = gs.find((g) => g.key === 'release:0.3');
    ok(r3 && /1 requirement with nothing cut from it/.test(r3.head), 'a release with a requirement agreed and nothing cut from it says so: ' + (r3 && r3.head));
    let all = 0;
    for (const g of gs) {
      const h = '#plan-b .pg[data-group="' + g.key + '"] .pg-h';
      await page.click(h);
      await settle(page, 150);
      const once = (await groups()).find((x) => x.key === g.key);
      await page.click(h);
      await settle(page, 150);
      const twice = (await groups()).find((x) => x.key === g.key);
      if (once.open === !g.open && twice.open === g.open && (once.open ? once.rows > 0 : once.rows === 0) && (twice.open ? twice.rows > 0 : twice.rows === 0)) all++;
    }
    ok(all === gs.length, 'every group folds and unfolds: ' + all + ' of ' + gs.length);
    gs = await groups();
    const counted = gs.filter((g) => g.key !== '~none' && g.key !== 'release:0.12').reduce((n, g) => n + g.rows, 0);
    ok(counted >= 275, 'the open releases list their cards: ' + counted);
    const one = await rowsOf('release:0.1');
    ok(one[0] && /agree what an invoice says/.test(one[0].text) && one.slice(1, 4).every((r) => r.cut) && !one[4].cut, 'the requirement stands first with the cards cut from it indented under it: ' + one.slice(0, 5).map((r) => r.no + (r.cut ? '>' : '')).join(' '));
    const i6 = one.findIndex((r) => r.no === 6), i8 = one.findIndex((r) => r.no === 8);
    ok(i8 >= 0 && i6 > i8 && /waits for card 8/.test(one[i6].text), 'a card stands after the card it waits for in its group: ' + i8 + ' ' + i6);
    const two = await rowsOf('release:0.2');
    const across = two.find((r) => r.no === 32);
    ok(across && /waits for card 11 under Release 0\.1/.test(across.text), 'a card that waits for one in another group says where it is: ' + (across && across.text));
    const both = two.find((r) => r.no === 10);
    ok(both && /also under Release 0\.2/.test((await rowsOf('release:0.1')).find((r) => r.no === 10).text) && /also under Release 0\.1/.test(both.text), 'a card with two releases shows under each and says so');
    const line = one.find((r) => r.no === 12);
    ok(line && /ready/.test(line.text) && /jira:REL-112/.test(line.text) && /area area-3/.test(line.text), 'a row says its state, its reference and its area: ' + (line && line.text));
    await page.click('#plan-b .pg[data-group="release:0.2"] [data-act="plandone"]');
    await settle(page, 300);
    ok((await page.$$('#plan-b .pg[data-group="release:0.2"] .pli.done')).length >= 1, 'the line of done cards opens');
    const away = () => page.$$eval('#plan-b .pli.away', (x) => x.length);
    ok((await away()) === 0, 'cards put away or dropped are not shown at first');
    if (!compact) { await page.click('[data-k="p-away"]'); await settle(page, 500); ok((await away()) === 2, 'the toggle shows the card put away and the dropped one: ' + (await away())); await page.click('[data-k="p-away"]'); await settle(page, 300); }
    await noScroll(page, 'plan');
    await shot(page, 'plan');
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 900);
    const strip = await page.textContent('#plan-strip');
    ok(/Since you last marked these seen/.test(strip) && /1 new/.test(strip) && /1 reworded/.test(strip) && /1 moved/.test(strip) && /1 state changed/.test(strip) && /1 dropped/.test(strip), 'the strip counts the changes by kind and says since when: ' + strip);
    const five = await rowsOf('release:0.5');
    const chg = (no) => five.find((r) => r.no === no);
    ok(chg(100) && /reworded: plain line/.test(chg(100).text), 'a reworded row says what changed in it: ' + (chg(100) && chg(100).text));
    ok(chg(112) && /moved: was after card 111/.test(chg(112).text), 'a moved row says where it was: ' + (chg(112) && chg(112).text));
    ok(chg(291) && /accepted · was idea/.test(chg(291).text), 'a row whose state changed says it and what it was: ' + (chg(291) && chg(291).text));
    ok(chg(315) && /new/.test(chg(315).text), 'a card filed since is marked new: ' + (chg(315) && chg(315).text));
    const i109 = five.findIndex((r) => r.no === 109), i110 = five.findIndex((r) => r.no === 110), i111 = five.findIndex((r) => r.no === 111);
    ok(i110 > i109 && i111 > i110 && /dropped/.test(five[i110].text), 'a dropped row stays at its place: ' + [i109, i110, i111].join(' '));
    ok(await page.$eval('#plan-b .pg[data-group="release:0.5"] [data-k="pr-release:0.5-110"]', (x) => getComputedStyle(x.querySelector('.ptx')).textDecorationLine === 'line-through'), 'a dropped row is struck through');
    ok(/5 changes/.test(await page.textContent('#plan-b .pg[data-group="release:0.5"] .pg-h')), 'a group says how many changes it holds');
    const setBy = async (values) => {
      if (compact) await page.click('[data-k="f-sheet"]');
      await page.click('[data-pk="planby"]:visible');
      await until(() => page.$('.pk-root.on .pk-done'), 3000);
      const clear = await page.$('.pk-root.on .pk-clear:not([disabled])');
      if (clear) await clear.click();
      for (const v of values) { await page.click('.pk-root.on [data-pkv="' + v + '"]'); await sleep(120); }
      await page.click('.pk-root.on .pk-done');
      if (compact && await page.$('#layer.on [data-dlg="close"]')) await page.click('#layer.on [data-dlg="close"]');
      await settle(page, 900);
    };
    const kids = (key) => page.$$eval('#plan-b .pg[data-group="' + key + '"] > .pkids > .pg', (x) => x.map((g) => ({ key: g.getAttribute('data-group'), open: g.querySelector('.pg-h').getAttribute('aria-expanded') === 'true', head: g.querySelector('.pg-h').textContent })));
    await setBy(['release', 'epic']);
    const sums = await page.$$eval('#plan-b .pg[data-group="release:0.5"] .pg-h, #plan-b .pg[data-group^="release:0.5 › "] .pg-h', (x) => x.map((h) => h.textContent));
    ok(/5 changes/.test(sums[0]) && sums.slice(1).some((t) => /\d+ changes?/.test(t)), 'a group at every level says how many changes it holds: ' + sums.join(' | '));
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 900);
    await page.click('[data-k="plan-only"]');
    await settle(page, 900);
    ok(/^#\/plan\/changes\?by=release$/.test(await hash(page)), 'Show only these has its address: ' + (await hash(page)));
    const flat = await page.$$eval('#plan-b .prow', (x) => x.map((r) => +r.querySelector('.no').textContent));
    ok(flat.length === 5 && flat[0] === 291 && flat[4] === 315, 'only the changed rows, the newest first: ' + flat.join(' '));
    await page.click('#plan-b [data-k="pr-changes-100"]');
    await settle(page, 900);
    const diff = await until(() => page.$('#insp [data-k="card-diff"]'));
    const dt = diff ? await diff.textContent() : '';
    ok(/−\s*for the owner: Step 8 of release 0\.5: what the owner typed stays on the page after a reload\./.test(dt) && /\+\s*for the owner: Step 8 of release 0\.5: what the owner typed stays after a reload and a restart\./.test(dt), 'a tap on a reworded row shows the part before and after: ' + dt);
    await shot(page, 'plan-changed');
    if (compact) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
    await settle(page, 600);
    await page.click('[data-k="plan-seen"]');
    await settle(page, 400);
    ok(/5 changes on Plan clear/.test(await page.textContent('#layer')), 'I have seen these asks first and says the marks clear: ' + (await page.textContent('#layer')));
    await page.click('#layer [data-k="confirm-yes"]');
    ok(await until(() => page.evaluate(() => /Nothing in the plan changed/.test(document.getElementById('plan-strip').textContent) && !document.querySelector('#plan-b .pli.chg')), 10000), 'I have seen these clears the marks');
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 600);
    const tapped = await page.$('#plan-b .pg[data-group="release:0.4"] .prow');
    await tapped.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => document.getElementById('plan-b').scrollTop);
    await tapped.click();
    await settle(page, 900);
    if (!compact) ok(Math.abs((await page.evaluate(() => document.getElementById('plan-b').scrollTop)) - before) < 2, 'opening a card does not move the list under the pointer');
    ok(/^#\/plan\/release%3A0\.4\/\d+\?by=release$/.test(await hash(page)) || /^#\/plan\/release:0\.4\/\d+\?by=release$/.test(await hash(page)), 'a row opens the card in its address: ' + (await hash(page)));
    ok(!!(await until(() => page.$('#insp [data-k="insp-state"]'))), 'a tap on a row opens the card\'s sheet');
    await shot(page, 'plan-card');
    if (compact) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
    await settle(page, 600);
    ok(!(await page.$('#insp')) && /^#\/plan\/release/.test(await hash(page)), 'closing the sheet goes back to Plan: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/plan'; });
    await page.reload();
    await page.waitForSelector('html[data-ready]', { timeout: 20000 });
    await settle(page, 900);
    ok(/^#\/plan\?by=release$/.test(await hash(page)), 'the family picked is kept for this board after a reload: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/plan/release:0.9/189'; });
    await settle(page, 900);
    ok(!!(await until(() => page.$('#insp'))) && /^#\/plan\/release[^/]*0\.9\/189\?by=release$/.test(await hash(page)), 'an address of a card in a group opens it: ' + (await hash(page)));
    if (compact) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
    await settle(page, 600);
    await page.fill('#bsearch', 'step 13');
    await settle(page, 400);
    const found = await page.$$eval('#plan-b .prow', (x) => x.map((e) => e.textContent));
    ok(found.length >= 11 && found.every((t) => /step/i.test(t) && /13/.test(t)), 'the search keeps only matching cards: ' + found.length);
    await page.fill('#bsearch', '');
    await page.evaluate(() => document.activeElement.blur());
    await settle(page, 400);
    if (desktop) {
      const box = await (await page.$('#plan-b')).boundingBox();
      await page.mouse.move(box.x + box.width / 2, Math.max(box.y + 20, Math.min(box.y + box.height / 2, H * 0.6)));
      await settle(page, 300);
      await ask('add', 'A card filed while the owner reads the plan', '--c', '[see] it shows', '--tag', 'release:0.1', '--words', 'from chat');
      ok(!!(await until(() => page.$('[data-k="pill-p"]'), 10000)), 'a change while the pointer is on the plan waits behind the updates pill');
      ok(!(await page.evaluate(() => /filed while the owner reads/.test(document.getElementById('plan-b').textContent))), 'the plan does not move under the pointer');
      await page.mouse.move(5, H - 5);
      await settle(page, 600);
      ok(await until(() => page.evaluate(() => /filed while the owner reads/.test(document.getElementById('plan-b').textContent))), 'leaving the plan shows the change');
    }
    await page.evaluate(() => { location.hash = '#/plan'; });
    await settle(page, 600);
    await setBy(['release', 'epic']);
    ok(/^#\/plan\?by=release,epic$/.test(await hash(page)), 'two levels show in the address: ' + (await hash(page)));
    const sub = await kids('release:0.1');
    ok(sub.length === 3 && sub[0].key === 'release:0.1 › epic:paper' && sub[1].key === 'release:0.1 › epic:mail' && sub[2].key === 'release:0.1 › ~none' && /No epic/.test(sub[2].head), 'a release holds its epics, the cards with no epic last and named for it: ' + sub.map((g) => g.key).join(' | '));
    const inPaper = await page.$$eval('#plan-b .pg[data-group="release:0.1 › epic:paper"] .prow', (x) => x.map((r) => ({ no: +r.querySelector('.no').textContent, text: r.textContent })));
    const inMail = await page.$$eval('#plan-b .pg[data-group="release:0.1 › epic:mail"] .prow', (x) => x.map((r) => ({ no: +r.querySelector('.no').textContent, text: r.textContent })));
    const bothP = inPaper.find((r) => r.no === 13), bothM = inMail.find((r) => r.no === 13);
    ok(bothP && bothM && /also under epic:mail/.test(bothP.text) && /also under epic:paper/.test(bothM.text), 'a card with two epics shows under each and says so');
    await page.click('#plan-b .pg[data-group="release:0.1 › epic:paper"] .pg-h');
    await settle(page, 300);
    const foldedKid = (await kids('release:0.1'))[0];
    ok(!foldedKid.open && /\d+ of \d+ done/.test(foldedKid.head) && /\d+ ready/.test(foldedKid.head), 'a folded group at the second level shows how many rows it holds by state: ' + foldedKid.head);
    await page.click('#plan-b .pg[data-group="release:0.1"] > .pg-h');
    await settle(page, 300);
    ok(/\d+ of \d+ done/.test((await groups())[0].head) && !(await page.$('#plan-b .pg[data-group="release:0.1 › epic:mail"]')), 'a folded release holds its epics folded with it');
    await page.click('#plan-b .pg[data-group="release:0.1"] > .pg-h');
    await shot(page, 'plan-two-levels');
    await setBy(['release', 'epic', '~area']);
    await setBy(['release', 'epic', '~area', '~request']);
    ok(/^#\/plan\?by=release,epic,~area$/.test(await hash(page)), 'a plan takes up to three levels: ' + (await hash(page)));
    await setBy(['release', '~area']);
    const flatRows = await page.$$eval('#plan-b .pg[data-group="release:0.1 › ~area:area-3"] .pli', (x) => x.map((r) => ({ cut: !!r.closest('.pcut'), req: r.classList.contains('req'), text: r.textContent })));
    ok(flatRows.length > 0 && flatRows.every((r) => !r.cut && !r.req), 'where Area is the innermost level the rows are a flat list');
    ok(flatRows.some((r) => /cut from requirement 1 \(/.test(r.text)), 'and each card names the requirement it was cut from: ' + flatRows.slice(0, 2).map((r) => r.text).join(' | '));
    await setBy(['~request']);
    const refGroups = await groups();
    const jr = refGroups.find((g) => g.key === '~ref:jira:REL-1');
    ok(jr && /REL-1/.test(jr.head) && /\d+ of \d+ done/.test(jr.head) && refGroups[refGroups.length - 1].key === '~none' && /No request/.test(refGroups[refGroups.length - 1].head), 'a request is one group per reference with where it stands, the cards with no reference last: ' + refGroups.length);
    const twoRefs = await rowsOf('~ref:jira:REL-1');
    ok(twoRefs.some((r) => /also under jira:REL-2/.test(r.text)), 'a card with two references shows under each and says so');
    await setBy(['release']);
    await page.evaluate(() => { location.hash = '#/series/release:0.1'; });
    await settle(page, 1200);
    ok(/^#\/plan\/release(%3A|:)0\.1\?by=release$/.test(await hash(page)), 'the old address of a tag opens it on Plan: ' + (await hash(page)));
    const reg = '#plan-b [data-k="reg-release:0.1"]';
    const regText = await page.textContent(reg);
    ok(/release 0\.1 reads well/.test(regText) && /ticked by you/.test(regText) && /Release 0\.1 keeps the paper size/.test(regText), 'the register shows the criteria with their ticks and the rules pinned to the tag: ' + regText.slice(0, 160));
    const proofs = await page.$$eval('#plan-b .pg[data-group="release:0.1"] .pli.done .pproof', (x) => x.map((e) => e.textContent));
    ok(proofs.length >= 1 && proofs.every((t) => /landed/.test(t)), 'with its done cards shown each carries its landing: ' + proofs.slice(0, 2).join(' | '));
    await page.click('[data-k="rg-park-release:0.1"]');
    ok(/^Put away \d+ cards?$/.test(await confirmText(page)), 'Put away asks first and counts its cards');
    await confirmNo(page);
    ok(await page.$eval('[data-k="rg-close-release:0.1"]', (b) => b.getAttribute('aria-disabled') === 'true') && /not done/.test(await page.textContent('[data-k="rg-why-release:0.1"]')), 'Close tag is disabled and says what is missing');
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 600);
    await page.click('#plan-b .pg[data-group="release:0.12"] > .pg-h');
    await settle(page, 1200);
    await page.click('[data-k="rg-reopen-release:0.12"]');
    ok(/^Reopen it · \d+ cards?$/.test(await confirmText(page)), 'Reopen tag asks first');
    await confirmNo(page);
    ok((await ask('tag')).tags.find((t) => t.tag === 'release:0.12').state === 'closed', 'and sends nothing before the answer');
    await page.evaluate(() => { location.hash = '#/series'; });
    await settle(page, 600);
    ok(/^#\/plan/.test(await hash(page)), 'the old address of the register opens Plan: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 600);
    const st = await ask('board');
    const shown = await page.evaluate(() => window.__minions.S.data);
    ok(JSON.stringify(st.plan) === JSON.stringify(shown.plan), 'board --json carries the plan the page reads');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' plan: ' + pass + ' passed, ' + fail + ' failed');
    if (fails.length) console.log(fails.map((f) => '  - ' + f).join('\n'));
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.WAITS) {
    const said = '1 question, 1 tick, 2 ideas';
    const railLink = '#rail .eng.you a[href="#/turn"]';
    for (const [s, k] of SCREENS) {
      await goScreen(page, k);
      await settle(page, 900);
      await noScroll(page, 'waits ' + s);
      if (!phone) {
        ok(await page.isVisible(railLink), s + ': the rail links to For you while the engine waits');
        ok(await page.evaluate((q) => { const a = document.querySelector(q); return !!a && getComputedStyle(a).color === 'rgb(248, 215, 148)'; }, railLink), s + ': the waiting engine is in gold');
        const text = await page.textContent('#rail .eng');
        ok(text.includes('Waits on you') && text.includes(said), s + ': the rail says what waits: ' + text);
      }
      await shot(page, 'waits-' + s);
    }
    await goScreen(page, 'l');
    await settle(page, 900);
    ok(await page.isVisible('.engwait'), 'Live shows the waiting state where the running agents would be');
    const empty = await page.textContent('.engwait');
    ok(empty.includes('The engine waits on you.') && empty.includes(said + ' hold the work.'), 'the Live empty state says what waits: ' + empty);
    ok((await page.$$('.engwait a, .engwait button')).length === 1, 'the Live empty state has one button');
    await page.click('.engwait a');
    await settle(page, 600);
    ok(/#\/turn/.test(await hash(page)), 'its button opens For you');
    if (phone) {
      await page.click('[data-k="tb-more"]');
      await settle(page, 400);
      ok(await page.isVisible('.sheet-menu a.eng-go'), 'on a phone the More sheet says the engine waits');
      await shot(page, 'waits-more');
      await page.click('.sheet-menu a.eng-go');
      await settle(page, 400);
      ok(!(await page.$('#layer.on')), 'its link closes the sheet');
    } else {
      await goScreen(page, 'b');
      await page.click(railLink);
      await settle(page, 600);
      ok(/#\/turn/.test(await hash(page)), 'the rail link opens For you');
    }
    await goScreen(page, 'l');
    ok(!(await page.$('#hdr [data-k="h-primary"]')), 'the Live header carries no engine switch');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await key(page, 'Shift+P');
    await settle(page, 800);
    ok((await page.evaluate(() => fetch('/state').then((r) => r.json()).then((x) => x.board.engine.on))) === true && !(await page.$('#layer.on')), 'Shift P switches nothing');
    await engineSwitch(page);
    const pause = await confirmText(page);
    ok(/^Pause · /.test(pause) && /nothing new starts/.test(pause), 'the engine switch asks first and names what pausing does: ' + pause);
    ok(/^Cancel/.test(await confirmFocus(page)), 'the question starts on Cancel');
    await settle(page, 500); await shot(page, 'waits-engine-confirm');
    await confirmYes(page);
    ok(!!(await until(() => page.evaluate(() => !document.querySelector('.engwait') && !document.querySelector('.eng.you')))), 'a paused engine no longer says it waits on you');
    await engineSwitch(page);
    const resume = await confirmText(page);
    ok(/^Resume · \d+ ready cards?, up to \d+ at once$/.test(resume), 'resuming names how many ready cards and how many at once: ' + resume);
    await confirmYes(page);
    ok(!!(await until(() => page.$('.engwait'))), 'resumed, it says so again');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' waits: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.STALLED) {
    ok(!!(await until(() => page.evaluate(() => window.__minions.queue().some((w) => w.id === 'V1')), 30000)), 'the stalled review waits in For you');
    const ids = await queueIds(page);
    ok(ids.includes('away-shop-app'), 'so does the card with no checkout here: ' + ids.join(' '));
    ok(ids.includes('markers-B2'), 'and the batch held for its conflict markers: ' + ids.join(' '));
    await goScreen(page, 't');
    await settle(page, 400);
    ok((await page.$$('.flist > .fi.open')).length === 1, 'For you opens its first item and folds the others');
    const list = await page.textContent('.flist');
    ok(list.includes('V1, the review of B1, is stalled') && list.includes('No checkout of shop-app here: card 2 stays in Ready'), 'the queue names both: ' + list);
    ok((await page.textContent('#hdr h1')).startsWith(ids.length + ' decision'), 'the header counts them');
    await noScroll(page, 'stalled queue');
    await shot(page, 'stalled-queue');
    const item = async (id, name) => {
      await page.evaluate((h) => { location.hash = h; }, '#/turn/' + id);
      await settle(page, 700);
      await noScroll(page, name);
      ok(await page.evaluate(() => [...document.querySelectorAll('.stage, .stage .cmdl')].every((e) => e.scrollWidth <= e.clientWidth)), name + ': nothing scrolls sideways');
      await shot(page, name);
      return page.textContent('.stage');
    };
    const rv = await item('V1', 'stalled-turn');
    ok(rv.includes('Its reviewer ended 1 time without a verdict') && rv.includes('B1 does not land without a verdict') && rv.includes('minions set attempts <n>'), 'the item says what happened and what to type: ' + rv);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await key(page, 'Enter');
    await settle(page, 600);
    ok(/#\/board\/1\/batch$/.test(await hash(page)), 'Enter opens the batch (' + (await hash(page)) + ')');
    const away = await item('away-shop-app', 'away-turn');
    ok(away.includes('no checkout of shop-app') && away.includes('minions repo add shop-app <its folder>'), 'the item says which repository and what to type: ' + away);
    await page.click('[data-k="act-opencard"]');
    await settle(page, 600);
    ok(/#\/board\/2$/.test(await hash(page)), 'its button opens the card (' + (await hash(page)) + ')');
    await key(page, 'Escape');
    await goScreen(page, 't');
    const held = await item('markers-B2', 'markers-turn');
    ok(held.includes('B2 came back for conflict markers') && held.includes('sample.txt:1') && held.includes('minions fine B2 --words') && held.includes('minions takeover B2 --worker <name>'), 'the item says where the markers are and what to type for either answer: ' + held);
    await page.click('[data-k="act-opencard"]');
    await settle(page, 600);
    ok(/#\/board\/3\/batch$/.test(await hash(page)), 'its button opens the batch (' + (await hash(page)) + ')');
    await key(page, 'Escape');
    await goScreen(page, 'l');
    await settle(page, 900);
    ok((await page.textContent('#body')).includes('stalled: its reviewer ended 1 time without a verdict'), 'Live marks the open review as stalled');
    const why = await page.evaluate(() => fetch('/state').then((r) => r.json()).then((s) => s.board.engine.why));
    ok(why.includes('1 stalled review') && why.includes('1 repository with no checkout'), 'the engine line counts the stalled review and the missing checkout: ' + why);
    await noScroll(page, 'stalled live');
    await shot(page, 'stalled-live');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' stalled: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.BRING) {
    const WAIT = "waits for its worker's checkout";
    await goScreen(page, 'b');
    if (phone) await page.click('[data-k="pc-doing"]');
    await settle(page, 900);
    const doing = await page.textContent('#cols .col[data-colid="doing"]');
    ok(doing.includes('B1') && doing.includes(WAIT), 'the Doing column says the batch waits for its worker\'s checkout: ' + doing);
    await noScroll(page, 'bring board');
    await shot(page, 'bring-board');
    await page.evaluate(() => { location.hash = '#/board/1/batch'; });
    const co = await until(() => page.$('[data-k="batch-checkout"]'));
    ok(!!co && (await co.textContent()) === WAIT, 'the Batch tab says what its checkout waits for');
    const tab = await page.textContent('#insp-b');
    ok(tab.includes('B1') && !/null|undefined/.test(tab), 'the Batch tab shows no empty value: ' + tab);
    await noScroll(page, 'bring batch tab');
    await shot(page, 'bring-batch');
    await key(page, 'Escape');
    await goScreen(page, 'l');
    await settle(page, 900);
    const live = await page.textContent('#body');
    ok(live.toLowerCase().includes(WAIT), 'Live lists the batch with what it waits for: ' + live.slice(0, 300));
    ok(!/null|undefined/.test(live), 'Live shows no empty value');
    await noScroll(page, 'bring live');
    await shot(page, 'bring-live');
    ok((await page.evaluate(() => window.__minions.M().lead.who)) === 'session', 'a session leads this board');
    ok(!(await page.$('[data-k="rail-engine"], [data-act="engine"]')), 'while a session leads, the engine switch is not offered');
    if (phone) { await page.click('[data-k="tb-more"]'); await settle(page, 300); ok(!(await page.$('#layer.on [data-dlg="eng"]')), 'nor in the More sheet'); await key(page, 'Escape'); }
    const hand = await page.$('[data-k="hand-B1"]');
    ok(!!hand, 'Live lists the work the session handed out');
    if (hand) {
      await hand.click();
      await until(() => page.$('#insp .facts'));
      ok((await hash(page)) === '#/live/card/1', 'a tap on it opens a sheet over Live: ' + (await hash(page)));
      ok(!!(await page.$('#insp [data-k="insp-ro"]')) && !(await page.$('#insp .iacts')), 'the sheet is read only');
      await noScroll(page, 'bring live sheet');
      await settle(page, 500); await shot(page, 'bring-live-sheet');
      if (phone) await page.click('[data-k="insp-back"]'); else await page.click('[data-k="insp-x"]');
      await settle(page, 400);
      ok((await hash(page)) === '#/live', 'Back returns to Live: ' + (await hash(page)));
    }
    const st = await page.evaluate(() => fetch('/state').then((r) => r.json()));
    const d = st.columns.doing[0] || {};
    ok(d.line === WAIT && d.worktree === null && d.bring === true, 'the state object says so: ' + JSON.stringify({ line: d.line, worktree: d.worktree, bring: d.bring }));
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' bring: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  ok(/#\/turn/.test(await hash(page)), 'the board opens on For you when something waits');
  ok(await page.evaluate(() => document.fonts.check('14px Inter') && document.fonts.check('12px "JetBrains Mono"')), 'both fonts load from the server');

  for (const [s, k] of SCREENS) {
    await goScreen(page, k);
    ok((await hash(page)).startsWith('#/' + s), 'G ' + k.toUpperCase() + ' goes to ' + s + ' (' + (await hash(page)) + ')');
    await settle(page, 900);
    await noScroll(page, s);
    await shot(page, s);
  }

  const entries = await page.$$eval(phone ? '#tabbar > *' : '#rail .nav a', (x) => x.map((a) => a.getAttribute('data-k')));
  ok(entries.join(' ') === (phone ? 'tb-turn tb-plan tb-board tb-live tb-more' : 'nav-turn nav-plan nav-board nav-live'), 'the ' + (phone ? 'bar' : 'rail') + ' holds For you, Plan, Board and Live' + (phone ? ' and More' : '') + ': ' + entries.join(' '));
  ok(!(await page.$('#rail .hdot, #tabbar .hdot')), 'nothing in the navigation carries a coloured dot');
  const counted = await page.$$eval(phone ? '#tabbar > *' : '#rail .nav a', (x) => x.filter((a) => a.querySelector('.badge, .cnt, .ind')).map((a) => a.getAttribute('data-k')));
  ok(counted.every((k) => /turn|live/.test(k)), 'only For you and Live count: ' + counted.join(' '));
  await goScreen(page, 'b');
  if (phone) {
    await page.click('[data-k="tb-more"]');
    await settle(page, 300);
    ok(!!(await page.$('.sheet-menu a[href="#/rules"]')) && !!(await page.$('.sheet-menu a[href="#/health"]')) && !(await page.$('.sheet-menu .hdot')), 'on a phone Rules and Health open from More, with no dot');
    await page.click('.sheet-menu a[href="#/rules"]');
  } else {
    ok(!!(await page.$('[data-k="h-health"]')), 'Health opens from the Board header');
    await page.click('[data-k="h-rules"]');
  }
  await settle(page, 500);
  ok(/^#\/rules/.test(await hash(page)), 'Rules opens from Board: ' + (await hash(page)));
  await goScreen(page, 'b');
  await settle(page, 300);
  await goScreen(page, 'h');
  ok(/^#\/health/.test(await hash(page)), 'G then H still opens Health');
  await goScreen(page, 'b');
  await key(page, '?');
  ok(!!(await page.$('#layer.on [role="dialog"]')), '? opens the keys');
  await key(page, 'Escape');
  ok(!(await page.$('#layer.on')), 'Esc closes the keys');
  await key(page, 'Control+k');
  ok(!!(await page.$('#pal-q')), 'Ctrl K opens the palette');
  await page.keyboard.type('6');
  await sleep(200);
  await key(page, 'Enter');
  await settle(page);
  ok(/#\/board\/6$/.test(await hash(page)), 'the palette opens card 6 (' + (await hash(page)) + ')');
  await until(() => page.$('#insp .facts'));
  ok(!!(await page.$('#insp .facts')), 'the inspector shows card 6');
  await shot(page, 'inspector');
  await key(page, 'Escape');
  await settle(page, 300);
  ok(/#\/board$/.test(await hash(page)), 'Esc closes the inspector');
  await page.goBack();
  await settle(page);
  ok(/#\/board\/6$/.test(await hash(page)), 'Back reopens the card');
  const facts = await page.$eval('#insp .facts', (e) => e.textContent);
  ok(/references jira:BRN-14, meet:2026-11-28-kickoff/.test(facts), 'the inspector lists the references of card 6: ' + facts);
  await key(page, 'Escape');
  await settle(page, 300);
  const carriers = (await ask('show', 'ref', 'jira:BRN-12')).cards.filter((c) => !['parked', 'dropped'].includes(c.column)).map((c) => c.no).sort((x, y) => x - y);
  if (phone) {
    await page.click('[data-act="filters"]');
    await until(() => page.$('#layer [data-pk="ref"]'));
    await pick(page, 'ref', 'jira:BRN-12');
    await settle(page);
    await shot(page, 'board-ref-sheet');
    await page.click('[data-dlg="close"]');
  } else {
    await pick(page, 'ref', 'jira:BRN-12');
  }
  await settle(page);
  const shown = await page.evaluate(() => Array.from(document.querySelectorAll('[data-card]')).map((e) => +e.dataset.card).filter((n, i, a) => a.indexOf(n) === i).sort((x, y) => x - y));
  ok(desktop ? JSON.stringify(shown) === JSON.stringify(carriers) : shown.every((n) => carriers.includes(n)), 'the reference filter shows the cards that carry jira:BRN-12 (' + carriers.join(' ') + '), got ' + shown.join(' '));
  await noScroll(page, 'board filtered by reference');
  await shot(page, 'board-ref');
  if (phone) {
    await page.click('[data-act="filters"]');
    await until(() => page.$('[data-dlg="fclear"]'));
    await page.click('[data-dlg="fclear"]');
    await page.click('[data-dlg="close"]');
  } else {
    await page.click('[data-k="f-clear"]');
  }
  await settle(page);
  await key(page, 'n');
  ok(!!(await page.$('#nc-title')), 'N opens the new card dialog');
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
  ok(await page.evaluate(() => document.getElementById('layer').contains(document.activeElement)), 'focus stays in the dialog');
  await key(page, 'Escape');
  ok(!(await page.$('#layer.on')), 'Esc closes the dialog');

  await goScreen(page, 't');
  const ids = await queueIds(page);
  ok(ids.length >= 4, 'the queue holds the demo items: ' + ids.join(' '));
  if (ids.length > 1) {
    await page.evaluate(() => document.activeElement.blur());
    await key(page, 'j');
    ok((await hash(page)) === '#/turn/' + encodeURIComponent(ids[1]), 'J moves to the next item');
    await key(page, 'k');
    ok((await hash(page)) === '#/turn/' + encodeURIComponent(ids[0]), 'K moves back');
  }

  await page.evaluate(() => { location.hash = '#/turn/Q2'; });
  await settle(page);
  await shot(page, 'turn-question');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key(page, '2');
  ok(await page.$eval('[data-k="choice-1"]', (e) => e.getAttribute('aria-checked')) === 'true', '2 picks the second option');
  await key(page, 'Enter');
  await key(page, 'Control+Enter');
  await settle(page, 400);
  ok((await queueIds(page)).includes('Q2') && !(await ask('show', 'Q2')).answer, 'Enter and Ctrl Enter outside the field answer nothing');
  await page.click('[data-k="act-answer"]');
  ok(!(await queueIds(page)).includes('Q2'), 'Answer takes Q2 off the queue at once');
  ok(/Q2/.test(await toast(page)) && await undoOn(page), 'a note offers Undo for the answer: ' + await toast(page));
  await key(page, 'u');
  ok(await undoOn(page), 'U undoes nothing');
  await page.click('#toast-u');
  await settle(page, 300);
  ok((await queueIds(page)).includes('Q2'), 'Undo brings Q2 back');
  ok(/^Undone: your answer to Q2 was not sent/.test(await toast(page)), 'the undo says what it undid: ' + await toast(page));
  await sleep(500);
  ok(!(await ask('show', 'Q2')).answer, 'Undo sent nothing: Q2 has no answer in the record');
  await page.evaluate(() => { location.hash = '#/turn/Q2'; });
  await settle(page, 300);
  await page.click('[data-k="choice-0"]');
  await page.click('[data-k="act-answer"]');
  await sleep(8000);
  ok(await undoOn(page) && !(await ask('show', 'Q2')).answer, 'the Undo stays past the old six seconds and nothing is sent meanwhile');
  await settle(page, 500); await shot(page, 'turn-undo');
  await page.click('#toast-x');
  const q2 = await until(async () => { const q = await ask('show', 'Q2'); return q.answer ? q : null; }, 15000);
  ok(q2 && q2.answer && q2.answer.text === 'keep the original number', 'dismissing the note sends the answer: ' + JSON.stringify(q2 && q2.answer));
  const words1 = await ask('owner');
  ok(words1.words.some((w) => w.words === 'keep the original number' && w.via === 'board'), 'the answer is recorded in the owner\'s words, via the board');
  ok(await until(async () => !(await page.evaluate(() => window.__minions.S.data.waiting.some((w) => w.label === 'Q2')))), 'the page drops Q2 after the record changed');

  await page.evaluate(() => { location.hash = '#/turn/Q1'; });
  await settle(page);
  const typed = 'Our own SMTP server, the one at mail.example — not the built-in one';
  await page.fill('#ans-text', 'a first draft');
  await key(page, 'Control+Enter');
  ok(!(await queueIds(page)).includes('Q1'), 'Ctrl Enter in the field answers');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await settle(page, 400);
  ok((await queueIds(page)).includes('Q1') && !(await undoOn(page)), 'hiding the page drops the answer still undoable and brings Q1 back');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await settle(page, 300);
  ok(/^Not sent, because the page was hidden/.test(await toast(page)) && /your answer to Q1/.test(await toast(page)), 'back on the page, a note says what was not sent: ' + await toast(page));
  await sleep(500);
  ok(!(await ask('show', 'Q1')).answer, 'the dropped answer never reached the record');
  await page.evaluate(() => { location.hash = '#/turn/Q1'; });
  await settle(page);
  await page.fill('#ans-text', typed);
  await page.focus('#ans-text');
  await key(page, 'Control+Enter');

  await page.evaluate(() => { location.hash = '#/turn/T3'; });
  await settle(page, 1200);
  ok(!!(await page.$('.exh-v iframe[sandbox="allow-scripts"]')), 'the exhibit shows in a sandboxed frame');
  ok(!(await page.$eval('.exh-v iframe', (f) => f.getAttribute('sandbox').includes('allow-same-origin'))), 'the frame has no same-origin');
  await shot(page, 'turn-tick');
  await key(page, 'x');
  ok(!!(await page.$('#nothis-text')), 'X opens the field for what is wrong');
  const back = 'The header must show our VAT number under the name';
  await page.fill('#nothis-text', back);
  await key(page, 'Control+Enter');
  const q1 = await until(async () => { const q = await ask('show', 'Q1'); return q.answer ? q : null; }, 15000);
  ok(q1 && q1.answer && q1.answer.text === typed, 'the next act sends the held answer, as typed');
  await page.click('#toast-x');
  const c3 = await until(async () => { const c = await ask('show', '3'); return c.column === 'ready' ? c : null; }, 15000);
  ok(!!c3, 'Not this sends card 3 back to Ready');
  const w2 = await ask('owner');
  ok(w2.words.some((w) => w.words === back), 'the words of Not this are recorded as typed');

  await page.evaluate(() => { location.hash = '#/turn/ideas'; });
  await settle(page);
  await shot(page, 'turn-ideas');
  const plainRows = await page.$$eval('.itab tbody tr', (rs) => rs.map((r) => ({ plain: !!r.querySelector('.plain'), agents: !!r.querySelector('small .agents') })));
  ok(plainRows.length === 4 && plainRows.every((r) => r.plain), 'every idea shows its plain line: ' + JSON.stringify(plainRows));
  ok(plainRows.filter((r) => r.agents).length === 2, 'the why of an idea with a plain line is marked for agents: ' + JSON.stringify(plainRows));
  const firstIdea = await page.evaluate(() => ((window.__minions.queue().find((w) => w.id === 'ideas') || {}).cards || [])[0]);
  await page.evaluate((n) => { location.hash = '#/board/' + n; }, firstIdea);
  await settle(page);
  await until(() => page.$('#insp [data-k="card-plain"]'));
  const panel = await page.evaluate(() => { const l = [...document.querySelectorAll('#insp-b section:first-child .lbl')].map((x) => x.textContent); return { labels: l, plain: (document.querySelector('[data-k="card-plain"]') || {}).textContent || '' }; });
  ok(panel.labels[0] === 'For you' && panel.labels[1] === 'Why, for agents' && /white glare/.test(panel.plain), 'the card panel shows the plain line first and the why for agents under it: ' + JSON.stringify(panel));
  await shot(page, 'idea-panel');
  await page.evaluate(() => { location.hash = '#/turn/ideas'; });
  await settle(page);
  const ideaNos = await page.evaluate(() => (window.__minions.queue().find((w) => w.id === 'ideas') || {}).cards || []);
  ok(ideaNos.length === 4, 'four ideas wait: ' + ideaNos.join(' '));
  if (ideaNos.length) {
    ok(await page.$$eval('.itab tbody input[type="checkbox"]', (x) => x.every((c) => !c.checked)) && await page.$eval('[data-k="act-accept"]', (b) => b.getAttribute('aria-disabled') === 'true'), 'no idea is selected at first');
    for (const n of ideaNos.slice(1, 3)) await page.click('[data-k="isel-' + n + '"]');
    await tapAct(page, '[data-k="act-drop"]');
    const drop = await confirmText(page);
    ok(drop === 'Drop 2 ideas', 'dropping two ideas asks first and counts them: ' + drop);
    await settle(page, 500); await shot(page, 'turn-ideas-confirm');
    await confirmNo(page);
    ok((await ask('show', ideaNos[1])).column === 'ideas', 'Cancel drops nothing');
    for (const n of ideaNos.slice(1, 3)) await page.click('[data-k="isel-' + n + '"]');
    await page.click('[data-k="isel-' + ideaNos[0] + '"]');
    await page.evaluate(() => document.activeElement.blur());
    await key(page, 'Enter');
    await key(page, 'p');
    await key(page, 'd');
    await settle(page, 400);
    ok((await ask('show', ideaNos[0])).column === 'ideas', 'Enter, P and D do nothing to the selected idea');
    await page.click('[data-k="act-accept"]');
    await settle(page, 300);
    ok(/^Accepted card \d+ “/.test(await toast(page)) && await undoOn(page), 'accepting one idea is light: no question, an Undo that names the card: ' + await toast(page));
    await page.click('#toast-x');
    const acc = await until(async () => { const c = await ask('show', ideaNos[0]); return c.column === 'ready' ? c : null; });
    ok(!!acc, 'Accept puts idea ' + ideaNos[0] + ' into Ready');
    ok((await ask('show', ideaNos[1])).column === 'ideas', 'the unselected ideas stay ideas');
  }

  await goScreen(page, 'l');
  await settle(page, 1200);
  const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
  ok(running.length > 0, 'Live shows running agents: ' + running.join(' '));
  const unnamed = await page.evaluate(() => {
    const titles = Object.values(window.__minions.M().st.titles);
    return [...document.querySelectorAll('.agl .ag .an, .upn b')].map((e) => e.textContent).filter((t) => !titles.some((x) => t.startsWith(x)) && !/^(A review of landed work|A decision for the lead|Work on a batch|Cards to be taken up)/.test(t));
  });
  ok(unnamed.length === 0, 'every row of Running, Up next and Finished leads with the title of its card: ' + unnamed.join(' | '));
  const tileText = await page.textContent('#body .pane[data-hold="agents"]');
  ok(!/tokens|claude|slot|\bA\d+\b/.test(tileText), 'a tile shows no tokens, model, slots or agent label: ' + tileText.slice(0, 200));
  ok(!(await page.$('#term')) && !(await page.$('.engp')), 'technical details are closed at first');
  ok(phone ? !(await page.$('[data-k="live-tech"]')) : await page.isVisible('[data-k="live-tech"]'), phone ? 'a phone offers no technical details' : 'a laptop offers them, closed');
  await shot(page, 'live-tiles');
  if (running.length && !phone) {
    await page.evaluate((l) => { location.hash = '#/live/' + l; }, running[0]);
    await settle(page, 1500);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#term details.msg')].map((e) => ({ key: e.dataset.msg, kind: e.classList[1], word: e.querySelector('.mk2').textContent, title: (e.querySelector('.mt') || {}).textContent || '', text: e.querySelector('.mx').textContent, font: getComputedStyle(e.querySelector('.mb')).fontFamily, mark: getComputedStyle(e.querySelector('.mk2 i')).clipPath + ' ' + getComputedStyle(e.querySelector('.mk2 i')).borderRadius + ' ' + getComputedStyle(e.querySelector('.mk2 i')).height })));
    const svc = () => page.$eval('[data-act="svc"]', (b) => ({ text: b.textContent, pressed: b.getAttribute('aria-pressed') })).catch(() => null);
    const hidden = await rows();
    ok(hidden.length > 10 && !hidden.some((m) => m.kind === 'other'), 'service rows are hidden at first');
    const s0 = await svc();
    ok(!!s0 && /^\d+ service rows? hidden$/.test(s0.text) && s0.pressed === 'false', 'one quiet control counts the hidden service rows: ' + JSON.stringify(s0));
    await noScroll(page, 'the service control');
    await page.click('[data-act="svc"]');
    await settle(page, 300);
    const s1 = await svc();
    ok(!!s1 && /^Hide \d+ service rows?$/.test(s1.text) && s1.pressed === 'true', 'the control reveals them: ' + JSON.stringify(s1));
    const first = await rows();
    ok(first.some((m) => m.kind === 'other' && m.title === 'system' && m.text === 'init'), 'a revealed service row shows as other: system · init');
    ok(first.length > 10, 'the output of ' + running[0] + ' is a list of messages: ' + first.length);
    ok(['says', 'does', 'gets', 'other'].every((k) => first.some((m) => m.kind === k && m.word === k)), 'each row says its kind in a word');
    ok(new Set(['says', 'does', 'gets', 'other'].map((k) => (first.find((m) => m.kind === k) || {}).mark)).size === 4, 'each kind has its own shape');
    const does = first.find((m) => m.kind === 'does' && m.title === 'Bash');
    ok(!!does && /JetBrains Mono/.test(does.font) && does.text === 'minions brief B2', 'a does row shows the tool and its command in mono: ' + JSON.stringify(does));
    const lines = first.map((m) => m.key.split('-').slice(1).map(Number));
    ok(lines.every((l, i) => !i || l[0] > lines[i - 1][0] || (l[0] === lines[i - 1][0] && l[1] > lines[i - 1][1])), 'the messages come in the order they were printed');
    await sleep(7000);
    const later = await rows();
    ok(later.length > first.length, 'the output of ' + running[0] + ' streams (' + first.length + ' then ' + later.length + ' messages)');
    ok(new Set(later.map((m) => m.key)).size === later.length, 'no message shows twice');
    const mine = asked.filter((u) => u.pathname === '/log/' + running[0]);
    const after = mine.map((u) => Number(u.searchParams.get('after')));
    ok(mine.every((u) => u.searchParams.get('as') === 'messages' && !u.searchParams.has('tail')), 'the page asks for messages, never for the tail');
    ok(after[0] === 0 && after.length > 1 && after.slice(1).every((n, i) => n > 0 && n >= after[i]), 'after the first load it asks only for what came after its last line: ' + after.join(' '));
    const tall = await page.$eval('#term', (t) => t.scrollHeight > t.clientHeight + 30);
    ok(tall, 'the output is long enough to scroll');
    if (tall) {
      await page.$eval('#term', (t) => { t.scrollTop = 0; });
      await settle(page, 400);
      ok(!!(await page.$('[data-act="jump"]')), 'scrolling up shows Jump to live');
      await page.evaluate(() => document.activeElement.blur());
      await key(page, 'End');
      ok(!(await page.$('[data-act="jump"]')), 'End jumps back to the live end');
    }
    await settle(page, 400);
    await shot(page, 'live-output');
    const target = '#term details[data-msg="' + does.key + '"]';
    ok(await page.$eval(target, (d) => !d.open && d.querySelector('.raw').textContent === ''), 'a row starts closed');
    await page.focus(target + ' summary');
    await key(page, 'Enter');
    const raw = await page.$eval(target + ' .raw', (p) => p.textContent);
    ok(await page.$eval(target, (d) => d.open) && /^\{\n  "type": "assistant"/.test(raw) && JSON.parse(raw).message.content[0].input.command === does.text, 'Enter on a row opens its raw line, pretty-printed');
    ok(!!(await page.$('[data-act="jump"]')), 'opening a row away from the end stops following, so it stays in view');
    const count = (await rows()).length;
    await until(async () => (await rows()).length > count, 12000);
    ok(await page.$eval(target, (d) => d.open && d.querySelector('.raw').textContent.length > 0), 'the row stays open while new messages come');
    ok(await page.evaluate((q) => document.activeElement === document.querySelector(q), target + ' summary'), 'and keeps the focus');
    await settle(page, 300);
    ok(/new message/.test(await page.textContent('[data-act="jump"]')), 'Jump to live counts the new messages');
    await shot(page, 'live-raw');
    await noScroll(page, 'a row open');
    ok(await page.$eval('#term', (t) => t.scrollWidth <= t.clientWidth), 'the output does not scroll sideways');
    await key(page, 'Space');
    ok(await page.$eval(target, (d) => !d.open), 'Space closes the row');
    await page.click('[data-act="jump"]');
    const end = { line: 100000, kind: 'ends', title: '41 s · 15 in, 4 out · $0.0123', text: 'The search finds a client by any part of the name.', raw: '{"type":"result"}' };
    let sent = false;
    await page.route('**/log/**', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      if (!sent) { body.items.push(end); sent = true; }
      await route.fulfill({ response: res, json: body });
    });
    ok(!!(await until(() => page.$('#term details.ends'), 12000)), 'a result shows as an ends row');
    await settle(page, 400);
    ok(await page.$eval('#term details.ends', (d) => d.querySelector('.mt').textContent.startsWith('41 s') && d.querySelector('.mk2').textContent === 'ends'), 'with its time, tokens and cost');
    await page.$eval('#term', (t) => { t.scrollTop = t.scrollHeight; });
    await settle(page, 300);
    await shot(page, 'live-ends');
    await page.unroute('**/log/**');
    const as = await page.context().newPage();
    await ask('set', 'runner.worker.output', 'text', '--words', 'plain lines');
    await as.goto(BASE + '#/live/' + running[0]);
    await as.waitForSelector('#term .ln .tx', { timeout: 20000 });
    ok(!!(await until(() => as.$$eval('#term .ln[data-seq] .tx', (x) => x.length > 10 && x.every((e) => e.textContent === '' || e.textContent.startsWith('{'))))) && !(await as.$('#term details.msg')), 'an agent with a text reader shows its lines as they are');
    await ask('set', 'runner.worker.output', 'claude-stream', '--words', 'a stream again');
    await as.close();
    await page.bringToFront();
    await settle(page, 600);
    await page.click('[data-k="lt-brief"]');
    await until(() => page.$eval('.brief', (b) => /# Worker brief/.test(b.textContent)));
    ok(await page.$eval('.brief', (b) => /# Worker brief/.test(b.textContent)), 'the Brief tab shows the worker brief');
    await page.click('[data-k="lt-output"]');
    await page.evaluate(() => document.activeElement.blur());
    await key(page, 's');
    const stop = await confirmText(page);
    ok(/^Stop the worker on \d+ cards?$/.test(stop), 'S asks before it stops an agent and names its cards: ' + stop);
    ok(/^Keep it running/.test(await confirmFocus(page)), 'the question starts on Keep it running');
    await page.click('[data-dlg="stopyes"]');
    ok(!!(await until(async () => (await ask('show', running[0])).state !== 'running')), 'stopping ' + running[0] + ' ends it in the record');
  }

  ok(!(await page.$('#hdr [data-k="h-primary"]')), 'the Live header carries no engine switch');
  const sheetNo = (await ask('list', 'cards', '--column', 'ready')).cards[0].no;
  await page.evaluate((n) => { location.hash = '#/live/card/' + n; }, sheetNo);
  await until(() => page.$('#insp .facts'));
  ok(!!(await page.$('#insp [data-k="insp-ro"]')) && !(await page.$('#insp .iacts [data-act="park"], #insp .iacts [data-act="totop"], #insp .iacts [data-act="edit"]')), 'work opened in Live shows in a sheet that is read only');
  await settle(page, 500); await shot(page, 'live-sheet');
  if (phone) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
  await settle(page, 400);
  ok((await hash(page)) === '#/live', 'Back returns to Live: ' + (await hash(page)));
  await page.evaluate(() => document.activeElement.blur());
  await key(page, 'Shift+P');
  await settle(page, 600);
  ok((await ask('board')).board.engine.on === true, 'Shift P switches nothing');
  await engineSwitch(page);
  ok(/^Pause · /.test(await confirmText(page)), 'the engine switch asks first');
  await confirmYes(page);
  ok(!!(await until(async () => (await ask('board')).board.engine.on === false)), 'confirmed, the engine pauses');
  ok(await until(() => page.evaluate(() => /Engine off/.test((document.querySelector('.eng') || document.body).textContent) || window.__minions.S.data.board.engine.on === false)), 'the page shows the engine off');
  await settle(page, 800);
  await shot(page, 'live-paused');
  await goScreen(page, 'b');
  await settle(page, 800);
  const ready = (await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no);
  const third = ready[2];
  await page.evaluate((n) => { location.hash = '#/board/' + n; }, third);
  await until(() => page.$('#insp .facts'));
  ok(!(await page.$('#cols .hov, #cols .ci button:not([data-act="card"])')), 'the lanes carry no act buttons');
  await page.evaluate(() => document.activeElement.blur());
  for (const k of ['t', 'p', 'Alt+ArrowUp']) await key(page, k);
  await settle(page, 600);
  ok((await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no).indexOf(third) === 2 && (await ask('show', third)).column === 'ready', 'T, P and Alt Up change nothing');
  await page.click('#insp [data-k="ia-totop"]');
  const top = await until(async () => { const r = (await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no); return r[0] === third ? r : null; });
  ok(!!top, 'Move to top moves card ' + third + ' to the top of Ready');
  ok(await until(() => page.evaluate((n) => { const el = document.querySelector('#cols .col[data-colid="ready"] [data-card]'); return el && +el.dataset.card === n; }, third)), 'the page shows card ' + third + ' first in Ready');
  ok(new RegExp('^Moved card ' + third + ' “[^”]+” to place 1 in Ready\\.$').test(await toast(page)), 'the note says what moved where: ' + await toast(page));
  await sleep(7000);
  ok(await undoOn(page), 'the Undo is still there after seven seconds');
  await page.click('#toast-u');
  const undone = await until(async () => { const r = (await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no); return r.indexOf(third) === 2 ? r : null; });
  ok(!!undone, 'Undo puts card ' + third + ' back at place 3');
  ok(await until(async () => /^Undone: card \d+ “[^”]+” is back at place 3\.$/.test(await toast(page))), 'and says so: ' + await toast(page));

  const parkNo = ready[1];
  await page.evaluate((n) => { location.hash = '#/board/' + n; }, parkNo);
  await until(() => page.$('#insp .facts'));
  await tapAct(page, '#insp [data-k="ia-park"]');
  ok(!!(await until(async () => (await ask('show', parkNo)).column === 'parked')), 'Put away puts card ' + parkNo + ' away');
  ok(!!(await until(async () => /^Put away card \d+ “/.test(await toast(page)), 5000)), 'the note names the card: ' + await toast(page));
  await key(page, 'Escape');

  if (desktop) {
    const list = (await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no);
    const mover = list[3];
    await page.evaluate(() => { location.hash = '#/board'; });
    await settle(page, 800);
    await page.$eval('#cols .col[data-colid="ready"] .col-b', (b) => { b.scrollTop = 0; });
    const src = await page.$('#cols [data-card="' + mover + '"]');
    const dst = await page.$('#cols .col[data-colid="ready"] li.ci');
    if (src && dst) {
      await src.scrollIntoViewIfNeeded();
      const a = await src.boundingBox();
      const b = await dst.boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 20, { steps: 4 });
      await page.mouse.move(b.x + b.width / 2, b.y + 6, { steps: 12 });
      await page.mouse.up();
      ok(!!(await until(async () => (await ask('list', 'cards', '--column', 'ready')).cards[0].no === mover)), 'dragging card ' + mover + ' to the top of Ready reorders the record');
    } else ok(false, 'the card to drag is on the page');
    const idea = ideaNos[1];
    await settle(page, 800);
    await page.$eval('#cols .col[data-colid="ready"] .col-b', (b) => { b.scrollTop = 0; });
    const isrc = idea && await page.$('#cols [data-card="' + idea + '"]');
    const idst = await page.$('#cols .col[data-colid="ready"] li.ci');
    if (isrc && idst) {
      const a = await isrc.boundingBox();
      const b = await idst.boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2, { steps: 4 });
      await page.mouse.move(b.x + b.width / 2, b.y + 6, { steps: 12 });
      await page.mouse.up();
      await settle(page, 1500);
      ok((await ask('show', idea)).column === 'ideas', 'dragging idea ' + idea + ' to Ready accepts nothing');
    } else ok(false, 'the idea to drag is on the page');
  }

  await goScreen(page, 'b');
  await settle(page, 600);
  const word = await page.$eval('#cols .col[data-colid="ready"] [data-card] .t', (t) => t.textContent.replace(/^\d+/, '').trim());
  await page.fill('#bsearch', word);
  await settle(page, 300);
  const found = await page.$$eval('#cols [data-card]', (x) => x.map((e) => e.textContent));
  ok(found.length >= 1 && found.every((t) => word.toLowerCase().split(/\s+/).every((w) => t.toLowerCase().includes(w))), 'the search for "' + word + '" keeps only matching cards: ' + found.length);
  await page.fill('#bsearch', '');
  await page.evaluate(() => document.activeElement.blur());
  if (desktop) {
    const col = await page.$('#cols .col[data-colid="ready"]');
    const box = await col.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await settle(page, 300);
    await ask('add', 'A card filed from the console', '--c', '[see] it shows', '--words', 'from chat');
    ok(!!(await until(() => page.$('[data-k="pill-b"]'), 10000)), 'a change while the pointer is on the board waits behind the updates pill');
    ok(!(await page.evaluate(() => [...document.querySelectorAll('#cols [data-card]')].some((e) => /filed from the console/.test(e.textContent)))), 'the board does not move under the pointer');
    await page.mouse.move(5, H - 5);
    await settle(page, 600);
    ok(await until(() => page.evaluate(() => [...document.querySelectorAll('#cols [data-card]')].some((e) => /filed from the console/.test(e.textContent)))), 'leaving the board applies the update');
  }
  await key(page, 'n');
  await page.fill('#nc-title', 'Credit notes print in red');
  await page.fill('#nc-why', 'Mój księgowy chce, żeby korekty było widać od razu');
  await page.fill('#nc-crit input[data-ci="0"]', 'a credit note prints its total in red');
  await page.click('#nc-cls [data-v="critical"]');
  await page.fill('#nc-tags', 'invoicing');
  await key(page, 'Control+Enter');
  const added = await until(async () => { const l = (await ask('list', 'cards')).cards; return l.find((c) => c.title === 'Credit notes print in red'); });
  ok(!!added && added.column === 'ready' && added.class === 'critical', 'the new card goes straight to Ready as critical: ' + JSON.stringify(added && [added.column, added.class]));
  const w3 = await ask('owner');
  ok(w3.words.some((w) => w.words === 'Mój księgowy chce, żeby korekty było widać od razu'), 'the new card carries the owner\'s words as typed');
  if (added) ok(await until(async () => (await hash(page)) === '#/board/' + added.no), 'the page opens the new card');
  await shot(page, 'board-after');

  const unshaped = (await ask('list', 'cards', '--column', 'ready')).cards.find((c) => c.unshaped);
  if (unshaped) {
    await page.evaluate((n) => { location.hash = '#/board/' + n; }, unshaped.no);
    await until(() => page.$('#insp .facts'));
    await key(page, 'e');
    await until(() => page.$('#nc-crit input'));
    await page.fill('#nc-crit input[data-ci="0"]', 'the footer shows the bank account');
    await key(page, 'Control+Enter');
    ok(!!(await until(async () => !(await ask('show', unshaped.no)).unshaped)), 'Edit gives card ' + unshaped.no + ' its criterion');
    await key(page, 'Escape');
  }

  await goScreen(page, 'p');
  await page.evaluate(() => { location.hash = '#/series/clients'; });
  await settle(page, 1200);
  ok(/^#\/plan\/clients/.test(await hash(page)), 'the old address of a tag opens it on Plan: ' + (await hash(page)));
  ok(!!(await page.$('[data-k="reg-clients"] .scrit')), 'the group of a tag with criteria shows its register: the criteria with their ticks');
  ok(/Put away/.test(await page.$eval('[data-k="rg-park-clients"]', (b) => b.innerText)), 'the Put away button shows its words');
  await page.click('[data-k="rg-park-clients"]');
  const park = await confirmText(page);
  ok(/^Put away \d+ cards?$/.test(park), 'putting a tag away asks first and counts its cards: ' + park);
  await settle(page, 500); await shot(page, 'tag-park-confirm');
  await confirmYes(page);
  ok(!!(await until(async () => (await ask('tag')).tags.find((s) => s.tag === 'clients').state === 'parked')), 'Put away parks the tag');
  ok(await until(async () => /^Put away the tag clients: \d+ cards? left the board\.$/.test(await toast(page)) && await undoOn(page)), 'the note says what left and offers Undo: ' + await toast(page));
  await page.click('#toast-u');
  const again = await confirmText(page);
  ok(/^Bring back \d+ cards?$/.test(again), 'Undo of putting a tag away asks the counted question again: ' + again);
  await sleep(800);
  ok((await ask('tag')).tags.find((s) => s.tag === 'clients').state === 'parked', 'nothing is sent before the answer');
  await confirmYes(page);
  ok(!!(await until(async () => (await ask('tag')).tags.find((s) => s.tag === 'clients').state === 'open')), 'confirmed, Undo brings the tag back');
  await page.evaluate(() => { location.hash = '#/plan/invoicing'; });
  await settle(page, 1200);
  ok(await page.$eval('[data-k="rg-close-invoicing"]', (b) => b.getAttribute('aria-disabled') === 'true'), 'Close tag is disabled while cards are open');
  ok(/not done/.test(await page.textContent('[data-k="rg-why-invoicing"]')), 'and says what is missing');
  await shot(page, 'tag-invoicing');

  await goScreen(page, 'r');
  await key(page, 'Enter');
  await until(() => page.$('#nr-text'));
  await page.fill('#nr-text', 'Every amount on a PDF uses the firm\'s locale');
  await pick(page, 'reach', 'worker', false);
  await page.fill('#nr-words', 'liczby po polsku na PDF-ach');
  await key(page, 'Control+Enter');
  const dec = await until(async () => (await ask('list', 'decisions')).decisions.find((d) => d.text === 'Every amount on a PDF uses the firm\'s locale'));
  ok(!!dec, 'New rule records the decision');
  const w4 = await ask('owner');
  ok(w4.words.some((w) => w.words === 'liczby po polsku na PDF-ach'), 'the rule carries the owner\'s words as typed');
  if (dec) {
    await settle(page, 800);
    ok(!(await page.$('[data-k="rule-' + dec.label + '"] button')), 'a rule in the list carries no button');
    await page.focus('[data-k="rule-' + dec.label + '"]');
    await key(page, 'e');
    await settle(page, 400);
    ok(!(await page.$('#layer.on')) && (await ask('list', 'decisions')).decisions.find((d) => d.label === dec.label).inForce, 'E ends nothing');
    await key(page, 'Enter');
    ok(!!(await until(() => page.$('#layer.on [data-k="rs-rsend"]'), 4000)), 'Enter opens the rule');
    await settle(page, 500); await shot(page, 'rule-sheet');
    await page.click('#layer.on [data-k="rs-rsend"]');
    const end = await confirmText(page);
    ok(new RegExp('^End ' + dec.label + ' · ').test(end), 'ending a rule asks first and says how many open briefs it leaves: ' + end);
    await confirmYes(page);
    ok(!!(await until(async () => !(await ask('list', 'decisions')).decisions.find((d) => d.label === dec.label).inForce, 15000)), 'the rule ends in the record');
  }
  await settle(page, 800);
  await shot(page, 'rules');
  if (phone) { await page.click('[data-k="fr-words"]'); await settle(page, 300); }
  const seenBtn = await page.$('[data-k="seen-words"]');
  ok(!!seenBtn, 'In your name offers I have seen these');
  if (seenBtn) {
    await seenBtn.click();
    const seen = await confirmText(page);
    ok(/^Mark \d+ acts?( and \d+ rulings?)? as seen$/.test(seen), 'I have seen these asks first and counts: ' + seen);
    await confirmYes(page);
    ok(!!(await until(async () => (await ask('owner')).words.length === 0, 15000)), 'I have seen these records seen');
  }

  await goScreen(page, 'h');
  await page.evaluate(() => { location.hash = '#/health/protection'; });
  await settle(page, 1200);
  await shot(page, 'health-protection');
  ok(await page.$$eval('.hdet .diff .rm', (x) => x.length) >= 2, 'the protection detail shows the removed test lines');
  await page.evaluate(() => document.activeElement.blur());
  await key(page, 'f');
  await settle(page, 600);
  ok((await ask('health')).protection.value > 0, 'F records nothing');
  await page.click('[data-act="protok"]');
  const fine = await confirmText(page);
  ok(/^It is fine · \d+ test lines? stays? removed/.test(fine), 'It is fine asks first and says what stays: ' + fine);
  await confirmYes(page);
  ok(!!(await until(async () => (await ask('health')).protection.value === 0, 15000)), 'confirmed, the change is fine');

  await page.evaluate(() => { location.hash = '#/health/debt'; });
  await settle(page, 1000);
  await shot(page, 'health-debt');

  if (await page.evaluate(() => window.__minions.M().lead.who === 'session')) {
    ok(!(await page.$('[data-k="rail-engine"]')), 'while a session leads, the page offers no engine switch');
    await ask('engine', 'on', '--words', 'on again');
  } else {
    await engineSwitch(page);
    ok(/^Resume · /.test(await confirmText(page)), 'resuming asks first');
    await confirmYes(page);
  }
  ok(!!(await until(async () => (await ask('board')).board.engine.on === true)), 'the engine is on again');

  for (const [s, k] of SCREENS) {
    await goScreen(page, k);
    await settle(page, 900);
    await noScroll(page, s + ' after the acts');
    await shot(page, s + '-after');
  }

  await page.route('**/events', (r) => r.abort());
  await page.evaluate(() => { location.hash = '#/board'; });
  await page.reload();
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  ok(await until(() => page.evaluate(() => /Reconnecting/.test(document.getElementById('rail').textContent + document.getElementById('tabbar').textContent) || !window.__minions.S.connected)), 'without the event stream the page says it reconnects');
  await shot(page, 'disconnected');

  const reduced = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: 'reduce' });
  const rp = await reduced.newPage();
  await rp.goto(BASE + '#/board');
  await rp.waitForSelector('html[data-ready]', { timeout: 20000 });
  ok(await rp.evaluate(() => getComputedStyle(document.querySelector('.pulse, .lamp') || document.body).animationName === 'none'), 'reduced motion stops the animations');
  await reduced.close();

  const clean = logs.filter((l) => !/ERR_FAILED|net::|events/.test(l));
  ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
  console.log(tag + ': ' + pass + ' passed, ' + fail + ' failed');
  if (fails.length) console.log(fails.map((f) => '  - ' + f).join('\n'));
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(tag, e); process.exit(2); });
