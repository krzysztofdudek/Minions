import { dayFolders, logPath } from './logs.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Ctx, SCRIPT } from './context.mjs';
import { git } from './git.mjs';
import { settingsFile } from './machine.mjs';
import { asset, encodingOf, packed, sendAsset, MOVING } from './wire.mjs';
import { parseArgs } from './args.mjs';
import { newestEventN, keepEventsElsewhere } from './store.mjs';
import { sweepOwed, itemMark, cmdDuty } from './owed.mjs';
import { sweepShown } from './batches.mjs';
import { brief } from './briefs.mjs';
import { exhibitFile, runLogFile } from './carried.mjs';
import { runnerOf, removedRunnerLine, SWITCH } from './runners.mjs';
import { engineDriver, driverText, orphaned, ENGINE_NODE_FLAGS, engineEnv } from './engine.mjs';
import { readMessages, LIMIT } from './agentlog.mjs';
import { parseLabel } from './ids.mjs';
import { pidAlive, readJson, writeJson, readText, Refusal, UsageError, nowIso, sleepSync, randomBase36 } from './util.mjs';
import { clockShift, realMs } from './clock.mjs';

export const PAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'page');
export const PAGE_FILE = path.join(PAGE_DIR, 'index.html');
export const FONTS_DIR = path.join(PAGE_DIR, 'fonts');
export const FIRST_PORT = 4517;

export const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

function typeOf(file) {
  return TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export const NO_FRAMES = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" };

export function send(res, status, body, type = 'text/plain; charset=utf-8', extra = NO_FRAMES) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(body);
}

export function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

export function sendPacked(res, json, packs = new Map(), rebuilding = false) {
  const encoding = encodingOf(res.req.headers['accept-encoding']);
  const headers = { vary: 'accept-encoding', ...NO_FRAMES };
  if (rebuilding) headers['x-minions-rebuilding'] = '1';
  let body = json;
  if (encoding) {
    if (!packs.has(encoding)) packs.set(encoding, packed(json, encoding, MOVING));
    body = packs.get(encoding);
    headers['content-encoding'] = encoding;
  }
  send(res, 200, body, 'application/json; charset=utf-8', headers);
}

// a state answered while its board is being rebuilt says so in a header: the page asks again until the build has ended
function sendState(res, body, encoding, rebuilding = false) {
  const headers = { vary: 'accept-encoding', ...NO_FRAMES };
  if (encoding !== 'identity') headers['content-encoding'] = encoding;
  if (rebuilding) headers['x-minions-rebuilding'] = '1';
  send(res, 200, body, 'application/json; charset=utf-8', headers);
}

export function sendStill(res, name, file, type = typeOf(file)) {
  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    return send(res, 404, 'not found');
  }
  sendAsset(res, asset(name ?? file, data), type, NO_FRAMES);
}

function pathUnder(dir, rel) {
  const base = path.resolve(dir);
  const file = path.resolve(base, ...rel.split('/').filter(Boolean).map((p) => decodeURIComponent(p)));
  return file === base || file.startsWith(base + path.sep) ? file : null;
}

export function sendFont(res, rel) {
  const file = pathUnder(FONTS_DIR, rel);
  if (!file) return send(res, 404, 'not found');
  sendStill(res, null, file);
}

export function sendFileUnder(res, dir, rel, extra = NO_FRAMES) {
  const file = pathUnder(dir, rel);
  if (!file) return send(res, 404, 'not found');
  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    return send(res, 404, 'not found');
  }
  send(res, 200, data, typeOf(file), extra);
}

const EXHIBIT_HEADERS = { 'content-security-policy': "sandbox allow-scripts; frame-ancestors 'self'" };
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

export function actAllowed(req, token) {
  if (req.headers['x-minions-token'] !== token) return 'the request does not carry the token of this server';
  const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return 'the request is not JSON';
  const origin = req.headers.origin;
  if (origin != null) {
    let o;
    try {
      o = new URL(origin);
    } catch {
      return 'the request comes from another site';
    }
    if (o.host.toLowerCase() !== String(req.headers.host ?? '').toLowerCase()) return 'the request comes from another site';
  }
  return null;
}

export function pageWithToken(token, file = PAGE_FILE) {
  return fs.readFileSync(file, 'utf8').split('__MINIONS_TOKEN__').join(token);
}

