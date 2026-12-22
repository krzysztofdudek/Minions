import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { testClock } from '../lib/clock.mjs';
import { withEnv, git, PROCESSES, until, boardOf } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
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

test('wire: the state is compressed in brotli and never gzipped, and is not to be cached', withEnv({}, async (e) => {
  e.ok(['init', 'send it small', '--words', 'go']);
  await serving(e.dir, 'token', async (port) => {
    for (const encoding of ['br', 'gzip']) {
      const state = await until('the board is built', async () => {
        const r = await get(port, '/state', { 'accept-encoding': encoding });
        return JSON.parse(unpacked(r)).building ? null : r;
      });
      assert.equal(state.headers['content-encoding'], encoding === 'br' ? 'br' : undefined);
      assert.equal(state.headers['cache-control'], 'no-store');
      assert.equal(JSON.parse(unpacked(state)).board.goal, 'send it small');
    }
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
