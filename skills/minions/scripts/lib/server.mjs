import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { pidAlive, readJson, Refusal, sleepSync } from './util.mjs';

export function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
}

export function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export function hostOf(header) {
  const h = String(header ?? '').trim().toLowerCase();
  if (!h) return '';
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.replace(/:\d*$/, '');
}

export function hostAllowed(header, allow = []) {
  const h = hostOf(header);
  return !!h && (LOOPBACK.has(h) || allow.some((a) => hostOf(a) === h));
}

export function rootCtx(root) {
  const ctx = new Ctx({ args: parseArgs([], new Set()), cwd: root, env: process.env, stdin: () => '', command: 'board' });
  ctx.root = root;
  return ctx;
}

// The record a board is read from: its runs folder, its events and the list of its repositories.
export function recordSignature(root) {
  const parts = [];
  // A board keeps every run's log for good, tens of thousands of them; listing them on each tick stalls the hub.
  // A run that ends writes an event, so the directory's own stamp is enough to see a run start.
  try {
    const st = fs.statSync(path.join(root, '.minions', 'local', 'runs'));
    parts.push(`runs:${st.mtimeMs}`);
  } catch {}
  for (const d of [['events'], ['local', 'shared', 'events']]) {
    const dir = path.join(root, '.minions', ...d);
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.sort()) {
      if (!/\.(jsonl|log)$/.test(n)) continue;
      try {
        const st = fs.statSync(path.join(dir, n));
        parts.push(`${n}:${st.size}:${st.mtimeMs}`);
      } catch {}
    }
  }
  try {
    const st = fs.statSync(path.join(root, '.minions', 'local', 'repos.json'));
    parts.push(`repos:${st.size}:${st.mtimeMs}`);
  } catch {}
  return parts.join('|');
}

export function listen(server, host, port) {
  return new Promise((resolve, reject) => {
    const onError = (e) => {
      server.off('listening', onListen);
      reject(e);
    };
    const onListen = () => {
      server.off('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(port, host);
  });
}

export function stopPid(pid) {
  if (!pid || !pidAlive(pid)) return;
  try { process.kill(pid, 'SIGTERM'); } catch {}
  for (let i = 0; i < 50 && pidAlive(pid); i++) sleepSync(100);
  if (!pidAlive(pid)) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  else {
    try { process.kill(pid, 'SIGKILL'); } catch {}
  }
  for (let i = 0; i < 50 && pidAlive(pid); i++) sleepSync(100);
}

// the printed address is the one the server listens on and the one it accepts as Host; a wildcard is printed as the loopback
function addressOf(rec) {
  const header = /^http:\/\/([^/]+)/.exec(rec.url ?? '')?.[1] ?? `127.0.0.1:${rec.port}`;
  return { host: header.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''), header };
}

function answer(rec, ms) {
  return new Promise((resolve) => {
    if (!rec?.port || !rec.id) return resolve('no');
    let late = false;
    const { host, header } = addressOf(rec);
    const req = http.get({ host, port: rec.port, path: '/ping', headers: { host: header }, timeout: ms }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => {
        try {
          const { id } = JSON.parse(data);
          resolve(id === rec.id ? 'yes' : id ? 'other' : 'no');
        } catch {
          resolve('no');
        }
      });
    });
    req.on('timeout', () => {
      late = true;
      req.destroy();
    });
    req.on('error', () => resolve(late ? 'late' : 'no'));
  });
}

// a hub that takes the connection and answers late is busy reading its boards, not gone
const BUSY_PING_MS = 60000;

// silent: the recorded process lives and nothing says its server is gone, so the record stays; another server answering at its port does not say it either (macOS lets one bind a port a wildcard server holds)
export async function lookForServer(file) {
  const rec = readJson(file, null);
  if (!rec || !pidAlive(rec.pid)) return {};
  let said = await answer(rec, 1500);
  if (said === 'late' && pidAlive(rec.pid)) said = await answer(rec, BUSY_PING_MS);
  if (said === 'yes') return { running: rec };
  if (!rec.id || !rec.port || !pidAlive(rec.pid)) return {};
  return { silent: rec };
}

export function silentStatus(ctx, rec) {
  ctx.out(`no answer from ${rec.url}; its process ${rec.pid} still runs`);
  return { running: null, url: rec.url, pid: rec.pid, port: rec.port, started: rec.started };
}

export function silentRefusal(ctx, rec, file) {
  return new Refusal(`the hub at ${rec.url} was not stopped: it does not answer and its process ${rec.pid} still runs, so its record is kept`, `do: end process ${rec.pid} if it is that hub, or delete ${file} if it is not; then ${ctx.cmd('hub --stop')}`);
}
