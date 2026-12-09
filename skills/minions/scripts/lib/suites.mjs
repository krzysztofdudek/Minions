import fs from 'node:fs';
import path from 'node:path';
import { userDir, readSettings, settingsFile } from './machine.mjs';
import { realMs } from './clock.mjs';
import { dirLock, pidAlive, readJson, writeJson, randomBase36, plural, secs } from './util.mjs';

// A full test suite of one board takes several cores for minutes; boards, workers and landings that run theirs at once on one machine
// make a load under which the suites' own timing tests fail. A run of a configured check takes a place among the suites of the
// machine first, and waits for one in a queue: a landing's check before a worker's proof run, else in the order they came.
export const SUITES_DEFAULT = 1;
const LOOK_MS = 500;

// what a check's command inherits: the runs a suite starts itself (a test board's checks) are part of it and never wait for it
export const IN_SUITE = 'MINIONS_SUITE';

export const suitesFile = (env) => path.join(userDir(env), 'suites.json');
const lockDir = (env) => path.join(userDir(env), 'suites.lock');

// null when there is no limit
export function suitesCap(env) {
  const n = readSettings(env).hub?.suites;
  if (n === 0) return null;
  return Number.isInteger(n) && n > 0 ? n : SUITES_DEFAULT;
}

export function suitesSetting(env, value) {
  const s = readSettings(env);
  const hub = { ...(s.hub ?? {}) };
  if (value === undefined) delete hub.suites;
  else hub.suites = value;
  s.hub = hub;
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s);
}

function read(env) {
  const t = readJson(suitesFile(env), null);
  const list = (x) => (Array.isArray(x) ? x.filter((e) => e && pidAlive(e.pid)) : []);
  return { running: list(t?.running), waiting: list(t?.waiting) };
}

function locked(env, fn) {
  const release = dirLock(lockDir(env), { waitMs: 10000, staleMs: null, pidCheck: true });
  try {
    const t = read(env);
    const r = fn(t);
    if (t.running.length || t.waiting.length) writeJson(suitesFile(env), t);
    else fs.rmSync(suitesFile(env), { force: true });
    return r;
  } finally {
    release();
  }
}

const order = (x, y) => (x.first === y.first ? x.since - y.since : x.first ? -1 : 1);

export function holderText(h) {
  return `${h.what}${h.board ? ` on ${h.board}` : ''} (pid ${h.pid})`;
}

// one try: the place's id when this run may start, else what it waits for
function tryTake(env, id, me) {
  const cap = suitesCap(env);
  return locked(env, (t) => {
    if (!t.waiting.some((w) => w.id === id)) t.waiting.push({ id, ...me, since: realMs() });
    t.waiting.sort(order);
    const at = t.waiting.findIndex((w) => w.id === id);
    if (cap == null || at < cap - t.running.length) {
      const [w] = t.waiting.splice(at, 1);
      t.running.push({ ...w, at: realMs() });
      return { took: true };
    }
    return { took: false, cap, running: [...t.running], ahead: at };
  });
}

function leave(env, id) {
  try {
    locked(env, (t) => {
      t.waiting = t.waiting.filter((w) => w.id !== id);
      t.running = t.running.filter((w) => w.id !== id);
    });
  } catch {}
}

export function waitText(w) {
  const now = w.running.length ? `; running now: ${w.running.map(holderText).join(', ')}` : '';
  const ahead = w.ahead ? `; ${plural(w.ahead, 'other run waits', 'other runs wait')} ahead of it` : '';
  return `minions: waiting for a free place among the full test suites of this machine (${w.cap} at once)${now}${ahead}`;
}

// waits for a place and returns what frees it; null when told to stop waiting (gone() turned true) before a place was free
export async function takeSuite(env, me, { say = () => {}, gone = () => false } = {}) {
  const id = randomBase36(10);
  const started = realMs();
  let told = false;
  for (;;) {
    if (gone()) {
      leave(env, id);
      return null;
    }
    const r = tryTake(env, id, { ...me, pid: process.pid });
    if (r.took) {
      if (told) say(`minions: waited ${secs((realMs() - started) / 1000)} for a free place among the full test suites, and runs now`);
      return () => leave(env, id);
    }
    if (!told) {
      told = true;
      say(waitText(r));
    }
    await new Promise((done) => setTimeout(done, LOOK_MS));
  }
}

export function suitesView(env) {
  const cap = suitesCap(env);
  const t = read(env);
  t.waiting.sort(order);
  const text = cap == null ? `no limit on full test suites · ${plural(t.running.length, 'suite')} running now`
    : `${t.running.length} of ${cap} full test suites at once on this machine${t.waiting.length ? ` · ${t.waiting.length} waiting` : ''}`;
  return { cap, running: t.running, waiting: t.waiting, text };
}
