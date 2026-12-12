import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, git, commitFile, parts, SCRIPT, stopServer, track } from './helpers.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';

const LOOK = 'https://example.com/two-sketches';
const PR = 'https://forge.example/pull/7';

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

// one board that holds every kind of thing waiting on the owner, one put off and one answered today
function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  e.ok(['add', 'Number the invoices', '--c', '[run] green', '--plain', 'Each invoice gets its own number.', '--words', 'number them']);
  e.ok(['dispatch', '1']);
  const batch = e.json(['show', 'B1']);
  commitFile(batch.worktree, 'numbers.txt', '1\n', '1: numbers');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', PR], { cwd: batch.worktree });
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { cwd: batch.worktree });
  e.ok(['add', 'Send the invoice by e-mail', '--c', '[see] it arrives', '--words', 'send it']);
  e.ok(['ask', 'Which mail service sends the invoices, and how should the sender read in the customer\'s inbox when it arrives?',
    '--context', 'Invoices go out by e-mail. The customer sees the sender first, and a strange sender ends in the spam folder more often than a known one.',
    '--option', 'the built-in service => they go out at once, from an address of the service',
    '--option', 'the firm\'s own mail server => they come from the firm\'s own address, after its administrator opens the server to the shop',
    '--recommend', '2', '--because', 'customers trust the firm\'s own address and open its mail', '--blocks', '2', '--look', LOOK]);
  e.ok(['add', 'The header reads like paper', '--c', '[owner] the header reads like the paper invoice', '--done', '--words', 'check the header']);
  e.ok(['ask', 'Does the header read like the paper invoice?', '--context', 'The header was rebuilt from the paper invoice; only you can say it reads the same.',
    '--option', 'it does => the card is done', '--option', 'it does not => it goes back to be put right', '--act', '1 tick 3', '--act', '2 return 3', '--recommend', '1', '--because', 'it matches the scan line by line', '--nothing-waits', '--card', '3']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  e.ok(['add', 'Sign the contract with the printer', '--for', 'owner', '--c', '[owner] signed', '--words', 'I sign it myself']);
  e.ok(['add', 'Print the receipt', '--c', '[run] it prints', '--words', 'print it']);
  e.ok(['ask', 'Which colour should the logo be?', ...parts({})]);
  e.ok(['later', 'Q3', '--words', 'not this week']);
  e.ok(['ask', 'Monthly or weekly reminders?', ...parts({ options: ['monthly', 'weekly'] })]);
  e.ok(['answer', 'Q4', 'weekly', '--pick', '2', '--words', 'Q4: 2, weekly is enough']);
}

async function open(url, width, height) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
  const page = await context.newPage();
  context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  return { browser, page };
}

async function turn(page, url, id) {
  await page.goto(url + '#/turn' + (id ? '/' + encodeURIComponent(id) : ''));
  await page.waitForSelector('.fi.open .stage, .empty-turn');
  if (id) await page.waitForFunction((i) => location.hash === '#/turn/' + encodeURIComponent(i) && !!document.querySelector('.fi.open[data-id="' + CSS.escape(i) + '"] .stage'), id);
}

// read only an element that is drawn: a redraw after the address changed can leave a detached node, whose innerText has no layout
const text = async (page, sel) => (await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.isConnected && el.getClientRects().length ? el.innerText.replace(/\s+/g, ' ').trim() : null; }, sel)).jsonValue();

