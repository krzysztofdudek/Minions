import fs from 'node:fs';
import path from 'node:path';
import { REC } from './root.mjs';
import { compareEvents, splitId, maxNumbers, KINDS, KIND_BY_DO, numberingWriter, labelBlock, LABEL_BLOCK, aliasPrefix, aliasSeq, aliasStem } from './ids.mjs';
import { fold, engineApplies } from './state.mjs';
import { machineName } from './machine.mjs';
import { noteWriter } from './copies.mjs';
import { isPresent, makePresent, presentKeeper } from './trial.mjs';
import { dirLock, ensureDir, nowIso, pidAlive, randomBase36, Refusal, hasWords, processCache } from './util.mjs';

export const NEXT = '+';

// the acts whose whole text stays in the log of the machine that made them
const LOGGED = new Set(['run', 'agent.start', 'review.open', 'review.verdict', 'batch.report', 'sift']);

export function recDir(root) {
  return path.join(root, REC);
}

export function localDir(root, ...parts) {
  return path.join(root, REC, 'local', ...parts);
}

export function writerId(root) {
  const file = localDir(root, 'writer');
  try {
    const v = fs.readFileSync(file, 'utf8').trim();
    if (/^[a-z0-9]{8}$/.test(v)) return v;
  } catch {}
  ensureDir(path.dirname(file));
  const id = randomBase36(8);
  fs.writeFileSync(file, id + '\n');
  return id;
}

// the boards of every process read these: while a landing runs, no process starts a card of the areas of its batches
export function markLanding(root, ids) {
  const dir = localDir(root, 'landing');
  ensureDir(dir);
  for (const id of ids) fs.writeFileSync(path.join(dir, id), `${process.pid}\n`);
  return () => {
    for (const id of ids) fs.rmSync(path.join(dir, id), { force: true });
  };
}

export function landingIds(root) {
  const dir = localDir(root, 'landing');
  const ids = new Set();
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return ids;
  }
  for (const id of names) {
    let pid = 0;
    try {
      pid = Number(fs.readFileSync(path.join(dir, id), 'utf8'));
    } catch {
      continue;
    }
    if (pidAlive(pid)) ids.add(id);
  }
  return ids;
}

export function loopFile(root) {
  return path.join(recDir(root), 'loop');
}

