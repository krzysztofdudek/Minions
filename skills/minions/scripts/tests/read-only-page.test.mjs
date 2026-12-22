import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, parts, SCRIPT, stopByCommand, track } from './helpers.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';

function start(e, args, cwd) {
  const child = track(spawn(process.execPath, [SCRIPT, ...args, '--port', '0'], { cwd, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`${args[0]} ended with ${code}: ${out}`)));
  });
}

function world(e, dir) {
  const at = { cwd: dir };
  e.ok(['set', 'wip', '0'], at);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner'], at);
  e.ok(['tag', 'release:1', '--title', 'One', '--words', 'w'], at);
  e.ok(['add', 'shipped', '--c', '[owner] I like it', '--tag', 'release:1', '--words', 'w'], at);
  e.ok(['done', '1', '--note', 'made'], at);
  e.ok(['add', '--plain', 'The owner would lose time.', 'an idea', '--kind', 'idea'], at);
  e.ok(['add', 'ready a', '--c', '[see] ok', '--tag', 'release:1', '--area', 'pay', '--ref', 'jira:PAY-1', '--words', 'w'], at);
  e.ok(['add', 'ready b', '--c', '[see] ok', '--tag', 'release:1', '--after', '3', '--words', 'w'], at);
  e.ok(['add', 'sign the contract', '--for', 'owner', '--plain', 'only you can sign', '--words', 'mine'], at);
  e.ok(['ask', '--scope', 'once', 'Which colour?', ...parts({ options: ['gold', 'bone'] }), '--act', '1 accept 2', '--words', 'w'], at);
  e.ok(['ask', 'Which file does the bank take?', '--to', 'outside', '--who', 'the bank', '--default', 'CSV', '--blocks', '4'], at);
  e.ok(['decide', 'keep it small', '--scope', 'worker', '--words', 'small'], at);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--tag', 'release:1', '--words', 'we promise this'], at);
  e.ok(['add', 'invoice totals', '--from', '6', '--c', '[see] ok', '--words', 'w'], at);
  e.ok(['duty', 'add', '5', 'The contract is signed.', '--place', 'e-mail', '--to', 'the landlord'], at);
  e.ok(['prune', '--branch', '6', 'invoices on paper', '--why', 'all go by e-mail', '--words', 'bez papieru'], at);
}

const CONTROLS = 'button, a[href], [data-act], [data-dlg], summary, [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"]';

