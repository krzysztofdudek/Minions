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
async function shot(page, name) { await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' }); }
async function key(page, k) { await page.keyboard.press(k); await sleep(160); }
async function goScreen(page, letter) { await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await key(page, 'g'); await key(page, letter); await sleep(500); }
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
  if (process.env.TREE) {
    const rowsIn = (key) => page.$$eval('#plan-b [data-k^="tc-' + key + '-"]', (x) => x.map((e) => ({ no: +/(\d+)$/.exec(e.dataset.k)[1], text: e.textContent })));
    const places = () => page.$$eval('#wplaces [data-k^="wp-"]', (x) => x.map((e) => e.dataset.k.slice(3)));
    const expanded = (key) => page.getAttribute('#plan-b [data-k="wt-' + key + '"]', 'aria-expanded');
    await page.evaluate(() => { location.hash = '#/plan?by=release'; });
    await settle(page, 900);
    ok(/^#\/work$/.test(await hash(page)), 'an old address of Plan opens Work: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/series/release:0.1'; });
    await settle(page, 900);
    ok(/^#\/work\/release(%3A|:)0\.1(\?|$)/.test(await hash(page)), 'the old address of a tag opens it on Work: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/work'; });
    await settle(page, 900);
    const ps = await places();
    const releases = ps.filter((k) => /^release:0\.\d+$/.test(k));
    ok(ps.slice(-2).join(' ') === 'all ~notag' && releases.length === 12, 'the places are twelve releases, then All work and the cards with no tag: ' + ps.join(' '));
    await page.click('[data-k="wp-release:0.1"]');
    await settle(page, 900);
    ok(/^#\/work\/release(%3A|:)0\.1/.test(await hash(page)) && !(await page.$('#wlim [data-k="w-x-focus"]')), 'a tap on a release chooses it in the tree, and the line above the list does not repeat it: ' + (await hash(page)));
    const one = await rowsIn('release:0.1');
    ok(one.length > 0 && (await page.$$eval('#plan-b [data-k^="tc-release:0.1-"] .wa', (x) => x.length)) > 0, 'the release lists its cards with their areas: ' + one.length);
    await page.click('[data-k="wp-all"]');
    await settle(page, 600);
    ok(!/#\/work\/release/.test(await hash(page)), 'All work lets the release go: ' + (await hash(page)));
    const before = await expanded('release:0.1');
    await page.click('[data-k="wt-release:0.1"]');
    await settle(page, 600);
    const flipped = await expanded('release:0.1');
    const epicNow = !!(await page.$('#plan-b .tb[data-branch="release:0.1"] [data-branch="epic:paper"]'));
    ok(flipped !== before && epicNow === (flipped === 'true'), 'the arrow of a release with epics shows or hides them: ' + before + ' then ' + flipped);
    await page.click('[data-k="wt-release:0.1"]');
    await settle(page, 600);
    ok((await expanded('release:0.1')) === before, 'and a second tap puts it back as it was: ' + before);
    await page.click('[data-k="wp-all"]');
    await settle(page, 600);
    const doneBefore = await page.getAttribute('[data-k="td-~all"]', 'aria-expanded');
    ok(doneBefore === 'false' && (await page.$$('#plan-b .dn [data-k^="tc-~all-"]')).length === 0, 'the done cards of All work stay folded at first');
    await page.click('[data-k="td-~all"]');
    await settle(page, 600);
    const doneRows = (await page.$$('#plan-b .dn [data-k^="tc-~all-"]')).length;
    ok(doneRows >= 1 && (await page.getAttribute('[data-k="td-~all"]', 'aria-expanded')) === 'true', 'and opens to show them: ' + doneRows);
    await page.click('[data-k="td-~all"]');
    await settle(page, 400);
    await page.click('[data-k="wv-changed"]');
    await settle(page, 900);
    const changed = await page.$$eval('#plan-b .cd[data-chg] [data-k^="tc-"]', (x) => x.map((e) => e.textContent));
    ok(/view=changed/.test(await hash(page)) && /Changed/.test(await page.textContent('#wlim')) && changed.length >= 1, 'the Changed view shows the cards that changed: ' + changed.length + ' ' + (await page.textContent('#wlim')).slice(0, 80));
    ok(await page.$$eval('#plan-b .cd[data-chg]', (x) => x.some((e) => e.dataset.chg.split(' ').includes('new'))), 'the Changed view marks a card filed since as new');
    const step8 = await page.evaluate(() => {
      const e = [...document.querySelectorAll('#plan-b .cd[data-chg] [data-k^="tc-"]')].find((x) => x.textContent.includes('Step 8 of release 0.5:'));
      return e ? e.dataset.k : null;
    });
    // the page records the look when it reloads; the card must change after that and the page must not reload again
    await page.reload();
    await settle(page, 900);
    if (step8) await ask('edit', step8.split('-').pop(), '--plain', 'Step 8 of release 0.5: what the owner typed stays after a reload, a restart and a new tab.', '--words', 'a new tab');
    if (!/view=changed/.test(await hash(page))) await page.click('[data-k="wv-changed"]');
    await settle(page, 1200);
    const reworded = await until(() => page.$('#plan-b .cd[data-chg~="reworded"] [data-k^="tc-"]'), 8000);
    ok(!!reworded, 'the Changed view has a reworded card to tap');
    if (reworded) {
      await reworded.click();
      await settle(page, 900);
      const diff = await until(() => page.$('#insp [data-k="card-diff"]'));
      const dt = diff ? await diff.textContent() : '';
      ok(/−\s*for the owner: Step 8 of release 0\.5: what the owner typed stays on the page after a reload\./.test(dt) && /\+\s*for the owner: Step 8 of release 0\.5: what the owner typed stays after a reload, a restart and a new tab\./.test(dt), 'a tap on a reworded card shows the part before and after: ' + dt);
      await shot(page, 'work-changed');
      if (compact) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
      await settle(page, 600);
    }
    await page.click('[data-k="wv-all"]');
    await settle(page, 600);
    ok(!/view=changed/.test(await hash(page)), 'and All shows every card again: ' + (await hash(page)));
    ok((await page.$$('#plan-b [data-k^="tc-~away-"]')).length === 0 && !(await page.$('#wplaces [data-k="wp-~away"]')), 'no Put away place shows while no card is put away, and All work does not list the dropped ones');
    await page.fill('#bsearch', 'step 13');
    await settle(page, 500);
    const found = await page.$$eval('#plan-b [data-k^="tc-"]', (x) => x.map((e) => e.textContent));
    ok(found.length >= 11 && found.every((t) => /step/i.test(t) && /13/.test(t)), 'the search keeps only matching cards: ' + found.length);
    await page.fill('#bsearch', '');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await settle(page, 400);
    ok(await page.$$eval('#plan-b [data-k^="tc-~all-"] .rel', (x) => x.some((e) => e.textContent.includes(' · '))), 'a card under two releases shows under each, with both paths');
    await page.evaluate(() => { location.hash = '#/work/release:0.9/189'; });
    await settle(page, 900);
    ok(!!(await until(() => page.$('#insp [data-k="t-where"]'))) && /\/189(\?|$)/.test(await hash(page)), 'an address of a card in a place opens its sheet: ' + (await hash(page)));
    if (compact) await page.click('[data-k="insp-back"]'); else await key(page, 'Escape');
    await settle(page, 600);
    ok(!(await page.$('#insp')) && /^#\/work/.test(await hash(page)), 'closing the sheet goes back to Work: ' + (await hash(page)));
    await page.evaluate(() => { location.hash = '#/work'; });
    await settle(page, 900);
    await noScroll(page, 'work tree');
    const wide = await page.evaluate(() => [...document.querySelectorAll('#plan-b .trow, #wplaces .trow')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length);
    ok(wide === 0, 'no row of the tree is wider than the screen: ' + wide);
    await shot(page, 'work-tree');
    if (desktop) {
      const box = await (await page.$('#plan-b')).boundingBox();
      await page.mouse.move(box.x + box.width / 2, Math.max(box.y + 20, Math.min(box.y + box.height / 2, H * 0.6)));
      await settle(page, 300);
      await ask('add', 'A card filed while the owner reads Work', '--c', '[see] it shows', '--tag', 'release:0.1', '--words', 'from chat');
      ok(!!(await until(() => page.$('[data-k="pill-p"]'), 10000)), 'a change while the pointer is on Work waits behind the updates pill');
      ok(!(await page.evaluate(() => /filed while the owner reads/.test(document.getElementById('plan-b').textContent))), 'Work does not move under the pointer');
      await page.mouse.move(5, H - 5);
      await settle(page, 600);
      ok(await until(() => page.evaluate(() => /filed while the owner reads/.test(document.getElementById('plan-b').textContent))), 'leaving Work shows the change');
    }
    const clean = logs.filter((l) => !/ERR_FAILED|net::/.test(l));
    ok(clean.length === 0, 'the console is clean: ' + clean.join(' | '));
    console.log(tag + ' tree: ' + pass + ' passed, ' + fail + ' failed');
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
  await page.click('[data-k="wp-all"]');
  await settle(page, 400);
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
  const dropped = await until(async () => {
    const p = await page.$('[data-k="pill-q"]');
    if (p) await p.click().catch(() => {});
    return !(await page.evaluate(() => window.__minions.queue().some((w) => /^Q[123]$/.test(w.id))));
  }, 15000, 400);
  ok(!!dropped, 'the page drops the questions an agent answered');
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
    await ask('set', 'runner.worker.output', 't3-json', '--words', 'a T3 reader for the result');
    const endLine = '{"status":"completed","reply":"The search finds a client by any part of the name."}';
    await reader.route('**/log/**', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()) + '\n' + endLine + '\n' });
    });
    ok((await thread()).includes('The search finds a client by any part of the name.'), 'a result shows as an ends line with its reply');
    await reader.unroute('**/log/**');
    await ask('set', 'runner.worker.output', 'text', '--words', 'plain lines');
    const plain = await until(async () => { const t = await thread(); const ls = t.split('\n').filter(Boolean); return ls.length > 10 && ls.every((l) => l.startsWith('{')) && t; }, 20000);
    ok(!!plain && !KINDS.some((k) => kindCount(plain, k) > 0), 'an agent with a text reader shows its lines as they are');
    await ask('set', 'runner.worker.output', 't3-json', '--words', 'a T3 reader again');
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
  await page.click('[data-k="wp-all"]');
  await settle(page, 400);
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