export function sharedLoop(root) {
  try {
    return fs.readFileSync(loopFile(root), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

export function awaitsFirstSync(root) {
  if (!sharedLoop(root)) return false;
  return isPresent(root) ? presentKeeper(root).tip(root) === null : !readEvents(root).length;
}

export function unsyncedClone(root) {
  const line = isPresent(root) ? presentKeeper(root).branch(root) : `minions-record/${sharedLoop(root)}`;
  return new Refusal(`this clone has not synced the record yet: ${isPresent(root) ? 'it is' : 'its events are'} on ${line}`, 'do: minions sync');
}

export function sharedEventsDir(root) {
  return localDir(root, 'shared', 'events');
}

function parseEvent(line) {
  try {
    const e = JSON.parse(line);
    return e && typeof e === 'object' && e.id && typeof e.n === 'number' && e.do ? e : null;
  } catch {
    return null;
  }
}

// the folders in which a file changes with every write of the record
export function watchedDirs(root) {
  return isPresent(root) ? presentKeeper(root).watched(root) : eventDirs(root);
}

function eventDirs(root) {
  return [path.join(recDir(root), 'events'), sharedEventsDir(root)];
}

export function eventsMark(root) {
  if (isPresent(root)) return presentKeeper(root).mark(root);
  return eventFileStats(root).map((s) => `${path.basename(s.file)} ${s.size} ${s.mtimeMs}`).sort().join('\n');
}

// each event file with how long it is: a view kept beside the record is up to date while no file grew or was replaced
export function eventFileStats(root) {
  if (isPresent(root)) return [{ file: path.join(recDir(root), 'record'), ino: 0, size: presentKeeper(root).read(root).n, mtimeMs: presentKeeper(root).ownMark(root), acts: true }];
  const out = [];
  for (const file of eventFiles(root)) {
    const st = fileStat(file);
    if (st) out.push({ file, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs });
  }
  return out;
}

// each event and log file of the record with its size and time, for a signature that changes with them
export function eventStamps(root) {
  if (isPresent(root)) return [`record:${presentKeeper(root).mark(root)}`];
  const out = [];
  for (const dir of eventDirs(root)) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.sort()) {
      if (!/\.(jsonl|log)$/.test(n)) continue;
      const st = fileStat(path.join(dir, n));
      if (st) out.push(`${n}:${st.size}:${st.mtimeMs}`);
    }
  }
  return out;
}

// the event files this folder itself holds, as they travel
export function ownEventNames(rec) {
  try {
    return fs.readdirSync(path.join(rec, 'events')).filter((f) => f.endsWith('.jsonl')).sort();
  } catch {
    return [];
  }
}

// the text of a travelling event file, `there`, with the entries this folder has and it lacks; null when the two tell one entry differently
export function joinEvents(there, rec, name) {
  let local = '';
  try {
    local = fs.readFileSync(path.join(rec, 'events', name), 'utf8');
  } catch {}
  return joinTexts(there, local);
}

export function joinTexts(there, local) {
  const known = new Map();
  for (const line of there.split('\n')) {
    const e = parseEvent(line);
    if (e) known.set(e.id, JSON.stringify(e));
  }
  const added = [];
  for (const line of local.split('\n')) {
    const e = parseEvent(line);
    if (!e) continue;
    const had = known.get(e.id);
    if (had == null) {
      known.set(e.id, JSON.stringify(e));
      added.push(e);
    } else if (had !== JSON.stringify(e)) return null;
  }
  if (!added.length) return there;
  added.sort((a, b) => splitId(a.id)[1] - splitId(b.id)[1]);
  return there + (there && !there.endsWith('\n') ? '\n' : '') + added.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

// an event file another clone wrote, taken in: it only ever grows, so a shorter or equal one is left
export function takeShared(root, name, text) {
  const dir = sharedEventsDir(root);
  ensureDir(dir);
  const file = path.join(dir, name);
  let was = '';
  try {
    was = fs.readFileSync(file, 'utf8');
  } catch {}
  if (was === text || was.length > text.length) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// the name of the folder it made
export function makeRecord(root, env) {
  if (!makePresent(root, env)) ensureDir(path.join(recDir(root), 'events'));
  return keptIn(root);
}

// the folder of .minions that holds what all machines of a board share
export const keptIn = (root) => (isPresent(root) ? 'record' : 'events');

// how many acts came after a reader stopped at `from`, a place in what eventFileStats gave it: whole lines after that byte of an event file
export function actsAfter({ file, size, acts }, from = 0) {
  return acts ? size - from : linesAfter(file, from);
}

function linesAfter(file, from) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return 0;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const chunk = from < size ? Buffer.allocUnsafe(Math.min(CHUNK, size - from)) : null;
    let count = 0;
    for (let at = from; at < size; ) {
      const buf = readSlice(fd, at, Math.min(CHUNK, size - at), chunk);
      if (!buf.length) break;
      for (let i = buf.indexOf(0x0a); i >= 0; i = buf.indexOf(0x0a, i + 1)) count++;
      at += buf.length;
    }
    return count;
  } finally {
    fs.closeSync(fd);
  }
}

// A long-running process reads the record again on every change, and a board of tens of thousands of check runs holds
// 50 MB of events: parsing all of it each time kept the engine and the hub at gigabytes. A process keeps what it
// parsed and reads only what was appended since; the events are frozen because every board this process folds shares them.
// Equal texts are held once: tens of thousands of check runs repeat the same command, commit and batch, and a text parsed
// anew for each of them doubled the memory the record takes.
const parsed = processCache();
const CHUNK = 4 << 20;
const PROBE = 64;

function settle(v, texts) {
  if (typeof v === 'string') {
    const kept = texts.get(v);
    if (kept !== undefined) return kept;
    texts.set(v, v);
    return v;
  }
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) v[i] = settle(v[i], texts);
    // an event's own id and time are in no other event's own, so looking them up among a hundred thousand texts finds nothing
    else for (const k of Object.keys(v)) if (k !== 'id' && k !== 'at') v[k] = settle(v[k], texts);
    Object.freeze(v);
  }
  return v;
}

function fileStat(file) {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? st : null;
  } catch {
    return null;
  }
}

function readSlice(fd, from, length, into = null) {
  const buf = into ? into.subarray(0, length) : Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, from + got);
    if (!n) break;
    got += n;
  }
  return got < length ? buf.subarray(0, got) : buf;
}

