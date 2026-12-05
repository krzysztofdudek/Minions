import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { isRecord, locateRoot } from './root.mjs';
import { ownerItems } from './views.mjs';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { engineStatus, standsOn, STANDS } from './live.mjs';
import { engineDriver, driverText, drivenElsewhere, serverRecord } from './engine.mjs';
import { readEvents, localDir } from './store.mjs';
import { SCRIPT } from './context.mjs';
import { isSharedRecord, syncInBackground } from './sync.mjs';
import {
  PAGE_DIR, FONTS_DIR, TYPES, NO_FRAMES, send, sendJson, sendFileUnder, hostAllowed, makeServer, rootCtx, changeSignature, listenFree, stopPid, runningServer,
} from './server.mjs';
import { userDir, settingsFile, readSettings, machineName } from './machine.mjs';
import { readJson, writeJson, nowIso, randomBase36, realpath, Refusal, UsageError, plural } from './util.mjs';

export { userDir };

export const HUB_PORT = 4516;
export const HUB_PAGE = path.join(PAGE_DIR, 'hub.html');
export const COLUMNS = ['ideas', 'considering', 'ready', 'doing', 'checking', 'done', 'parked'];

const SCAN_EVERY = 5000;
export const SYNC_EVERY = 60;
const DEEP = 8;
const SKIP = new Set(['.git', 'node_modules', '.minions']);

export const QUEUE_OF = {
  question: 'himself', tick: 'himself', markers: 'himself', task: 'himself', refs: 'himself', merge: 'himself',
  ideas: 'ready', considering: 'ready', agreed: 'ready', requirement: 'ready',
};

export const hubFile = (env) => path.join(userDir(env), 'hub.json');

export function patternsOf(env) {
  const find = readSettings(env).hub?.find;
  return Array.isArray(find) ? find.map(String).filter(Boolean) : [];
}

function savePatterns(env, list) {
  const s = readSettings(env);
  s.hub = { ...(s.hub ?? {}), find: list };
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s);
}

function homeOf(env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function expandPattern(p, env = process.env) {
  const s = String(p).trim();
  if (s === '~') return homeOf(env);
  if (/^~[\\/]/.test(s)) return path.join(homeOf(env), s.slice(2));
  return path.resolve(s);
}

function globRe(seg) {
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (ch === '*') re += '[^/\\\\]*';
    else if (ch === '?') re += '[^/\\\\]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

const wild = (seg) => /[*?]/.test(seg);

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(dir, e.name)))).map((e) => e.name);
  } catch {
    return [];
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function matchDirs(pattern, env = process.env) {
  const abs = expandPattern(pattern, env);
  const parts = abs.split(/[\\/]+/);
  const first = parts.findIndex(wild);
  if (first < 0) return isDir(abs) ? [abs] : [];
  let base = parts.slice(0, first).join(path.sep);
  if (!base || /^[A-Za-z]:$/.test(base)) base += path.sep;
  const out = [];
  const seen = new Set();
  const walk = (dir, rest, depth) => {
    if (!rest.length) {
      if (!seen.has(dir)) {
        seen.add(dir);
        out.push(dir);
      }
      return;
    }
    const [seg, ...more] = rest;
    if (seg === '**') {
      walk(dir, more, depth);
      if (depth >= DEEP) return;
      for (const name of subdirs(dir)) if (!SKIP.has(name) && !name.startsWith('.')) walk(path.join(dir, name), rest, depth + 1);
      return;
    }
    if (!wild(seg)) {
      const next = path.join(dir, seg);
      if (isDir(next)) walk(next, more, depth);
      return;
    }
    const re = globRe(seg);
    for (const name of subdirs(dir)) {
      if (SKIP.has(name) || (name.startsWith('.') && !seg.startsWith('.'))) continue;
      if (re.test(name)) walk(path.join(dir, name), more, depth);
    }
  };
  walk(base, parts.slice(first), 0);
  return out;
}

function canonical(dir) {
  try {
    const r = locateRoot({ cwd: dir, env: {} });
    if (r && isRecord(r.root)) return r.root;
  } catch {}
  return realpath(dir);
}

export function findBoards(patterns, env = process.env) {
  const roots = new Map();
  for (const p of patterns) {
    for (const dir of matchDirs(p, env)) {
      if (!isRecord(dir)) continue;
      const root = canonical(dir);
      if (!roots.has(root)) roots.set(root, p);
    }
  }
  return [...roots.keys()].sort((a, b) => path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b));
}

