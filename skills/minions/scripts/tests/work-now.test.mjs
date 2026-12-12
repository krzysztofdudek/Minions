import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, script, commitFile, parts, SCRIPT, stopServer, track } from './helpers.mjs';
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

async function open(url, width, height) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
  const page = await context.newPage();
  context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  return { browser, page };
}

const flat = (s) => s.replace(/\s+/g, ' ').replace(/ ?· ?/g, ' · ').trim();
// read only an element that is drawn: a redraw can leave a detached node, whose innerText has no layout
const text = async (page, sel) => flat(await (await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.isConnected && el.getClientRects().length ? el.innerText : null; }, sel)).jsonValue());
const until = (page, sel, re, timeout = 10000) => page.waitForFunction(([q, src]) => { const el = document.querySelector(q); return !!el && new RegExp(src).test(el.innerText.replace(/\s+/g, ' ').replace(/ ?· ?/g, ' · ')); }, [sel, re.source], { timeout })
  .catch(async () => { throw new Error(`${sel} never read ${re}: ${await page.evaluate((q) => document.querySelector(q)?.innerText ?? 'no such element', sel)}`); });
const line = (page) => text(page, '#now .nowl .nt');
const hash = (page, want) => page.waitForFunction((w) => location.hash === w, want, { timeout: 10000 }).catch(async () => { throw new Error(`the address is ${await page.evaluate(() => location.hash)}, not ${want}`); });

const id = (e, kind, no) => e.events().find((x) => x.do === `${kind}.open` && x.no === no)?.id;
const agentNo = (e) => e.events().filter((x) => x.do === 'agent.start').length;

// An agent the engine started, alive as long as the test runs; its last line goes to its log.
function start(e, role, ref, said) {
  append(e.dir, { by: 'engine' }, [{ do: 'agent.start', no: NEXT, role, ref, runner: 'test', pid: process.pid, attempt: 1 }]);
  const label = `A${agentNo(e)}`;
  if (said) {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'agents', `${label}.log`), `${said}\n`);
  }
  return label;
}
const end = (e, label, state = 'done') => append(e.dir, { by: 'engine' }, [{ do: 'agent.end', agent: e.events().find((x) => x.do === 'agent.start' && `A${x.no}` === label).id, state }]);

function batch(e, no) {
  const out = e.ok(['dispatch', String(no), '--force']);
  return { label: out.match(/^(B\d+) open/m)[1], wt: out.match(/^B\d+ open: .* · (.+)$/m)[1] };
}

// Nine cards in two features of one release: a worker on card 1, card 2 came back, a reviewer reads card 3 that landed, a lead
// decides with no card, card 4 waits on the owner's answer; the engine leads.
function board(e, { engine = true } = {}) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'release:1', '--words', 'the release is on']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  // the engine of the page's server starts nothing of its own: every agent on this board is one the test starts
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['tag', 'release:1', '--title', 'The first release', '--words', 'w']);
  e.ok(['tag', 'feature:a', '--parent', 'release:1', '--title', 'Invoices', '--words', 'w']);
  e.ok(['tag', 'feature:b', '--parent', 'release:1', '--title', 'Payments', '--words', 'w']);
  for (let i = 1; i <= 9; i++) e.ok(['add', `step ${i}`, '--c', '[run] green', '--tag', i <= 5 ? 'feature:a' : 'feature:b', '--words', 'w']);
  const b1 = batch(e, 1);
  const worker = start(e, 'worker', id(e, 'batch', Number(b1.label.slice(1))), 'Writing the invoice header');
  const b2 = batch(e, 2);
  end(e, start(e, 'worker', id(e, 'batch', Number(b2.label.slice(1)))));
  append(e.dir, { by: 'engine' }, [{ do: 'batch.fail', batch: id(e, 'batch', Number(b2.label.slice(1))), kind: 'red', detail: 'the check was red' }]);
  const b3 = batch(e, 6);
  commitFile(b3.wt, 'c6.txt', '6\n', '6: done');
  e.ok(['report', b3.label, '--done', 'all'], { cwd: b3.wt });
  e.ok(['land', b3.label]);
  append(e.dir, { by: 'engine' }, [{ do: 'review.open', no: NEXT, kind: 'batch', batch: id(e, 'batch', Number(b3.label.slice(1))), reviewer: 'r1', round: 1 }]);
  const review = e.events().filter((x) => x.do === 'review.open').pop().id;
  const reviewer = start(e, 'reviewer', review, 'Reading the payment step');
  append(e.dir, { by: 'engine' }, [{ do: 'lead.open', no: NEXT, situation: 'sort', ref: null, cards: [] }]);
  const lead = start(e, 'lead', e.events().filter((x) => x.do === 'lead.open').pop().id, 'Sorting the ideas');
  e.ok(['ask', 'Which currency do invoices use?', ...parts({ blocks: '4' })]);
  e.ok(['set', 'wip', '0', '--words', 'w']);
  if (engine) e.ok(['engine', 'on', '--words', 'go']);
  return { worker, reviewer, lead, back: b2.label };
}

