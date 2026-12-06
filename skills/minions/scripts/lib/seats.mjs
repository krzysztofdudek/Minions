import fs from 'node:fs';
import path from 'node:path';
import { userDir, readSettings } from './machine.mjs';
import { realMs } from './clock.mjs';
import { dirLock, pidAlive, readJson, writeJson, randomBase36, plural } from './util.mjs';

// a seat taken but not yet filled belongs to an engine between taking it and starting its agent
const UNFILLED_MS = 120000;
// a board that waits names itself again every round; one whose engine stopped asking for longer has left the line
const WAIT_MS = 10 * 60000;
const GIVEN_MS = 24 * 3600000;

export const seatsFile = (env) => path.join(userDir(env), 'agents.json');
const lockDir = (env) => path.join(userDir(env), 'agents.lock');

export function machineCap(env) {
  const n = readSettings(env).hub?.agents;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function alive(t, now = realMs()) {
  const seats = (Array.isArray(t.seats) ? t.seats : []).filter((s) => (s.pid ? pidAlive(s.pid) : pidAlive(s.engine) && now - s.at < UNFILLED_MS));
  const waiting = (Array.isArray(t.waiting) ? t.waiting : []).filter((w) => pidAlive(w.engine) && now - w.seen < WAIT_MS);
  const given = Object.fromEntries(Object.entries(t.given && typeof t.given === 'object' ? t.given : {}).filter(([, at]) => now - at < GIVEN_MS));
  return { seats, waiting, given };
}

function read(env) {
  const t = readJson(seatsFile(env), null);
  return alive(t && typeof t === 'object' ? t : {});
}

function locked(env, fn) {
  const release = dirLock(lockDir(env), { waitMs: 10000, staleMs: null, pidCheck: true });
  try {
    const t = read(env);
    const r = fn(t);
    writeJson(seatsFile(env), t);
    return r;
  } finally {
    release();
  }
}

function ahead(t, root, now) {
  const key = (r, since) => [t.seats.filter((s) => s.root === r).length, t.given[r] ?? 0, since];
  const mine = key(root, t.waiting.find((w) => w.root === root)?.since ?? now);
  const before = (x) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== mine[i]) return x[i] < mine[i];
    return true;
  };
  return t.waiting.filter((w) => w.root !== root && before(key(w.root, w.since))).length;
}

// boards take turns: a free seat goes to the waiting board that holds the fewest seats, then to the one given a seat longest ago, then to the one that has waited longest
export function takeSeat(env, root, ref) {
  const cap = machineCap(env);
  const now = realMs();
  return locked(env, (t) => {
    const free = cap == null ? Infinity : cap - t.seats.length;
    if (free <= ahead(t, root, now)) {
      const w = t.waiting.find((x) => x.root === root);
      if (w) Object.assign(w, { engine: process.pid, seen: now });
      else t.waiting.push({ root, since: now, seen: now, engine: process.pid });
      return null;
    }
    t.waiting = t.waiting.filter((x) => x.root !== root);
    t.given[root] = now;
    const id = randomBase36(10);
    t.seats.push({ id, root, ref, engine: process.pid, at: now });
    return id;
  });
}

export function fillSeat(env, id, agent) {
  locked(env, (t) => {
    const s = t.seats.find((x) => x.id === id);
    if (s) Object.assign(s, { pid: agent.pid, agent: agent.id });
  });
}

export function freeSeat(env, id) {
  locked(env, (t) => {
    t.seats = t.seats.filter((x) => x.id !== id);
  });
}

// keyed by the record of the agent's end, not its process: an ended agent's process number may already belong to another process
export function freeAgentSeats(env, root, agents) {
  if (!agents.length) return;
  locked(env, (t) => {
    t.seats = t.seats.filter((s) => s.root !== root || !agents.includes(s.agent));
  });
}

export function leaveLine(env, root) {
  if (!read(env).waiting.some((w) => w.root === root)) return;
  locked(env, (t) => {
    t.waiting = t.waiting.filter((x) => x.root !== root);
  });
}

export function seatsView(env) {
  const cap = machineCap(env);
  const t = read(env);
  const waiting = [...t.waiting].sort((x, y) => x.since - y.since).map((w) => ({ root: w.root, name: path.basename(w.root) || w.root, since: new Date(w.since).toISOString() }));
  const running = t.seats.length;
  const full = cap != null && running >= cap;
  const text = cap == null ? `${plural(running, 'agent')} at once, no limit on this machine`
    : `${running} of ${cap} agents at once on this machine${waiting.length ? ` · waiting for a seat: ${waiting.map((w) => w.name).join(', ')}` : ''}`;
  return { cap, running, full, waiting, text };
}

export function waitsForSeat(env, root) {
  const cap = machineCap(env);
  if (cap == null) return null;
  const t = read(env);
  if (cap - t.seats.length > ahead(t, root, realMs())) return null;
  return `a seat on this machine (${t.seats.length} of ${cap} agents at once)`;
}

export function capSetting(env, value) {
  const file = path.join(userDir(env), 'settings.json');
  const s = readSettings(env);
  const hub = { ...(s.hub ?? {}) };
  if (value == null) delete hub.agents;
  else hub.agents = value;
  s.hub = hub;
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(file, s);
}
