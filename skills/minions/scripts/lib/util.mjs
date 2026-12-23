import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { clockNow, realMs } from './clock.mjs';

export const VERSION = '0.5.0';

export class Refusal extends Error {
  constructor(message, tryLine, code = 1) {
    super(message);
    this.tryLine = tryLine;
    this.code = code;
  }
  get hint() {
    if (!this.tryLine) return null;
    return /^do: /.test(this.tryLine) ? this.tryLine : `try: ${this.tryLine}`;
  }
}

export function hasWords(w) {
  return w != null && /[\p{L}\p{N}]/u.test(String(w));
}

export class UsageError extends Refusal {
  constructor(message, tryLine) {
    super(message, tryLine, 2);
  }
}

// callers test this class, not the message: a landing puts the lines it made before the refusal in front of the message
export class LockHeld extends Refusal {
  constructor(dir) {
    super(`the lock ${dir} is held: another minions command is writing`, 'do: wait until that command ends, then run yours again');
  }
}

// the tests run many commands in one process and forget these between commands, as a new process would
const remembered = [];
export function processCache() {
  const m = new Map();
  remembered.push(m);
  return m;
}
export function forgetProcessCaches() {
  for (const m of remembered) m.clear();
}

export function nowIso(date = clockNow()) {
  return date.toISOString().slice(0, 19) + 'Z';
}

export function localDay(at = clockNow()) {
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function randomBase36(len) {
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (const b of bytes) s += (b % 36).toString(36);
  return s;
}

const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
export function sleepSync(ms) {
  Atomics.wait(sleepBuf, 0, 0, ms);
}

// SUITE_LOAD lists readings instead of the machine's, one for each reading and the last one again after them: a test keeps the machine busy for as many readings as it wants
const readings = { raw: null, taken: 0 };
export function machineLoad() {
  const raw = process.env.SUITE_LOAD;
  if (!raw) return os.loadavg()[0];
  if (readings.raw !== raw) Object.assign(readings, { raw, taken: 0 });
  const list = raw.split(',').map(Number);
  return list[Math.min(readings.taken++, list.length - 1)];
}

// a machine is calm while its load, the average of the last minute, is under its number of cores
export function machineCalm() {
  return machineLoad() < os.availableParallelism();
}

// on Linux only: elsewhere a killed process can stay listed as a zombie until its parent reaps it, which a wait here would stall
export function groupAlive(pgid) {
  if (process.platform !== 'linux') return false;
  let names;
  try {
    names = fs.readdirSync('/proc');
  } catch {
    return false;
  }
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    let stat;
    try {
      stat = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
    } catch {
      continue;
    }
    const [state, , pgrp] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    if (state !== 'Z' && Number(pgrp) === pgid) return true;
  }
  return false;
}

// a process killed with its group still finishes the write it was in: the group is stopped only when none of it runs
export function stopGroup(pgid, ms = 10000) {
  const end = realMs() + ms;
  for (;;) {
    try {
      process.kill(-pgid, 'SIGKILL');
    } catch {
      return;
    }
    if (!groupAlive(pgid) || realMs() > end) return;
    sleepSync(20);
  }
}

export function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    return e.code === 'EPERM';
  }
  if (process.platform === 'linux') {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) return false;
    } catch {}
  }
  return true;
}

