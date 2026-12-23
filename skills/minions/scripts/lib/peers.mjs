import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { userDir, readSettings, settingsFile, machineName } from './machine.mjs';
import { RESOURCE_RE, SUITES, resourcesOf, keeperOf } from './resources.mjs';
import { locked, makeWatch, standIn, placesOf, beatMs, useView, resourcesFile, suitesFile, entryText, look } from './use.mjs';
import { realMs } from './clock.mjs';
import { writeJson, VERSION, cut, UsageError } from './util.mjs';

// the environment holds over the settings file, which is how a container gets the key without a file of its own
export const KEY_ENV = 'MINIONS_HUB_KEY';
export const KEY_HEADER = 'x-minions-key';
export const DOOR_PORT = 4517;
// every request hubs make to each other goes under /peer/<version>/; a hub answers only the versions it speaks
export const PEER_VERSIONS = ['v1'];
const BODY_LIMIT = 16384;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function hubKey(env) {
  const own = env[KEY_ENV];
  if (typeof own === 'string' && own.trim()) return { key: own.trim(), from: 'env' };
  const k = readSettings(env).hub?.key;
  return typeof k === 'string' && k ? { key: k, from: 'settings' } : { key: null, from: null };
}

function storeKey(env, key) {
  const s = readSettings(env);
  const hub = { ...(s.hub ?? {}) };
  if (key == null) delete hub.key;
  else hub.key = key;
  s.hub = hub;
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s, key == null ? {} : { mode: 0o600 });
}

// compared in constant time, whatever the lengths
export function sameKey(a, b) {
  const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

// the key is never printed and never taken as an argument, so it reaches no shell history and no agent's transcript
export function keyCmd(ctx) {
  const env = ctx.env;
  const a = ctx.args;
  const [, value, ...extra] = a.pos;
  const fresh = a.bool('new');
  const drop = a.bool('drop');
  const read = value === '-';
  if (extra.length || (value != null && !read)) throw new UsageError('hub key takes --new, - or --drop, and never the key itself: it would stay in the shell\'s history. Give it on standard input', `${ctx.m} hub key -`);
  if ([fresh, drop, read].filter(Boolean).length > 1) throw new UsageError('hub key takes one of --new, - and --drop', `${ctx.m} hub key --new`);
  const file = settingsFile(env);
  const over = env[KEY_ENV]?.trim() ? ` · ${KEY_ENV} is set, and it holds over the settings file` : '';
  if (fresh || read) {
    const key = fresh ? crypto.randomBytes(32).toString('base64url') : String(ctx.stdin() ?? '').trim();
    if (!key) throw new UsageError('hub key - reads the key from standard input, and got nothing', `${ctx.m} hub key - < <file that holds the key>`);
    if (/\s/.test(key)) throw new UsageError('a key is one word with no spaces, and standard input held several', `${ctx.m} hub key - < <file that holds the key>`);
    storeKey(env, key);
    ctx.out(`${fresh ? 'a new key is' : 'the key is'} stored in ${file}${process.platform === 'win32' ? '' : ', which only you can read'}${over}`);
    if (fresh) ctx.out(`each machine that shares this hub's queue takes the same key from that file: ${ctx.m} hub key - there, with the key on standard input`);
    return { key: true, from: 'settings', file };
  }
  if (drop) {
    if (!readSettings(env).hub?.key) {
      ctx.out(`no key in ${file}${over}`);
      return { key: !!over, removed: false, file };
    }
    storeKey(env, null);
    ctx.out(`removed the key from ${file}${over || ': this machine\'s hub keeps no queue for other machines now'}`);
    return { key: !!over, removed: true, file };
  }
  const k = hubKey(env);
  if (!k.key) {
    ctx.out(`no key is set: this machine's hub keeps no queue for other machines · ${ctx.m} hub key --new makes one`);
    return { key: false, from: null };
  }
  ctx.out(k.from === 'env' ? `a key is set: ${KEY_ENV} holds it` : `a key is set in ${file}`);
  return { key: true, from: k.from };
}

const shown = (e) => ({ machine: e.machine, board: e.board ?? null, batch: e.batch ?? null, folder: e.folder ?? null, cmd: e.cmd, since: new Date(e.since).toISOString(), ...(e.first ? { first: true } : {}) });

// the resources whose queue this machine keeps: those it names and hands on to no keeper
export function keptResources(env) {
  const all = resourcesOf(env);
  return Object.keys(all).filter((n) => !keeperOf(env, n));
}

// each resource of the machine with what uses it and what waits, each with its machine, and one line that says it
export function resourceLines(env) {
  const all = resourcesOf(env);
  const view = useView(env);
  return Object.keys(all).map((name) => {
    const x = view[name] ?? { using: [], waiting: [] };
    const using = x.using.filter((e) => !e.keeper);
    const waiting = x.waiting.filter((e) => !e.keeper);
    const there = [...x.using, ...x.waiting].filter((e) => e.keeper);
    const keeper = keeperOf(env, name);
    const parts = [
      using.length ? `used by ${using.map(entryText).join(', ')}` : keeper ? null : 'free',
      waiting.length ? `waits: ${waiting.map(entryText).join(', ')}` : null,
      keeper ? `kept by ${keeper}` : null,
      there.length ? `at the keeper: ${there.map((e) => `${e.held ? 'holds' : 'waits'}: ${entryText(e)}`).join(', ')}` : null,
    ].filter(Boolean);
    return { name, what: all[name], keeper, using: using.map(shown), waiting: waiting.map(shown), line: `${name}: ${parts.join(' · ')}` };
  });
}

function answer(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}

const refuse = (res, status, cause, said, extra = {}) => answer(res, status, { ok: false, cause, said, ...extra });

function bodyOf(req) {
  return new Promise((resolve) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => {
      size += d.length;
      if (size > BODY_LIMIT) {
        resolve({ tooLarge: true });
        req.destroy();
        return;
      }
      parts.push(d);
    });
    req.on('end', () => {
      const text = Buffer.concat(parts).toString('utf8');
      if (!text.trim()) return resolve({ value: {} });
      try {
        const v = JSON.parse(text);
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? { value: v } : { bad: true });
      } catch {
        resolve({ bad: true });
      }
    });
    req.on('error', () => resolve({ bad: true }));
  });
}