export function rootCtx(root, command = 'board', argv = [], stdin = '') {
  const ctx = new Ctx({ args: parseArgs(argv, new Set()), cwd: root, env: process.env, stdin: () => stdin, command });
  ctx.root = root;
  return ctx;
}

// The page changes nothing but the engine's switch (design 1, the owner's word of 2026-12-07): every other act is said to an agent or run as a command.
// The switch is the console's act; words the owner typed on the page are his.
async function runAct(root, act) {
  if (act.do !== 'engine') throw new Refusal(`there is no action ${act.do}`, '{"do": "engine", "on": true|false}');
  const typed = act.words != null && String(act.words).trim() !== '' ? String(act.words) : null;
  const B = await import('./cmd-board.mjs');
  const who = typed ? ['--words', typed, '--by', 'board'] : ['--by', 'lead'];
  const ctx = rootCtx(root, 'engine', [act.on ? 'on' : 'off', ...who]);
  await B.cmdEngine(ctx);
  return ctx;
}

// The hub's one act: the owner's yes or no to an item that goes out, pressed on its list. The press, and the reason he typed with a no, are his
// words for the text whose mark the page showed him; the command refuses them when the item reads otherwise by now.
const ITEM_WORDS = { agree: 'Agree', 'turn-down': 'Turn down' };

export const isItemAct = (body) => Object.hasOwn(ITEM_WORDS, body?.do ?? '');

async function runItemAct(root, body) {
  const item = String(body.item ?? '');
  const read = String(body.read ?? '');
  if (parseLabel(item)?.kind !== 'duty' || !/^[0-9a-f]{8}$/.test(read)) throw new Refusal('the answer names no item and the text that was read', '{"do": "agree"|"turn-down", "board": "<key>", "item": "O3", "read": "<mark>"}');
  const typed = body.do === 'turn-down' && typeof body.why === 'string' ? body.why.trim() : '';
  const words = typed || ITEM_WORDS[body.do];
  const ctx = rootCtx(root, 'duty', [body.do === 'agree' ? 'agree' : 'skip', item, '--read', read, '--words', words, '--by', 'board', ...(body.do === 'agree' ? [] : ['--why', typed || 'turned down on the list To release'])]);
  if (!ctx.board().findLabel(parseLabel(item))?.card) throw new Refusal(`${item} is no item that goes out from a matter`, ctx.cmd('duties'));
  cmdDuty(ctx);
  return ctx;
}

// with changed: the item reads otherwise than he read it, so the page shows it to him anew
export async function itemAct(root, body) {
  const r = await act(root, body, runItemAct);
  if (r.ok) return r;
  const p = parseLabel(String(body.item ?? ''));
  const d = p?.kind === 'duty' ? rootCtx(root).board().findLabel(p) : null;
  return { ...r, changed: !!d?.card && itemMark(d) !== body.read };
}

export async function act(root, body, run = runAct) {
  try {
    const ctx = await run(root, body ?? {});
    sweepOwed(rootCtx(root));
    sweepShown(rootCtx(root));
    const said = ctx.lines.find((l) => !l.startsWith('read as:')) ?? ctx.lines[0] ?? 'done';
    return { ok: true, said };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, said: e.message, try: e.tryLine ?? null };
    return { ok: false, said: `internal error: ${e.message}` };
  }
}

// The record a board is read from: its runs folder, its events and the list of its repositories. Every read checks it again
// before it answers (Changes.refresh): the watchers may report a write late, and a read must not answer from before it.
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

// the logs of the agents are read by the poll and the watchers only: a read never lists them
export function agentsSignature(root) {
  const local = path.join(root, '.minions', 'local');
  const parts = [];
  for (const dir of [path.join(local, 'agents'), ...dayFolders(root).map((d) => path.join(local, 'log', d))]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names.sort()) {
      if (!/\.jsonl$|^A.*\.log$/.test(n)) continue;
      try {
        const st = fs.statSync(path.join(dir, n));
        parts.push(`${n}:${st.size}:${st.mtimeMs}`);
      } catch {}
    }
  }
  return parts.join('|');
}

const joinChange = (record, agents) => `${record}|${agents}`;

export function changeSignature(root) {
  return joinChange(recordSignature(root), agentsSignature(root));
}