export function boardKey(root) {
  const name = path.basename(root).toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'board';
  return `${name}-${crypto.createHash('sha1').update(root).digest('hex').slice(0, 6)}`;
}

function cardIndex(b) {
  const byNo = new Map();
  for (const c of b.cards.values()) byNo.set(c.no, c);
  return byNo;
}

function agentNames(b) {
  const names = new Set(['engine', 'board']);
  for (const x of b.batches.values()) if (x.worker) names.add(x.worker);
  for (const r of b.reviews.values()) if (r.reviewer) names.add(r.reviewer);
  return names;
}

function leadOf(ctx, b) {
  const eng = engineStatus(ctx);
  const leads = [...(b.leads?.values() ?? [])].filter((l) => l.state === 'open');
  const deciding = leads.length ? ` · ${plural(leads.length, 'lead agent')} deciding: ${leads.map((l) => `L${l.no}`).join(' ')}` : '';
  const away = drivenElsewhere(b, ctx.env);
  if (away) return { who: 'engine', line: `the engine on ${away}${deciding}`, at: b.engine.at ?? null };
  if (eng.on && (serverRecord(ctx) || engineDriver(ctx.root))) return { who: 'engine', line: `the engine: ${eng.why ?? 'at work'}${deciding}`, at: b.engine.at ?? null };
  const agents = agentNames(b);
  const last = [...b.events].reverse().find((e) => e.by && !agents.has(e.by) && e.by !== 'owner');
  if (eng.on) return { who: null, line: `nobody: the engine is on, but nothing drives it${deciding}`, at: b.engine.at ?? null };
  if (last) return { who: last.by, line: `${last.by} at the console${deciding}`, at: last.at };
  return { who: null, line: `nobody yet${deciding}`, at: null };
}

const exhibitUrl = (key, file) => `/b/${key}/exhibit/${file.split('/').map(encodeURIComponent).join('/')}`;

function itemId(w) {
  if (w.kind === 'question') return w.label;
  if (w.kind === 'markers') return `markers-${w.label}`;
  if (w.kind === 'tick') return w.series ? `S-${w.series}` : `T${w.label}`;
  if (w.kind === 'considering') return 'considering';
  if (w.kind === 'refs') return 'refs';
  if (w.kind === 'ideas') return w.release ? `B${w.label}` : 'ideas';
  return `${w.kind}-${w.label}`;
}

function queueItems(ctx, b, key, name) {
  const byNo = cardIndex(b);
  return ownerItems(ctx).map((w) => {
    const nos = [...new Set([...(w.cards ?? []), ...(w.card != null ? [w.card] : [])])];
    const cards = nos.map((n) => byNo.get(n)).filter(Boolean);
    const series = [...new Set([...(w.series ? [w.series] : []), ...cards.flatMap((c) => c.tags ?? [])])].sort();
    const refs = [...new Set(cards.flatMap((c) => c.refs ?? []))].sort();
    const exhibits = cards.flatMap((c) => (c.exhibits ?? []).map((x) => ({ card: c.no, file: x.file, caption: x.caption ?? null, url: exhibitUrl(key, x.file) })));
    const plain = w.kind === 'question' || w.kind === 'markers' ? w.title : cards.length === 1 ? cards[0].plain ?? cards[0].title : w.title;
    return {
      board: key, boardName: name, queue: QUEUE_OF[w.kind] ?? 'himself', kind: w.kind, label: w.label, title: w.title, plain,
      default: w.default ?? null, holds: w.holds ?? cards.length, since: w.since ?? null, release: !!w.release,
      cards: cards.map((c) => ({ no: c.no, title: c.title, plain: c.plain ?? null })),
      pending: w.pending ?? null, series, refs, exhibits, open: `#/b/${key}/turn/${encodeURIComponent(itemId(w))}`,
    };
  });
}