const text = (v, n = 200) => (typeof v === 'string' && v.trim() ? cut(v.trim(), n) : null);

// an entry of another machine: its own id is scoped by its machine, so that it never meets an entry of this one
function peerEntry(body) {
  const id = typeof body.id === 'string' && ID_RE.test(body.id) ? body.id : null;
  const machine = text(body.machine, 100);
  if (!id || !machine) return null;
  const e = { id: `@${machine}/${id}`, peer: true, machine, cmd: text(body.cmd) ?? '' };
  for (const k of ['board', 'batch', 'folder']) {
    const v = text(body[k]);
    if (v) e[k] = v;
  }
  if (body.first === true) e.first = true;
  return e;
}

// a take puts the entry in the line or finds it there by its id, and is also its beat; one that says it holds, for an entry gone from the
// table, is lost and takes no place. When the table's lock is busy the door saw nothing: the other machine goes on as it was and asks again
function take(env, name, entry, holds, watch) {
  return look(env, (t) => {
    watch(t);
    const held = t[name]?.using.some((e) => e.id === entry.id);
    if (holds && !held) {
      if (t[name]) t[name].waiting = t[name].waiting.filter((e) => e.id !== entry.id);
      return { state: 'lost' };
    }
    const r = standIn(t, name, entry.id, entry, placesOf(env, name));
    return r.took ? { state: 'granted' } : { state: 'waiting', ahead: r.ahead, using: r.using.map(shown) };
  }) ?? (holds ? { state: 'granted' } : { state: 'waiting', ahead: 0, using: (useView(env)[name]?.using ?? []).map(shown) });
}

function free(env, name, id) {
  locked(env, (t) => {
    const r = t[name];
    if (!r) return;
    r.using = r.using.filter((e) => e.id !== id);
    r.waiting = r.waiting.filter((e) => e.id !== id);
  });
}

