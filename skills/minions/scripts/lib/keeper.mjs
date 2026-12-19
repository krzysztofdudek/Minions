import http from 'node:http';
import https from 'node:https';
import { hubKey, KEY_HEADER, PEER_VERSIONS } from './peers.mjs';
import { realMs } from './clock.mjs';
import { beatMs, mirror, leave, waitText } from './use.mjs';
import { secs, cut } from './util.mjs';

// the keeper is asked by polling and no request stays open, so that every proxy passes it; the repeat is the beat. All of these follow the
// beat, so that a test which shortens it runs in seconds
const pollMs = (env) => beatMs(env) / 5;
export const callMs = (env) => beatMs(env) / 2;
const quietMs = (env) => beatMs(env) * 3;
const repeatMs = (env) => beatMs(env) * 60;

// the hub of another machine, as http(s)://host:port with no trailing slash; null for anything else
export function keeperAddress(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname || u.search || u.hash || u.username || u.password) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

// one request to the keeper's door: the answer, or silent when none came in time
export function askKeeper(env, keeper, p, { method = 'GET', body = null } = {}) {
  return new Promise((resolve) => {
    let u;
    try {
      u = new URL(`${keeper}/peer/${PEER_VERSIONS.at(-1)}${p}`);
    } catch {
      resolve({ silent: true });
      return;
    }
    const data = body == null ? null : JSON.stringify(body);
    const key = hubKey(env).key;
    let settled = false;
    const end = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const req = (u.protocol === 'https:' ? https : http).request(u, { method, headers: { ...(key ? { [KEY_HEADER]: key } : {}), ...(data ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        if (text.length < 65536) text += d;
      });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        end({ status: res.statusCode, json: json && typeof json === 'object' && !Array.isArray(json) ? json : null });
      });
      res.on('error', () => end({ silent: true }));
    });
    const timer = setTimeout(() => {
      req.destroy();
      end({ silent: true });
    }, callMs(env));
    req.on('error', () => end({ silent: true }));
    if (data) req.write(data);
    req.end();
  });
}

// what an answer means: ok, or the cause that kept it from being one
export function causeOf(r) {
  if (r.silent) return { cause: 'silent' };
  if (!r.json) return { cause: 'not-a-door', said: `status ${r.status}` };
  if (r.json.ok === true) return { ok: true, answer: r.json };
  return { cause: typeof r.json.cause === 'string' ? r.json.cause : 'not-a-door', said: typeof r.json.said === 'string' ? cut(r.json.said, 200) : `status ${r.status}` };
}

// one line that names the cause, with no part of a key
export function causeText(env, name, keeper, { cause, said }) {
  const of = `the keeper of ${name} at ${keeper}`;
  if (cause === 'silent') return `${of} does not answer`;
  if (cause === 'key') return hubKey(env).key ? `${of} refuses this machine's key` : `${of} asks for a key, and this machine has none`;
  if (cause === 'no-key') return `${of} keeps no queue for other machines: no key is set on it`;
  if (cause === 'unknown') return `${of} names no resource ${name}`;
  if (cause === 'kept-elsewhere') return `${of} hands ${name} on to a keeper of its own`;
  if (cause === 'not-a-door') return `${keeper} answers, but not as a hub's door for other machines (${said})`;
  return `${of} refuses: ${said}`;
}

// whether the keeper answers and keeps the resource; what hub resource shows
export async function lookAtKeeper(env, name, keeper) {
  const c = causeOf(await askKeeper(env, keeper, '/hello'));
  if (c.ok) return { answers: true };
  return { answers: false, cause: c.cause, text: causeText(env, name, keeper, c) };
}

const hold = (me, id, holds) => ({ id, machine: me.machine, cmd: me.cmd, ...(me.board ? { board: me.board } : {}), ...(me.batch ? { batch: me.batch } : {}), ...(me.folder ? { folder: me.folder } : {}), ...(me.first ? { first: true } : {}), ...(holds ? { holds: true } : {}) });
const sinceMs = (e) => {
  const t = Date.parse(e?.since);
  return Number.isFinite(t) ? t : realMs();
};
const usersOf = (json) => (Array.isArray(json?.using) ? json.using.filter((e) => e && typeof e === 'object').map((e) => ({ machine: String(e.machine ?? '?'), board: e.board ?? undefined, batch: e.batch ?? undefined, folder: e.folder ?? undefined, cmd: String(e.cmd ?? ''), since: sinceMs(e) })) : []);