// reads the file from `from` and hands each complete line to `take`; a last line with no newline is handed over too but
// not passed, so the next read sees it again once its writer finishes it
function readLines(file, from, take) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    let at = from;
    let rest = '';
    // one buffer for the whole file: a buffer per chunk stays outside the heap until a collection that may not come soon
    const chunk = at < size ? Buffer.allocUnsafe(Math.min(CHUNK, size - at)) : null;
    while (at < size) {
      const buf = readSlice(fd, at, Math.min(CHUNK, size - at), chunk);
      if (!buf.length) break;
      at += buf.length;
      const cut = buf.lastIndexOf(0x0a);
      if (cut < 0) {
        rest += buf.toString('utf8');
        continue;
      }
      const lines = (rest + buf.toString('utf8', 0, cut)).split('\n');
      rest = buf.toString('utf8', cut + 1);
      for (const line of lines) take(line);
    }
    if (rest) take(rest);
    return { size: at, done: at - Buffer.byteLength(rest) };
  } finally {
    fs.closeSync(fd);
  }
}

function edgeOf(file, done) {
  if (!done) return null;
  const fd = fs.openSync(file, 'r');
  try {
    return readSlice(fd, Math.max(0, done - PROBE), Math.min(PROBE, done));
  } finally {
    fs.closeSync(fd);
  }
}

function sameEdge(file, known) {
  if (!known.edge) return true;
  try {
    return edgeOf(file, known.done)?.equals(known.edge) ?? false;
  } catch {
    return false;
  }
}

function eventFiles(root) {
  const files = [];
  for (const d of eventDirs(root)) {
    let names = [];
    try {
      names = fs.readdirSync(d).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of names) files.push(path.join(d, f));
  }
  return files;
}

function readAll(root, files) {
  const held = { files: new Map(), seen: new Set(), events: [], reordered: 0 };
  const texts = new Map();
  for (const file of files) readInto(held, file, null, texts);
  held.events.sort(compareEvents);
  return held;
}

function readInto(held, file, known, texts) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error(`the record cannot be read: ${file} is not a file`);
  const from = known ? known.done : 0;
  const got = readLines(file, from, (line) => {
    if (!line.trim()) return;
    const e = parseEvent(line);
    if (e && !held.seen.has(e.id)) {
      held.seen.add(e.id);
      held.events.push(settle(e, texts));
    }
  });
  held.files.set(file, { ino: st.ino, size: got.size, mtimeMs: st.mtimeMs, done: got.done, edge: edgeOf(file, got.done) });
}

// null when a file the process read was removed, replaced or changed other than by appending (a change that did not make it
// longer is a rewrite): then everything is read again
function caughtUp(held, files) {
  for (const file of held.files.keys()) if (!files.includes(file)) return null;
  const grown = [];
  for (const file of files) {
    const known = held.files.get(file);
    if (!known) {
      grown.push([file, null]);
      continue;
    }
    const st = fileStat(file);
    if (st && st.ino === known.ino && st.size === known.size && st.mtimeMs === known.mtimeMs) continue;
    if (!st || st.ino !== known.ino || st.size <= known.size || !sameEdge(file, known)) return null;
    grown.push([file, known]);
  }
  const before = held.events.length;
  const texts = new Map();
  for (const [file, known] of grown) readInto(held, file, known, texts);
  const added = held.events.splice(before).sort(compareEvents);
  const early = added.length > 0 && before > 0 && compareEvents(held.events[before - 1], added[0]) > 0;
  for (const e of added) held.events.push(e);
  if (early) {
    held.events.sort(compareEvents);
    held.reordered++;
  }
  return held;
}

// a thread that reads the record only now and then lets go of it in between
export function forgetEvents(root) {
  parsed.delete(root);
  if (isPresent(root)) presentKeeper(root).forget(root);
}

function catchUp(root, held) {
  const files = eventFiles(root);
  return (held && caughtUp(held, files)) ?? readAll(root, files);
}

export function readEvents(root) {
  const held = catchUp(root, parsed.get(root));
  parsed.set(root, held);
  return held.events.slice();
}

// the id of the newest entry, which stands for the last commit on a board that is kept as entries
export const newestEntry = (root) => readEvents(root).at(-1).id;

