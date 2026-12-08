import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, commitFile, SCRIPT, stopServer, track, until } from './helpers.mjs';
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
  return { browser, page: await context.newPage() };
}

async function rules(page, url, rest = '') {
  await page.goto(url + '#/rules' + rest);
  await page.waitForSelector('#rules-b .tree, #rules-b .empty');
}

const text = async (page, sel) => (await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.isConnected && el.getClientRects().length ? el.innerText.replace(/\s+/g, ' ').trim() : null; }, sel)).jsonValue();
const shownRules = (page) => page.$$eval('#rules-b .ru', (l) => l.map((x) => x.dataset.rule));
const chips = (page, sel) => page.$eval(sel, (x) => [...x.querySelectorAll(':scope > .rw .rmeta > *')].map((c) => c.innerText.trim()));

function lands(e, no) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = out.match(/^B\d+ open: .* · (.+)$/m)[1];
  const label = out.match(/^(B\d+) open/m)[1];
  commitFile(wt, `c${no}.txt`, `${no}\n`, `${no}: done`);
  e.ok(['report', label, '--done', 'all'], { cwd: wt });
  e.ok(['land', label]);
}

const LEAD = { env: { MINIONS_BY: 'lead' } };

// A release with a feature and a part under it, a second feature, a release that closes, and rules on each place a rule can hang:
// a boundary, everywhere, a tag with an area and a kind of agent, a tag, a tag over a lower one, a card, an area nobody is in,
// a card that gets done, a tag that closes, and, after the owner last looked, an area narrowed by the lead and a new rule of the lead.
async function world(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['tag', 'release:1', '--title', 'First', '--words', 'w']);
  e.ok(['tag', 'feature:a', '--parent', 'release:1', '--title', 'Invoices', '--words', 'w']);
  e.ok(['tag', 'part:a1', '--parent', 'feature:a', '--title', 'Printing', '--words', 'w']);
  e.ok(['tag', 'feature:b', '--parent', 'release:1', '--title', 'Mail', '--words', 'w']);
  e.ok(['tag', 'release:3', '--title', 'Third', '--c', '[see] it ships', '--words', 'w']);
  const cards = [];
  for (let i = 1; i <= 4; i++) cards.push({ title: `invoice print ${i}`, c: ['[run] green'], tags: ['feature:a'], area: 'print' });
  for (let i = 5; i <= 8; i++) cards.push({ title: `part step ${i}`, c: ['[run] green'], tags: ['part:a1'], area: 'pay' });
  cards.push({ title: 'mail step 9', c: ['[run] green'], tags: ['feature:b'] });
  cards.push({ title: 'loose step 10', c: ['[run] green'], tags: [] });
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify({ cards }));
  e.ok(['add', '--file', file, '--words', 'the plan']);
  e.ok(['decide', 'Never touch the payments', '--boundary', '--scope', 'all', '--words', 'never the payments']);
  e.ok(['decide', 'Everything stays in English', '--scope', 'all', '--words', 'English everywhere']);
  e.ok(['decide', 'Reviewers read every printed invoice', '--scope', 'tag:feature:a', '--scope', 'area:print', '--scope', 'reviewer', '--words', 'czytajcie wydruki']);
  e.ok(['decide', 'Parts are drawn small', '--scope', 'tag:part:a1'], LEAD);
  e.ok(['decide', 'Every part of the release is drawn large', '--scope', 'tag:release:1', '--over', 'D4', '--words', 'duże']);
  e.ok(['decide', 'Card six keeps its old name', '--scope', 'card:6', '--words', 'stara nazwa']);
  e.ok(['decide', 'Fonts are embedded', '--scope', 'area:fonts'], LEAD);
  e.ok(['decide', 'Card nine waits for the font', '--scope', 'card:9'], LEAD);
  e.ok(['decide', 'Release three ships on Friday', '--scope', 'tag:release:3', '--words', 'w piątek']);
  e.ok(['decide', 'Payment pages stay short', '--scope', 'area:pay', '--words', 'krótko']);
  lands(e, 9);
  e.ok(['tag', 'release:3', '--close', '--words', 'zamknij']);
  const work = e.ok(['dispatch', '6']).match(/^(B\d+) open/m)[1];
  const id = e.events().find((x) => x.do === 'batch.open' && `B${x.no}` === work).id;
  append(e.dir, 'tester', [{ do: 'agent.start', no: NEXT, role: 'worker', ref: id, runner: 'test', pid: process.pid, attempt: 1 }]);
  await new Promise((r) => setTimeout(r, 1100));
  const looked = Date.now();
  e.ok(['narrow', 'D10', '--scope', 'area:pay/checkout'], LEAD);
  e.ok(['decide', 'Feature b keeps its menu', '--scope', 'tag:feature:b'], LEAD);
  return looked;
}

