import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { withEnv, makeRepo, SCRIPT, stopByCommand, track } from './helpers.mjs';

// the dev container installs Playwright globally; a machine without it (the CI runners) has no browser to drive
const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();
const skip = chromium ? false : 'Playwright is not installed here';

const LETTER = `Dear Anna,\n\n  the price is 12.50 <net>.\n${'It holds for every size we sell, until the end of the year. '.repeat(12)}\nJan\n`;

function raw(url, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers: { host: u.host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

function startHub(e) {
  const child = track(spawn(process.execPath, [SCRIPT, 'hub', '--port', '0'], { cwd: e.base, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`hub ended with ${code}: ${out}`)));
  });
}

// alpha's matter 1 holds O1 and O2, beta's matter 1 holds O1, which is agreed, and O2, which is out; gamma has nothing that goes out
function boards(e) {
  const at = (name) => ({ cwd: path.join(e.base, 'boards', name) });
  for (const name of ['alpha', 'beta', 'gamma']) {
    makeRepo(at(name).cwd);
    e.ok(['init', `${name} goal`, '--words', 'go'], at(name));
    e.ok(['add', `write to the customers of ${name}`, '--for', 'owner', '--plain', 'The customers learn the price.', '--words', 'w'], at(name));
  }
  const add = (name, text, place, to) => e.ok(['duty', 'add', '1', '-', '--place', place, '--to', to], { ...at(name), input: text });
  const agree = (name, no) => e.ok(['duty', 'agree', `O${no}`, '--read', e.json(['show', `O${no}`], at(name)).read, '--words', 'ok'], at(name));
  add('alpha', LETTER, 'e-mail', 'Anna Nowak');
  add('alpha', 'The shop is closed on Friday.', 'the shop channel', 'the whole team');
  add('beta', 'The order is on its way.', 'ticket 12', 'the buyer');
  add('beta', 'We open at nine.', 'the notice board', 'the neighbours');
  agree('beta', 1);
  agree('beta', 2);
  e.ok(['duty', 'done', 'O2', '--where', 'https://board.example/7', '--at', '2026-01-02T10:00Z'], at('beta'));
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  return at;
}

const events = (at, name) => {
  const dir = path.join(at(name).cwd, '.minions', 'events');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l))).sort((x, y) => x.n - y.n);
};

test('the hub lists what goes out from every board in one place with its full text and stage, and the owner agrees or turns down each there; a yes or a no to a text that changed meanwhile is refused', withEnv({ git: false }, async (e) => {
  const at = boards(e);
  const { child, url } = await startHub(e);
  try {
    const state = async () => JSON.parse((await raw(url, { path: '/state' })).body);
    const token = (await raw(url)).body.match(/<meta name="minions-token" content="([a-z0-9]+)">/)[1];
    const headers = { 'content-type': 'application/json', 'x-minions-token': token, origin: new URL(url).origin };
    const act = async (body, more = {}) => raw(url, { method: 'POST', path: '/act', headers: { ...headers, ...more }, body: JSON.stringify(body) });
    const answer = async (...a) => { const r = await act(...a); return { status: r.status, ...JSON.parse(r.body) }; };

    const { release, boards: list } = await state();
    const key = (name) => list.find((b) => b.name === name).key;
    const one = (rows, name, label) => rows.find((x) => x.boardName === name && x.label === label);
    assert.deepEqual(release.map((x) => [x.boardName, x.label, x.stage]).sort(), [['alpha', 'O1', 'waits'], ['alpha', 'O2', 'waits'], ['beta', 'O1', 'agreed'], ['beta', 'O2', 'out']]);
    const letter = one(release, 'alpha', 'O1');
    assert.deepEqual([letter.text, letter.place, letter.to, letter.card, letter.title, letter.board], [LETTER, 'e-mail', 'Anna Nowak', 1, 'write to the customers of alpha', key('alpha')]);
    assert.deepEqual([one(release, 'beta', 'O2').out.at, one(release, 'beta', 'O2').out.where], ['2026-01-02T10:00:00Z', 'https://board.example/7']);

    const yes = { do: 'agree', board: key('alpha'), item: 'O1', read: letter.read };
    let before = events(at, 'alpha').length;
    for (const [more, status] of [[{ 'x-minions-token': 'guessed' }, 403], [{ origin: 'http://pages.example' }, 403], [{ 'content-type': 'text/plain' }, 403], [{ host: 'pages.example' }, 403]]) assert.equal((await act(yes, more)).status, status);
    for (const body of [{ do: 'engine', on: true }, { do: 'answer' }, null]) assert.equal((await act(body)).status, 404);
    for (const part of [{ board: 'nothing-000000' }, { item: '1' }, { item: 'O9' }, { item: '--root' }, { read: undefined }]) assert.equal((await answer({ ...yes, ...part })).ok, false, JSON.stringify(part));
    assert.equal(events(at, 'alpha').length, before, 'a request that is refused records nothing');

    e.ok(['duty', 'edit', 'O1', 'the price is 13'], at('alpha'));
    before = events(at, 'alpha').length;
    for (const how of ['agree', 'turn-down']) {
      const r = await answer({ ...yes, do: how });
      assert.deepEqual([r.status, r.ok, r.changed], [422, false, true]);
      assert.match(r.said, /O1 does not read as .*it reads now, to Anna Nowak, e-mail:\nthe price is 13\n/);
    }
    assert.equal(events(at, 'alpha').length, before, 'neither his yes nor his no to the text of before is recorded');
    const anew = one((await state()).release, 'alpha', 'O1');
    assert.deepEqual([anew.text, anew.stage], ['the price is 13', 'waits']);

    assert.equal((await answer({ ...yes, read: anew.read })).ok, true);
    const agreed = events(at, 'alpha').at(-1);
    assert.deepEqual([agreed.do, agreed.by, agreed.via, agreed.words, agreed.text], ['duty.agree', 'owner', 'board', 'Agree', 'the price is 13']);
    assert.equal(one((await state()).release, 'alpha', 'O1').stage, 'agreed', 'the list read right after his yes shows it');

    const shop = one(release, 'alpha', 'O2');
    assert.equal((await answer({ do: 'turn-down', board: shop.board, item: 'O2', read: shop.read, why: 'we are open after all' })).ok, true);
    const no = events(at, 'alpha').at(-1);
    assert.deepEqual([no.do, no.by, no.via, no.words, no.why], ['duty.skip', 'owner', 'board', 'we are open after all', 'we are open after all']);
    const order = one(release, 'beta', 'O1');
    assert.equal((await answer({ do: 'turn-down', board: order.board, item: 'O1', read: order.read })).ok, true, 'he takes back what he agreed');
    assert.deepEqual([events(at, 'beta').at(-1).by, events(at, 'beta').at(-1).words], ['owner', 'Turn down']);
    assert.deepEqual((await state()).release.map((x) => [x.boardName, x.label, x.stage]).sort(), [['alpha', 'O1', 'agreed'], ['beta', 'O2', 'out']]);
    assert.equal((await answer({ do: 'turn-down', board: key('beta'), item: 'O2', read: one(release, 'beta', 'O2').read })).ok, false, 'what is out stays out');
  } finally {
    await stopByCommand(e, child, ['hub', '--stop'], { cwd: e.base });
  }
}));