// Presses every control the screen shows, and every control a press brings up, once; a press that leaves the screen comes back to it.
async function pressAll(page, base, start) {
  const screen = (h) => h.replace(/^#\/?/, '').split(/[/?]/)[0];
  const home = screen(start);
  await page.goto('about:blank');
  await page.goto(base + start);
  await page.waitForSelector('[data-k="wall"], .hub, #top', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  const pressed = new Set();
  let shut = 0;
  for (let i = 0; i < 400; i++) {
    if (screen(await page.evaluate(() => location.hash)) !== home) {
      await page.goto(base + start);
      await page.waitForTimeout(150);
    }
    const next = await page.evaluate(([sel, done]) => {
      const seen = new Set(done);
      document.querySelectorAll('[data-press]').forEach((x) => x.removeAttribute('data-press'));
      for (const el of document.querySelectorAll(sel)) {
        if (!el.getClientRects().length || el.disabled || el.closest('[aria-hidden="true"], [inert]')) continue;
        if (el.dataset.act === 'engine' || el.dataset.dlg === 'confirmyes') continue;
        const href = el.getAttribute('href');
        if (href != null && !href.startsWith('#')) continue;
        const sig = el.dataset.k || [el.tagName, el.dataset.act || '', el.dataset.arg || '', el.dataset.dlg || '', href || '', (el.innerText || '').trim().slice(0, 40)].join('|');
        if (seen.has(sig)) continue;
        el.setAttribute('data-press', '1');
        return sig;
      }
      return null;
    }, [CONTROLS, [...pressed]]);
    if (!next) {
      const layer = await page.evaluate(() => !!document.querySelector('#layer.on, dialog[open], [aria-modal="true"]'));
      if (!layer || shut++ > 40) break;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      continue;
    }
    pressed.add(next);
    await page.locator('[data-press="1"]').first().click({ timeout: 1500 }).catch(() => page.evaluate(() => document.querySelector('[data-press="1"]')?.click()));
    await page.waitForTimeout(40);
  }
  return pressed;
}

test('the board page and the hub change nothing when every control on the wall, its sheets, the board sheet and both hub screens is pressed; the engine switch in the board sheet, after its question, is the one act', { skip, timeout: 600000 }, withEnv({}, async (e) => {
  const dir = e.dir;
  e.ok(['init', 'An invoicing shop', '--words', 'go']);
  world(e, dir);
  const count = () => e.events().length;
  const sent = [];
  const browser = await chromium.launch();
  try {
    const { child, url } = await start(e, ['serve'], dir);
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.route((u) => !u.href.startsWith(url), (r) => r.abort());
      context.on('request', (r) => { if (r.method() !== 'GET') sent.push({ url: r.url(), body: r.postData() }); });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (x) => errors.push(String(x.stack || x)));
      const before = count();
      const pressed = {};
      for (const at of ['#/wall', '#/wall?open=card:3', '#/wall?open=wait', '#/wall?open=live', '#/wall?open=board', '#/wall?open=board:protection', '#/wall?open=tag:release:1', '#/wall/6', '#/wall?open=grew']) pressed[at] = (await pressAll(page, url, at)).size;
      for (const [at, n] of Object.entries(pressed)) assert.ok(n >= 3, `${at}: only ${n} controls pressed`);
      assert.deepEqual(sent, [], 'no control but the engine switch sends anything');
      assert.equal(count(), before, 'the record is as it was');
      assert.deepEqual(errors, [], 'the page met no error');

      await page.goto(url + '#/wall?open=board');
      await page.click('[data-act="engine"]');
      await page.waitForSelector('[data-k="confirm-yes"]');
      assert.match(await page.textContent('[data-k="confirm-yes"]'), /^Resume · /);
      assert.deepEqual(sent, [], 'the switch asks before it sends');
      await page.click('[data-k="confirm-no"]');
      await page.waitForTimeout(200);
      assert.deepEqual(sent, [], 'Cancel sends nothing');
      await page.click('[data-act="engine"]');
      await page.click('[data-k="confirm-yes"]');
      await page.waitForFunction(() => /Pause the engine/.test(document.querySelector('[data-act="engine"]')?.textContent || ''));
      assert.deepEqual(sent.map((x) => [new URL(x.url).pathname, JSON.parse(x.body).do]), [['/act', 'engine']]);
      const added = e.events().slice(before);
      assert.deepEqual(added.map((x) => [x.do, x.on, x.by, x.words]), [['engine', true, 'lead', undefined]]);
      await page.click('[data-act="engine"]');
      assert.match(await page.textContent('[data-k="confirm-yes"]'), /^Pause · /);
      await page.click('[data-k="confirm-yes"]');
      await page.waitForFunction(() => /Resume the engine/.test(document.querySelector('[data-act="engine"]')?.textContent || ''));
      assert.deepEqual(e.events().slice(before).map((x) => [x.do, x.on]), [['engine', true], ['engine', false]]);
      await context.close();
    } finally {
      await stopByCommand(e, child, ['serve', '--stop'], { cwd: dir });
    }

    sent.length = 0;
    e.ok(['hub', 'find', 'add', path.join(path.dirname(dir), path.basename(dir) + '*')], { cwd: e.base });
    const hub = await start(e, ['hub'], e.base);
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.route((u) => !u.href.startsWith(hub.url), (r) => r.abort());
      context.on('request', (r) => { if (r.method() !== 'GET') sent.push({ url: r.url(), body: r.postData() }); });
      const page = await context.newPage();
      const before = count();
      for (const at of ['#/', '#/release', '#/boards']) assert.ok((await pressAll(page, hub.url, at)).size >= 2, at);
      assert.deepEqual(sent, [], 'the hub sends nothing');
      assert.equal(count(), before);
      await page.goto(hub.url + '#/boards');
      await page.click('a.board');
      const frame = await (await page.waitForSelector('#board')).contentFrame();
      await frame.waitForSelector('[data-k="wall"]', { timeout: 15000 });
      assert.match(frame.url(), /#\/wall$/, 'a board opened in the hub shows its wall');
      assert.equal(await frame.$('#rail, #tabbar, [data-k="nav-work"]'), null, 'and none of the old screens');
      await context.close();
    } finally {
      if (hub.child.exitCode == null && hub.child.signalCode == null) await stopByCommand(e, hub.child, ['hub', '--stop'], { cwd: e.base });
    }
  } finally {
    await browser.close();
  }
}));