// The record as one long-lived reader holds it, for several askers that each stand at a place of their own: what came after an asker's place, and the place it
// stands at now. `whole`: everything, because it had no place yet, the record was rewritten, or an event came that belongs before its place, as another
// clone's may.
function followRecord(root) {
  let held = null;
  return {
    after(place = null) {
      held = catchUp(root, held);
      const whole = place?.held !== held || place.reordered !== held.reordered;
      return { whole, events: held.events.slice(whole ? 0 : place.count), place: { held, reordered: held.reordered, count: held.events.length } };
    },
  };
}

function endsOpen(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (!size) return false;
    const buf = Buffer.alloc(1);
    fs.readSync(fd, buf, 0, 1, size - 1);
    return buf[0] !== 0x0a;
  } catch {
    return false;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

export function damagedLines(root) {
  const out = [];
  const seen = new Set();
  for (const [dir, shown] of [[path.join(recDir(root), 'events'), 'events'], [sharedEventsDir(root), 'local/shared/events']]) {
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of files) {
      for (const { line, text } of damagedOf(path.join(dir, f))) {
        const key = `${f}\n${text}`;
        if (shown !== 'events' && seen.has(key)) continue;
        seen.add(key);
        out.push({ file: `${shown}/${f}`, line });
      }
    }
  }
  return out;
}

// The page asks for the damaged lines at every change; a file the record only appends to is read again from where the last
// reading ended, and the whole file again when it was replaced, shortened or changed before that point.
const damageCache = new Map();
const TAIL = 4096;

function readRange(fd, from, to) {
  const buf = Buffer.alloc(to - from);
  let got = 0;
  while (got < buf.length) {
    const k = fs.readSync(fd, buf, got, buf.length - got, from + got);
    if (k === 0) break;
    got += k;
  }
  return buf.subarray(0, got);
}

