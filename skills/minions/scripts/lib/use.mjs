import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from './spawns.mjs';
import { userDir, machineName } from './machine.mjs';
import { RESOURCE_RE, SUITES, suitesCap, resourcesOf, keeperOf, unreachableOf } from './resources.mjs';
import { realMs, clockNow } from './clock.mjs';
import { locateRoot } from './root.mjs';
import { topLevel } from './git.mjs';
import { readEvents } from './store.mjs';
import { fold } from './state.mjs';
import { ownName } from './context.mjs';
import { commandHelp } from './commands.mjs';
import { RUN_MARK, runMarkFor, markedPids, signalMarked } from './marks.mjs';
import { dirLock, LockHeld, pidAlive, groupAlive, readJson, writeJson, randomBase36, plural, secs, samePath, cut } from './util.mjs';

// what the command under a use inherits, the resources it holds joined by commas: a use of one of them inside it is part of that use, and a
// use of another one is refused, since two commands that take two resources in opposite order would wait for each other for good
export const IN_USE = 'MINIONS_RESOURCE';
export const heldIn = (env) => String(env[IN_USE] ?? '').split(',').filter(Boolean);
export const holding = (env, name) => [...new Set([...heldIn(env), name])].join(',');
// seconds between two beats of an entry; a test shortens it so that the limit runs out in seconds
const BEAT_SECS = 'MINIONS_RESOURCE_BEAT';
const BEATS_TO_LIMIT = 6;
const STOP_GRACE_MS = 10000;
const LOOK_WAIT_MS = 1000;

export const resourcesFile = (env) => path.join(userDir(env), 'resources.json');
// the line of the full suites keeps the file and the form it had before it joined the table, running for using
export const suitesFile = (env) => path.join(userDir(env), 'suites.json');
const lockDir = (env) => path.join(userDir(env), 'resources.lock');

export function beatMs(env) {
  const s = Number(env[BEAT_SECS]);
  return Number.isFinite(s) && s > 0 ? s * 1000 : 10000;
}

export const lookMs = (env) => Math.min(500, beatMs(env) / 2);

// a named resource has one place; the suites have as many as the machine sets, and with no limit, as many as come
export const placesOf = (env, name) => (name === SUITES ? (suitesCap(env) ?? Infinity) : 1);

export function readTable(env) {
  const t = readJson(resourcesFile(env), null);
  const out = {};
  const list = (x) => (Array.isArray(x) ? x.filter((e) => e && typeof e.id === 'string') : []);
  if (t && typeof t === 'object' && !Array.isArray(t)) for (const [name, r] of Object.entries(t)) if (RESOURCE_RE.test(name) && name !== SUITES && r && typeof r === 'object') out[name] = { using: list(r.using), waiting: list(r.waiting) };
  const s = readJson(suitesFile(env), null);
  if (s && typeof s === 'object' && !Array.isArray(s)) out[SUITES] = { using: list(s.running), waiting: list(s.waiting) };
  return out;
}

// waits a while only: its callers look or beat again, and a wait here holds back their signals and their other timers
export function locked(env, fn, { waitMs = 10000 } = {}) {
  const release = dirLock(lockDir(env), { waitMs, onWait: () => {} });
  try {
    const t = readTable(env);
    const r = fn(t);
    for (const [name, x] of Object.entries(t)) if (!x.using.length && !x.waiting.length) delete t[name];
    const { [SUITES]: suites, ...named } = t;
    if (Object.keys(named).length) writeJson(resourcesFile(env), named);
    else fs.rmSync(resourcesFile(env), { force: true });
    if (suites) writeJson(suitesFile(env), { running: suites.using, waiting: suites.waiting });
    else fs.rmSync(suitesFile(env), { force: true });
    return r;
  } finally {
    release();
  }
}

// a look that cannot get the lock saw nothing: null, and the command that waits goes on waiting
export function look(env, fn) {
  try {
    return locked(env, fn, { waitMs: LOOK_WAIT_MS });
  } catch (e) {
    if (e instanceof LockHeld) return null;
    throw e;
  }
}

export const order = (x, y) => (!!x.first === !!y.first ? x.since - y.since : x.first ? -1 : 1);