test('every agent at work is in the state the line reads, also past the last twenty agents; an ended one stays only among the last twenty', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (let i = 1; i <= 23; i++) e.ok(['add', `step ${i}`, '--c', '[run] green', '--words', 'w']);
  const first = start(e, 'worker', id(e, 'batch', Number(batch(e, 1).label.slice(1))));
  end(e, first);
  for (let i = 2; i <= 23; i++) start(e, 'worker', id(e, 'batch', Number(batch(e, i).label.slice(1))));
  const agents = e.json(['board']).agents;
  assert.equal(agents.filter((a) => a.alive).length, 22);
  assert.ok(!agents.some((a) => a.label === first), 'an agent that ended before the last twenty is not listed');
}));

test('the Wall, Work, Requirements, For you, Rules and Health are the menu, the bare address of a board with no requirement tree opens Work, and every address of Board, Plan and Live opens the same thing on Work', { skip }, withEnv({}, async (e) => {
  const { worker } = board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url);
    await hash(page, '#/work');
    await page.waitForSelector('#plan-b .tree');
    assert.deepEqual(await page.$$eval('#rail nav a .nl', (l) => l.map((x) => x.textContent)), ['Wall', 'Work', 'Requirements', 'For you', 'Rules', 'Health']);
    assert.equal(await text(page, '#h1'), '8 cards left');
    const cases = [
      ['#/board', '#/work'],
      ['#/plan', '#/work'],
      ['#/series', '#/work'],
      ['#/board?by=tag', '#/work'],
      ['#/live', '#/work?now'],
      ['#/board/5', '#/work/-/5'],
      ['#/plan/feature:a/5', '#/work/-/5'],
      ['#/series/feature:a/5', '#/work/-/5'],
      ['#/plan/changes/5', '#/work/-/5?view=changed'],
      ['#/plan/changes', '#/work?view=changed'],
      ['#/plan/feature:a', '#/work/feature:a'],
      ['#/series/release%3A1', '#/work/release:1'],
      [`#/live/${worker}`, `#/work?agent=${worker}&now`],
      ['#/live/card/1', '#/work/-/1?now'],
      ['#/board/around', '#/work?view=waiting'],
    ];
    for (const [from, to] of cases) {
      await page.goto(url + from);
      await hash(page, to);
      assert.equal(await page.$eval('#rail [aria-current="page"] .nl', (x) => x.textContent), 'Work', from);
      const card = /\/-\/(\d+)/.exec(to)?.[1];
      if (card) assert.match(await text(page, '#insp .tdk'), new RegExp(`^CARD ${card}\\b`, 'i'), `${from} chooses card ${card}`);
      if (/now/.test(to)) await page.waitForSelector('#now.open .nowb', { timeout: 5000 });
      else assert.equal(await page.$('#now.open'), null, `${from} leaves who is at work closed`);
      const focus = /^#\/work\/([^-?/][^?/]*)$/.exec(to)?.[1];
      if (focus) assert.equal(await text(page, '#h1'), focus, `${from} focuses on ${focus}`);
      if (to.includes('agent=')) assert.match(await text(page, '#insp .tdk'), new RegExp(`^AGENT ${worker}$`, 'i'));
    }
    await page.goto(url + '#/work/feature:gone');
    assert.equal(await text(page, '[data-k="focus-gone"]'), 'The branch feature:gone is gone. Showing everything.');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('the line says the engine and the agents at work by kind; open, it lists each agent with its card, time and last line, one with no card too, and what starts next; inside a focus it lists the agents of that branch', { skip }, withEnv({}, async (e) => {
  const { worker, reviewer, lead } = board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url + '#/work');
    await until(page, '#now .nowl .nt', /^Engine on · 3 agents at work: 1 worker, 1 reviewer, 1 lead · 1 came back · \d+ start next$/);
    assert.equal(await page.$eval('[data-k="now-line"]', (b) => b.getAttribute('aria-expanded')), 'false');
    await page.click('[data-k="now-line"]');
    await page.waitForSelector('#now.open .ags');
    assert.equal(await page.evaluate(() => location.hash), '#/work?now');
    const tile = (label) => text(page, `#now [data-k="now-${label}"]`);
    assert.match(await tile(worker), /^Worker \d+:\d\d 1 step 1 “Writing the invoice header”$/);
    assert.match(await tile(reviewer), /^Reviewer \d+:\d\d 6 step 6 Being reviewed “Reading the payment step”$/);
    assert.match(await tile(lead), /^Lead no card \d+:\d\d A decision for the lead · L\d+ “Sorting the ideas”$/);
    assert.match(await text(page, '#now .agt.back'), /^✕ Worker \d+:\d\d 2 step 2 Came back: .* · attempt 1 of \d+$/);
    assert.match(await text(page, '#nowb'), /STARTS NEXT · 1 of \d+ workers? at work/i);
    const next = await page.$$eval('#nowb .nxt > a', (l) => l.map((a) => a.innerText.replace(/\s+/g, ' ').trim()));
    assert.ok(next.length >= 1 && next.length <= 5, next.join(' | '));
    for (const row of next) assert.match(row, /^\d+ step \d+ (starts next|waits for .+|waits to be handed out)$/);
    await page.click(`#now [data-k="now-${worker}"]`);
    await hash(page, '#/work/-/1?now');
    assert.match(await text(page, '#insp [data-k="t-now"]'), /A worker builds it/);
    await page.click(`#now [data-k="now-${lead}"]`);
    await hash(page, `#/work?agent=${lead}&now`);
    assert.match(await text(page, '#insp .tdk'), new RegExp(`^AGENT ${lead}$`, 'i'));
    await page.reload();
    await page.waitForSelector('#now.open .ags');

    await page.goto(url + '#/work/feature:b?now');
    await until(page, '#now .nowl .nt', /^Engine on · 1 of 3 agents work here: 1 reviewer · \d+ start next$/);
    assert.deepEqual(await page.$$eval('#now .agt', (l) => l.map((x) => x.dataset.agent)), [reviewer]);
    await page.goto(url + '#/work/feature:a?now');
    await until(page, '#now .nowl .nt', /^Engine on · 1 of 3 agents work here: 1 worker · 1 came back/);
    assert.deepEqual((await page.$$eval('#now .agt', (l) => l.map((x) => x.dataset.agent))).length, 2);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('an agent that starts, ends or comes back shows on the line and on its card without a reload; while a card is chosen a row that would appear, leave or move waits behind n updates · show, and the words on the rows change in place', { skip }, withEnv({}, async (e) => {
  board(e);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url + '#/work');
    await until(page, '#now .nowl .nt', /3 agents at work/);
    await page.waitForSelector('.tb.open[data-branch="release:1"] [data-k="wp-feature:a"]');
    await page.click('[data-k="wp-feature:a"]');
    await page.waitForSelector('[data-k="tc-feature:a-3"]');
    const b = batch(e, 3);
    const started = start(e, 'worker', id(e, 'batch', Number(b.label.slice(1))), 'Started on step 3');
    await until(page, '#now .nowl .nt', /2 of 4 agents work here: 2 workers/);
    await until(page, '[data-k="tc-feature:a-3"]', /in work · 0 min/);
    end(e, started);
    append(e.dir, { by: 'engine' }, [{ do: 'batch.fail', batch: id(e, 'batch', Number(b.label.slice(1))), kind: 'red', detail: 'the check was red' }]);
    await until(page, '#now .nowl .nt', /1 of 3 agents work here.*2 came back/);
    await until(page, '[data-k="tc-feature:a-3"]', /came back · attempt 1 of \d+/);

    await page.goto(url + '#/work/feature:a/5');
    await page.waitForSelector('#insp [data-k="t-now"], #insp h2');
    const rows = () => page.$$eval('#wcards .cd [data-act="tcard"]', (l) => l.map((x) => x.dataset.arg));
    const before = await rows();
    e.ok(['add', 'step 10', '--c', '[run] green', '--tag', 'feature:a', '--words', 'w']);
    await page.waitForSelector('[data-k="pill-p"]', { timeout: 10000 });
    assert.equal(await text(page, '[data-k="pill-p"]'), '1 update · show');
    assert.deepEqual(await rows(), before, 'the new card waits behind the pill');
    e.ok(['edit', '4', '--plain', 'Invoices carry their currency.', '--words', 'w']);
    await until(page, '[data-k="tc-feature:a-4"]', /Invoices carry their currency\./);
    assert.deepEqual(await rows(), before, 'a word changed in place; no row moved');
    const held = Number((await text(page, '[data-k="pill-p"]')).split(' ')[0]);
    e.ok(['move', '10', '--top', '--words', 'w']);
    e.ok(['drop', '4', '--why', 'the currency comes with the shop', '--words', 'w']);
    await page.waitForFunction((n) => Number(document.querySelector('[data-k="pill-p"]')?.innerText.split(' ')[0]) > n, held, { timeout: 10000 });
    assert.deepEqual(await rows(), before, 'a card that moves or leaves stays where he reads it');
    // each press shows what came in up to then; the drop can arrive after the first
    let after = [];
    for (const until = Date.now() + 10000; Date.now() < until; await page.waitForTimeout(100)) {
      if (await page.$('[data-k="pill-p"]')) await page.click('[data-k="pill-p"]');
      after = await rows();
      if (!after.includes('feature:a|4')) break;
    }
    assert.ok(!after.includes('feature:a|4'), `the dropped card leaves once he asks: ${after.join(' ')}`);
    assert.ok(after.includes('feature:a|10'), 'the new card shows once he asks');
    assert.ok(after.indexOf('feature:a|10') < after.indexOf('feature:a|5'), `the card moved to the top moves once he asks: ${after.join(' ')}`);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('on a wide screen the open list of who is at work keeps its scroll while an agent says a new line', { skip }, withEnv({}, async (e) => {
  board(e);
  const leads = [];
  for (let i = 1; i <= 16; i++) {
    append(e.dir, { by: 'engine' }, [{ do: 'lead.open', no: NEXT, situation: 'sort', ref: null, cards: [] }]);
    leads.push(start(e, 'lead', e.events().filter((x) => x.do === 'lead.open').pop().id, `Sorting ideas, round ${i}`));
  }
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url + '#/work?now');
    await until(page, '#now .nowl .nt', /19 agents at work/);
    await page.waitForSelector(`#now [data-k="now-${leads[15]}"]`);
    const box = () => page.$eval('#nowb', (b) => ({ top: b.scrollTop, room: b.scrollHeight - b.clientHeight }));
    // the list is drawn after the state comes in: measure it once it is longer than its box
    await page.waitForFunction(() => { const b = document.getElementById('nowb'); return !!b && b.scrollHeight - b.clientHeight > 200; }, null, { timeout: 10000 });
    assert.ok((await box()).room > 200, 'the list is longer than its box');
    await page.$eval('#nowb', (b) => { b.scrollTop = 200; });
    const said = leads[15];
    fs.appendFileSync(path.join(e.dir, '.minions', 'local', 'agents', `${said}.log`), 'Sorting the last idea\n');
    await until(page, `#now [data-k="now-${said}"]`, /Sorting the last idea/);
    assert.equal((await box()).top, 200, 'the list stays where he scrolled it');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('the line reads as the design says when the engine is off, when a session leads, when agents cannot run and when nobody is at work', { skip }, withEnv({}, async (e) => {
  const { worker, reviewer, lead } = board(e, { engine: false });
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url + '#/work');
    await until(page, '#now .nowl .nt', /^Engine off · nothing new starts · 3 agents finish what they hold$/);
    assert.equal(await text(page, '#rail [data-k="rail-engine"]'), 'Engine off 3 agents at work · nothing new starts Read only. Agents change the board: tell yours what you want.');

    for (const a of [worker, reviewer, lead]) end(e, a);
    await until(page, '#now .nowl .nt', /^Engine off · nothing new starts$/);
    e.ok(['engine', 'on', '--words', 'go']);
    await until(page, '#now .nowl .nt', /^Engine on · Nobody is at work · what is left waits: 1 on you · 1 came back · \d+ start next$/);
    await page.click('[data-k="now-line"]');

    const ran = start(e, 'worker', id(e, 'batch', Number(batch(e, 8).label.slice(1))));
    append(e.dir, { by: 'engine' }, [{ do: 'agent.end', agent: e.events().find((x) => x.do === 'agent.start' && `A${x.no}` === ran).id, state: 'limit', limit: 'the usage limit is reached' }]);
    await until(page, '#now .nowl .nt', /^Agents cannot run: .+ · next try at (\d{1,2} [A-Z][a-z]{2} )?\d\d:\d\d$/);
    assert.equal(await page.$eval('#now', (x) => x.classList.contains('warn')), true, 'in amber');
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

test('the line names the day of the next try only when that try falls on another day than the page clock', { skip }, withEnv({}, async (e) => {
  const { worker, reviewer, lead } = board(e, { engine: false });
  for (const a of [worker, reviewer, lead]) end(e, a);
  e.ok(['engine', 'on', '--words', 'go']);
  const ran = start(e, 'worker', id(e, 'batch', Number(batch(e, 8).label.slice(1))));
  append(e.dir, { by: 'engine' }, [{ do: 'agent.end', agent: e.events().find((x) => x.do === 'agent.start' && `A${x.no}` === ran).id, state: 'limit', limit: 'the usage limit is reached' }]);
  const endAt = Date.parse(e.events().filter((x) => x.do === 'agent.end').pop().at);
  const next = endAt + 30 * 60 * 1000;
  const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const { child, url } = await serve(e);
  const check = async (clockAt, shape) => {
    const { browser, page } = await open(url, 1440, 900);
    try {
      await page.clock.setFixedTime(new Date(clockAt));
      await page.goto(url + '#/work?now');
      await until(page, '#now .nowl .nt', shape);
    } finally {
      await browser.close();
    }
  };
  try {
    await check(startOfDay(next) - 10 * 60 * 1000, /^Agents cannot run: .+ · next try at \d{1,2} [A-Z][a-z]{2} \d\d:\d\d$/);
    await check(Math.max(next - 5 * 60 * 1000, startOfDay(next)), /^Agents cannot run: .+ · next try at \d\d:\d\d$/);
  } finally {
    await stopServer(e, child);
  }
}));

test('the line says which session leads when the engine is off and a session handed out work, and offers no switch then', { skip }, withEnv({}, async (e) => {
  const { worker, reviewer, lead } = board(e, { engine: false });
  for (const a of [worker, reviewer, lead]) end(e, a);
  const b = batch(e, 7);
  const { child, url } = await serve(e);
  const { browser, page } = await open(url, 1440, 900);
  try {
    await page.goto(url + '#/work?now');
    await until(page, '#now .nowl .nt', /^Led by the session \S+ · 1 agent at work: 1 worker/);
    assert.equal(await page.$('[data-k="now-engine"]'), null, 'nobody switches the engine while a session leads');
    assert.match(await text(page, `#now [data-k="now-${b.label}"]`), /led by the session \S+$/);
  } finally {
    await browser.close();
    await stopServer(e, child);
  }
}));

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`at ${width} px the line's Pause asks first, then nothing new starts and the agents finish; Resume brings the engine back`, { skip }, withEnv({}, async (e) => {
    board(e);
    const { child, url } = await serve(e);
    const { browser, page } = await open(url, width, height);
    try {
      await page.goto(url + '#/work');
      await until(page, '#now .nowl .nt', /^Engine on · 3 agents at work/);
      const before = e.events().length;
      await page.click('[data-k="now-engine"]');
      await page.waitForSelector('[data-k="confirm-yes"]');
      assert.equal(await text(page, '.confirm-dlg h2'), 'Pause the engine?');
      assert.equal(await text(page, '[data-k="confirm-yes"]'), 'Pause · 3 agents finish, nothing new starts');
      assert.equal(e.events().length, before, 'nothing is recorded before he says yes');
      await page.click('[data-k="confirm-yes"]');
      await until(page, '#now .nowl .nt', /^Engine off · nothing new starts · 3 agents finish what they hold$/);
      assert.equal(e.json(['board']).board.engine.on, false);
      assert.equal(await text(page, '[data-k="now-engine"]'), 'Resume…');
      await page.click('[data-k="now-engine"]');
      await page.waitForSelector('[data-k="confirm-yes"]');
      assert.equal(await text(page, '.confirm-dlg h2'), 'Resume the engine?');
      await page.click('[data-k="confirm-no"]');
      assert.equal(e.json(['board']).board.engine.on, false, 'Cancel changes nothing');
      await page.click('[data-k="now-engine"]');
      await page.click('[data-k="confirm-yes"]');
      await until(page, '#now .nowl .nt', /^Engine on · 3 agents at work/);
      assert.equal(e.json(['board']).board.engine.on, true);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `the page is ${wide} px wide`);
    } finally {
      await browser.close();
      await stopServer(e, child);
    }
  }));
}