export const STATE_MAX_AGE = 30000;
export const STATE_MOMENT = 1000;
// the age figures change in steps of this many seconds: each step packs the whole board again for every moment held
const AGE_STEP = 10;
// fewer moments than the open pages hold makes every request rebuild its moment
const STATE_KEEP = 8;
const STATE_WORKER = fileURLToPath(new URL('./state-worker.mjs', import.meta.url));
// A state is brotli or plain, never gzip: a reader in the same process decodes a gzip body on the thread that serves it,
// and under load that decode alone pushed a board of thousands of cards past its time limit.
const STATE_ENCODINGS = ['br'];

// A running engine changes the record every few seconds, and a busy board takes seconds to build;
// rebuilding on every change lets the requests of open pages pile up until the hub stops answering.
// A build that is quick is redone on every change, so a small board shows each change at once.
export const settle = (built) => ((built.took ?? 0) < 250 ? 0 : 3 * built.took);
// a build shorter than this is redone on every change; a longer one waits for three times its own length, so that builds do not pile up
const QUICK_BUILD = 100;
const DETAILS_AFTER = 5000;
const windowOf = (built) => ((built.took ?? 0) < QUICK_BUILD ? 0 : 3 * built.took);

function stamp(file) {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? `${file}:${st.size}:${st.mtimeMs}` : '';
  } catch {
    return '';
  }
}

// git is started only when a folder or file that git writes a ref into has moved: a git process started from this process
// stops its thread for as long as the process is large, and a board's process holds a whole board
const refsHeld = new Map();
function refsStamp(dir) {
  let gitdir = path.join(dir, '.git');
  try {
    if (fs.statSync(gitdir).isFile()) gitdir = path.resolve(dir, fs.readFileSync(gitdir, 'utf8').replace(/^gitdir:\s*/, '').trim());
  } catch {
    return null;
  }
  let common = gitdir;
  try {
    common = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, 'commondir'), 'utf8').trim());
  } catch {}
  const parts = [stamp(path.join(gitdir, 'HEAD')), stamp(path.join(common, 'packed-refs'))];
  const walk = (d) => {
    try {
      parts.push(`${d}:${fs.statSync(d).mtimeMs}`);
      for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) walk(path.join(d, e.name));
    } catch {}
  };
  walk(path.join(common, 'refs'));
  return parts.join('|');
}

function refsOf(dir) {
  if (!fs.existsSync(dir)) return '';
  const now = refsStamp(dir);
  const held = refsHeld.get(dir);
  if (now && held?.stamp === now) return held.out;
  const out = git(dir, ['for-each-ref', '--format=%(refname) %(objectname)'], { allowFail: true }).out;
  if (now) refsHeld.set(dir, { stamp: now, out });
  return out;
}

// the change part comes from the server's poll and watchers: a state never scans the agent logs for it, since every request would pay for every run
export function stateSignature(root, env, change) {
  const local = path.join(root, '.minions', 'local');
  let names = [];
  try { names = fs.readdirSync(local).sort(); } catch {}
  const files = [...names.map((n) => path.join(local, n)), path.join(local, 'engine.lock', 'holder.json'), settingsFile(env)];
  const repos = [root, ...Object.values(readJson(path.join(local, 'repos.json'), {}))];
  const refs = repos.map((dir) => refsOf(dir));
  return [change, ...files.map(stamp), ...refs].join('|');
}

export function aged(board, ms) {
  const add = Math.round(ms / 1000);
  if (!add) return board;
  return {
    ...board,
    columns: { ...board.columns, doing: board.columns.doing.map((x) => ({ ...x, secs: x.secs + add })) },
    agents: board.agents.map((a) => (a.state === 'running' ? { ...a, secs: a.secs + add } : a)),
  };
}

// The state of a board is built by a worker thread of its own (lib/state-worker.mjs): a build of a busy board takes seconds,
// and no request of the page may wait for one.
function stateWorker(root, changeOf) {
  let worker = null;
  let seq = 0;
  let closed = false;
  const pending = new Map();
  const start = () => {
    // the worker runs its own module: a flag this process was started with (an input type, an eval) would stop it at once
    const w = new Worker(STATE_WORKER, { execArgv: [] });
    w.unref();
    const lost = (err) => {
      if (worker !== w) return;
      worker = null;
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    };
    w.on('message', (m) => {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error != null) p.reject(new Error(m.error));
      else p.resolve(m);
    });
    w.on('error', lost);
    w.on('exit', () => lost(new Error('the state worker stopped')));
    return w;
  };
  return {
    ask(job) {
      return new Promise((resolve, reject) => {
        if (closed) return reject(new Error('the server is closed'));
        worker ??= start();
        const id = ++seq;
        pending.set(id, { resolve, reject });
        worker.postMessage({ ...job, id, root, env: { ...process.env }, clockShift: clockShift(), change: changeOf() });
      });
    },
    close() {
      closed = true;
      const w = worker;
      worker = null;
      for (const p of pending.values()) p.reject(new Error('the server is closed'));
      pending.clear();
      w?.terminate();
    },
  };
}