// an entry of this machine whose process is gone ends at once; any entry whose beat stood still for the limit, counted by this looker's
// own clock over time it ran, ends too: that covers a number taken by another process after a restart, and a machine that died.
// An entry another machine put in through the hub's door has no process here to look at
export function makeWatch(env, clock = realMs) {
  const seen = new Map();
  const limit = beatMs(env) * BEATS_TO_LIMIT;
  let last = clock();
  const here = machineName(env);
  return (t, own) => {
    const now = clock();
    // a looker that did not run for longer than a beat slept with the rest of the machine: every entry gets a fresh limit
    if (now - last > beatMs(env)) for (const s of seen.values()) s.at = now;
    last = now;
    const live = new Set();
    const keep = (e) => {
      if (e.id === own) return true;
      if (!e.peer && e.machine === here && !pidAlive(e.pid)) return false;
      live.add(e.id);
      const s = seen.get(e.id);
      if (!s || s.beat !== e.beat) {
        seen.set(e.id, { beat: e.beat, at: now });
        return true;
      }
      return now - s.at < limit;
    };
    for (const x of Object.values(t)) {
      x.using = x.using.filter(keep);
      x.waiting = x.waiting.filter(keep);
    }
    for (const id of [...seen.keys()]) if (!live.has(id)) seen.delete(id);
  };
}

