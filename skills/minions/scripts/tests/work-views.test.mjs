import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, commitFile, parts, SCRIPT, stopServer, track, until } from './helpers.mjs';
import { append } from '../lib/store.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';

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

// looked: when the page was last on the owner's screen, which the browser keeps (spec 4.1)
async function open(url, width, height, looked) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
  if (looked) await context.addInitScript((at) => localStorage.setItem('minions:onscreen:' + location.pathname, String(at)), looked);
  return { browser, context, page: await context.newPage() };
}

async function work(page, url, rest = '') {
  await page.goto(url + '#/work' + rest);
  await page.waitForSelector('#plan-b .tree, #plan-b .empty');
}

const text = async (page, sel) => (await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.isConnected && el.getClientRects().length ? el.innerText.replace(/\s+/g, ' ').trim() : null; }, sel)).jsonValue();
const rows = (page) => page.$$eval('#plan-b [data-act="tcard"]', (l) => l.map((b) => Number(b.dataset.arg.split('|').pop())).sort((a, b) => a - b));
const hash = (page, want) => page.waitForFunction((w) => location.hash === w, want).catch(async () => { throw new Error(`the address is ${await page.evaluate(() => location.hash)}, not ${want}`); });

function lands(e, no) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = out.match(/^B\d+ open: .* · (.+)$/m)[1];
  const label = out.match(/^(B\d+) open/m)[1];
  commitFile(wt, `c${no}.txt`, `${no}\n`, `${no}: done`);
  e.ok(['report', label, '--done', 'all'], { cwd: wt });
  e.ok(['land', label]);
}

// A release whose branch release:1 › feature:a › part:a1 holds one card, a feature with cards that wait on card 1, on the owner and
// on someone outside, an idea nobody took in, 45 cards of one kind, and a second release; after the owner last looked a card is
// filed, one reworded, one moved, one dropped, one done and one came back.
async function world(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['tag', 'release:1', '--title', 'One', '--words', 'w']);
  e.ok(['tag', 'feature:a', '--parent', 'release:1', '--title', 'Invoices', '--words', 'w']);
  e.ok(['tag', 'part:a1', '--parent', 'feature:a', '--title', 'Printing', '--words', 'w']);
  e.ok(['tag', 'feature:b', '--parent', 'release:1', '--title', 'Mail', '--words', 'w']);
  e.ok(['tag', 'release:2', '--title', 'Two', '--words', 'w']);
  const add = (title, ...flags) => e.ok(['add', title, '--c', '[run] green', ...flags, '--words', 'w']);
  add('Print invoices', '--tag', 'part:a1', '--area', 'print', '--ref', 'jira:INV-1');
  for (const t of ['Mail invoices', 'Mail receipts', 'Mail reminders']) add(t, '--tag', 'feature:b', '--after', '1');
  add('Pay by card', '--tag', 'feature:b', '--area', 'pay');
  add('Bank export', '--tag', 'feature:b');
  e.ok(['add', 'Dark mode', '--plain', 'Dark mode for the mails', '--c', '[see] it is dark', '--tag', 'feature:b']);
  add('Export to PDF', '--tag', 'feature:a');
  add('Ship notes', '--tag', 'release:2');
  add('Old export', '--tag', 'release:2');
  add('Mail statements', '--tag', 'feature:b', '--after', '1');
  add('Fix totals', '--tag', 'release:2');
  const file = path.join(e.base, 'bulk.json');
  fs.writeFileSync(file, JSON.stringify({ cards: Array.from({ length: 45 }, (_, i) => ({ title: `Bulk step ${i + 1}`, c: ['[run] green'], tags: ['feature:b'] })) }));
  e.ok(['add', '--file', file, '--words', 'the bulk']);
  e.ok(['ask', 'Which card brand comes first?', ...parts({ blocks: '5' }), '--words', 'w']);
  e.ok(['ask', 'Which file does the bank take?', '--to', 'outside', '--who', 'the bank', '--default', 'CSV', '--blocks', '6']);
  const back = e.ok(['dispatch', '12']).match(/^(B\d+) open/m)[1];
  await new Promise((r) => setTimeout(r, 1100));
  const looked = Date.now();
  add('Fresh idea', '--tag', 'release:2');
  e.ok(['edit', '8', '--plain', 'One PDF for every invoice', '--words', 'w']);
  e.ok(['edit', '4', '--after', 'none', '--words', 'w']);
  e.ok(['drop', '10', '--why', 'not needed', '--words', 'w']);
  lands(e, 9);
  const id = e.events().find((x) => x.do === 'batch.open' && `B${x.no}` === back).id;
  append(e.dir, 'tester', [{ do: 'batch.fail', batch: id, kind: 'red', detail: 'the check was red' }]);
  return { looked };
}

