import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeServer, listenFree } from '../lib/server.mjs';
import { withEnv, SCRIPT, stopServer, track } from './helpers.mjs';

function startServer(e, extra = []) {
  const child = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0', ...extra], { cwd: e.dir, env: e.env() }));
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

function request(url, { method = 'GET', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

test('an answer of a board\'s server cannot be framed by a page of another site', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const { child, url } = await startServer(e);
  try {
    const res = await request(new URL('state', url));
    assert.equal(res.status, 200);
    const xfo = String(res.headers['x-frame-options'] ?? '').toLowerCase();
    const csp = String(res.headers['content-security-policy'] ?? '').toLowerCase();
    assert.ok(xfo === 'deny' || xfo === 'sameorigin' || /frame-ancestors/.test(csp), JSON.stringify(res.headers));
  } finally {
    await stopServer(e, child);
  }
}));

test('host forms, cross-site reads and exhibits: what the server refuses and how it serves', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'logo', '--c', '[owner] it looks right', '--words', 'a logo']);
  const svg = path.join(e.base, 'logo.svg');
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const bare = path.join(e.base, 'notes');
  fs.writeFileSync(bare, '<html><script>alert(1)</script></html>');
  e.ok(['exhibit', '1', svg]);
  e.ok(['exhibit', '1', bare]);
  const { child, url } = await startServer(e);
  const port = new URL(url).port;
  try {
    for (const host of [`LOCALHOST:${port}`, `[::1]:${port}`, '127.0.0.1']) {
      assert.equal((await request(new URL('state', url), { headers: { host } })).status, 200, host);
    }
    for (const host of [`localhost.:${port}`, `127.0.0.2:${port}`, `evil.example:${port}`, `localhost.evil.example:${port}`]) {
      assert.equal((await request(new URL('state', url), { headers: { host } })).status, 403, host);
    }
    const state = await request(new URL('state', url), { headers: { origin: 'http://evil.example' } });
    assert.equal(state.headers['access-control-allow-origin'], undefined);
    const files = fs.readdirSync(path.join(e.dir, '.minions', 'local', 'exhibits', '1'));
    for (const f of files) {
      const r = await request(new URL(`exhibit/1/${f}`, url));
      assert.equal(r.status, 200, f);
      assert.match(String(r.headers['content-security-policy']), /sandbox/, f);
      assert.equal(r.headers['x-content-type-options'], 'nosniff', f);
      if (!f.endsWith('.svg')) assert.equal(r.headers['content-type'], 'application/octet-stream', f);
    }
  } finally {
    await stopServer(e, child);
  }
  const { server, token } = makeServer(e.dir);
  const own = `http://127.0.0.1:${await listenFree(server, '127.0.0.1', 0)}/`;
  try {
    const viaQuery = await request(new URL(`act?token=${token}`, own), { method: 'POST', headers: { 'content-type': 'application/json', cookie: `token=${token}` }, body: JSON.stringify({ do: 'engine', on: false }) });
    assert.equal(viaQuery.status, 403);
    const foreign = await request(new URL('act', own), { method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token, origin: 'null' }, body: JSON.stringify({ do: 'engine', on: false }) });
    assert.equal(foreign.status, 403);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  assert.ok(!e.events().some((x) => x.do === 'seen' && x.via === 'board'));
}));
