import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { testClock } from '../lib/clock.mjs';
import { withEnv, git, PROCESSES, until, boardOf } from './helpers.mjs';
import { makeServer, listenFree, FONTS_DIR, PAGE_FILE } from '../lib/server.mjs';
import { encodingOf } from '../lib/wire.mjs';

function get(port, url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

const unpacked = (r) => {
  const how = r.headers['content-encoding'];
  return how === 'br' ? zlib.brotliDecompressSync(r.body) : how === 'gzip' ? zlib.gunzipSync(r.body) : r.body;
};

// a state of a board that takes long to build is answered from the one held until that build ends: a change shows once it is built
async function untilBuilt(state, ok) {
  let s = await state();
  for (let i = 0; i < 100 && !ok(s); i += 1) {
    await new Promise((done) => setTimeout(done, 100));
    s = await state();
  }
  return s;
}

async function serving(root, token, fn) {
  const { server } = makeServer(root, { token });
  const port = await listenFree(server, '127.0.0.1', 0);
  try {
    await fn(port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test('wire: the encoding is the one the browser asks for, brotli before gzip, none when it refuses or asks nothing', () => {
  assert.equal(encodingOf('gzip, deflate, br'), 'br');
  assert.equal(encodingOf('gzip, deflate'), 'gzip');
  assert.equal(encodingOf('br;q=0, gzip'), 'gzip');
  assert.equal(encodingOf('br;q=0.1, gzip;q=1'), 'gzip');
  assert.equal(encodingOf('*'), 'br');
  assert.equal(encodingOf('identity'), null);
  assert.equal(encodingOf(undefined), null);
});

test('wire: the page and the fonts are compressed in the encoding asked, the state in brotli and never gzipped; the page and the fonts revalidate by content and a new token is never answered 304', withEnv({}, async (e) => {
  e.ok(['init', 'send it small', '--words', 'go']);
  const font = fs.readdirSync(FONTS_DIR).find((f) => f.endsWith('.woff2'));
  let pageTag;
  await serving(e.dir, 'tokenone', async (port) => {
    for (const encoding of ['br', 'gzip']) {
      const page = await get(port, '/', { 'accept-encoding': encoding });
      assert.equal(page.headers['content-encoding'], encoding);
      assert.equal(page.headers['cache-control'], 'private, no-cache');
      assert.equal(page.headers['x-frame-options'], 'DENY');
      assert.match(unpacked(page).toString(), /content="tokenone"/);
      assert.ok(page.body.length < fs.statSync(PAGE_FILE).size / 2);
      const again = await get(port, '/', { 'accept-encoding': encoding, 'if-none-match': page.headers.etag });
      assert.equal(again.status, 304);
      assert.equal(again.body.length, 0);
      assert.equal(again.headers['x-frame-options'], 'DENY');
      pageTag = page.headers.etag;
      const f = await get(port, `/fonts/${font}`, { 'accept-encoding': encoding });
      assert.equal(f.headers['content-encoding'], encoding);
      assert.deepEqual(unpacked(f), fs.readFileSync(path.join(FONTS_DIR, font)));
      assert.equal((await get(port, `/fonts/${font}`, { 'accept-encoding': encoding, 'if-none-match': f.headers.etag })).status, 304);
      const state = await until('the board is built', async () => {
        const r = await get(port, '/state', { 'accept-encoding': encoding });
        return JSON.parse(unpacked(r)).building ? null : r;
      });
      assert.equal(state.headers['content-encoding'], encoding === 'br' ? 'br' : undefined);
      assert.equal(state.headers['cache-control'], 'no-store');
      assert.equal(JSON.parse(unpacked(state)).board.goal, 'send it small');
    }
    const plain = await get(port, '/');
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.match(plain.body.toString(), /content="tokenone"/);
  });
  await serving(e.dir, 'tokentwo', async (port) => {
    const page = await get(port, '/', { 'accept-encoding': 'gzip', 'if-none-match': pageTag });
    assert.equal(page.status, 200);
    assert.match(unpacked(page).toString(), /content="tokentwo"/);
  });
}));

test('wire: the state is built once while nothing changes and again after the record or the target changes', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, async (e) => {
  e.ok(['init', 'keep it', '--words', 'go']);
  await serving(e.dir, 'token', async (port) => {
    const state = async () => JSON.parse((await get(port, '/state')).body);
    const first = await boardOf(state);
    testClock.shift(2000);
    assert.equal((await state()).at, first.at);
    e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
    const second = await untilBuilt(state, (s) => s.columns.ready.length === 1);
    assert.equal(second.columns.ready.length, 1);
    fs.writeFileSync(path.join(e.dir, 'aside.txt'), 'aside\n');
    git(e.dir, 'add', 'aside.txt');
    git(e.dir, 'commit', '-q', '-m', 'aside');
    const third = await untilBuilt(state, (s) => s.health.side_work.value === second.health.side_work.value + 1);
    assert.equal(third.health.side_work.value, second.health.side_work.value + 1);
  });
}));