function clockText(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return clockNow().toDateString() === d.toDateString() ? hm : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${hm}`;
}

export function entryText(e) {
  const who = e.batch ? `${e.batch} of ${e.board}` : (e.folder ?? e.board ?? 'a command');
  return `${who} on ${e.machine} ("${e.cmd}") since ${clockText(e.since)}`;
}

export function waitText(name, w, keeper = null) {
  const now = w.using.length ? `; used now by ${w.using.map(entryText).join(', ')}` : '';
  const ahead = w.ahead ? `; ${plural(w.ahead, 'command waits', 'commands wait')} ahead` : '';
  return `minions: waiting for ${name}${keeper ? ` at its keeper ${keeper}` : ''}${now}${ahead}`;
}

// a command as a message shows it: each argument in its shell's quotes, where it needs them. On Windows none gets quotes of its own: a backslash there divides a path, and the message's double quotes frame the command
function commandText(argv) {
  const quoted = process.platform === 'win32' ? argv : argv.map((a) => (a === '' || /[\s"'\\$`;&|<>()*?]/.test(a) ? `'${a.replace(/'/g, `'\\''`)}'` : a));
  return cut(quoted.join(' '), 200);
}

// the board and the batch whose checkout the command runs in; only the folder where none is found
function placeOf(cwd, env) {
  const top = topLevel(cwd) ?? cwd;
  const place = { folder: top };
  try {
    const root = locateRoot({ cwd, env })?.root;
    if (!root) return place;
    place.board = path.basename(root);
    const b = fold(readEvents(root));
    const x = b.openBatches().find((y) => y.worktree && samePath(y.worktree, top));
    if (x) place.batch = b.label(x.id);
  } catch {}
  return place;
}

// puts the entry in the line, or finds it there by its id; each call is also the entry's beat. The hub's door stands another machine's entries in the same line.
// An entry that stands at a keeper is this machine's note of where its command is, and takes no place here
export function standIn(t, name, id, me, places = 1) {
  const r = (t[name] ??= { using: [], waiting: [] });
  const now = realMs();
  const held = r.using.find((e) => e.id === id);
  if (held) {
    held.beat = now;
    return { took: true };
  }
  let mine = r.waiting.find((e) => e.id === id);
  if (!mine) r.waiting.push((mine = { ...me, id, since: now }));
  mine.beat = now;
  r.waiting.sort(order);
  const here = (e) => !e.keeper;
  const users = r.using.filter(here);
  const at = r.waiting.filter(here).indexOf(mine);
  if (at < places - users.length) {
    r.waiting.splice(r.waiting.indexOf(mine), 1);
    r.using.push({ ...mine, since: now });
    return { took: true };
  }
  return { took: false, using: users, ahead: at };
}

// this machine's note of a command that waits or holds at a keeper: what uses the resource there and how many wait ahead, as the keeper said;
// each look at the keeper writes it again, so one that finds the lock busy is left to the next
export function mirror(env, name, id, me, { keeper, using, users, ahead }) {
  look(env, (t) => {
    const r = (t[name] ??= { using: [], waiting: [] });
    const old = [...r.using, ...r.waiting].find((e) => e.id === id);
    r.using = r.using.filter((e) => e.id !== id);
    r.waiting = r.waiting.filter((e) => e.id !== id);
    const now = realMs();
    const e = { ...me, id, keeper, since: old && !!old.held === using ? old.since : now, beat: now, held: using, users: users ?? old?.users ?? [], ahead: ahead ?? old?.ahead ?? 0 };
    (using ? r.using : r.waiting).push(e);
  });
}

// One look of a command that waits; null when it saw nothing.
// Every waiting command looks twice a second, so a look only reads, and takes the lock when it has something to write: its place in the line, the resource, or a beat that is due
export function take(env, name, id, me, watch) {
  const places = placesOf(env, name);
  const stand = (t) => {
    watch(t, id);
    return standIn(t, name, id, me, places);
  };
  const seen = readTable(env);
  const mine = seen[name]?.waiting.find((e) => e.id === id);
  if (mine && Math.abs(realMs() - mine.beat) < beatMs(env)) {
    const r = stand(seen);
    if (!r.took) return r;
  }
  return look(env, stand);
}

// false once the entry is gone from the table: another looker took the place over
export function beat(env, name, id) {
  return locked(env, (t) => {
    const e = t[name]?.using.find((x) => x.id === id);
    if (e) e.beat = realMs();
    return !!e;
  });
}

export function leave(env, name, id) {
  try {
    locked(env, (t) => {
      const r = t[name];
      if (!r) return;
      r.using = r.using.filter((e) => e.id !== id);
      r.waiting = r.waiting.filter((e) => e.id !== id);
    });
  } catch {}
}

// what uses each resource now and what waits for it; an entry of this machine whose process is gone is left out
export function useView(env) {
  const here = machineName(env);
  const t = readTable(env);
  const live = (e) => e.peer || e.machine !== here || pidAlive(e.pid);
  return Object.fromEntries(Object.entries(t).map(([n, x]) => [n, { using: x.using.filter(live), waiting: x.waiting.filter(live).sort(order) }]));
}

export function folderHolds(env, folder) {
  if (!folder) return [];
  const out = [];
  for (const [name, x] of Object.entries(useView(env))) {
    const here = x.using.filter((e) => !e.keeper);
    for (const mine of x.using) if (samePath(mine.folder, folder)) out.push({ name, using: true, mine, users: here, ahead: 0 });
    x.waiting.filter((e) => !e.keeper).forEach((mine, ahead) => {
      if (samePath(mine.folder, folder)) out.push({ name, using: false, mine, users: here, ahead });
    });
    for (const mine of x.waiting) if (mine.keeper && samePath(mine.folder, folder)) out.push({ name, using: false, mine, users: mine.users ?? [], ahead: mine.ahead ?? 0 });
  }
  return out;
}

export function holdText({ name, using, mine, users, ahead }) {
  const at = mine.keeper ? ` at its keeper ${mine.keeper}` : '';
  if (using) return `uses ${name}${at} since ${clockText(mine.since)} ("${mine.cmd}")`;
  const who = users.length ? `, used by ${users.map(entryText).join(', ')}` : ', which nothing uses now';
  return `waits for ${name}${at}${who}${ahead ? `; ${plural(ahead, 'command waits', 'commands wait')} ahead` : ''}`;
}

function groupRuns(pgid) {
  if (process.platform === 'linux') return groupAlive(pgid);
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    return e.code !== 'ESRCH';
  }
}

function signal(child, grouped, mark, sig) {
  try {
    if (process.platform === 'win32') {
      if (sig === 'SIGKILL') spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }).on('error', () => {});
      else child.kill(sig);
    } else process.kill(grouped ? -child.pid : child.pid, sig);
  } catch {}
  signalMarked(mark, sig, grouped ? child.pid : null);
}

// on Windows a .cmd or .bat runs only through cmd.exe
function resolveWin(file, env) {
  const exts = String(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const tries = path.extname(file) ? [''] : exts;
  const dirs = /[\\/]/.test(file) ? [''] : ['', ...String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)];
  for (const dir of dirs) for (const ext of tries) {
    const f = dir ? path.join(dir, file + ext) : file + ext;
    try {
      if (fs.statSync(f).isFile()) return f;
    } catch {}
  }
  return null;
}

function spawnOf(argv, env) {
  if (process.platform !== 'win32') return [argv[0], argv.slice(1), {}];
  const file = resolveWin(argv[0], env);
  if (!file || !/\.(cmd|bat)$/i.test(file)) return [argv[0], argv.slice(1), {}];
  const q = (a) => (/[\s"&|<>^()%!]/.test(a) || a === '' ? `"${a.replace(/"/g, '""')}"` : a);
  return [env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[file, ...argv.slice(1)].map(q).join(' ')}"`], { windowsVerbatimArguments: true }];
}