// One state per moment a page counts its changes from (4.1); a page keeps its moment for the whole visit, so a few are enough.
export function stateCache(root, { maxAge = STATE_MAX_AGE, changes = null, onChange = () => {} } = {}) {
  const held = new Map();
  const running = new Map();
  const timers = new Map();
  // a request never scans the agent logs for the change part: the server's poll and watchers keep it
  const changeOf = () => (changes ? changes.sig : changeSignature(root));
  const worker = stateWorker(root, changeOf);
  // details have a thread of their own: a build of the board takes seconds, and a card opened meanwhile must not wait behind it
  const reader = stateWorker(root, changeOf);
  let drops = 0;
  let builds = 0;
  let closed = false;
  let brotli = false;
  const gen = () => changes?.gen ?? 0;
  // the worker reports the builds it made: one for each change of the board, however many moments read it
  const ask = (job) => worker.ask({ ...job, drops, maxAge }).then((r) => {
    if (r.built) builds += 1;
    return r;
  });
  const build = (since, was, startGen) => {
    const dropped = drops;
    return ask({ kind: 'state', since, have: was?.sig ?? null, br: brotli }).then((m) => {
      const next = m.same
        ? { ...was, gen: startGen, checked: realMs(), drops: dropped }
        : { since, sig: m.sig, at: m.at, took: m.took, packs: new Map(Object.entries(m.packs).map(([enc, body]) => [`0:${enc}`, body])), latest: new Map(Object.entries(m.packs)), asking: new Map(), gen: startGen, checked: realMs(), drops: dropped };
      const changed = was != null && m.sig !== was.sig;
      held.delete(since);
      held.set(since, next);
      if (held.size > STATE_KEEP) held.delete(held.keys().next().value);
      if (changed) onChange();
      return next;
    });
  };
  const start = (since, was, startGen) => {
    const done = build(since, was, startGen).finally(() => {
      if (running.get(since)?.done === done) running.delete(since);
    });
    running.set(since, { gen: startGen, done });
    return done;
  };
  // the state as it stands: a build that began before the record last moved is followed by one that begins after it
  const kick = (since) => {
    const run = running.get(since);
    const g = gen();
    if (run) return run.gen === g ? run.done : run.done.then(() => kick(since), () => kick(since));
    const was = held.get(since) ?? null;
    if (!was) return start(since, null, g);
    if (was.drops !== drops) return start(since, was, g);
    if (g !== was.gen) {
      // a build takes seconds on a busy board and the record moves every few seconds while the engine works: the window keeps the builds apart
      const wait = windowOf(was) - (realMs() - was.at);
      if (wait <= 0) return start(since, was, g);
      if (!timers.has(since)) {
        const t = setTimeout(() => {
          timers.delete(since);
          kick(since).catch(() => {});
        }, wait);
        t.unref();
        timers.set(since, t);
      }
      return Promise.resolve(was);
    }
    if (realMs() - was.checked >= Math.max(STATE_MOMENT, windowOf(was)) || realMs() - was.at >= maxAge) return start(since, was, g);
    return Promise.resolve(was);
  };
  // no request waits for a build: it answers from the state held for its moment, or else from the state held for another moment,
  // marked as being rebuilt, since a moment counts its changes from its own start. Only with no state held at all does it say so.
  const pending = (since) => running.has(since) || timers.has(since);
  const answer = (since) => {
    const was = held.get(since) ?? null;
    const other = was ?? held.get(null) ?? held.values().next().value ?? null;
    if (!other) {
      kick(since).catch(() => {});
      return { building: true };
    }
    kick(since).catch(() => {});
    return { h: other, rebuilding: !was || pending(since) || !!changes?.waiting() };
  };
  // a request must not wait for a pack: a second not packed yet is answered with the newest pack held
  const bodyOf = (h, since, age, enc) => {
    const key = `${age}:${enc}`;
    if (h.packs.has(key)) return h.packs.get(key);
    if (!h.asking.has(key)) {
      const asked = worker.ask({ kind: 'pack', since, age, enc }).then((m) => {
        h.packs.set(key, m.body);
        h.latest.set(enc, m.body);
        for (const k of h.packs.keys()) if (k.endsWith(`:${enc}`) && Number(k.slice(0, k.indexOf(':'))) < age - 1) h.packs.delete(k);
        return m.body;
      });
      h.asking.set(key, asked);
      asked.catch(() => {}).finally(() => h.asking.delete(key));
    }
    return h.latest.get(enc) ?? h.asking.get(key);
  };
  return {
    // the board comes first: the details thread starts reading once it is built, or after a few seconds on a board that takes longer,
    // so that a small board is not slowed at the start and a large one does not make its details wait for the whole build
    warm: () => {
      let started = false;
      const details = () => {
        if (started || closed) return;
        started = true;
        reader.ask({ kind: 'warm', drops, maxAge }).catch(() => {});
      };
      setTimeout(details, DETAILS_AFTER).unref();
      kick(null).then(details, details);
    },
    drop: () => { drops += 1; },
    send: async (res, since = null) => {
      changes?.refresh();
      const enc = encodingOf(res.req.headers['accept-encoding'], STATE_ENCODINGS) ?? 'identity';
      if (enc === 'br') brotli = true;
      const a = await answer(since);
      if (a.building) return sendState(res, JSON.stringify({ building: true }), 'identity');
      const age = Math.floor((realMs() - a.h.at) / (AGE_STEP * 1000)) * AGE_STEP;
      sendState(res, await bodyOf(a.h, a.h.since, age, enc), enc, a.rebuilding);
    },
    builds: () => builds,
    state: (since = null) => {
      changes?.refresh();
      return ask({ kind: 'state', since, have: null }).then((m) => JSON.parse(Buffer.from(m.packs.identity).toString('utf8')));
    },
    detail: (job) => {
      changes?.refresh();
      return reader.ask({ ...job, drops, maxAge }).then((r) => ({ ...r, rebuilding: !!r.rebuilding || !!changes?.waiting() }));
    },
    summary: (hubPid) => {
      changes?.refresh();
      return ask({ kind: 'summary', arg: hubPid }).then((r) => JSON.parse(r.json));
    },
    close: () => {
      closed = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      held.clear();
      worker.close();
      reader.close();
    },
  };
}

