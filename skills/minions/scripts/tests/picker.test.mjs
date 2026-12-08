import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { makeServer, listenFree, PAGE_FILE, PICKER_FILE } from '../lib/server.mjs';
import { makeHub, boardKey, HUB_PAGE } from '../lib/hub.mjs';

const board = () => fs.readFileSync(PAGE_FILE, 'utf8');
const hub = () => fs.readFileSync(HUB_PAGE, 'utf8');
const picker = () => fs.readFileSync(PICKER_FILE, 'utf8');

test('page and hub: no native select is left; every filter and selector of the board page is the one picker, loaded before the page script, and the hub has none', () => {
  for (const [name, html] of [['board', board()], ['hub', hub()]]) assert.doesNotMatch(html, /<select\b/, `${name} still builds a native select`);
  for (const [name, html, src] of [['board', board(), 'picker.js']]) {
    const tag = `<script src="${src}"></script>`;
    assert.ok(html.includes(tag), `${name} does not load the picker`);
    assert.ok(html.indexOf(tag) < html.indexOf('<script>'), `${name} loads the picker after its own script`);
  }
  const defined = (html) => [...html.matchAll(/Picker\.define\('([\w-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(defined(board()), ['tag', 'area', 'ref', 'label'], 'the reach of the new-rule form went with the form: an agent records a rule');
  assert.deepEqual(defined(hub()), [], 'the hub\'s For you has no filter');
  assert.ok(!hub().includes('picker.js'), 'the hub loads no picker');
});

test('picker: only a click opens or closes it, and its open panel lives outside what the pages redraw', () => {
  const js = picker();
  assert.doesNotMatch(js, /addEventListener\('touch(start|end|move)'/);
  assert.match(js, /document\.addEventListener\('pointerdown', \(e\) => \{ P\.touch = e\.pointerType === 'touch' \|\| e\.pointerType === 'pen'; \}, true\);/);
  assert.match(js, /document\.body\.appendChild\(root\);/);
  assert.match(js, /new MutationObserver\(\(recs\) => \{ if \(P\.id && recs\.some\(\(r\) => !root\.contains\(r\.target\)\)\) schedule\(\); \}\)/);
  const opens = js.split('\n').filter((l) => /\bopen\((id|t\.getAttribute\('data-pk'\))\)/.test(l) && !/^function open/.test(l));
  assert.equal(opens.length, 2, 'a click on the button and ArrowDown on it are the only ways in: ' + opens.join(' | '));
});

test('picker: Done closes the list, and a filter chosen in the Filters sheet closes that sheet too', () => {
  assert.match(picker(), /if \(e\.target\.closest\('\.pk-done'\)\) \{ const sp = spec\(P\.id\); close\(true\); if \(sp && sp\.onDone\) sp\.onDone\(\); \}/);
  const html = board();
  assert.match(html, /function closeFilterSheet\(\) \{ if \(\$\('#fsh-t'\)\) closeLayer\(\); \}/);
  for (const id of ['tag', 'area', 'ref']) {
    const start = html.indexOf(`Picker.define('${id}'`);
    assert.ok(start >= 0, id);
    const end = html.indexOf('Picker.define(', start + 1);
    assert.match(html.slice(start, end), /onDone: closeFilterSheet/, `${id} keeps the Filters sheet open after Done`);
  }
});

test('page and hub serve the picker, also to a board shown inside the hub', withEnv({ git: false }, async (e) => {
  const listen = async (server) => `http://127.0.0.1:${await listenFree(server, '127.0.0.1', 0)}`;
  const close = (server) => { server.closeAllConnections?.(); return new Promise((r) => server.close(r)); };
  const same = fs.readFileSync(PICKER_FILE, 'utf8');
  const alone = makeServer(e.dir);
  const saved = process.env.MINIONS_HOME;
  process.env.MINIONS_HOME = path.join(e.base, 'home');
  e.ok(['hub', 'find', 'add', e.dir], { cwd: e.base });
  const h = makeHub({ env: process.env, syncEvery: 0 });
  try {
    const a = await listen(alone.server);
    const b = await listen(h.server);
    for (const url of [`${a}/picker.js`, `${b}/picker.js`, `${b}/b/${encodeURIComponent(boardKey(e.dir))}/picker.js`]) {
      const r = await fetch(url);
      assert.equal(r.status, 200, url);
      assert.match(r.headers.get('content-type'), /^text\/javascript/, url);
      assert.equal(await r.text(), same, url);
    }
  } finally {
    await close(alone.server);
    await close(h.server);
    alone.changes.close();
    if (saved === undefined) delete process.env.MINIONS_HOME;
    else process.env.MINIONS_HOME = saved;
  }
}));