test('Rules: a rule with a tag, an area and a kind of agent stands on its branch with the area and the kind named; a rule of a card only under + n on single cards of its branch; a rule whose card is done or whose tag closed only under the ended ones', { skip }, withEnv({}, async (e) => {
  const looked = await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900, looked);
  try {
    await rules(page, url);
    assert.deepEqual(await page.$$eval('#rules-b .sechd .lbl', (l) => l.map((x) => x.innerText.trim().toLowerCase())), ['boundaries', 'parts of the product', 'the tree of work']);
    assert.equal(await page.$eval('[data-rfold="~ev"]', (x) => x.classList.contains('open')), true, 'Everywhere starts open');
    assert.deepEqual(await page.$$eval('[data-rfold="~ev"] .ru', (l) => l.map((x) => x.dataset.rule)), ['D2']);
    assert.equal(await page.$$eval('#rules-b .tree > .tb[data-rbranch]', (l) => l.map((x) => x.dataset.rbranch).join(' ')), 'release:1');
    assert.match(await text(page, '[data-k="rb-release:1"]'), /release:1 First 1 here · 4 below/);
    await page.click('[data-k="rb-release:1"]');
    await page.click('[data-k="rb-feature:a"]');
    await page.waitForSelector('[data-rbranch="feature:a"] > .kids > .ru[data-rule="D3"]');
    const c3 = await chips(page, '[data-rbranch="feature:a"] > .kids > .ru[data-rule="D3"]');
    assert.ok(c3.includes('reviewers only') && c3.includes('area print'), `the rule names its kind and area: ${c3}`);
    await page.click('[data-k="rb-part:a1"]');
    const line = '[data-rbranch="part:a1"] > .kids > [data-k="rf-c:part:a1"]';
    assert.equal(await text(page, line), '+ 1 on single cards · show');
    assert.equal(await page.$$eval('#rules-b .ru[data-rule="D6"]', (l) => l.length), 0, 'a rule of a card is folded');
    await page.click(line);
    await page.waitForSelector('[data-rbranch="part:a1"] .ru[data-rule="D6"]');
    assert.match(await text(page, '[data-rbranch="part:a1"] .ru[data-rule="D6"] .rt'), /^card 6 · Card six keeps its old name$/);
    assert.equal(await page.$$eval('#rules-b .ru[data-rule="D6"]', (l) => l.length), 1, 'and stands nowhere else');
    const ended = '[data-k="rf-ended"]';
    assert.equal(await text(page, ended), '2 ended with their card or branch · show');
    assert.deepEqual((await shownRules(page)).filter((l) => ['D8', 'D9'].includes(l)), [], 'an ended rule stands in no branch');
    await page.click(ended);
    await page.waitForSelector('[data-k="r-ended"] .ru');
    assert.deepEqual(await page.$$eval('[data-k="r-ended"] .ru', (l) => l.map((x) => x.dataset.rule)), ['D8', 'D9']);
    assert.match(await text(page, '[data-k="r-ended"] .ru[data-rule="D8"] .rc'), /^ended: card 9 is done$/);
    assert.match(await text(page, '[data-k="r-ended"] .ru[data-rule="D9"] .rc'), /^ended: release:3 closed$/);
    for (const l of ['D8', 'D9']) assert.equal(await page.$$eval(`#rules-b .ru[data-rule="${l}"]`, (x) => x.length), 1, `${l} stands only under the ended ones`);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Rules: each rule shows whether the owner\'s words stand behind it or an agent made it; its details show the words, where it hangs and the open cards and agents it reaches; a rule that reaches nobody says so and counts in Reach nobody', { skip }, withEnv({}, async (e) => {
  const looked = await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900, looked);
  try {
    await rules(page, url);
    assert.match(await text(page, '#h1'), /^9 rules in force$/);
    assert.match(await text(page, '[data-k="r-legend"]'), /“ your words 5 · an agent’s 3 · boundary 1/);
    await page.click('[data-k="rf-a:fonts"]');
    await page.waitForSelector('.ru[data-rule="D7"]');
    const by = await page.$$eval('#rules-b .ru', (l) => Object.fromEntries(l.map((x) => [x.dataset.rule, [x.dataset.by, x.querySelector('.rq-mark').className]])));
    assert.deepEqual(by.D1, ['boundary', 'rq-mark b']);
    assert.deepEqual(by.D2, ['owner', 'rq-mark']);
    assert.deepEqual(by.D7, ['agent', 'rq-mark a']);
    await rules(page, url, '/-/D3');
    await page.waitForSelector('#insp [data-k="rd-reach"]');
    assert.match(await text(page, '#insp [data-k="rd-words"]'), /^YOUR WORDS “czytajcie wydruki”/i);
    assert.match(await text(page, '#insp [data-k="rd-where"]'), /^WHERE IT HANGS feature:a · and area print · and reviewers only$/i);
    assert.match(await text(page, '#insp [data-k="rd-reach"]'), /^WHOM IT REACHES NOW 4 open cards · no agent at work on them now/i);
    assert.deepEqual(await page.$$eval('#insp [data-k="rd-cards"] .mono', (l) => l.map((x) => x.innerText)), ['1', '2', '3', '4']);
    assert.ok(await page.$('.ru[data-rule="D3"] > .rw.on'), 'the address opens the branches that lead to the chosen rule');
    await rules(page, url, '/-/D6');
    await page.waitForSelector('#insp [data-k="rd-reach"]');
    assert.match(await text(page, '#insp [data-k="rd-reach"]'), /1 open card · 1 agent at work on them: A\d+/);
    await rules(page, url, '/-/D4');
    await page.waitForSelector('#insp [data-k="rd-words"]');
    assert.match(await text(page, '#insp [data-k="rd-words"]'), /^BY AN AGENT Recorded by the lead on .+, without your words\.$/i);
    assert.match(await text(page, '#insp .tro'), /Read only\. To change it, tell an agent: rule D4\./);
    await rules(page, url);
    await page.waitForSelector('.ru[data-rule="D7"] .idle');
    assert.equal(await text(page, '.ru[data-rule="D7"] .idle'), 'reaches nobody now');
    assert.equal(await text(page, '[data-k="rv-idle"]'), 'Reach nobody 3');
    await page.click('[data-k="rv-idle"]');
    await page.waitForFunction(() => /view=idle/.test(location.hash));
    assert.deepEqual((await shownRules(page)).sort(), ['D10', 'D11', 'D7'], 'the fonts rule, the payments rule narrowed to a part nobody is in, and the rule of a feature whose only card is done');
    await page.click('[data-k="rr-a:fonts-D7"]');
    await page.waitForSelector('#insp [data-k="rd-nobody"]');
    assert.equal(await text(page, '#insp [data-k="rd-nobody"]'), 'Nobody now. It is in force and will reach the next card that fits.');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Rules: a rule that names the rule it holds over shows so, and in the details of a card both reach the other one is struck with gives way here to', { skip }, withEnv({}, async (e) => {
  const looked = await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900, looked);
  try {
    await rules(page, url, '/-/D5');
    await page.waitForSelector('#insp [data-k="rd-against"]');
    assert.ok((await chips(page, '.ru[data-rule="D5"]')).includes('holds over D4'));
    assert.equal(await text(page, '#insp [data-k="rd-against"]'), 'AGAINST OTHER RULES Holds over D4 wherever both reach.');
    await rules(page, url, '/-/D4');
    await page.waitForSelector('#insp [data-k="rd-against"]');
    assert.equal(await text(page, '#insp [data-k="rd-against"]'), 'AGAINST OTHER RULES Gives way to D5 under tag release:1.');
    await page.goto(url + '#/work/-/5');
    await page.waitForSelector('#insp [data-k="t-rules"] .ru[data-rule="D4"]');
    const lost = '#insp [data-k="t-rules"] .ru[data-rule="D4"]';
    assert.ok(await page.$eval(lost, (x) => x.classList.contains('lost')));
    assert.match(await text(page, lost), /gives way here to D5/);
    // the page draws the board again when its own moment's state arrives, which replaces the element read here: the read waits until it is drawn
    let struck = '';
    await until('the rule given way to is struck through', async () => {
      struck = await page.$eval(lost + ' .rt', (x) => getComputedStyle(x).textDecorationLine).catch(() => '');
      return struck === 'line-through';
    });
    assert.equal(struck, 'line-through');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Rules: a rule narrowed by an agent shows in Changed with what it reached before, and By agents lists the rules that carry no words of the owner', { skip }, withEnv({}, async (e) => {
  const looked = await world(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900, looked);
  try {
    await rules(page, url, '?view=changed');
    // a moment that no page holds yet shows the board held, marked as being rebuilt: the count is read once the moment is answered from its own state
    await until('the changes since the page last looked are counted', async () => (await text(page, '[data-k="rv-changed"]')) === 'Changed 2');
    assert.equal(await text(page, '[data-k="rv-changed"]'), 'Changed 2');
    assert.deepEqual((await shownRules(page)).sort(), ['D10', 'D11']);
    assert.ok((await chips(page, '.ru[data-rule="D10"]')).includes('narrowed'));
    assert.ok((await chips(page, '.ru[data-rule="D11"]')).includes('new'));
    await page.click('[data-rule="D10"] .trow');
    await page.waitForSelector('#insp [data-k="rd-changed"]');
    assert.match(await text(page, '#insp [data-k="rd-changed"]'), /^CHANGED SINCE YOU LAST LOOKED, AT \d\d:\d\d narrowed · .+ by the lead before: reached area pay$/i);
    assert.match(await text(page, '#insp [data-k="rd-where"]'), /area pay\/checkout/);
    await page.click('[data-k="rv-agents"]');
    await page.waitForFunction(() => /view=agents/.test(location.hash));
    assert.equal(await text(page, '[data-k="rv-agents"]'), 'By agents 3');
    assert.deepEqual((await shownRules(page)).sort(), ['D11', 'D4', 'D7']);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('Rules: a board with 150 rules, 104 of them on single cards, opens Rules with fewer than 40 rows', { skip }, withEnv({}, async (e) => {
  e.ok(['init', 'A big shop', '--words', 'go']);
  e.ok(['tag', 'release:1', '--title', 'First', '--words', 'w']);
  const features = ['a', 'b', 'c', 'd'];
  for (const f of features) {
    e.ok(['tag', `feature:${f}`, '--parent', 'release:1', '--words', 'w']);
    for (const p of [1, 2, 3]) e.ok(['tag', `part:${f}${p}`, '--parent', `feature:${f}`, '--words', 'w']);
  }
  const areas = ['print', 'pay', 'mail', 'auth', 'search'];
  const cards = [];
  for (let i = 0; i < 104; i++) cards.push({ title: `step ${i + 1}`, c: ['[run] green'], tags: [`part:${features[i % 4]}${(i % 3) + 1}`], area: areas[i % 5] });
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify({ cards }));
  e.ok(['add', '--file', file, '--words', 'the plan']);
  const ids = e.events().filter((x) => x.do === 'card.add').map((x) => x.id);
  const rule = (text, scope, extra = {}) => ({ do: 'decision', no: NEXT, text, scope, replaces: [], words: 'w', ...extra });
  const list = [];
  for (let i = 0; i < 2; i++) list.push(rule(`boundary ${i}`, ['all'], { boundary: true }));
  for (let i = 0; i < 9; i++) list.push(rule(`everywhere ${i}`, ['all']));
  for (let i = 0; i < 19; i++) list.push(rule(`area rule ${i}`, [`area:${areas[i % 5]}`]));
  const tags = ['release:1', ...features.map((f) => `feature:${f}`), ...features.flatMap((f) => [1, 2, 3].map((p) => `part:${f}${p}`))].slice(0, 16);
  for (const t of tags) list.push(rule(`tag rule on ${t}`, [`tag:${t}`]));
  for (let i = 0; i < 104; i++) list.push(rule(`card rule ${i}`, [`card:${ids[i]}`], { meets: 'card' }));
  append(e.dir, 'owner', list);
  assert.equal(e.json(['board']).rules.length, 150);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await rules(page, url);
    const rows = await page.$$eval('#rules-b :is(.rw, button.fold, .sechd)', (l) => l.filter((x) => x.getClientRects().length).length);
    assert.ok(rows < 40, `Rules opens with ${rows} rows`);
    assert.match(await text(page, '#h1'), /^150 rules in force$/);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));