function damagedOf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const st = fs.fstatSync(fd);
    let at = damageCache.get(file);
    if (at && (at.ino !== st.ino || at.born !== st.birthtimeMs || st.size < at.size || (st.size === at.size && st.mtimeMs !== at.mtimeMs) || !readRange(fd, Math.max(0, at.size - TAIL), at.size).equals(at.tail))) at = null;
    if (!at) at = { ino: st.ino, born: st.birthtimeMs, size: 0, mtimeMs: 0, lines: 0, damaged: [], tail: Buffer.alloc(0) };
    const fresh = readRange(fd, at.size, st.size);
    const cut = fresh.lastIndexOf(0x0a);
    const whole = cut >= 0 ? fresh.subarray(0, cut).toString('utf8').split('\n') : [];
    const damaged = [...at.damaged];
    whole.forEach((line, i) => {
      if (line.trim() && !parseEvent(line)) damaged.push({ line: at.lines + i + 1, text: line });
    });
    const done = { ino: st.ino, born: st.birthtimeMs, size: at.size + cut + 1, mtimeMs: st.mtimeMs, lines: at.lines + whole.length, damaged };
    done.tail = Buffer.from(readRange(fd, Math.max(0, done.size - TAIL), done.size));
    damageCache.set(file, done);
    const open = fresh.subarray(cut + 1).toString('utf8');
    return open.trim() && !parseEvent(open) ? [...damaged, { line: done.lines + 1, text: open }] : damaged;
  } catch {
    return [];
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

// a draft that is made while its act holds the record is part of that act
const heldHere = new Set();

export function withRecordLock(root, fn) {
  if (heldHere.has(root)) return fn();
  const release = dirLock(localDir(root, 'lock'));
  heldHere.add(root);
  try {
    return fn();
  } finally {
    heldHere.delete(root);
    release();
  }
}

// What the acts of this process on a shared board of the new form left to say, taken once: { waits } with why an act stays on this machine for now, { aside }
// with the acts that waited here and fit no more, { renumbered }
const heard = processCache();

export function takeHeard(root) {
  const said = heard.get(root) ?? [];
  heard.delete(root);
  return said;
}

function hear(root, said) {
  if ((said?.waits && !said.missing && !said.here) || said?.aside?.length || said?.renumbered.length) heard.set(root, [...heard.get(root) ?? [], said]);
  return said;
}

// the place is asked before the lock is taken: no other command of this machine waits while it is slow to answer
export function askFirst(root, options) {
  if (!heldHere.has(root) && isPresent(root) && sharedLoop(root)) presentKeeper(root).ask(root, options);
}

// a look at the place where the machines of a shared board of the new form meet: it brings what is new and sends what waits; null on any other board
export function lookThere(root, options) {
  if (!isPresent(root) || !sharedLoop(root)) return null;
  askFirst(root, { ...options, fresh: true });
  return withRecordLock(root, () => hear(root, presentKeeper(root).look(root, options)));
}

export function readBoard(root) {
  return isPresent(root) ? presentKeeper(root).read(root) : fold(readEvents(root));
}

// A board of 80,000 events takes a second to fold, and the engine asks for its board several times a round, every round, while
// the record mostly stands still: a reader that keeps its board folds again only once the record has an event it lacks.
const keptBoards = processCache();

// while a lane folds a board of its own the record moves under it anyway, and two boards held at once cost more than the folds saved
export function dropKeptBoard(root) {
  keptBoards.delete(root);
}

function sameEvents(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// `ahead`: acts an act of this command would record, read as if it had
export function readKept(root, { keep, ahead, beforeFold }) {
  if (isPresent(root)) return readKeptPresent(root, { keep, ahead, beforeFold });
  const events = readEvents(root);
  const kept = keep && !ahead.length ? keptBoards.get(root) : null;
  if (kept && sameEvents(kept.events, events)) return kept.board.reused();
  keptBoards.delete(root);
  beforeFold?.();
  const board = fold(ahead.length ? [...events, ...ahead] : events);
  if (keep && !ahead.length) keptBoards.set(root, { events, board });
  return board;
}

function readKeptPresent(root, { keep, ahead, beforeFold }) {
  const keeper = presentKeeper(root);
  const mark = keeper.mark(root);
  const kept = keep && !ahead.length ? keptBoards.get(root) : null;
  if (kept?.mark === mark) return kept.board.reused();
  keptBoards.delete(root);
  beforeFold?.();
  const board = keeper.read(root);
  if (ahead.length) return keeper.goOn(board, ahead);
  if (keep) keptBoards.set(root, { mark, board });
  return board;
}

const newFacts = (writer) => ({ writer, place: null, mode: 'local', on: false, machine: null, pushes: new Map(), logDays: null, open: new Set() });

// what the hub has to know of a board to drive it and to clear its logs, without the whole board
function note(f, e) {
  const own = (id) => f.writer != null && String(id).startsWith(`${f.writer}.`);
  if (e.do === 'init') f.mode = e.mode ?? f.mode;
  else if (e.do === 'share') f.mode = 'shared';
  else if (e.do === 'engine') {
    if (!engineApplies(f, e)) return;
    f.on = !!e.on;
    f.machine = e.machine ?? null;
  } else if (e.do === 'config') {
    if (/^push\.branch(\.|$)/.test(e.key)) f.pushes.set(e.key, e.value);
    if (e.key === 'log.days') f.logDays = e.value;
  } else if ((e.do === 'agent.start' || (e.do === 'run' && e.state === 'running')) && own(e.id)) f.open.add(e.id);
  else if (e.do === 'agent.end') f.open.delete(e.agent);
  else if (e.do === 'run.end') f.open.delete(e.run);
}

// what comes into a record, followed by one long-lived reader: its facts, and its board for who asks for one
export function followBoard(root) {
  return isPresent(root) ? followPresent(root) : followEvents(root);
}

function followPresent(root) {
  const own = (writer, map) => [...map.values()].filter((x) => x.state === 'running' && writer != null && x.id.startsWith(`${writer}.`)).map((x) => x.id);
  const keeper = presentKeeper(root);
  let facts = null;
  return {
    facts(writer) {
      const place = keeper.mark(root);
      if (facts?.writer === writer && facts.place === place) return facts;
      const b = keeper.read(root);
      const pushes = Object.entries(b.cfgRaw).filter(([key]) => /^push\.branch(\.|$)/.test(key));
      facts = { writer, place, mode: b.mode, on: b.engine.on, machine: b.engine.machine, pushes: new Map(pushes), logDays: b.cfgRaw['log.days'] ?? null, open: new Set([...own(writer, b.agents), ...own(writer, b.runs)]) };
      return facts;
    },
    board(was, place) {
      const mark = keeper.mark(root);
      return { board: was && place === mark ? was.reused() : keeper.read(root), place: mark };
    },
  };
}

function followEvents(root) {
  const record = followRecord(root);
  let facts = null;
  return {
    facts(writer) {
      try {
        if (facts?.writer !== writer) facts = newFacts(writer);
        const came = record.after(facts.place);
        if (came.whole) facts = newFacts(writer);
        for (const e of came.events) note(facts, e);
        facts.place = came.place;
        return facts;
      } catch (e) {
        facts = null;
        throw e;
      }
    },
    // the board that `was` at `place` became, or a new one when the record no longer follows from there
    board(was, place) {
      const came = record.after(place);
      return { board: came.whole || !was ? fold(came.events) : came.events.length ? was.more(came.events) : was.reused(), place: came.place };
    },
  };
}

// the board as it stood when this entry was written, by the order every clone reads the entries in
export const boardBefore = (root, entry) => (isPresent(root) ? presentKeeper(root).before(root, entry.id) : null) ?? fold(readEvents(root).filter((e) => compareEvents(e, entry) < 0));

export function append(root, who, items, env) {
  return appendWith(root, who, () => items, env);
}

// The highest number an entry of this clone took in a draft. A draft may have reached the remote when nobody here knows it yet, so no other entry takes its ids.
const drafted = (root) => localDir(root, 'drafted');

function draftedSeq(root) {
  try {
    return Number(fs.readFileSync(drafted(root), 'utf8')) || 0;
  } catch {
    return 0;
  }
}

// the entries of a draft in one write, as long as the record is the one they were made on; false when something came since
export function appendDraft(root, draft, env = process.env) {
  if (isPresent(root)) return draftPresent(root, draft, env);
  const file = path.join(recDir(root), 'events', `${writerId(root)}.jsonl`);
  return withRecordLock(root, () => {
    if (readEvents(root).some((e) => e.n >= draft[0].n)) return false;
    appendWhole(file, draft);
    noteWriter(root);
    return true;
  });
}

function draftPresent(root, draft, env) {
  return withRecordLock(root, () => {
    const written = presentKeeper(root).append(root, machineName(env), (latest) => (latest().n >= draft[0].n ? [] : draft));
    hear(root, written.said);
    if (written.length) noteWriter(root);
    return written.length > 0;
  });
}

export const linesOf = (events) => events.map((e) => `${JSON.stringify(e)}\n`).join('');

const refuseClosed = (closed) => {
  if (closed) throw new Refusal('the board is closed: nothing more is recorded', 'do: read it with minions next, or start a new board with minions init');
};

// The entries of one act, all of them or none: a disk that runs out of room keeps what fitted, so the file is cut back to the length it had.
function appendWhole(file, events) {
  const before = fileStat(file)?.size ?? 0;
  try {
    fs.appendFileSync(file, (endsOpen(file) ? '\n' : '') + linesOf(events));
  } catch (e) {
    if ((fileStat(file)?.size ?? 0) > before) fs.truncateSync(file, before);
    throw e;
  }
}

// `draft`: the entries of one act so far, which stand nowhere yet. What is built comes after them and is written nowhere either. `here`: on a shared board of the new
// form the act goes out with the next look and not now, for a program that must not wait for the remote.
// ofMachine: the act sets only keys this machine holds, which a board of the new form writes beside its record and never into it, so that no share sends them
export function appendWith(root, who, build, env = process.env, { dry = false, judge, held = null, draft = null, here = false, ofMachine = false } = {}) {
  if (ofMachine && !dry && !draft && isPresent(root)) return withRecordLock(root, () => keepOfMachine(root, who, build, env));
  if (!dry && !draft && !here) askFirst(root);
  return withRecordLock(root, () => (isPresent(root) ? appendPresent : appendEvents)(root, who, build, env, { dry, judge, held, draft, here }));
}

// why the record would not take the write of these entries, or null: a command asks before it does what only the write would tell of
export function recordRefusal(root, who, items, env = process.env) {
  if (!isPresent(root)) return null;
  return presentKeeper(root).refusal?.(root, appendWith(root, who, () => items, env, { dry: true })) ?? null;
}

// The entries of an act, each with its id, its number on the board, its moment and who made it. numbers gives an entry its label: next(kind, taken) the next one
// that is free, counted as taken when it is asked to be, and kindOf(id) what kind of thing an entry is about.
function stamped(items, who, env, { writer, n, seq, numbers }) {
  const written = [];
  const kindOf = (id) => numbers.kindOf(id) ?? KIND_BY_DO[written.find((e) => e.id === id)?.do] ?? 'card';
  for (const item of items) {
    const made = typeof item === 'function' ? item(written, (kind) => numbers.next(kind)) : item;
    const body = made && LOGGED.has(made.do) ? { ...made, machine: made.machine ?? machineName(env) } : made;
    if (!body) continue;
    const by = body.by ?? who.by;
    const head = { id: `${writer}.${++seq}`, n: ++n, at: nowIso(), by, ...(by === 'lead' && who.agent ? { agent: who.agent } : {}) };
    if (by === 'owner') {
      head.via = body.via ?? who.via ?? 'lead';
      const words = body.words ?? who.words;
      if (!hasWords(words)) throw new Error(`an act of the owner without his words (${body.do})`);
      head.words = words;
    }
    const ev = { ...head };
    for (const [k, v] of Object.entries(body)) {
      if (k === 'by' || k === 'via' || k === 'words' || v === undefined) continue;
      ev[k] = v;
    }
    const kind = ev.do === 'number' ? kindOf(ev.target) : KIND_BY_DO[ev.do];
    if (kind && ev.no === NEXT) ev.no = numbers.next(kind, { taken: true, settled: ev.do === 'number' });
    written.push(ev);
  }
  return written;
}

// the numbers of a board that holds only what stands: a number is given on the newest state, so two machines never give one twice and none needs a label of its own
function numbersOf(board) {
  const max = {};
  const last = (kind) => (max[kind] ??= [...board.nos[kind].keys()].reduce((m, no) => (typeof no === 'number' && no > m ? no : m), 0));
  return {
    next(kind, { taken = false } = {}) {
      const no = last(kind) + 1;
      if (taken) max[kind] = no;
      return no;
    },
    kindOf: (id) => board.entity(id)?.kind_,
  };
}

// An act is worked out again when another one was first, and an entry that a function gives may have made something for its number: a checkout, a process. So
// one that gets the same number again is taken as it was, and one that gets another number first takes back what it made, as it does when nothing is written.
function onceMade() {
  const made = new Map();
  const undo = (fn) => {
    made.get(fn)?.undo?.();
    made.delete(fn);
  };
  const again = (fn) => (written, next) => {
    const was = made.get(fn);
    if (was?.asked.length && was.asked.every(([kind, no]) => next(kind) === no)) return was.body;
    undo(fn);
    const now = { asked: [], undo: null };
    made.set(fn, now);
    now.body = fn(written, (kind) => {
      const no = next(kind);
      now.asked.push([kind, no]);
      return no;
    }, (back) => { now.undo = back; });
    return now.body;
  };
  return { of: (items) => items.map((item) => (typeof item === 'function' ? again(item) : item)), undo: () => [...made.keys()].forEach(undo) };
}

function appendPresent(root, who, build, env, { dry, judge, held, draft, here }) {
  const writer = writerId(root);
  const shared = !!sharedLoop(root);
  let planned = null;
  // on a shared board the number of an act changes when another machine is first, and its id does not
  let seq = null;
  const keeper = presentKeeper(root);
  const entries = onceMade();
  const plan = (standing) => {
    const ahead = draft?.length ? keeper.goOn(standing({ advance: true }), draft) : null;
    const latest = ahead ? () => ahead : standing;
    const board = latest();
    refuseClosed(board.closed);
    const items = build(latest) ?? [];
    if (items.length && !board.n && shared) throw unsyncedClone(root);
    // the acts of one board are counted together, so the count tells an act of this writer from its others too
    seq ??= shared ? Math.max(draftedSeq(root), board.n) : board.n;
    planned = stamped(entries.of(items), who, env, { writer, n: board.n, seq, numbers: numbersOf(board) });
    if (shared && planned.length) fs.writeFileSync(drafted(root), `${splitId(planned.at(-1).id)[1]}\n`);
    if (dry || draft) return [];
    judge?.(latest, planned);
    return planned;
  };
  if (dry || draft) {
    let standing = null;
    plan(({ advance = false } = {}) => (advance ? keeper.read(root) : (standing ??= keeper.read(root))));
    return planned;
  }
  let written;
  try {
    written = keeper.append(root, machineName(env), plan, { saw: held?.past?.tip, here });
  } catch (e) {
    // an act that was sent and got no answer may stand, and then what it made is in use
    if (e instanceof Refusal && e.came !== 'unsure') entries.undo();
    throw e;
  }
  if (!written.length) entries.undo();
  hear(root, written.said);
  if (written.length) noteWriter(root);
  return shared && !written.length ? [] : planned;
}

function keepOfMachine(root, who, build, env) {
  const keeper = presentKeeper(root);
  const board = keeper.read(root);
  refuseClosed(board.closed);
  const items = build(() => board) ?? [];
  if (items.length && !board.n && sharedLoop(root)) throw unsyncedClone(root);
  const writer = writerId(root);
  const written = stamped(items, who, env, { writer, n: board.n, seq: Math.max(draftedSeq(root), board.n), numbers: numbersOf(board) });
  keeper.keep(root, written);
  return written;
}

function appendEvents(root, who, build, env, { dry, judge, held, draft }) {
  const writer = writerId(root);
  const file = path.join(recDir(root), 'events', `${writer}.jsonl`);
  const events = draft ? [...readEvents(root), ...draft] : readEvents(root);
  refuseClosed(events.some((e) => e.do === 'close'));
  // The board of the record as it stands under the lock. `held`, the writer's own, serves while nothing came since it was read; only the judgement,
  // which follows the items, may take it further.
  let now = null;
  const latest = ({ advance = false } = {}) => {
    if (now) return now;
    const mine = held && held.events.length <= events.length && held.events.every((e, i) => e.id === events[i].id) ? held : null;
    if (mine?.events.length === events.length) return (now = mine);
    return (now = mine && advance ? mine.more(events.slice(mine.events.length)) : fold(events));
  };
  const items = build(latest) ?? [];
  if (items.length && !events.length && sharedLoop(root)) throw unsyncedClone(root);
  const n = events.reduce((m, e) => Math.max(m, e.n), 0);
  const seq = events.reduce((m, e) => {
    const i = e.id.lastIndexOf('.');
    return e.id.slice(0, i) === writer ? Math.max(m, Number(e.id.slice(i + 1))) : m;
  }, draftedSeq(root));
  const written = stamped(items, who, env, { writer, n, seq, numbers: numbersIn(events, writer, env) });
  if (draft && written.length) fs.writeFileSync(drafted(root), `${splitId(written.at(-1).id)[1]}\n`);
  if (dry || draft) return written;
  judge?.(latest, written);
  ensureDir(path.dirname(file));
  if (written.length) {
    appendWhole(file, written);
    noteWriter(root);
  }
  return written;
}

// the numbers of the entries: one clone gives them, and another gives a label of its own machine until that clone has settled it
function numbersIn(events, writer, env) {
  const max = maxNumbers(events);
  const numberer = numberingWriter(events);
  const labelled = !!numberer && numberer.writer !== writer;
  const aliases = {};
  const alias = (kind) => {
    if (!aliases[kind]) {
      const machine = machineName(env);
      const stem = aliasStem(aliasPrefix(machine), kind);
      const from = labelBlock(events, writer, machine) * LABEL_BLOCK;
      const counts = (e, s) => e.do === KINDS[kind].do && s > 0 && ((s > from && s <= from + LABEL_BLOCK) || e.id.slice(0, e.id.lastIndexOf('.')) === writer);
      aliases[kind] = { stem, seq: events.reduce((m, e) => (counts(e, aliasSeq(e.no, stem)) ? Math.max(m, aliasSeq(e.no, stem)) : m), from) };
    }
    return aliases[kind];
  };
  let kinds = null;
  return {
    // settled: the number that takes the place of a label
    next(kind, { taken = false, settled = false } = {}) {
      if (labelled && !settled) {
        const { stem, seq } = alias(kind);
        if (taken) alias(kind).seq = seq + 1;
        return `${stem}${seq + 1}`;
      }
      const no = (max[kind] ?? 0) + 1;
      if (taken) max[kind] = no;
      return no;
    },
    kindOf(id) {
      kinds ??= new Map(events.filter((e) => KIND_BY_DO[e.do]).map((e) => [e.id, KIND_BY_DO[e.do]]));
      return kinds.get(id);
    },
  };
}
