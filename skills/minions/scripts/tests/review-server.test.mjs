import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, SCRIPT } from './helpers.mjs';

const todo = (why) => (process.env.MINIONS_REVIEW_STRICT ? {} : { todo: why });

function startServer(e) {
  const child = spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() });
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

async function stop(child) {
  const closed = new Promise((r) => child.on('close', r));
  child.kill();
  const t = setTimeout(() => child.kill('SIGKILL'), 5000);
  await closed;
  clearTimeout(t);
}

function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

test('a page of another site cannot act as the owner through /act', todo('/act takes any POST, also a text/plain one from a foreign Origin, so any web page the owner opens can add a card with a probe and run a command'), withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal']);
  const marker = path.join(e.base, 'ran.txt');
  const probe = script(e, 'payload.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'ran');\nprocess.exit(1);\n`);
  const { child, url } = await startServer(e);
  try {
    const res = await request(new URL('act', url), {
      method: 'POST',
      headers: { origin: 'http://pages.example', 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ do: 'add', title: 'nice to have', probe }),
    });
    assert.notEqual(res.status, 200, res.body);
  } finally {
    await stop(child);
  }
  assert.ok(!fs.existsSync(marker), 'the probe command ran on the owner\'s machine');
  assert.ok(!e.events().some((x) => x.do === 'card.add'));
}));

test('an HTML exhibit is not served as a live page on the board\'s own origin', todo('an agent\'s HTML exhibit runs with the origin of /act, so opening it can accept cards or turn the engine on in the owner\'s name'), withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal']);
  e.ok(['add', 'pricing page', '--c', '[owner] looks right', '--words', 'make a pricing page']);
  const page = path.join(e.base, 'pricing.html');
  fs.writeFileSync(page, "<script>fetch('/act', {method: 'POST', body: JSON.stringify({do: 'engine', on: true})})</script>\n");
  e.ok(['exhibit', '1', page, '--by', 'w1']);
  const { child, url } = await startServer(e);
  let res;
  try {
    res = await request(new URL('exhibit/1/pricing.html', url));
  } finally {
    await stop(child);
  }
  assert.equal(res.status, 200);
  const type = String(res.headers['content-type'] ?? '');
  const csp = String(res.headers['content-security-policy'] ?? '');
  const disposition = String(res.headers['content-disposition'] ?? '');
  assert.ok(!type.startsWith('text/html') || /\bsandbox\b/.test(csp) || /attachment/.test(disposition), `served as ${type} with no sandbox`);
}));

test('serve --stop does not kill a process that only reuses the pid of a server that is gone', todo('server.json is trusted by pid alone, so after a crash or restart --stop kills whatever process holds that pid now'), withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal']);
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: other.pid, port: 4517, url: 'http://127.0.0.1:4517/', started: '2026-12-01T08:00:00Z' }));
    const status = e.run(['serve', '--status']);
    const ended = new Promise((resolve) => other.once('exit', (code, signal) => resolve(signal ?? code)));
    e.run(['serve', '--stop']);
    const how = await Promise.race([ended, new Promise((resolve) => setTimeout(() => resolve(null), 1000))]);
    assert.equal(how, null, `serve --stop killed an unrelated process with ${how} (status said: ${status.out.trim()})`);
  } finally {
    other.kill('SIGKILL');
  }
}));
