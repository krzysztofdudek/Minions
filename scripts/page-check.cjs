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

const SCREENS = [['work', 'w'], ['turn', 't'], ['rules', 'r'], ['health', 'h']];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto(BASE);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page, 1500);
  if (process.env.EMPTY) {
    ok(/^#\/work$/.test(await hash(page)), 'an empty board opens on Work: ' + (await hash(page)));
    await goScreen(page, 't');
    ok(await page.isVisible('[data-k="empty-live"]') && !(await page.$('[data-list="queue"]')), 'it says that nothing needs the owner and links to Who is at work, and lists nothing');
    for (const [s, k] of SCREENS) {
      await goScreen(page, k);
      await settle(page, 900);
      await noScroll(page, 'empty ' + s);
      await shot(page, 'empty-' + s);
    }
    await goScreen(page, 't');
    ok(/Nothing needs you/.test(await page.textContent('#body')), 'For you says that nothing needs him');
    await page.click('[data-k="empty-live"]');
    await settle(page, 600);
    ok(/#\/work\?now/.test(await hash(page)) && (await page.isVisible('#nowb')), 'the link opens Who is at work on Work: ' + (await hash(page)));
    ok(/Engine off/.test(await page.textContent('#now .nt')) && /nothing new starts/.test(await page.textContent('#now .nt')), 'Who is at work says the engine is off and nothing new starts: ' + (await page.textContent('#now .nt')));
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
      await page.evaluate(() => { location.hash = '#/plan'; });
      await settle(page, 900);
      await page.click('[data-k="f-sheet"]');
      await page.click('[data-pk="planby"]:visible');
      await until(() => page.$('.pk-root.on .pk-done'), 3000);
      const clearBy = await page.$('.pk-root.on .pk-clear:not([disabled])');
      if (clearBy) await clearBy.click();
      await page.click('.pk-root.on [data-pkv="release"]');
      await page.click('.pk-root.on .pk-done');
      ok(!(await page.$('#layer.on')), 'on a phone one Done closes the Filters sheet after Group by');
      await settle(page, 900);
      ok(/\?by=release$/.test(await hash(page)), 'the grouping chosen shows in the address: ' + (await hash(page)));
      await shot(page, 'plan-group-done');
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
    if (compact) ok(!(await page.$('#layer.on')), 'on a phone one Done closes the Filters sheet after Group by');
    await settle(page, 900);
    if (compact) await shot(page, 'plan-group-done');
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
      if (compact) ok(!(await page.$('#layer.on')), 'on a phone one Done closes the Filters sheet after Group by');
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
    for (const [s, k] of SCREENS) {
      await goScreen(page, k);
      await settle(page, 900);
      await noScroll(page, 'waits ' + s);
      const n = (await queueIds(page)).length;
      const shownCount = await page.$eval(phone ? '#tabbar [data-k="tb-turn"]' : '#rail [data-k="nav-turn"]', (a) => { const b = a.querySelector('.badge'); return b ? +b.textContent : 0; });
      ok(n > 0 && shownCount === n, s + ': For you counts the ' + n + ' things that wait on the owner: ' + shownCount);
      await shot(page, 'waits-' + s);
    }
    await goScreen(page, 'w');
    await settle(page, 900);
    const now = await page.textContent('#now .nt');
    ok(/Nobody is at work/.test(now) && /what is left waits: \d+ on you/.test(now), 'Who is at work says what waits on the owner: ' + now);
    const you = await page.textContent('#hdr [data-k="h-you"]');
    ok(/waits? on you/.test(you) && (await page.getAttribute('#hdr [data-k="h-you"]', 'href')) === '#/turn', 'the header of Work says what waits and links to For you: ' + you);
    await page.click('#hdr [data-k="h-you"]');
    await settle(page, 600);
    ok(/#\/turn/.test(await hash(page)), 'its link opens For you');
    await goScreen(page, 'w');
    await settle(page, 600);
    ok(!!(await page.$('[data-k="now-engine"]')), 'Who is at work offers the engine switch while nothing leads the board');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await key(page, 'Shift+P');
    await settle(page, 800);
    ok((await page.evaluate(() => fetch('/state').then((r) => r.json()).then((x) => x.board.engine.on))) === true && !(await page.$('#layer.on')), 'Shift P switches nothing');
    await page.click('[data-k="now-engine"]');
    const pause = await confirmText(page);
    ok(/^Pause · /.test(pause) && /nothing new starts/.test(pause), 'the engine switch asks first and names what pausing does: ' + pause);
    ok(/^Cancel/.test(await confirmFocus(page)), 'the question starts on Cancel');
    await settle(page, 500); await shot(page, 'waits-engine-confirm');
    await confirmYes(page);
    ok(!!(await until(() => page.evaluate(() => /Engine off/.test(document.getElementById('now').textContent)))), 'a paused engine says it is off');
    await page.click('[data-k="now-engine"]');
    const resume = await confirmText(page);
    ok(/^Resume · \d+ ready cards?, up to \d+ at once$/.test(resume), 'resuming names how many ready cards and how many at once: ' + resume);
    await confirmYes(page);
    ok(!!(await until(async () => /on you/.test(await page.textContent('#now .nt')))), 'resumed, it says what waits on the owner again');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' waits: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.STALLED) {
    await settle(page, 1500);
    const ids = await queueIds(page);
    ok(ids.length === 0, 'the stalled review, the card with no checkout and the batch held for its markers are for whoever leads the board: For you holds ' + (ids.join(' ') || 'nothing'));
    await goScreen(page, 't');
    await settle(page, 400);
    ok((await page.textContent('#hdr h1')) === 'Nothing needs you', 'For you says nothing needs the owner: ' + (await page.textContent('#hdr h1')));
    await noScroll(page, 'stalled queue');
    await shot(page, 'stalled-queue');
    await goScreen(page, 'w');
    await settle(page, 900);
    await page.click('[data-k="now-line"]');
    await settle(page, 900);
    ok(/stalled: its reviewer ended 1 time without a verdict/i.test(await page.textContent('#now')), 'Who is at work marks the open review as stalled');
    const why = await page.evaluate(() => fetch('/state').then((r) => r.json()).then((s) => s.board.engine.why));
    ok(why.includes('3 things wait for whoever leads the board'), 'the engine line counts the stalled review, the missing checkout and the markers as waiting for whoever leads the board: ' + why);
    await noScroll(page, 'stalled work');
    await shot(page, 'stalled-work');
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' stalled: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  if (process.env.BRING) {
    const WAIT = "waits for its worker's checkout";
    await goScreen(page, 'w');
    await settle(page, 900);
    await noScroll(page, 'bring work');
    await shot(page, 'bring-work');
    await page.click('#plan-b [data-k="tc-~all-1"]');
    await until(() => page.$('#insp [data-k="batch-checkout"]'));
    await settle(page, 600);
    ok((await hash(page)) === '#/work/-/1', 'a tap on the card opens its sheet over Work: ' + (await hash(page)));
    const co = await page.$('#insp [data-k="batch-checkout"]');
    ok(!!co && (await co.textContent()) === WAIT, 'the sheet of the card says what its batch waits for');
    const tab = await page.textContent('#insp');
    ok(tab.includes('B1') && !/null|undefined/.test(tab), 'the sheet shows its batch with no empty value: ' + tab.slice(0, 200));
    ok(/handed it by the session lead/.test(await page.textContent('#insp [data-k="card-holder"]')), 'the sheet says the session handed the card out');
    ok(!!(await page.$('#insp [data-k="t-ro"]')), 'the sheet is read only');
    await noScroll(page, 'bring sheet');
    await shot(page, 'bring-sheet');
    await key(page, 'Escape');
    await settle(page, 400);
    await page.click('[data-k="now-line"]');
    await settle(page, 600);
    const live = await page.textContent('#now');
    ok(/Led by the session lead/.test(live), 'Who is at work says a session leads this board: ' + live.slice(0, 160));
    ok((await page.evaluate(() => window.__minions.M().lead.who)) === 'session', 'a session leads this board');
    ok(!(await page.$('[data-k="now-engine"]')), 'while a session leads, the engine switch is not offered');
    await noScroll(page, 'bring now');
    await shot(page, 'bring-now');
    const st = await page.evaluate(() => fetch('/state').then((r) => r.json()));
    const d = st.columns.doing[0] || {};
    ok(d.line === WAIT && d.worktree === null && d.bring === true, 'the state object says so: ' + JSON.stringify({ line: d.line, worktree: d.worktree, bring: d.bring }));
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' bring: ' + pass + ' passed, ' + fail + ' failed');
    await browser.close();
    process.exit(fail ? 1 : 0);
  }
  ok(/^#\/work$/.test(await hash(page)), 'the board opens on Work: ' + (await hash(page)));
  ok(await page.evaluate(() => document.fonts.check('14px Inter') && document.fonts.check('12px "JetBrains Mono"')), 'both fonts load from the server');

  for (const [s, k] of SCREENS) {
    await goScreen(page, k);
    ok((await hash(page)).startsWith('#/' + s), 'G ' + k.toUpperCase() + ' goes to ' + s + ' (' + (await hash(page)) + ')');
    await settle(page, 900);
    await noScroll(page, s);
    await shot(page, s);
  }

  const entries = await page.$$eval(phone ? '#tabbar > *' : '#rail .nav a', (x) => x.map((a) => a.getAttribute('data-k')));
  ok(entries.join(' ') === (phone ? 'tb-work tb-turn tb-rules tb-health' : 'nav-work nav-turn nav-rules nav-health'), 'the ' + (phone ? 'bar' : 'rail') + ' holds Work, For you, Rules and Health: ' + entries.join(' '));
  ok(!(await page.$('#rail .hdot, #tabbar .hdot')), 'nothing in the navigation carries a coloured dot');
  const counted = await page.$$eval(phone ? '#tabbar > *' : '#rail .nav a', (x) => x.filter((a) => a.querySelector('.badge, .cnt, .ind')).map((a) => a.getAttribute('data-k')));
  ok(counted.every((k) => /turn/.test(k)), 'only For you counts: ' + counted.join(' '));

  await goScreen(page, 'w');
  await settle(page, 600);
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
  ok(/#\/work\/-\/6$/.test(await hash(page)), 'the palette opens card 6 (' + (await hash(page)) + ')');
  await until(() => page.$('#insp [data-k="t-where"]'));
  const sheet6 = await page.textContent('#insp');
  ok(/Card 6\b/.test(sheet6), 'the sheet shows card 6');
  ok(/jira:BRN-14/.test(sheet6) && /meet:2026-11-28-kickoff/.test(sheet6), 'the sheet lists the references of card 6');
  await shot(page, 'inspector');
  await key(page, 'Escape');
  await settle(page, 300);
  ok(/#\/work$/.test(await hash(page)), 'Esc closes the sheet: ' + (await hash(page)));
  await page.goBack();
  await settle(page);
  ok(/#\/work\/-\/6$/.test(await hash(page)), 'Back reopens the card');
  await key(page, 'Escape');
  await settle(page, 300);

  const carriers = (await ask('show', 'ref', 'jira:BRN-12')).cards.filter((c) => !['parked', 'dropped'].includes(c.column)).map((c) => c.no).sort((x, y) => x - y);
  await page.fill('#bsearch', 'jira:BRN-12');
  await settle(page, 400);
  await page.click('#wsugg [data-k="ws-ref-jira:BRN-12"]');
  await settle(page);
  ok(/jira:BRN-12/.test(await page.textContent('#wlim')), 'the ticket limits Work and the line says so: ' + (await page.textContent('#wlim')));
  const shown = await page.$$eval('#plan-b [data-k^="tc-"]', (x) => x.map((e) => +/(\d+)$/.exec(e.dataset.k)[1]).filter((n, i, a) => a.indexOf(n) === i).sort((x, y) => x - y));
  ok(JSON.stringify(shown) === JSON.stringify(carriers), 'the ticket shows the open cards that carry jira:BRN-12 (' + carriers.join(' ') + '), got ' + shown.join(' '));
  await noScroll(page, 'work limited by ticket');
  await shot(page, 'work-ref');
  await page.click('[data-k="w-x-ref"]');
  await settle(page);
  ok(!(await page.$('#wlim [data-k="w-x-ref"]')), 'the ticket can be taken off again');

  await goScreen(page, 't');
  await settle(page, 600);
  const ids = await queueIds(page);
  ok(ids.filter((id) => /^Q\d+$/.test(id)).length === 3, 'For you holds the three demo questions: ' + ids.join(' '));
  if (ids.length > 1) {
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await key(page, 'j');
    ok((await hash(page)) === '#/turn/' + encodeURIComponent(ids[1]), 'J moves to the next item');
    await key(page, 'k');
    ok((await hash(page)) === '#/turn/' + encodeURIComponent(ids[0]), 'K moves back');
  }

  await page.evaluate(() => { location.hash = '#/turn/Q2'; });
  await settle(page);
  await shot(page, 'turn-question');
  const open = await page.evaluate(() => {
    const it = document.querySelector('.fi.open');
    return it && { name: it.querySelector('[data-k="st-name"]').textContent, say: it.querySelector('[data-k="say"]').innerText, acts: [...it.querySelectorAll('button, input, textarea, [data-act]')].map((e) => e.dataset.act || e.tagName), opts: it.querySelectorAll('.opts .opt').length };
  });
  ok(open && open.name === 'Q2' && /Q2: 1/.test(open.say) && /Q2: later/.test(open.say), 'the open question carries its name and what to tell an agent: ' + JSON.stringify(open));
  ok(open && open.acts.length === 0 && open.opts >= 2, 'the open question has its options as text and no control: ' + JSON.stringify(open && open.acts));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (const k of ['1', '2', 'Enter', 'Control+Enter']) await key(page, k);
  await settle(page, 400);
  ok((await queueIds(page)).includes('Q2') && !(await ask('show', 'Q2')).answer, 'no key answers on For you');
  for (const [q, pick] of [['Q2', 2], ['Q1', 1], ['Q3', 1]]) await ask('answer', q, '--pick', pick, '--words', q + ': ' + pick);
  const pill = await until(() => page.$('[data-k="pill-q"]'), 8000);
  ok(!!pill, 'an answer that arrives while a question is open waits behind the updates pill');
  if (pill) await pill.click();
  ok(await until(async () => !(await page.evaluate(() => window.__minions.queue().some((w) => /^Q[123]$/.test(w.id))))), 'the page drops the questions an agent answered');
  const words1 = await ask('owner');
  ok(words1.words.some((w) => w.words === 'Q2: 2'), 'the answer is recorded in the owner\'s words');
  await page.click('[data-k="fold-ans"]');
  await settle(page, 300);
  ok(/Q2: 2/.test(await page.innerText('[data-k="fold-ans-list"]')), 'For you shows under the list what was answered today');
  const waiting = await queueIds(page);
  ok(!waiting.some((id) => /^Q\d+$/.test(id)), 'with the three answered, For you holds no question: ' + waiting.join(' '));

  await goScreen(page, 'w');
  await settle(page, 1200);
  await page.click('[data-k="now-line"]');
  await settle(page, 1200);
  const running = await page.evaluate(() => window.__minions.M().running.map((a) => a.label));
  ok(running.length > 0, 'Who is at work shows running agents: ' + running.join(' '));
  const tileText = await page.textContent('#nowb');
  ok(!/tokens|claude|slot|\bA\d+\b/.test(tileText), 'a tile shows no tokens, model, slots or agent label: ' + tileText.slice(0, 200));
  await shot(page, 'now-tiles');
  if (running.length && !phone) {
    const label = running[0];
    await page.locator('#nowb a').first().click();
    await settle(page, 1500);
    const threadHref = await page.getAttribute('[data-k="t-thread"]', 'href');
    ok(threadHref === 'log/' + label + '?as=text', 'the agent\'s page opens its thread as text: ' + threadHref);
    const briefHref = await page.getAttribute('[data-k="t-brief"]', 'href');
    ok(!!briefHref && /^brief\/B\d+$/.test(briefHref), 'and the brief of the batch it works on: ' + briefHref);
    await shot(page, 'agent');
    const reader = await page.context().newPage();
    const KINDS = ['says', 'does', 'gets', 'ends'];
    const kindCount = (t, k) => (t.match(new RegExp('^' + k + '( · |$)', 'gm')) || []).length;
    const total = (t) => KINDS.reduce((n, k) => n + kindCount(t, k), 0);
    const thread = async () => { await reader.goto(new URL(threadHref, BASE).href); return reader.evaluate(() => document.body.innerText); };
    const first = await thread();
    const api = await (await reader.request.get(new URL('log/' + label + '?as=messages', BASE).href)).json();
    const shownMsgs = api.items.filter((m) => !m.service);
    ok(shownMsgs.length > 10 && ['says', 'does', 'gets'].every((k) => kindCount(first, k) > 0), 'the thread lists the messages of ' + label + ', each kind in a word: ' + shownMsgs.length);
    ok(!first.includes('other · system'), 'service rows are left out of the thread');
    ok(first.includes('does · Bash\nminions brief B2'), 'a does line shows the tool and its command');
    ok(['says', 'does', 'gets'].every((k) => kindCount(first, k) === shownMsgs.filter((m) => m.kind === k).length), 'each message is listed once, under its kind');
    const order = shownMsgs.map((m) => m.line);
    ok(order.every((n, i) => !i || n > order[i - 1]), 'the messages come in the order they were printed');
    await sleep(7000);
    const later = await thread();
    ok(total(later) > total(first), 'the thread grows while the agent works (' + total(first) + ' then ' + total(later) + ' messages)');
    ok(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'the thread does not scroll sideways');
    await reader.screenshot({ path: SHOTS + tag + '-agent-thread.png' });
    const endLine = 'ends · 41 s · 15 in, 4 out · $0.0123\nThe search finds a client by any part of the name.';
    await reader.route('**/log/**', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()) + '\n' + endLine + '\n' });
    });
    ok((await thread()).includes(endLine), 'a result shows as an ends line with its time, tokens and cost');
    await reader.unroute('**/log/**');
    await ask('set', 'runner.worker.output', 'text', '--words', 'plain lines');
    const plain = await until(async () => { const t = await thread(); const ls = t.split('\n').filter(Boolean); return ls.length > 10 && ls.every((l) => l.startsWith('{')) && t; }, 20000);
    ok(!!plain && !KINDS.some((k) => kindCount(plain, k) > 0), 'an agent with a text reader shows its lines as they are');
    await ask('set', 'runner.worker.output', 'claude-stream', '--words', 'a stream again');
    await reader.goto(new URL(briefHref, BASE).href);
    ok((await reader.innerText('body')).includes('# Worker brief'), 'What it was told shows the worker brief');
    await reader.close();
    await page.bringToFront();
    await settle(page, 600);
    await key(page, 'Escape');
    await settle(page, 400);
  }

  const sheetNo = (await ask('list', 'cards', '--column', 'ready')).cards[0].no;
  await page.evaluate((n) => { location.hash = '#/work/-/' + n; }, sheetNo);
  await until(() => page.$('#insp [data-k="t-where"]'));
  ok(!!(await page.$('#insp [data-k="t-ro"]')) && !(await page.$('#insp [data-act="park"], #insp [data-act="totop"], #insp [data-act="edit"]')), 'work opened on Work shows in a sheet that is read only');
  await settle(page, 500); await shot(page, 'work-sheet');
  await key(page, 'Escape');
  await settle(page, 400);

  await goScreen(page, 'w');
  await settle(page, 600);
  const acts = await page.$$eval('#hdr [data-act], #now [data-act], #planmain [data-act]', (x) => [...new Set(x.map((e) => e.dataset.act))].sort());
  console.log(tag + ' work acts: ' + acts.join(' '));
  ok(acts.every((a) => ['engine', 'now', 'palette', 'keys', 'wview', 'wwhy', 'wsugg', 'wclear', 'wsince', 'wdetails', 'planfold', 'plancard', 'closeinsp', 'tcard', 'tdone', 'wplace', 'wtoggle', 'nextall', 'applyb'].includes(a)), 'Work offers no act that changes the board but the engine switch: ' + acts.join(' '));

  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await key(page, 'Shift+P');
  await settle(page, 600);
  ok((await ask('board')).board.engine.on === true, 'Shift P switches nothing');
  await page.click('[data-k="now-engine"]');
  const pause = await confirmText(page);
  ok(/^Pause · /.test(pause) && /nothing new starts/.test(pause), 'the engine switch asks first and names what pausing does: ' + pause);
  ok(/^Cancel/.test(await confirmFocus(page)), 'the question starts on Cancel');
  await confirmNo(page);
  ok((await ask('board')).board.engine.on === true, 'Cancel leaves the engine running');

  const third = (await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no)[2];
  await page.evaluate((n) => { location.hash = '#/work/-/' + n; }, third);
  await until(() => page.$('#insp [data-k="t-where"]'));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (const k of ['t', 'p', 'Alt+ArrowUp']) await key(page, k);
  await settle(page, 600);
  ok((await ask('list', 'cards', '--column', 'ready')).cards.map((c) => c.no).indexOf(third) === 2 && (await ask('show', third)).column === 'ready', 'T, P and Alt Up change nothing');
  await key(page, 'Escape');
  await settle(page, 400);

  await goScreen(page, 'w');
  await settle(page, 600);
  const word = ((await ask('show', third)).title.split(/\s+/).find((w) => w.length > 4) || '').replace(/[^A-Za-z0-9-]/g, '');
  await page.fill('#bsearch', word);
  await settle(page, 400);
  const found = await page.$$eval('#plan-b [data-k^="tc-"]', (x) => x.map((e) => e.textContent));
  ok(found.length >= 1 && found.every((t) => t.toLowerCase().includes(word.toLowerCase())), 'the search for "' + word + '" keeps only matching cards: ' + found.length);
  await page.fill('#bsearch', '');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await settle(page, 300);

  await page.click('[data-k="now-engine"]');
  ok(/^Pause · /.test(await confirmText(page)), 'the engine switch asks before it pauses');
  await confirmYes(page);
  ok(!!(await until(async () => (await ask('board')).board.engine.on === false)), 'a confirmed pause stops the engine');
  ok(!!(await until(() => page.evaluate(() => /Led by the session/.test(document.getElementById('now').textContent)))), 'while the agents finish what they hold, the session leads the board');
  ok(!(await page.$('[data-k="now-engine"]')), 'while a session leads, no engine switch is offered');

  const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
  ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
  console.log(tag + ' demo: ' + pass + ' passed, ' + fail + ' failed');
  if (fails.length) console.log(fails.map((f) => '  - ' + f).join('\n'));
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