export function boardSummary(root, hubPid = process.pid) {
  const key = boardKey(root);
  const name = path.basename(root) || root;
  const base = { key, name, root, url: `/b/${key}/` };
  try {
    const ctx = rootCtx(root);
    const b = ctx.board();
    const columns = Object.fromEntries(COLUMNS.map((c) => [c, b.cardsIn(c).length]));
    const items = queueItems(ctx, b, key, name);
    const series = [...new Set([...b.series.keys(), ...[...b.cards.values()].flatMap((c) => c.tags ?? [])])].sort();
    const d = engineDriver(root);
    const driver = d ? { via: d.via, url: d.url, pid: d.parent ?? d.pid, here: d.parent === hubPid, text: driverText(d) } : null;
    return {
      ...base, goal: b.goal ?? null, columns, batches: b.openBatches().length, lead: leadOf(ctx, b), waiting: items.length,
      engine: { on: !!b.engine.on, machine: b.engine.machine ?? null, elsewhere: drivenElsewhere(b, ctx.env), driver }, stands: standsOn(ctx), series, items, error: null,
    };
  } catch (e) {
    return { ...base, goal: null, columns: null, lead: null, waiting: 0, engine: null, stands: null, series: [], items: [], error: e.message || String(e) };
  }
}

function hubSignature(roots) {
  return roots.map((r) => {
    let srv = '';
    for (const f of [['server.json'], ['engine.lock', 'holder.json']]) {
      try { srv += `${fs.statSync(path.join(r, '.minions', 'local', ...f)).mtimeMs};`; } catch {}
    }
    return `${r}#${changeSignature(r)}#${srv}`;
  }).join('\n');
}

export function hubState(roots, cache = new Map(), patterns = [], hubPid = process.pid) {
  const boards = roots.map((root) => {
    const sig = hubSignature([root]);
    const hit = cache.get(root);
    if (hit && hit.sig === sig && Date.now() - hit.at < 15000) return hit.summary;
    const summary = boardSummary(root, hubPid);
    cache.set(root, { sig, at: Date.now(), summary });
    return summary;
  });
  for (const k of cache.keys()) if (!roots.includes(k)) cache.delete(k);
  const items = boards.flatMap((b) => b.items);
  const order = (x, y) => y.holds - x.holds || String(x.since ?? '').localeCompare(String(y.since ?? ''));
  return {
    at: nowIso(), patterns, machine: machineStands(boards),
    boards: boards.map(({ items: _i, ...b }) => b),
    queues: {
      himself: items.filter((i) => i.queue === 'himself').sort(order),
      ready: items.filter((i) => i.queue !== 'himself').sort(order),
    },
  };
}

export function machineStands(boards, name = machineName()) {
  const read = boards.filter((b) => b.stands);
  const counts = Object.fromEntries(STANDS.map((k) => [k, read.reduce((n, b) => n + (b.stands.counts[k] ?? 0), 0)]));
  const agents = read.reduce((n, b) => n + b.stands.agents, 0);
  const stale = read.flatMap((b) => b.stands.stale.map((x) => ({ ...x, board: b.key, boardName: b.name })));
  const live = read.filter((b) => b.engine?.on);
  const held = (k) => live.filter((b) => b.stands.on === k);
  const heldBy = (why) => read.filter((b) => b.stands.held === why).length;
  const starting = live.filter((b) => b.stands.starting).length;
  const off = heldBy('off');
  let on = STANDS.find((k) => held(k).length) ?? (agents || starting ? 'nothing' : off ? 'owner' : 'nothing');
  const owner = () => {
    const parts = [
      counts.owner ? plural(counts.owner, 'thing') : null,
      heldBy('undriven') ? `${plural(heldBy('undriven'), 'board')} with the engine on that nothing drives` : null,
      off ? `${plural(off, 'board')} with work left and the engine off` : null,
    ].filter(Boolean);
    return `the owner: ${parts.join(', ')}`;
  };
  const say = {
    credit: () => 'credit',
    owner,
    gates: () => `the gates of ${plural(counts.gates, 'pull request')}`,
    outside: () => `people outside: ${plural(counts.outside, 'question')}`,
    away: () => 'a place this machine cannot reach',
  };
  const holding = on === 'owner' ? read.filter((b) => b.stands.on === 'owner').length : held(on).length;
  let line;
  if (on !== 'nothing') line = `${say[on]()}${read.length > 1 ? ` · holds ${holding} of ${plural(read.length, 'board')}` : ''}`;
  else if (agents) line = `nothing: ${plural(agents, 'agent')} at work`;
  else if (starting) line = `nothing: work is starting on ${plural(starting, 'board')}`;
  else line = read.length ? 'nothing: nothing is left to do' : 'nothing: no board yet';
  const also = STANDS.filter((k) => k !== on && k !== 'credit' && counts[k]).map((k) => (k === 'owner' ? `the owner: ${plural(counts.owner, 'thing')}` : say[k]()));
  const driven = read.filter((b) => b.engine?.driver?.here).length;
  return { name, on, line: `${name} stands on ${line}${also.length ? ` · also ${also.join(', ')}` : ''}`, counts, agents, driven, stale };
}