// Stands the command in the keeper's line until the keeper grants it the place: { granted }. When the keeper does not answer or refuses,
// the resource's setting decides: run gives { local } at once, and the command takes its place in this machine's own queue; wait goes on
// asking, saying so every so often. A keeper that answered and then went quiet gets a while before the setting applies. This machine keeps
// its own entry in its table the whole time, so that it knows the command waits or holds there.
export async function waitAtKeeper({ env, name, id, me, keeper, setting, say, nap, stopped, texts = {} }) {
  const waiting = texts.waiting ?? ((w) => waitText(name, w, keeper));
  const waited = texts.waited ?? ((s) => `minions: waited ${secs(s)} for ${name}, and runs now`);
  const started = realMs();
  let lastAnswer = null;
  let told = null;
  let toldAt = 0;
  let toldWaiting = false;
  for (;;) {
    if (stopped()) {
      await askKeeper(env, keeper, `/resources/${encodeURIComponent(name)}/free`, { method: 'POST', body: hold(me, id) });
      leave(env, name, id);
      return { stopped: true };
    }
    const c = causeOf(await askKeeper(env, keeper, `/resources/${encodeURIComponent(name)}/take`, { method: 'POST', body: hold(me, id) }));
    const now = realMs();
    if (c.ok) {
      lastAnswer = now;
      const json = c.answer;
      if (json.state === 'granted') {
        mirror(env, name, id, me, { keeper, using: true });
        if (toldWaiting || told) say(waited((realMs() - started) / 1000));
        return { granted: true };
      }
      const users = usersOf(json);
      const ahead = Number.isInteger(json.ahead) ? json.ahead : 0;
      mirror(env, name, id, me, { keeper, using: false, users, ahead });
      if (!toldWaiting) {
        toldWaiting = true;
        say(waiting({ using: users, ahead }));
      }
    } else {
      const quiet = c.cause === 'silent' && lastAnswer != null && now - lastAnswer < quietMs(env);
      if (!quiet) {
        const text = causeText(env, name, keeper, c);
        if (setting === 'run') {
          say(`minions: ${text}: this machine's own queue holds it`);
          leave(env, name, id);
          if (c.cause !== 'silent') await askKeeper(env, keeper, `/resources/${encodeURIComponent(name)}/free`, { method: 'POST', body: hold(me, id) });
          return { local: true };
        }
        mirror(env, name, id, me, { keeper, using: false, users: [], ahead: 0 });
        if (text !== told || now - toldAt >= repeatMs(env)) {
          told = text;
          toldAt = now;
          say(c.cause === 'silent' ? `minions: waiting for the keeper of ${name} at ${keeper} to answer` : `minions: ${text}: this command waits until the keeper lets it in`);
        }
      } else mirror(env, name, id, me, { keeper, using: false });
    }
    await nap(pollMs(env));
  }
}

// While the command runs, each beat is a take that says it holds. A keeper that stops answering changes nothing for the command; one that
// answers lost is told once, and the command goes on beside the next holder. At the end the place is freed.
export function beatAtKeeper({ env, name, id, me, keeper, say }) {
  let lost = false;
  let asking = false;
  const timer = setInterval(async () => {
    try {
      mirror(env, name, id, me, { keeper, using: true });
    } catch {}
    if (lost || asking) return;
    asking = true;
    try {
      const c = causeOf(await askKeeper(env, keeper, `/resources/${encodeURIComponent(name)}/take`, { method: 'POST', body: hold(me, id, true) }));
      if (c.ok && c.answer.state === 'lost' && !lost) {
        lost = true;
        say(`minions: the keeper of ${name} at ${keeper} gave its place to the next command, since this one's beat stood still: the command goes on beside it`);
      }
    } finally {
      asking = false;
    }
  }, beatMs(env));
  return {
    async end() {
      clearInterval(timer);
      if (!lost) await askKeeper(env, keeper, `/resources/${encodeURIComponent(name)}/free`, { method: 'POST', body: hold(me, id) });
      leave(env, name, id);
    },
  };
}