test('Work: a focus picks one place and keeps the whole tree with the path above it, holds on Work and Rules, and never reaches For you; the field offers a branch to focus on', { skip }, withEnv({}, async (e) => {
  await world(e);
  e.ok(['decide', 'Print in grey', '--scope', 'tag:part:a1', '--words', 'w']);
  e.ok(['decide', 'Mail in plain text', '--scope', 'tag:feature:b', '--words', 'w']);
  e.ok(['decide', 'Ship one release at a time', '--scope', 'tag:release:1', '--words', 'w']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    const turnBefore = await page.evaluate(() => window.__minions.queue().map((w) => w.id).join(' '));
    await work(page, url, '/feature:a');
    const roots = await page.$$eval('#wplaces > .tb', (l) => l.map((x) => x.dataset.branch));
    assert.ok(roots.includes('~all') && roots.includes('release:2'), `a focus keeps the whole tree: ${roots}`);
    assert.equal(await page.$eval('#wplaces [aria-current="true"]', (b) => b.dataset.arg), 'feature:a', 'the picked place is marked in the tree');
    assert.equal(await text(page, '.wcrumb'), 'release:1 › feature:a');
    assert.equal((await text(page, '#hdr .kicker')).toLowerCase(), 'all work › release:1 ›');
    assert.equal(await text(page, '#h1'), 'feature:a');
    await page.click('[data-k="nav-rules"]');
    await hash(page, '#/rules/feature:a');
    assert.match(await text(page, '#hdr .kicker'), /^all rules › release:1 ›/i);
    await page.waitForSelector('[data-act="rfold"]');
    assert.doesNotMatch(await text(page, '#app'), /feature:b|Mail in plain text/);
    await page.click('[data-act="rfold"]');
    await page.click('[data-act="rbranch"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-act="rrule"]').length >= 2);
    const ruleTexts = (await page.$$eval('[data-act="rrule"]', (l) => l.map((b) => b.innerText))).join(' | ');
    assert.match(ruleTexts, /Print in grey/);
    assert.match(ruleTexts, /Ship one release at a time/);
    assert.doesNotMatch(ruleTexts, /Mail in plain text/);
    await page.click('[data-k="nav-turn"]');
    await page.waitForFunction(() => location.hash.startsWith('#/turn'));
    assert.equal(await page.evaluate(() => window.__minions.queue().map((w) => w.id).join(' ')), turnBefore, 'For you shows the whole board');
    assert.doesNotMatch(await text(page, '#hdr'), /feature:a/);
    await page.click('[data-k="nav-work"]');
    await hash(page, '#/work/feature:a');
    assert.equal(await page.$$eval('[data-k="w-x-focus"]', (l) => l.length), 0, 'the place chosen in the tree is not repeated above the list');
    await page.click('[data-k="wp-all"]');
    await hash(page, '#/work');
    await page.fill('#bsearch', 'part');
    await page.click('[data-k="ws-branch-part:a1"]');
    await hash(page, '#/work/part:a1');
    assert.deepEqual(await rows(page), [1]);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Work: Waiting holds the work taken in that does not move and what is the owner\'s, one toggle per reason, names the card that holds three others, and leaves out an idea nobody took in', { skip }, withEnv({}, async (e) => {
  await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    await page.click('[data-k="wv-waiting"]');
    await hash(page, '#/work?view=waiting');
    await page.waitForSelector('[data-k="ww-owner"]');
    assert.deepEqual(await rows(page), [2, 3, 5, 6, 11]);
    assert.equal(await text(page, '[data-k="wv-waiting"]'), 'Waiting 5');
    assert.deepEqual(await page.$$eval('.wwhy button', (l) => l.map((b) => b.innerText.replace(/\s+/g, ' ').trim())), ['on you 1', 'on another card 3', 'on a free slot 0', 'on someone outside 1']);
    assert.equal(await text(page, '[data-k="w-lim"]'), 'Waiting card 1 holds 3 others 5 cards Clear');
    await page.click('[data-k="ww-owner"]');
    await hash(page, '#/work?view=waiting&reason=owner');
    assert.deepEqual(await rows(page), [5]);
    await page.click('[data-k="ww-outside"]');
    await hash(page, '#/work?view=waiting&reason=owner,outside');
    assert.deepEqual(await rows(page), [5, 6]);
    assert.equal(await text(page, '[data-k="w-lim"]'), 'Waiting on you or on someone outside card 1 holds 3 others 2 cards Clear');
    await page.click('[data-k="w-holder"]');
    await hash(page, '#/work/-/1?view=waiting&reason=owner,outside');
    await page.click('[data-k="w-clear"]');
    await page.waitForFunction(() => !location.hash.includes('view='));
    assert.equal(await page.evaluate(() => window.__minions.S.wv), 'all');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Work: Changed counts from when the page was last on the screen, or from the start of today when asked, shows what was done, filed, reworded, moved, dropped or came back, and records nothing', { skip }, withEnv({}, async (e) => {
  const { looked } = await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900, looked);
  try {
    const before = e.events().length;
    await work(page, url, '?view=changed');
    // a moment that no page holds yet shows the board held, marked as being rebuilt: the rows are read once the moment is answered from its own state
    await until('the changed cards of the moment are shown', async () => JSON.stringify(await rows(page)) === JSON.stringify([4, 8, 9, 10, 12, 58]));
    assert.deepEqual(await rows(page), [4, 8, 9, 10, 12, 58]);
    const marks = await page.$$eval('#plan-b .cd.chg', (l) => Object.fromEntries(l.map((x) => [x.querySelector('.no').textContent, [...x.querySelectorAll('.pchg')].map((m) => m.textContent).join(' ')])));
    assert.match(marks[58], /^new/);
    assert.match(marks[8], /^reworded/);
    assert.match(marks[4], /^moved/);
    assert.match(marks[10], /dropped/);
    assert.match(marks[9], /done/);
    assert.match(marks[12], /came back/);
    assert.match(await text(page, '[data-k="w-lim"]'), /^Changed since you last looked, at \d\d:\d\d Count from the start of today 6 cards Clear$/);
    await page.click('[data-k="w-since"]');
    await hash(page, '#/work?view=changed&since=today');
    await page.waitForFunction(() => /start of today/.test(document.querySelector('[data-k="w-lim"]')?.innerText || '') && document.querySelector('[data-k="w-hits"]')?.innerText !== '6 cards');
    const today = await text(page, '[data-k="w-lim"]');
    assert.match(today, /^Changed since the start of today Count from when you last looked \d+ cards Clear$/);
    assert.ok(Number(today.match(/(\d+) cards/)[1]) > 50, today);
    await page.reload();
    await page.waitForSelector('#plan-b .tree');
    assert.equal(await page.evaluate(() => window.__minions.S.sinceToday), true, 'the address keeps the start of today');
    await page.waitForTimeout(1500);
    assert.equal(e.events().length, before, 'the board records nothing for Changed');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Work: one field finds a card by number, words and ticket, done cards too, and offers the area, the ticket and the branch; Rules offers the kind of agent', { skip }, withEnv({}, async (e) => {
  await world(e);
  e.ok(['decide', 'Reviewers read every printed invoice', '--scope', 'area:print', '--scope', 'reviewer', '--words', 'czytajcie']);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await work(page, url);
    await page.fill('#bsearch', '9');
    await page.waitForFunction(() => location.hash === '#/work?q=9');
    await page.waitForFunction(() => document.querySelector('#plan-b [data-k="tc-~all-9"]'));
    assert.ok((await rows(page)).includes(9), 'a done card is found by its number');
    await page.fill('#bsearch', 'INV-1');
    await page.waitForFunction(() => document.querySelectorAll('#plan-b [data-act="tcard"]').length === 1);
    assert.deepEqual(await rows(page), [1]);
    await page.fill('#bsearch', 'mail reminders');
    await page.waitForFunction(() => document.querySelectorAll('#plan-b [data-act="tcard"]').length === 1);
    assert.deepEqual(await rows(page), [4]);
    await page.fill('#bsearch', 'pri');
    await page.click('[data-k="ws-area-print"]');
    await hash(page, '#/work?area=print');
    assert.equal(await text(page, '[data-k="w-lim"]'), 'Area print × 1 card Clear');
    await page.fill('#bsearch', 'jira');
    await page.click('[data-k="ws-ref-jira:INV-1"]');
    await hash(page, '#/work?area=print&ref=jira%3AINV-1');
    assert.deepEqual(await rows(page), [1]);
    await page.goto(url + '#/rules');
    await page.waitForSelector('#rsearch');
    await page.fill('#rsearch', 'review');
    await page.waitForSelector('[data-k="rs-kind-reviewer"]');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Work: a limited tree shows only branches with a match, joins a chain of single matches into one row, opens by itself up to forty matching cards and stays closed above that, and the address holds all of it', { skip }, withEnv({}, async (e) => {
  await world(e);
  const { child, url } = await serve(e);
  const { browser, context, page } = await open(url, 1440, 900);
  try {
    await work(page, url, '?q=Print');
    const rowsOf = await page.$$eval('#wplaces .tb', (l) => l.map((x) => [x.dataset.branch, x.dataset.joined || '']));
    assert.deepEqual(rowsOf.find(([b]) => b === 'release:1'), ['release:1', 'release:1 feature:a part:a1'], `the matching chain shares one row: ${JSON.stringify(rowsOf)}`);
    assert.ok(!rowsOf.some(([b]) => b === 'release:2'), 'a branch with no match stays out');
    assert.deepEqual(await rows(page), [1]);
    await work(page, url, '?q=Pay');
    assert.ok(await page.$('#wplaces .tb.open[data-branch="release:1"]'), 'a branch that matches opens by itself up to forty cards');
    await page.click('[data-k="wt-feature:b"]');
    await page.waitForFunction(() => !document.querySelector('#wplaces .tb.open[data-branch="release:1"]'), null, { timeout: 5000 });
    await work(page, url, '?q=Bulk');
    assert.equal(await text(page, '[data-k="w-hits"]'), '45 cards');
    assert.equal(await page.$('#wplaces .tb.open'), null, 'above forty matching cards no branch opens by itself');
    await work(page, url, '/release:1?view=waiting&reason=card&q=mail');
    await page.click('[data-k="tc-release:1-3"]');
    await hash(page, '#/work/release:1/3?view=waiting&reason=card&q=mail');
    const address = await page.evaluate(() => location.href);
    const shown = { rows: await rows(page), line: await text(page, '[data-k="w-lim"]'), title: await text(page, '#insp-title') };
    const other = await context.newPage();
    await other.goto(address);
    await other.waitForSelector('#insp-title');
    assert.deepEqual({ rows: await rows(other), line: await text(other, '[data-k="w-lim"]'), title: await text(other, '#insp-title') }, shown);
    assert.equal(shown.line, 'Waiting on another card card 1 holds 3 others “mail” × 3 cards Clear');
    await other.click('[data-k="w-clear"]');
    await hash(other, '#/work/-/3');
    await work(other, url, '/feature:gone');
    assert.equal(await text(other, '[data-k="focus-gone"]'), 'The branch feature:gone is gone. Showing everything.');
    assert.ok((await other.$$eval('#plan-b .tree > .tb', (l) => l.map((x) => x.dataset.branch))).includes('release:2'));
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