export class Changes {
  constructor(root) {
    this.root = root;
    this.clients = new Set();
    this.watchers = [];
    this.timer = null;
    this.gen = 0;
    this.closed = false;
    this.newest = new Map();
    // read once here: the first page to connect must not wait for the whole record
    newestEventN(root, this.newest);
    for (const d of [['events'], ['local', 'shared', 'events'], ['local', 'runs'], ['local', 'agents']]) {
      const dir = path.join(root, '.minions', ...d);
      try {
        fs.mkdirSync(dir, { recursive: true });
        this.watchers.push(fs.watch(dir, () => this.soon()));
      } catch {}
    }
    this.recordSig = recordSignature(root);
    this.agentsSig = agentsSignature(root);
    this.sig = joinChange(this.recordSig, this.agentsSig);
    this.poll = setInterval(() => this.check(), 2000);
    this.ping = setInterval(() => this.broadcast(': ping\n\n'), 20000);
  }
  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.check();
    }, 150);
  }
  // a change the watchers have seen and not yet checked: a state answered before the check says that it is being rebuilt
  waiting() {
    return this.timer != null;
  }
  check() {
    this.recordSig = recordSignature(this.root);
    this.agentsSig = agentsSignature(this.root);
    this.moved(joinChange(this.recordSig, this.agentsSig));
  }
  // a read checks the record itself: a write the watchers have not reported yet must not leave the read with the state from before it
  refresh() {
    const record = recordSignature(this.root);
    if (record === this.recordSig) return;
    this.recordSig = record;
    this.moved(joinChange(record, this.agentsSig));
  }
  moved(sig) {
    if (sig === this.sig) return;
    this.sig = sig;
    this.gen += 1;
    this.announce();
  }
  announce() {
    if (this.closed) return;
    this.broadcast(`event: change\ndata: ${JSON.stringify({ n: newestEventN(this.root, this.newest) })}\n\n`);
  }
  broadcast(text) {
    for (const res of this.clients) res.write(text);
  }
  add(res) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...NO_FRAMES });
    res.write(`event: hello\ndata: ${JSON.stringify({ n: newestEventN(this.root, this.newest) })}\n\n`);
    this.clients.add(res);
    res.on('close', () => this.clients.delete(res));
  }
  close() {
    this.closed = true;
    clearInterval(this.poll);
    clearInterval(this.ping);
    clearTimeout(this.timer);
    for (const w of this.watchers) w.close();
    for (const res of this.clients) res.end();
  }
}