// a command that enters a container (docker exec, or devcontainer exec, which runs docker exec) starts its job under the container's daemon, out of
// the reach of a signal: the client ends and the job goes on. The job gets the run mark through the client's own option, and a stop ends the
// processes that carry it from inside the container, as the job's own user: a process's environment is readable only to it and to root
const DOCKER_GLOBAL_VALUES = new Set(['--config', '-c', '--context', '-H', '--host', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey']);
const EXEC_VALUES = new Set(['--detach-keys', '--env', '--env-file', '--user', '--workdir', '--preserve-fds']);
const EXEC_SHORT_VALUES = new Set(['e', 'u', 'w']);
const DEVCONTAINER_FLAGS = new Set(['--help', '--version', '--oci-auth-hardening', '--mount-workspace-git-root', '--mount-git-worktree-common-dir', '--skip-feature-auto-mapping', '--skip-non-blocking-commands', '--skip-post-attach', '--experimental-lockfile', '--experimental-frozen-lockfile']);

const toolOf = (a) => path.basename(String(a)).replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();

function dockerEntry(argv, mark) {
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-') && argv[i] !== '--') i += DOCKER_GLOBAL_VALUES.has(argv[i]) ? 2 : 1;
  const at = argv[i] === 'exec' ? i + 1 : argv[i] === 'container' && argv[i + 1] === 'exec' ? i + 2 : -1;
  if (at < 0) return null;
  let user = null;
  let j = at;
  while (j < argv.length && argv[j].startsWith('-') && argv[j] !== '-') {
    const a = argv[j];
    if (a === '--') {
      j++;
      break;
    }
    if (a.startsWith('--')) {
      const [opt, value] = a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, null];
      const takes = EXEC_VALUES.has(opt) && value == null;
      if (opt === '--user') user = value ?? argv[j + 1];
      j += takes ? 2 : 1;
      continue;
    }
    let k = 1;
    let next = 1;
    for (; k < a.length; k++) {
      if (!EXEC_SHORT_VALUES.has(a[k])) continue;
      const value = a.slice(k + 1) || argv[j + 1];
      if (a[k] === 'u') user = value;
      if (!a.slice(k + 1)) next = 2;
      break;
    }
    j += next;
  }
  const container = argv[j];
  if (container == null || j + 1 >= argv.length) return null;
  return {
    argv: [...argv.slice(0, at), '-e', `${RUN_MARK}=${mark}`, ...argv.slice(at)],
    reaper: [argv[0], ...argv.slice(1, at), ...(user ? ['-u', user] : []), container],
  };
}

function devcontainerEntry(argv, mark) {
  if (argv[1] !== 'exec') return null;
  let j = 2;
  while (j < argv.length && argv[j].startsWith('--')) {
    const a = argv[j];
    if (a === '--') return null;
    if (a.includes('=')) j += 1;
    else if (DEVCONTAINER_FLAGS.has(a) || a.startsWith('--no-')) j += /^(true|false)$/.test(argv[j + 1] ?? '') ? 2 : 1;
    else j += 2;
  }
  if (j >= argv.length) return null;
  return {
    argv: [argv[0], 'exec', '--remote-env', `${RUN_MARK}=${mark}`, ...argv.slice(2)],
    reaper: argv.slice(0, j),
  };
}

export function containerEntry(argv, mark) {
  const tool = toolOf(argv[0]);
  if (tool === 'docker' || tool === 'podman') return dockerEntry(argv, mark);
  if (tool === 'devcontainer') return devcontainerEntry(argv, mark);
  return null;
}

const STEP_SECS = 0.1;
// the processes inside the container that carry the mark get SIGTERM, the grace to end, then SIGKILL; it ends once none is left. A killed
// process is listed until it is gone, since a zombie's environment reads empty
const REAP = `tagged() { for f in /proc/[0-9]*/environ; do tr '\\000' '\\n' < "$f" 2>/dev/null | grep -qxF "${RUN_MARK}=$1" || continue; p=\${f#/proc/}; echo "\${p%/environ}"; done; }; t=$(tagged "$1"); [ -z "$t" ] || kill $t 2>/dev/null; i=0; while [ -n "$(tagged "$1")" ] && [ "$i" -lt "$2" ]; do sleep ${STEP_SECS}; i=$((i+1)); done; i=0; while :; do t=$(tagged "$1"); [ -n "$t" ] && [ "$i" -lt 50 ] || break; kill -9 $t 2>/dev/null; sleep ${STEP_SECS}; i=$((i+1)); done`;

export function reaperArgv(entry, mark, graceMs = STOP_GRACE_MS) {
  return [...entry.reaper, 'sh', '-c', REAP, 'reap', mark, String(Math.ceil(graceMs / 1000 / STEP_SECS))];
}

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const signalCode = (sig) => 128 + (os.constants.signals[sig] ?? 1);

// the reaper's client carries no mark: the stop's own look would count it as the command and kill it after the grace
function reap(entry, mark, env, ended) {
  const [file, args, extra] = spawnOf(reaperArgv(entry, mark), env);
  const child = spawn(file, args, { env: Object.fromEntries(Object.entries(env).filter(([k]) => k !== RUN_MARK && k !== IN_USE)), stdio: 'ignore', windowsHide: true, ...extra });
  child.on('error', ended);
  child.on('close', ended);
  return child;
}

function refuse(text, tryLine) {
  process.stderr.write(`minions: ${text}\n${tryLine ? `try: ${tryLine}\n` : ''}`);
  return 2;
}

export async function useMain(rest, { cwd, env }) {
  const m = ownName(env);
  const cut2 = rest.indexOf('--');
  const head = cut2 < 0 ? rest : rest.slice(0, cut2);
  const argv = cut2 < 0 ? [] : rest.slice(cut2 + 1);
  if (head.includes('--help')) {
    process.stdout.write(commandHelp('use', m).join('\n') + '\n');
    return 0;
  }
  const eg = `${m} use gpu -- python trials.py`;
  if (head.length !== 1 || !argv.length) return refuse(`use takes one resource, then --, then the command that loads it${head.length > 1 ? `, got ${head.join(' ')} before --` : ''}: nothing ran`, eg);
  const [name] = head;
  const all = resourcesOf(env);
  if (name !== SUITES && (!RESOURCE_RE.test(name) || !Object.hasOwn(all, name))) {
    const names = Object.keys(all);
    return refuse(`${name} is no resource of this machine${names.length ? ` (it names ${names.join(', ')})` : ''}: nothing ran`, names.length ? `${m} hub resource` : `${m} hub resource ${RESOURCE_RE.test(name) ? name : 'gpu'} --what "<what loads it>"`);
  }
  const held = heldIn(env);
  const inside = held.includes(name);
  if (held.length && !inside) {
    const under = held.map((n) => (n === SUITES ? 'a full test suite' : `a use of ${n}`)).join(' and ');
    return refuse(`this command runs under ${under}, and a use of ${name} inside it is refused: two commands that take two resources in opposite order would wait for each other for good. Nothing ran; put the whole work under one use, of the scarcer of the two`, held.includes(SUITES) ? `${m} use ${name} -- <the command that runs the whole suite>` : `${m} use ${held[0]} -- <command>`);
  }

  const say = (text) => process.stderr.write(`${text}\n`);
  let stopped = null;
  let wake = null;
  const onSignal = (sig) => {
    stopped ??= sig;
    if (wake) wake();
  };
  for (const s of SIGNALS) process.on(s, onSignal);
  const unlisten = () => {
    for (const s of SIGNALS) process.off(s, onSignal);
  };

  const id = randomBase36(12);
  const nap = (ms) => new Promise((done) => {
    const t = setTimeout(done, ms);
    wake = () => {
      clearTimeout(t);
      done();
    };
  }).then(() => {
    wake = null;
  });
  let queued = false;
  let atKeeper = null;
  if (!inside) {
    const me = { machine: machineName(env), pid: process.pid, cmd: commandText(argv), ...placeOf(cwd, env) };
    const keeper = keeperOf(env, name);
    if (keeper) {
      const { waitAtKeeper, beatAtKeeper } = await import('./keeper.mjs');
      const r = await waitAtKeeper({ env, name, id, me, keeper, setting: unreachableOf(env, name), say, nap, stopped: () => stopped });
      if (r.stopped) {
        unlisten();
        return signalCode(stopped);
      }
      if (r.granted) atKeeper = beatAtKeeper({ env, name, id, me, keeper, say });
    }
    if (!atKeeper) {
      queued = true;
      const watch = makeWatch(env);
      const started = realMs();
      let told = false;
      for (;;) {
        if (stopped) {
          leave(env, name, id);
          unlisten();
          return signalCode(stopped);
        }
        const r = take(env, name, id, me, watch);
        if (r?.took) {
          if (told) say(`minions: waited ${secs((realMs() - started) / 1000)} for ${name}, and runs now`);
          break;
        }
        if (r && !told) {
          told = true;
          say(waitText(name, r));
        }
        await nap(lookMs(env));
      }
    }
  }

  const mark = runMarkFor('');
  const grouped = process.platform !== 'win32' && !process.stdin.isTTY;
  const entry = containerEntry(argv, mark);
  const [file, args, extra] = spawnOf(entry?.argv ?? argv, env);
  let lost = false;
  const beating = queued ? setInterval(() => {
    let held = true;
    try {
      held = beat(env, name, id);
    } catch {}
    if (!held && !lost) {
      lost = true;
      say(`minions: ${name} was taken over while this command ran, since its beat stood still: the command goes on beside the next one`);
    }
  }, beatMs(env)) : null;
  const code = await new Promise((done) => {
    let child;
    try {
      child = spawn(file, args, { cwd, env: { ...env, [IN_USE]: holding(env, name), [RUN_MARK]: mark }, stdio: 'inherit', detached: grouped, windowsHide: true, ...extra });
    } catch (e) {
      say(`minions: could not start ${argv[0]}: ${e.message}`);
      done(127);
      return;
    }
    let ended = null;
    child.on('error', (e) => {
      say(`minions: could not start ${argv[0]}: ${e.message}`);
      if (child.pid == null) done(127);
    });
    let reaping = null;
    const still = () => !!reaping || (grouped ? groupRuns(child.pid) : ended == null) || markedPids(mark).length > 0;
    let stopping = false;
    const stop = (sig) => {
      if (stopping) return;
      stopping = true;
      if (entry) reaping = reap(entry, mark, env, () => { reaping = null; });
      signal(child, grouped, mark, 'SIGTERM');
      const end = realMs() + STOP_GRACE_MS;
      const giveUp = end + STOP_GRACE_MS;
      const look = setInterval(() => {
        if (reaping && realMs() > giveUp) {
          try {
            reaping.kill('SIGKILL');
          } catch {}
          reaping = null;
        }
        if (!still()) {
          clearInterval(look);
          done(signalCode(sig));
        } else if (realMs() > end) {
          signal(child, grouped, mark, 'SIGKILL');
        }
      }, 100);
    };
    wake = () => stop(stopped);
    if (stopped) stop(stopped);
    child.on('close', (c, sig) => {
      ended = c ?? (sig ? signalCode(sig) : 1);
      if (stopped) return;
      wake = null;
      // what the command started and left running ends with it
      if (markedPids(mark).length) signalMarked(mark, 'SIGTERM');
      done(ended);
    });
  });
  if (beating) clearInterval(beating);
  if (queued) leave(env, name, id);
  if (atKeeper) await atKeeper.end();
  unlisten();
  return code;
}

// reached only through cli, which hands use its arguments as they came
export function cmdUse() {
  throw new Error('use reads its own arguments');
}