export function quote(s) {
  s = String(s);
  if (/^[A-Za-z0-9_\-./:=@,+%]+$/.test(s)) return s;
  return '"' + s.replace(/(["\\$`])/g, '\\$1') + '"';
}

export function shq(s) {
  return "'" + String(s).replace(/'/g, `'\\''`) + "'";
}

export function cut(s, n) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function cutTail(s, n) {
  s = String(s ?? '');
  return s.length > n ? '…' + s.slice(s.length - n + 1) : s;
}

export function slug(s, max = 30) {
  const v = String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (v.slice(0, max).replace(/-+$/, '')) || 'work';
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// another process reads these files at any moment: it must see the old whole file or the new one, never one half written
// a rename replaces a link the user keeps (a dotfiles repository) and gives the file the default mode: write through to the link's target, with the mode it has
export function writeJson(file, value, { mode, make = true } = {}) {
  if (make) ensureDir(path.dirname(file));
  const target = linkTarget(file);
  if (make && target !== file) ensureDir(path.dirname(target));
  if (mode == null) {
    try {
      mode = fs.statSync(target).mode & 0o7777;
    } catch {}
  }
  const part = `${target}.${process.pid}.${randomBase36(8)}.part`;
  fs.writeFileSync(part, JSON.stringify(value, null, 2) + '\n', mode == null ? undefined : { mode });
  if (mode != null && process.platform !== 'win32') fs.chmodSync(part, mode);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(part, target);
      return;
    } catch (e) {
      // on Windows a file another process has open cannot be replaced for a moment
      if (i < 50 && ['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
        sleepSync(20);
        continue;
      }
      fs.rmSync(part, { force: true });
      throw e;
    }
  }
}

function linkTarget(file) {
  let at = file;
  for (let hops = 0; hops < 40; hops++) {
    let st;
    try {
      st = fs.lstatSync(at);
    } catch {
      return at;
    }
    if (!st.isSymbolicLink()) return at;
    at = path.resolve(path.dirname(at), fs.readlinkSync(at));
  }
  return at;
}

export function ownerOnlyDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
  return dir;
}

export function realpath(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

export function tailLines(text, lines = 40, chars = 3000) {
  const all = String(text ?? '').replace(/\s+$/, '').split('\n');
  return cutTail(all.slice(-lines).join('\n'), chars);
}

export function secs(n) {
  if (n == null) return '?';
  return `${Math.round(n)} s`;
}

export function median(xs) {
  const v = xs.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function short(commit) {
  return commit ? String(commit).slice(0, 7) : '-';
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many ?? one + 's'}`;
}

export const OWNERLESS_MS = 10000;

// on Windows a program can hold one of the folder's files open for a moment, and the removal fails until it lets go: so it is tried again before the folder is moved aside
function removeLockDir(dir, token) {
  const end = realMs() + 2000;
  for (;;) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {}
    if (realMs() > end) break;
    sleepSync(20);
  }
  const away = `${dir}.released-${randomBase36(8)}`;
  try {
    fs.renameSync(dir, away);
  } catch {
    markReleased(dir, token);
    return;
  }
  try {
    fs.rmSync(away, { recursive: true, force: true });
  } catch {}
}

// the mark is a file of its own beside the owner file: on Windows a program can hold the owner file open, and then the owner file cannot be replaced
function markReleased(dir, token) {
  try {
    fs.writeFileSync(path.join(dir, `released.${token}`), `${nowIso()}\n`);
  } catch {}
}

// a holder that lives this long without letting go is stopped, or its number belongs to another process since a restart: no write takes so long, also on a machine under heavy load
export const HOLDER_LOST_MS = 10 * 60 * 1000;
const SAY_WAIT_MS = 5000;

// The rule for a lock taken to write what a command has done: it waits as long as a live process holds the lock, and says so once.
// A command that has done nothing yet, or that comes back to look again, gives waitMs and gets LockHeld.
export function dirLock(dir, { waitMs = null, staleMs = HOLDER_LOST_MS, pidCheck = true, lost = null, onWait, whole = false } = {}) {
  ensureDir(path.dirname(dir));
  const start = realMs();
  let delay = 10;
  let told = false;
  const token = randomBase36(12);
  const ownerFile = (d) => path.join(d, 'owner');
  const readOwner = (d) => {
    try {
      return fs.readFileSync(ownerFile(d), 'utf8');
    } catch {
      return null;
    }
  };
  // `whole`: the folder appears with its owner already named in it, so a run that says whom it waits for never reads a lock without one
  const take = () => {
    const made = whole ? `${dir}.taking-${token}` : dir;
    if (whole && fs.existsSync(dir)) throw Object.assign(new Error(`${dir} is held`), { code: 'EEXIST' });
    fs.mkdirSync(made);
    const next = path.join(made, `owner.${token}`);
    fs.writeFileSync(next, `${process.pid}\n${nowIso()}\n${token}\n`);
    fs.renameSync(next, ownerFile(made));
    if (!whole) return;
    try {
      fs.renameSync(made, dir);
    } catch (e) {
      fs.rmSync(made, { recursive: true, force: true });
      throw fs.existsSync(dir) ? Object.assign(e, { code: 'EEXIST' }) : e;
    }
  };
  for (;;) {
    try {
      take();
      const release = () => {
        const owned = readOwner(dir);
        // an owner file that cannot be read now does not show who holds the lock: the mark tells the next taker and every reader that this holder let go
        if (owned == null) markReleased(dir, token);
        else if (owned.split('\n')[2] === token) removeLockDir(dir, token);
      };
      release.token = token;
      release.held = () => (readOwner(dir) ?? '').split('\n')[2] === token;
      return release;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    let stale = false;
    const seen = readOwner(dir);
    try {
      const st = fs.statSync(dir);
      const age = realMs() - st.mtimeMs;
      if (staleMs != null && age > staleMs) stale = true;
      // a process killed between making the lock and naming itself in it leaves a lock nobody holds
      if (pidCheck) {
        const owner = (seen ?? '').split('\n')[0];
        if (owner ? !pidAlive(Number(owner)) || !!lost?.(dir, Number(owner)) : age > OWNERLESS_MS) stale = true;
      }
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      stale = staleMs != null;
    }
    const ownerToken = (seen ?? '').split('\n')[2];
    if (ownerToken && fs.existsSync(path.join(dir, `released.${ownerToken}`))) stale = true;
    if (stale && takeStale(dir, seen)) continue;
    if (waitMs != null && realMs() - start > waitMs) {
      throw new LockHeld(dir);
    }
    if (!told && (onWait || realMs() - start > SAY_WAIT_MS)) {
      told = true;
      const holder = (seen ?? '').split('\n')[0];
      if (onWait) onWait(holder);
      else process.stderr.write(`waiting for the lock ${dir}${holder ? ` (held by pid ${holder})` : ''}\n`);
    }
    sleepSync(delay);
    delay = Math.min(delay * 2, 500);
  }
}

// a holder that could not take its folder away marks it released beside the owner file, which still names it: the number may belong to another process by now, so nobody holds the lock
export function lockHolder(dir) {
  let owner;
  try {
    owner = fs.readFileSync(path.join(dir, 'owner'), 'utf8').split('\n');
  } catch {
    return null;
  }
  const pid = Number(owner[0]) || null;
  if (!pid || (owner[2] && fs.existsSync(path.join(dir, `released.${owner[2]}`)))) return null;
  return pid;
}

// the lock passes to this process while it is still held, so it outlives the process that took it
export function adoptLock(dir, token) {
  const owner = path.join(dir, 'owner');
  try {
    if (fs.readFileSync(owner, 'utf8').split('\n')[2] !== token) return null;
    const next = path.join(dir, `owner.${randomBase36(12)}`);
    fs.writeFileSync(next, `${process.pid}\n${nowIso()}\n${token}\n`);
    fs.renameSync(next, owner);
  } catch {
    return null;
  }
  return () => {
    let seen = null;
    try { seen = fs.readFileSync(owner, 'utf8'); } catch {}
    if ((seen ?? '').split('\n')[2] === token) removeLockDir(dir, token);
  };
}

function takeStale(dir, seen) {
  const away = `${dir}.stale-${randomBase36(8)}`;
  try {
    fs.renameSync(dir, away);
  } catch {
    return false;
  }
  let moved = null;
  try {
    moved = fs.readFileSync(path.join(away, 'owner'), 'utf8');
  } catch {}
  if (moved !== seen) {
    try {
      fs.renameSync(away, dir);
    } catch {}
    return false;
  }
  // the lock is free already, so a copy that cannot be removed is leftover and must not end the taking
  try {
    fs.rmSync(away, { recursive: true, force: true });
  } catch {}
  return true;
}

const CASELESS = process.platform === 'win32' || process.platform === 'darwin';

export function normPath(p) {
  if (!p) return p;
  let v = path.resolve(String(p).split('/').join(path.sep));
  if (CASELESS) v = v.toLowerCase();
  return v;
}

export function samePath(a, b) {
  return !!a && !!b && normPath(realpath(a)) === normPath(realpath(b));
}

export function insidePath(child, parent) {
  const c = normPath(realpath(child));
  const p = normPath(realpath(parent));
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

export function lineDiff(was, now) {
  const a = was ? String(was).split('\n') : [];
  const b = now ? String(now).split('\n') : [];
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (i < n && (j === m || lcs[i + 1][j] >= lcs[i][j + 1])) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  return out;
}

// the person the record names at an answer, and when they gave it: an answer that came through another program
export const personAt = (a) => (a?.said?.person ? { name: a.said.person, at: a.said.at ?? a.at } : null);