// The door other machines reach. It answers only the requests hubs make to each other, behind the key: no board, no page and no act of the
// hub. Its entries go into the table the machine's own commands use, so both stand in one line. The lease of an entry of another machine is
// counted by the clock given here, over time the door ran.
export function makeDoor({ env = process.env, clock = realMs } = {}) {
  const watch = makeWatch(env, clock);
  const sweep = setInterval(() => {
    if (!fs.existsSync(resourcesFile(env)) && !fs.existsSync(suitesFile(env))) return;
    try {
      locked(env, (t) => watch(t));
    } catch {}
  }, Math.max(50, beatMs(env) / 2));
  sweep.unref?.();

  const route = async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const m = url.pathname.match(/^\/peer\/([^/]+)(\/.*)?$/);
    if (!m) return refuse(res, 404, 'not-found', `this door answers only the requests of other hubs, under /peer/${PEER_VERSIONS.at(-1)}/`, { versions: PEER_VERSIONS });
    if (!PEER_VERSIONS.includes(m[1])) return refuse(res, 400, 'version', `this hub speaks ${PEER_VERSIONS.map((v) => `/peer/${v}`).join(', ')}, not /peer/${cut(m[1], 20)}`, { versions: PEER_VERSIONS });
    const own = hubKey(env).key;
    if (!own) return refuse(res, 403, 'no-key', 'this hub keeps no queue for other machines: no key is set on it');
    const sent = req.headers[KEY_HEADER];
    if (typeof sent !== 'string' || !sent) return refuse(res, 401, 'key', `the request carries no key: send it in the header ${KEY_HEADER}`);
    if (!sameKey(sent, own)) return refuse(res, 401, 'key', 'the key is wrong');
    const p = m[2] ?? '/';
    if (p === '/hello') {
      if (req.method !== 'GET') return refuse(res, 405, 'method', 'hello is a GET');
      return answer(res, 200, { ok: true, machine: machineName(env), version: VERSION, peer: PEER_VERSIONS, resources: keptResources(env) });
    }
    if (p === '/resources') {
      if (req.method !== 'GET') return refuse(res, 405, 'method', 'the list of resources is a GET');
      const all = resourcesOf(env);
      const view = useView(env);
      const resources = keptResources(env).map((n) => ({ name: n, what: all[n], using: (view[n]?.using ?? []).map(shown), waiting: (view[n]?.waiting ?? []).map(shown) }));
      return answer(res, 200, { ok: true, machine: machineName(env), resources });
    }
    const r = p.match(/^\/resources\/([^/]+)\/(take|free)$/);
    if (!r) return refuse(res, 404, 'not-found', `no such request: ${cut(p, 60)}`);
    if (req.method !== 'POST') return refuse(res, 405, 'method', `${r[2]} is a POST`);
    let name;
    try {
      name = decodeURIComponent(r[1]);
    } catch {
      name = '';
    }
    if (name !== SUITES && (!RESOURCE_RE.test(name) || !Object.hasOwn(resourcesOf(env), name))) return refuse(res, 404, 'unknown', `${machineName(env)} names no resource ${cut(name, 60)}`);
    if (keeperOf(env, name)) return refuse(res, 409, 'kept-elsewhere', `${machineName(env)} hands the queue of ${name} on to a keeper of its own, and keeps none for other machines`);
    const body = await bodyOf(req);
    if (body.tooLarge) return refuse(res, 413, 'body', 'the request is too large');
    if (body.bad) return refuse(res, 400, 'body', 'the request carries no JSON object');
    const entry = peerEntry(body.value);
    if (!entry) return refuse(res, 400, 'body', 'the request needs an id of letters, digits, - and _ (at most 64) and the name of its machine');
    if (r[2] === 'free') {
      free(env, name, entry.id);
      return answer(res, 200, { ok: true, state: 'ok' });
    }
    return answer(res, 200, { ok: true, ...take(env, name, entry, body.value.holds === true, watch) });
  };

  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      if (!res.headersSent) refuse(res, 500, 'internal', `internal error: ${e.message}`);
      else res.end();
    });
  });
  server.on('close', () => clearInterval(sweep));
  return { server };
}