// every element of the open item shows all of its text, and nothing on the page reaches past the right edge of the window
function measured(page) {
  return page.evaluate(() => {
    const cut = [];
    for (const el of document.querySelectorAll('.fi.open .stage, .fi.open .stage *')) {
      const s = getComputedStyle(el);
      if (s.display === 'none') continue;
      if ((s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) || (s.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1) || s.webkitLineClamp !== 'none' || s.textOverflow === 'ellipsis') cut.push(el.className || el.tagName);
    }
    const wide = [...document.querySelectorAll('#app *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.right > innerWidth + 0.5; }).map((el) => el.className || el.tagName);
    return { cut, wide, scroll: document.scrollingElement.scrollWidth - innerWidth };
  });
}

test('For you at 390 px shows a question whole, its options as text and how to answer it to an agent; nothing is cut or wider than 320 px', { skip }, withEnv({}, async (e) => {
  board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 390, 844);
  try {
    await turn(page, url, 'Q1');
    assert.equal(await text(page, '.fi.open [data-k="st-name"]'), 'Q1');
    assert.match(await text(page, '.fi.open .st-meta'), /^Q1 QUESTION asked by .+ 1 card waits$/);
    assert.equal(await text(page, '.fi.open .qlook'), LOOK);
    assert.equal(await page.$eval('.fi.open .qlook a', (a) => a.href), LOOK);
    assert.equal(await text(page, '#stage-title'), 'Which mail service sends the invoices, and how should the sender read in the customer\'s inbox when it arrives?');
    assert.match(await text(page, '.fi.open [data-k="ctx"]'), /^Invoices go out by e-mail\. .* than a known one\.$/);
    const opts = await page.$$eval('.fi.open .opt', (l) => l.map((o) => ({ text: o.innerText.replace(/\s+/g, ' ').trim(), rec: o.classList.contains('rec'), tag: o.tagName, cursor: getComputedStyle(o).cursor, button: !!o.querySelector('button, a, input') })));
    assert.deepEqual(opts.map((o) => o.text), [
      '1 the built-in service they go out at once, from an address of the service',
      '2 the firm\'s own mail serverrecommended they come from the firm\'s own address, after its administrator opens the server to the shop Recommended because customers trust the firm\'s own address and open its mail',
    ]);
    assert.deepEqual(opts.map((o) => [o.rec, o.tag, o.cursor, o.button]), [[false, 'LI', 'auto', false], [true, 'LI', 'auto', false]]);
    assert.equal(await text(page, '.fi.open [data-k="mean"]'), 'Meanwhile. Until you answer, card 2 waits.');
    assert.equal(await text(page, '.fi.open [data-k="say"]'), 'TO ANSWER, TELL AN AGENT Q1: 1 Q1: 2 or your own words after Q1:. To put it off: Q1: later.');
    const at390 = await measured(page);
    assert.deepEqual(at390, { cut: [], wide: [], scroll: 0 });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(300);
    const at320 = await measured(page);
    assert.deepEqual(at320, { cut: [], wide: [], scroll: 0 });
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('For you says what can be said for a tick, an idea, his own task, a pull request to merge and the engine that is off; pressing every control records nothing', { skip }, withEnv({}, async (e) => {
  board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    const says = {
      Q2: ['3', 'YOUR TICK', 'TO ANSWER, TELL AN AGENT 3: tick the card is done; 3: back <what is wrong> the card returns to a worker with your words; 3: later it waits until you can look.'],
      'idea-4': ['4', 'IDEA', 'TO ANSWER, TELL AN AGENT 4: accept it goes into the work that is ready to start; 4: put away nobody works on it until you bring it back; 4: drop it leaves the board.'],
      'task-5': ['5', 'YOUR TASK', 'TO ANSWER, TELL AN AGENT 5: done you did it; the cards that wait for it go on; 5: not mine the card is dropped; 5: later it waits until you can do it.'],
      'merge-B1': ['B1', 'TO MERGE', 'WHAT YOU DO Merge pull request #7 on its page. The board lands the work when it sees the merge. To put it off: B1: later.'],
      'stop-engine': ['engine', 'WORK STOPPED', 'TO ANSWER, TELL AN AGENT turn the engine on new work starts again.'],
    };
    for (const [id, [name, kind, say]] of Object.entries(says)) {
      await turn(page, url, id);
      assert.equal(await text(page, '.fi.open [data-k="st-name"]'), name, id);
      assert.equal(await text(page, '.fi.open .st-meta .kind'), kind, id);
      assert.equal(await text(page, '.fi.open [data-k="say"]'), say, id);
    }
    assert.equal(await page.$eval('.fi.open [data-k="say"] a', (a) => a.href).catch(() => null), null);
    await turn(page, url, 'merge-B1');
    assert.equal(await page.$eval('.fi.open [data-k="say-pr"]', (a) => a.href), PR);
    assert.equal(await text(page, '.fi.open #stage-title'), 'Each invoice gets its own number.', 'the title is the line for him of the work it brings');
    assert.equal(await text(page, '.fi.open [data-k="told"]'), 'A pull request is ready for you to merge. It brings: Each invoice gets its own number.');
    assert.doesNotMatch(await text(page, '.fi.open .stage'), /\bB1 \(|card 1\b|Card 1\b/, 'the stage names no batch or card number');
    const before = e.events().length;
    const ids = await page.evaluate(() => window.__minions.queue().map((w) => w.id));
    assert.deepEqual(ids.slice().sort(), ['Q1', 'Q2', 'idea-4', 'merge-B1', 'stop-engine', 'task-5']);
    let pressed = 0;
    for (const id of ids) {
      await turn(page, url, id);
      const n = await page.$$eval('#hdr :is(a, button, summary), #body :is(a, button, summary, input, textarea, select, [data-act], [role="button"])', (l) => l.length);
      for (let i = 0; i < n; i++) {
        await turn(page, url, id);
        await page.$$eval('#body .ffold[aria-expanded="false"]', (l) => l.forEach((b) => b.click()));
        const controls = await page.$$('#hdr :is(a, button, summary), #body :is(a, button, summary, input, textarea, select, [data-act], [role="button"])');
        if (!controls[i]) continue;
        await controls[i].click({ noWaitAfter: true, force: true }).catch(() => {});
        pressed++;
        await page.waitForTimeout(80);
        await page.keyboard.press('Escape');
      }
    }
    assert.ok(pressed > 30, `pressed ${pressed} controls`);
    await page.waitForTimeout(1500);
    assert.equal(e.events().length, before, 'the record holds the same number of events');
    assert.equal(await page.$$eval('#body :is(textarea, input, select, [role="radio"], .choice)', (l) => l.length), 0);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('a focus, a view or words set on the other screens change nothing on For you, and its count in the menu is the count of the whole board', { skip }, withEnv({}, async (e) => {
  board(e);
  e.ok(['add', 'Pay by card', '--c', '[run] it pays', '--tag', 'release:1', '--area', 'pay', '--words', 'pay by card']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    const shown = async () => {
      await turn(page, url);
      return {
        rows: await page.$$eval('#body .flist[data-list="queue"] > .fi', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim())),
        count: await text(page, '#rail [data-k="nav-turn"] .badge'),
        title: await text(page, '#h1'),
      };
    };
    const whole = await shown();
    const st = await (await fetch(url + 'state')).json();
    assert.equal(whole.rows.length, st.waiting.length + st.own.length + 1);
    assert.equal(whole.count, String(whole.rows.length));
    assert.equal(whole.title, `${whole.rows.length} decisions wait`);
    await page.goto(url + '#/plan/' + encodeURIComponent('release:1'));
    await page.waitForTimeout(500);
    await page.goto(url + '#/board');
    await page.waitForSelector('#bsearch');
    await page.fill('#bsearch', 'Pay');
    await page.goto(url + '#/work/release:1?view=waiting&reason=owner&area=pay&q=Pay');
    await page.waitForSelector('#wlim');
    await page.goto(url + '#/rules');
    await page.waitForTimeout(500);
    assert.deepEqual(await shown(), whole);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('what was answered today stands under the list with the owner\'s words as recorded and what they became', { skip }, withEnv({}, async (e) => {
  board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await turn(page, url);
    const fold = await text(page, '[data-k="fold-ans"]');
    assert.match(fold, /^› \d+ answered today, as agents recorded them$/);
    await page.click('[data-k="fold-ans"]');
    const rows = await page.$$eval('[data-k="fold-ans-list"] li', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    const said = rows.find((r) => r.startsWith('“Q4: 2, weekly is enough”'));
    assert.ok(said, rows.join('\n'));
    assert.match(said, /^“Q4: 2, weekly is enough” Q4 answered: weekly relayed by lead · \d\d:\d\d$/);
    assert.ok(rows.some((r) => /^“send it” card 2 filed: Send the invoice by e-mail relayed by lead · /.test(r)), rows.join('\n'));
    await page.click('[data-k="fold-off"]');
    assert.match(await text(page, '[data-k="fold-off-list"]'), /^Q3 Which colour should the logo be\? Until \d{4}-\d\d-\d\d · your words: “not this week” · to bring it back, tell an agent Q3: now$/);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