export function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1024 * 1024) {
        reject(new Error('the request is too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function agentReader(root, label) {
  const ctx = rootCtx(root);
  let agent = null;
  try {
    agent = ctx.resolve(label, ['agent']);
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
  }
  return { reader: (agent && ctx.board().config.get(`runner.${agent.role}.output`)) || 'text', open: !!agent && agent.state === 'running' && pidAlive(agent.pid) };
}

function agentMessages(root, label, text, after) {
  const { reader, open } = agentReader(root, label);
  const from = Number(after);
  const read = readMessages(reader, text, { after: Number.isInteger(from) && from > 0 ? from : 0, limit: LIMIT, open });
  return { next: read.next, items: read.items, more: read.more, reader };
}

// The page's link to an agent's thread opens this: what it said and did, as text a person reads.
function agentText(root, label, text) {
  const { reader, open } = agentReader(root, label);
  const { items } = readMessages(reader, text, { open });
  return items.filter((m) => !m.service).map((m) => (m.kind === 'other' && !m.title ? m.text : [m.title ? `${m.kind} · ${m.title}` : m.kind, m.text].filter(Boolean).join('\n'))).join('\n\n') + '\n';
}

export function makeServer(root, { token = randomBase36(24), id = randomBase36(16), allowHosts = [], hubbed = false } = {}) {
  keepEventsElsewhere(root);
  const changes = new Changes(root);
  const state = stateCache(root, { changes, onChange: () => changes.announce() });
  const server = http.createServer(async (req, res) => {
    try {
      if (!hostAllowed(req.headers.host, allowHosts)) return send(res, 403, 'this server answers only on the loopback address');
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (req.method === 'GET' && p === '/ping') return sendJson(res, 200, { id });
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendAsset(res, asset(`page:${token}`, Buffer.from(pageWithToken(token))), TYPES['.html'], NO_FRAMES);
      if (req.method === 'GET' && p === '/icon.svg') return sendStill(res, null, path.join(PAGE_DIR, 'yggdrasil.svg'));
      if (req.method === 'GET' && p.startsWith('/fonts/')) return sendFont(res, p.slice(7));
      if (req.method === 'GET' && p === '/state') {
        if (!['tag', 'card', 'health', 'requirements', 'impact'].some((k) => url.searchParams.has(k))) {
          const since = url.searchParams.has('since') ? Date.parse(url.searchParams.get('since')) : null;
          if (since != null && !Number.isFinite(since)) return sendJson(res, 400, { error: 'since is a time, such as 2026-12-08T09:00:00Z' });
          return await state.send(res, since);
        }
        const detail = url.searchParams.has('tag') ? { kind: 'tag', arg: url.searchParams.get('tag') }
          : url.searchParams.has('card') ? { kind: 'card', arg: url.searchParams.get('card'), hubbed }
            : url.searchParams.has('requirements') ? { kind: 'requirements', arg: url.searchParams.get('requirements') }
              : url.searchParams.has('impact') ? { kind: 'impact', arg: url.searchParams.get('impact') }
              : { kind: 'health', arg: url.searchParams.get('health') };
        const r = await state.detail(detail);
        if (r.refusal != null) return sendJson(res, 404, { error: r.refusal });
        return sendPacked(res, r.json, undefined, r.rebuilding);
      }
      if (req.method === 'GET' && p === '/events') return changes.add(res);
      let m;
      if (req.method === 'GET' && (m = p.match(/^\/log\/([RrAa])([a-z0-9-]+)$/i))) {
        const kind = m[1].toUpperCase();
        const ent = rootCtx(root).board().findLabel(parseLabel(`${kind}${m[2]}`));
        const own = ent?.kind_ === (kind === 'R' ? 'run' : 'agent') ? ent : null;
        const file = (own?.kind_ === 'run' && runLogFile(root, own)) || logPath(root, `${kind}${own?.first ?? m[2]}.log`);
        let text;
        try { text = readText(file); } catch { return send(res, 404, 'no log'); }
        if (kind === 'A' && url.searchParams.get('as') === 'messages') return sendJson(res, 200, agentMessages(root, `A${m[2]}`, text, url.searchParams.get('after')));
        if (kind === 'A' && url.searchParams.get('as') === 'text') return send(res, 200, agentText(root, `A${m[2]}`, text));
        const tail = Number(url.searchParams.get('tail') ?? 200);
        const lines = text.replace(/\n$/, '').split('\n');
        return send(res, 200, (Number.isFinite(tail) && tail > 0 ? lines.slice(-tail) : lines).join('\n') + '\n');
      }
      if (req.method === 'GET' && (m = p.match(/^\/brief\/([BbVvLl][a-z0-9-]+)$/i))) {
        const ctx = rootCtx(root, 'brief');
        let ent;
        try { ent = ctx.resolve(m[1], ['batch', 'review', 'lead']); } catch (e) {
          if (e instanceof Refusal) return send(res, 404, 'no brief');
          throw e;
        }
        ctx.shortName();
        const text = brief(ctx, ent, { code: null, reads: false });
        return send(res, 200, [...ctx.lines, text].join('\n') + '\n');
      }
      if (req.method === 'GET' && p.startsWith('/exhibit/')) {
        const v = url.searchParams.get('v');
        const rel = p.slice(9).split('/').filter(Boolean).map((x) => decodeURIComponent(x)).join('/');
        const base = path.resolve(root, '.minions', 'local', 'exhibits');
        const inside = path.resolve(base, ...rel.split('/')).startsWith(base + path.sep);
        const file = v && /^[0-9a-f]{64}$/.test(v) && inside ? exhibitFile(root, { file: rel, sha: v }) : null;
        if (file) return send(res, 200, fs.readFileSync(file), typeOf(rel), EXHIBIT_HEADERS);
        return sendFileUnder(res, base, p.slice(9), EXHIBIT_HEADERS);
      }
      if (req.method === 'POST' && p === '/act') {
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch {
          body = null;
        }
        if (body?.do !== 'engine') return send(res, 404, 'not found');
        const why = actAllowed(req, token);
        if (why) return sendJson(res, 403, { ok: false, said: why });
        const r = await act(root, body);
        state.drop();
        changes.soon();
        return sendJson(res, r.ok ? 200 : 422, r);
      }
      send(res, 404, 'not found');
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, { ok: false, said: `internal error: ${e.message}` });
      else res.end();
    }
  });
  server.on('close', () => {
    changes.close();
    state.close();
  });
  return { server, changes, state, token, id };
}

function listen(server, port, host) {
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

export async function listenFree(server, host, wanted) {
  if (wanted != null) return listen(server, wanted, host);
  for (let port = FIRST_PORT; port < FIRST_PORT + 200; port++) {
    try {
      return await listen(server, port, host);
    } catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    }
  }
  return listen(server, 0, host);
}

export function stopPid(pid, { grace = 0 } = {}) {
  if (!pid || !pidAlive(pid)) return;
  for (let i = 0; i < grace / 100 && pidAlive(pid); i++) sleepSync(100);
  if (!pidAlive(pid)) return;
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

export async function ping(rec, ms = 1500) {
  return (await answer(rec, ms)) === 'yes';
}

// a server that takes the connection and answers late is busy building its state, not gone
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

export async function runningServer(file) {
  return (await lookForServer(file)).running ?? null;
}

export function silentStatus(ctx, rec) {
  ctx.out(`no answer from ${rec.url}; its process ${rec.pid} still runs`);
  return { running: null, url: rec.url, pid: rec.pid, port: rec.port, started: rec.started };
}

export function silentRefusal(ctx, what, rec, file, again, also = '') {
  return new Refusal(`the ${what} at ${rec.url} was not stopped: it does not answer and its process ${rec.pid} still runs, so its record is kept${also}`, `do: end process ${rec.pid} if it is that ${what}, or delete ${file} if it is not; then ${ctx.cmd(again)}`);
}

export async function cmdServe(ctx) {
  const a = ctx.args;
  const file = ctx.local('server.json');
  const { running, silent } = await lookForServer(file);
  if (a.bool('status')) {
    if (silent) return silentStatus(ctx, silent);
    ctx.out(running ? running.url : 'not running');
    return running ? { url: running.url, pid: running.pid, port: running.port, started: running.started } : { running: false };
  }
  if (a.bool('stop')) {
    const off = () => {
      if (!ctx.board().engine.on) return '';
      ctx.append([{ do: 'engine', on: false }]);
      return '; the engine is off';
    };
    if (silent) throw silentRefusal(ctx, 'server', silent, file, 'serve --stop', off());
    if (!running) {
      fs.rmSync(file, { force: true });
      ctx.out(`not running${off()}`);
      return { running: false };
    }
    stopPid(running.pid);
    stopPid(running.engine, { grace: 5000 });
    fs.rmSync(file, { force: true });
    ctx.out(`stopped the server at ${running.url}${off()}`);
    return { stopped: running.url };
  }
  let driven = '';
  if (a.bool('drive')) {
    const b = ctx.board();
    ctx.requireConsole('turning the engine on');
    if (!runnerOf(b, 'worker')) throw new Refusal('the engine needs a worker runner', ctx.cmd(`runner preset <t3|t3-workflow> --words "<the owner's exact words>"`));
    if (removedRunnerLine(ctx)) throw new Refusal(`${removedRunnerLine(ctx)}; the engine stays off`, ctx.cmd(SWITCH));
    const { engineOnHere } = await import('./cmd-board.mjs');
    const r = engineOnHere(ctx);
    driven = r.moved ? `; the engine moved here from ${r.moved}` : r.was ? '; the engine was on already' : '; the engine is on now';
    if (r.sweptText) driven += `; ${r.sweptText}`;
  }
  if (running) {
    ctx.out(`a server runs already for this record: ${running.url}${driven}`);
    return { url: running.url, pid: running.pid, port: running.port, started: running.started };
  }
  const driver = engineDriver(ctx.root);
  if (driver && !orphaned(driver)) {
    ctx.out(`${driverText(driver)} drives this board; nothing more is started${driven}`);
    return { url: driver.url, driver };
  }
  if (!a.bool('drive') && !ctx.board().engine.on) {
    const { hubHolding } = await import('./hub.mjs');
    const held = await hubHolding(ctx.root, ctx.env);
    if (held) {
      ctx.out(`the hub holds this board: ${held.url}`);
      return { url: held.url, hub: held.hub.url };
    }
  }
  const host = a.get('host') ?? '127.0.0.1';
  let port = null;
  if (a.has('port')) {
    port = Number(a.get('port'));
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`--port is a number, got ${a.get('port')}`, ctx.retry('--port 4517', { drop: ['port'] }));
  }
  const root = ctx.root;
  const shown = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
  const allowHosts = [...a.all('allow-host').map(String).filter(Boolean), shown];
  ctx.invalidate();
  const { server, id, state } = makeServer(root, { allowHosts });
  try {
    port = await listenFree(server, host, port);
  } catch (e) {
    throw new Refusal(`cannot listen on ${host}:${port ?? FIRST_PORT}: ${e.code ?? e.message}`, ctx.retry('--port <another port>', { drop: ['port'] }));
  }
  const url = `http://${shown}:${port}/`;
  // as the hub's: Windows ends a child that is not detached together with the server, halfway through its round with its locks held
  const engine = spawn(process.execPath, [...ENGINE_NODE_FLAGS, SCRIPT, '_engine', '--root', root, '--parent', String(process.pid), '--parent-pipe', '--via', 'serve', '--url', url], {
    cwd: root, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true, detached: process.platform === 'win32', env: engineEnv(process.env),
  });
  const engineGone = new Promise((r) => engine.once('exit', r));
  writeJson(file, { pid: process.pid, engine: engine.pid, port, url, started: nowIso(), id });
  process.stdout.write(`${url}\n`);
  ctx.quiet = true;
  setImmediate(() => { try { state.warm(); } catch {} });
  await new Promise((resolve) => {
    const stop = () => {
      try { engine.stdin.end(); } catch {}
      const cur = readJson(file, null);
      if (cur?.pid === process.pid) fs.rmSync(file, { force: true });
      server.closeAllConnections?.();
      const closed = new Promise((r) => server.close(r));
      Promise.all([closed, engineGone]).then(() => resolve());
      setTimeout(resolve, 5000).unref();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (process.platform === 'win32') process.once('SIGBREAK', stop);
  });
  return null;
}