function framed(headers) {
  if (!headers || typeof headers !== 'object' || headers['x-frame-options'] !== 'DENY') return headers;
  return { ...headers, 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'" };
}

export function hubPage() {
  return fs.readFileSync(HUB_PAGE, 'utf8');
}

function ownWriter(root) {
  try {
    return fs.readFileSync(localDir(root, 'writer'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function engineWanted(root, cache, env) {
  const sig = changeSignature(root);
  const hit = cache.get(root);
  if (hit && hit.sig === sig) return hit;
  let on = false;
  let mode = 'local';
  let machine = null;
  let last = -1;
  const writer = ownWriter(root);
  const running = new Set();
  try {
    for (const e of readEvents(root)) {
      if (e.do === 'init') mode = e.mode ?? mode;
      if (e.do === 'engine' && e.n >= last) {
        last = e.n;
        on = !!e.on;
        machine = e.machine ?? null;
      }
      if (writer && (e.do === 'agent.start' || (e.do === 'run' && e.state === 'running')) && e.id.startsWith(`${writer}.`)) running.add(e.id);
      if (e.do === 'agent.end') running.delete(e.agent);
      if (e.do === 'run.end') running.delete(e.run);
    }
  } catch {
    on = false;
  }
  const v = { sig, on, elsewhere: drivenElsewhere({ mode, engine: { on, machine } }, env), own: running.size };
  cache.set(root, v);
  return v;
}

export function makeDriver({ env = process.env, log = () => {} } = {}) {
  const engines = new Map();
  const wanted = new Map();
  let url = null;
  const say = (root, line) => log(`${path.basename(root)}: ${line}`);

  const stop = (root) => {
    const e = engines.get(root);
    if (e?.child && e.child.exitCode == null && e.child.signalCode == null) e.child.kill();
  };

  const start = (root) => {
    const key = boardKey(root);
    const child = spawn(process.execPath, [SCRIPT, '_engine', '--root', root, '--parent', String(process.pid), '--via', 'hub', '--url', `${url}b/${key}/`], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env,
    });
    const e = engines.get(root) ?? { fails: 0, next: 0 };
    Object.assign(e, { child, started: Date.now() });
    engines.set(root, e);
    for (const stream of [child.stdout, child.stderr]) readline.createInterface({ input: stream }).on('line', (l) => say(root, l));
    child.once('exit', () => {
      const lived = Date.now() - e.started;
      e.fails = lived < 30000 ? e.fails + 1 : 0;
      e.next = Date.now() + (e.fails ? Math.min(60000, 1000 * 2 ** e.fails) : 0);
      e.child = null;
    });
  };

  const pass = (roots) => {
    if (!url) return;
    for (const root of [...engines.keys()]) if (!roots.includes(root)) stop(root);
    for (const root of roots) {
      const w = engineWanted(root, wanted, env);
      const mine = engines.get(root);
      const live = !!mine?.child;
      if (!w.on || (w.elsewhere && !w.own)) {
        if (live) stop(root);
        continue;
      }
      if (live || Date.now() < (mine?.next ?? 0)) continue;
      if (engineDriver(root)) continue;
      start(root);
    }
    for (const k of wanted.keys()) if (!roots.includes(k)) wanted.delete(k);
  };

  const close = () => {
    const kids = [...engines.values()].map((e) => e.child).filter(Boolean);
    for (const c of kids) c.kill();
    return Promise.all(kids.map((c) => (c.exitCode != null || c.signalCode != null ? null : new Promise((r) => c.once('exit', r)))));
  };

  return { pass, close, begin: (u) => { url = u; }, driving: () => [...engines].filter(([, e]) => e.child).map(([root]) => root) };
}

export function makeHub({ env = process.env, token = randomBase36(24), id = randomBase36(16), allowHosts = [], scanEvery = SCAN_EVERY, driver = null, syncEvery = SYNC_EVERY * 1000 } = {}) {
  let roots = [];
  let byKey = new Map();
  let lastScan = 0;
  let sig = '';
  const cache = new Map();
  const served = new Map();
  const clients = new Set();

  const scan = () => {
    lastScan = Date.now();
    roots = findBoards(patternsOf(env), env);
    byKey = new Map(roots.map((r) => [boardKey(r), r]));
    for (const [key, s] of served) {
      if (byKey.get(key) === s.root) continue;
      s.changes.close();
      served.delete(key);
    }
    driver?.pass(roots);
  };
  const fresh = () => {
    if (Date.now() - lastScan >= scanEvery) scan();
  };
  scan();
  sig = hubSignature(roots);

  const broadcast = (text) => {
    for (const res of clients) res.write(text);
  };
  const tick = () => {
    fresh();
    const now = hubSignature(roots);
    if (now === sig) return;
    sig = now;
    broadcast(`event: change\ndata: ${JSON.stringify({ boards: roots.length })}\n\n`);
  };
  const poll = setInterval(tick, 2000);
  const keep = setInterval(() => broadcast(': ping\n\n'), 20000);
  const syncing = new Set();
  const syncAll = () => {
    fresh();
    for (const root of roots) {
      if (syncing.has(root) || !isSharedRecord(root)) continue;
      syncing.add(root);
      syncInBackground(root, env).then(() => syncing.delete(root));
    }
  };
  const syncs = syncEvery > 0 ? setInterval(syncAll, syncEvery) : null;

  const boardServer = (key) => {
    const root = byKey.get(key);
    if (!root) return null;
    let s = served.get(key);
    if (!s) {
      const made = makeServer(root, { token, id: randomBase36(16), allowHosts });
      s = { root, server: made.server, changes: made.changes };
      served.set(key, s);
    }
    return s;
  };

  const server = http.createServer((req, res) => {
    try {
      if (!hostAllowed(req.headers.host, allowHosts)) return send(res, 403, 'this server answers only on the loopback address');
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      let m;
      if ((m = p.match(/^\/b\/([^/]+)(\/.*)?$/))) {
        let key;
        try { key = decodeURIComponent(m[1]); } catch { return send(res, 404, 'not found'); }
        if (!byKey.has(key)) scan();
        const s = boardServer(key);
        if (!s) return send(res, 404, 'the hub holds no such board');
        if (!m[2]) {
          res.writeHead(301, { location: `/b/${m[1]}/${url.search}`, 'cache-control': 'no-store', ...NO_FRAMES });
          return res.end();
        }
        req.url = m[2] + url.search;
        const writeHead = res.writeHead;
        res.writeHead = function (status, ...rest) {
          const i = rest.length - 1;
          if (i >= 0 && rest[i] && typeof rest[i] === 'object') rest[i] = framed(rest[i]);
          return writeHead.call(this, status, ...rest);
        };
        s.server.emit('request', req, res);
        return;
      }
      if (req.method !== 'GET') return send(res, 404, 'not found');
      if (p === '/ping') return sendJson(res, 200, { id, hub: true, pid: process.pid });
      if (p === '/' || p === '/index.html') return send(res, 200, hubPage(), TYPES['.html']);
      if (p === '/icon.svg') return sendFileUnder(res, PAGE_DIR, 'yggdrasil.svg');
      if (p.startsWith('/fonts/')) return sendFileUnder(res, FONTS_DIR, p.slice(7));
      if (p === '/state') {
        if (url.searchParams.has('scan')) scan();
        else fresh();
        return sendJson(res, 200, hubState(roots, cache, patternsOf(env)));
      }
      if (p === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...NO_FRAMES });
        res.write(`event: hello\ndata: ${JSON.stringify({ boards: roots.length })}\n\n`);
        clients.add(res);
        res.on('close', () => clients.delete(res));
        return;
      }
      send(res, 404, 'not found');
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, { ok: false, said: `internal error: ${e.message}` });
      else res.end();
    }
  });
  server.on('close', () => {
    clearInterval(poll);
    clearInterval(keep);
    if (syncs) clearInterval(syncs);
    for (const res of clients) res.end();
    for (const s of served.values()) s.changes.close();
    served.clear();
  });
  return { server, token, id, boards: () => roots, scan };
}

function hubAt(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/ping', headers: { host: `127.0.0.1:${port}` }, timeout: 1500 }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => {
        try {
          const p = JSON.parse(data);
          resolve(p.hub ? `http://127.0.0.1:${port}/ (pid ${p.pid ?? '?'})` : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function driveText(b) {
  const e = b.engine;
  if (!e?.on) return 'engine off';
  if (e.elsewhere) return `driven on ${e.elsewhere}`;
  if (!e.driver) return 'engine on, nothing drives it';
  return e.driver.here ? 'driven by this hub' : `driven by ${e.driver.text}`;
}

export async function runningHub(env = process.env) {
  return runningServer(hubFile(env));
}

export async function hubHolding(root, env = process.env) {
  const hub = await runningHub(env);
  if (!hub) return null;
  const roots = findBoards(patternsOf(env), env);
  if (!roots.includes(root)) return null;
  return { hub, url: `${hub.url}b/${boardKey(root)}/` };
}

function findCmd(ctx) {
  const env = ctx.env;
  const [, verb, ...rest] = ctx.args.pos;
  const list = patternsOf(env);
  const count = (p) => findBoards([p], env).length;
  if (!verb || verb === 'list') {
    if (!list.length) {
      ctx.out(`no patterns: ${ctx.m} hub find add "<folder pattern>", such as "~/repos/*/*"`);
      return { patterns: [] };
    }
    const rows = list.map((p) => ({ pattern: p, boards: count(p) }));
    for (const r of rows) ctx.out(`${r.pattern} · ${plural(r.boards, 'board')}`);
    ctx.out(`settings: ${settingsFile(env)}`);
    return { patterns: rows };
  }
  const pattern = rest.join(' ').trim();
  if (verb === 'add') {
    if (!pattern) throw new UsageError('hub find add needs a folder pattern', `${ctx.m} hub find add "~/repos/*/*"`);
    if (list.includes(pattern)) {
      ctx.out(`already there: ${pattern} · ${plural(count(pattern), 'board')}`);
      return { pattern, added: false };
    }
    savePatterns(env, [...list, pattern]);
    const n = count(pattern);
    ctx.out(`added: ${pattern} · finds ${plural(n, 'board')} now`);
    return { pattern, added: true, boards: n };
  }
  if (verb === 'remove') {
    if (!pattern) throw new UsageError('hub find remove needs a pattern', `${ctx.m} hub find list`);
    if (!list.includes(pattern)) throw new Refusal(`no such pattern: ${pattern}`, list.length ? `${ctx.m} hub find remove "${list[0]}"` : `${ctx.m} hub find list`);
    savePatterns(env, list.filter((p) => p !== pattern));
    ctx.out(`removed: ${pattern}`);
    return { pattern, removed: true };
  }
  throw new UsageError(`hub find takes add, remove or list, got ${verb}`, `${ctx.m} hub find list`);
}

export async function cmdHub(ctx) {
  const a = ctx.args;
  const env = ctx.env;
  if (a.pos[0] === 'find') return findCmd(ctx);
  if (a.pos.length) throw new UsageError(`hub takes find, --status or --stop, got ${a.pos[0]}`, `${ctx.m} hub --status`);
  const file = hubFile(env);
  const running = await runningServer(file);
  if (a.bool('status')) {
    if (!running) {
      ctx.out('not running');
      return { running: false };
    }
    const roots = findBoards(patternsOf(env), env);
    const st = hubState(roots, new Map(), patternsOf(env), running.pid);
    ctx.out(running.url);
    ctx.out(`holds ${plural(roots.length, 'board')}, drives ${st.machine.driven} · patterns in ${settingsFile(env)}`);
    ctx.out(st.machine.line);
    for (const b of st.boards) ctx.out(`- ${b.name}: ${b.error ? `cannot be read: ${b.error}` : `${driveText(b)} · stands on ${b.stands.line}`}`);
    for (const x of st.machine.stale) ctx.out(`stale: ${x.boardName}: ${x.text}   → ${x.move}`);
    return { url: running.url, pid: running.pid, port: running.port, started: running.started, boards: roots.length, machine: st.machine, stands: st.boards.map((b) => ({ key: b.key, name: b.name, engine: b.engine, stands: b.stands })) };
  }
  if (a.bool('stop')) {
    if (!running) {
      fs.rmSync(file, { force: true });
      ctx.out('not running');
      return { running: false };
    }
    stopPid(running.pid);
    fs.rmSync(file, { force: true });
    ctx.out(`stopped the hub at ${running.url}; every engine stays on in its record`);
    return { stopped: running.url };
  }
  if (running) {
    ctx.out(`the hub runs already: ${running.url}`);
    return { url: running.url, pid: running.pid, port: running.port, started: running.started };
  }
  const host = a.get('host') ?? '127.0.0.1';
  const raw = a.get('port') ?? readSettings(env).hub?.port ?? HUB_PORT;
  let port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`--port is a number, got ${raw}`, ctx.retry(`--port ${HUB_PORT}`, { drop: ['port'] }));
  const shown = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
  const allowHosts = [...a.all('allow-host').map(String).filter(Boolean), shown];
  let syncEvery = SYNC_EVERY;
  if (a.has('sync-every')) {
    syncEvery = Number(a.get('sync-every'));
    if (!Number.isFinite(syncEvery) || syncEvery < 0) throw new UsageError(`--sync-every is a number of seconds, got ${a.get('sync-every')}`, ctx.retry(`--sync-every ${SYNC_EVERY}`, { drop: ['sync-every'] }));
  }
  const driver = makeDriver({ env, log: (l) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${l}\n`) });
  const hub = makeHub({ env, allowHosts, driver, syncEvery: syncEvery * 1000 });
  const { server, id } = hub;
  try {
    port = await listenFree(server, host, port);
  } catch (e) {
    server.close();
    const first = e.code === 'EADDRINUSE' ? await hubAt(port) : null;
    if (first) throw new Refusal(`another hub runs on port ${port}: ${first}`, `do: stop that one first, or ${ctx.retry('--port <another port>', { drop: ['port'] })}`);
    throw new Refusal(`cannot listen on ${host}:${port}: ${e.code ?? e.message}`, ctx.retry('--port <another port>', { drop: ['port'] }));
  }
  const url = `http://${shown}:${port}/`;
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(file, { pid: process.pid, port, url, started: nowIso(), id, hub: true });
  process.stdout.write(`${url}\n`);
  if (!patternsOf(env).length) process.stdout.write(`no patterns yet: ${ctx.m} hub find add "<folder pattern>"\n`);
  driver.begin(url);
  driver.pass(hub.boards());
  ctx.quiet = true;
  await new Promise((resolve) => {
    const stop = () => {
      const cur = readJson(file, null);
      if (cur?.pid === process.pid) fs.rmSync(file, { force: true });
      server.closeAllConnections?.();
      const closed = new Promise((r) => server.close(r));
      Promise.all([closed, driver.close()]).then(() => resolve());
      setTimeout(resolve, 5000).unref();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (process.platform === 'win32') process.once('SIGBREAK', stop);
  });
  return null;
}