test('on the list To release a text changed since the owner read it is shown anew and takes his answer only after he read it again', { skip, timeout: 240000 }, withEnv({ git: false }, async (e) => {
  const at = boards(e);
  const { child, url } = await startHub(e);
  const browser = await chromium.launch();
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', (x) => errors.push(String(x.stack || x)));
      await page.goto(url);
      await page.click('[data-k="to-release"]');
      await page.waitForSelector('.item[data-stage="waits"]');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `${viewport.width}: nothing is wider than the screen`);
      const wrong = await page.evaluate(() => [...document.querySelectorAll('.ltext')].filter((x) => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1).length);
      assert.equal(wrong, 0, 'every text is whole');
      assert.deepEqual(errors, []);
      await page.close();
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const sent = [];
    page.on('request', (r) => { if (r.method() !== 'GET') sent.push(JSON.parse(r.postData())); });
    await page.goto(`${url}#/release`);
    const item = (name, label) => `.item[data-item^="${name}-"][data-item$="/${label}"]`;
    const letter = item('alpha', 'O1');
    await page.waitForSelector(letter);
    assert.equal(await page.textContent(`${letter} .ltext`), LETTER);
    assert.equal(await page.locator('.item').count(), 3, 'what is out stands folded');
    await page.click('[data-k="fold-released"]');
    assert.match(await page.textContent(item('beta', 'O2')), /out.*We open at nine\..*Out:.*https:\/\/board\.example\/7/s);

    // a change that reaches the page while his question is open: the text he pressed on is the one his yes names
    await page.click(`${letter} [data-act="relagree"]`);
    assert.equal(await page.textContent('#layer .ltext'), LETTER);
    const before = events(at, 'alpha').length;
    e.ok(['duty', 'edit', 'O1', 'the price is 13'], at('alpha'));
    await page.click('[data-k="confirm-yes"]');
    await page.waitForFunction(() => /the text changed since you read it/.test(document.querySelector('#toast-t').textContent));
    await page.waitForSelector(`${letter} .changed`);
    assert.equal(await page.textContent(`${letter} .ltext`), 'the price is 13');
    assert.equal(events(at, 'alpha').length, before + 1, 'only the change is recorded');
    assert.equal(await page.locator(`${letter} [data-act="relagree"], ${letter} [data-act="reldown"]`).count(), 0, 'no answer before he read it again');

    await page.click(`${letter} [data-act="relread"]`);
    await page.click(`${letter} [data-act="relagree"]`);
    await page.click('[data-k="confirm-no"]');
    assert.equal(sent.length, 1, 'Cancel sends nothing');
    await page.click(`${letter} [data-act="relagree"]`);
    await page.click('[data-k="confirm-yes"]');
    await page.waitForSelector(`${letter}[data-stage="agreed"]`);

    const shop = item('alpha', 'O2');
    await page.click(`${shop} [data-act="reldown"]`);
    await page.fill('#rel-why', 'we are open after all');
    await page.click('[data-k="confirm-yes"]');
    await page.waitForSelector(shop, { state: 'detached' });
    assert.deepEqual(events(at, 'alpha').slice(-2).map((x) => [x.do, x.by, x.words]), [['duty.agree', 'owner', 'Agree'], ['duty.skip', 'owner', 'we are open after all']]);
    await page.waitForFunction(() => document.querySelector('#h1').textContent === 'No text waits for your yes');
  } finally {
    await browser.close();
    await stopByCommand(e, child, ['hub', '--stop'], { cwd: e.base });
  }
}));
