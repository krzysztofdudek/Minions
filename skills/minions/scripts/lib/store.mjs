import fs from 'node:fs';
import path from 'node:path';
import { REC } from './root.mjs';
import { compareEvents, maxNumbers, KINDS, KIND_BY_DO, numberingWriter, labelBlock, LABEL_BLOCK, aliasPrefix, aliasSeq, aliasStem } from './ids.mjs';
import { machineName } from './machine.mjs';
import { noteWriter } from './copies.mjs';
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
  return !!sharedLoop(root) && !readEvents(root).length;
}

export function unsyncedClone(root) {
  return new Refusal(`this clone has not synced the record yet: its events are on minions-record/${sharedLoop(root)}`, 'do: minions sync');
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

function eventDirs(root) {
  return [path.join(recDir(root), 'events'), sharedEventsDir(root)];
}

export function eventsMark(root) {
  return eventFileStats(root).map((s) => `${path.basename(s.file)} ${s.size} ${s.mtimeMs}`).sort().join('\n');
}

// each event file with how long it is: a view kept beside the record is up to date while no file grew or was replaced
export function eventFileStats(root) {
  const out = [];
  for (const file of eventFiles(root)) {
    const st = fileStat(file);
    if (st) out.push({ file, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs });
  }
  return out;
}

// how many whole lines the file holds after byte `from`: the events appended since a reader stopped there
export function linesAfter(file, from = 0) {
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
// 50 MB of events: parsing all of it each time kept the engine and the board server at gigabytes. A process keeps what it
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
  const held = { files: new Map(), seen: new Set(), events: [] };
  const texts = new Map();
  for (const file of files) readInto(held, file, null, texts);
  held.events.sort(compareEvents);
  return held;
}

function readInto(held, file, known, texts) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error(`the record cannot be read: ${file} is not a file`);
  const from = known ? known.done : 0;
  const before = held.events.length;
  const got = readLines(file, from, (line) => {
    if (!line.trim()) return;
    const e = parseEvent(line);
    if (e && !held.seen.has(e.id)) {
      held.seen.add(e.id);
      held.events.push(settle(e, texts));
    }
  });
  held.files.set(file, { ino: st.ino, size: got.size, mtimeMs: st.mtimeMs, done: got.done, edge: edgeOf(file, got.done) });
  return held.events.length - before;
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
  let added = 0;
  const texts = new Map();
  for (const [file, known] of grown) added += readInto(held, file, known, texts);
  if (added) held.events.sort(compareEvents);
  return held;
}

// a thread that hands the builds of a board to a thread of their own reads that record seldom, and keeping it would hold it twice
const keptElsewhere = new Set();
export function keepEventsElsewhere(root) {
  keptElsewhere.add(root);
  parsed.delete(root);
}

// a thread that reads the record only now and then lets go of it in between
export function forgetEvents(root) {
  parsed.delete(root);
}

export function readEvents(root) {
  const files = eventFiles(root);
  if (keptElsewhere.has(root)) return readAll(root, files).events;
  let held = parsed.get(root);
  if (held) held = caughtUp(held, files);
  if (!held) {
    held = readAll(root, files);
    parsed.set(root, held);
  }
  return held.events.slice();
}

// every event of the record, in no set order, without holding them all at once when this thread does not keep the record
export function eachEvent(root, take) {
  if (!keptElsewhere.has(root)) {
    for (const e of readEvents(root)) take(e);
    return;
  }
  for (const file of eventFiles(root)) {
    const st = fs.statSync(file);
    if (!st.isFile()) throw new Error(`the record cannot be read: ${file} is not a file`);
    readLines(file, 0, (line) => {
      if (!line.trim()) return;
      const e = parseEvent(line);
      if (e) take(e);
    });
  }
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

// The highest number among the events, read from what was appended to each file since the last call: `seen` keeps how far each file was read.
export function newestEventN(root, seen) {
  let best = 0;
  for (const d of eventDirs(root)) {
    let files = [];
    try {
      files = fs.readdirSync(d).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of files) {
      const file = path.join(d, f);
      let st;
      try {
        st = fs.statSync(file);
      } catch {
        continue;
      }
      let at = seen.get(file);
      if (!at || at.ino !== st.ino || st.size < at.size) {
        at = { ino: st.ino, size: 0, n: 0 };
        seen.set(file, at);
      }
      if (st.size > at.size) {
        // a line still being written has no end yet: it is read by the next call
        let last = null;
        const see = (line) => {
          const e = parseEvent(line);
          if (e && e.n > at.n) at.n = e.n;
        };
        const got = readLines(file, at.size, (line) => {
          if (last != null) see(last);
          last = line;
        });
        if (last != null && got.done === got.size) see(last);
        at.size = got.done;
      }
      best = Math.max(best, at.n);
    }
  }
  return best;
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

export function withRecordLock(root, fn) {
  const release = dirLock(localDir(root, 'lock'), { waitMs: 10000, staleMs: 60000, pidCheck: true });
  try {
    return fn();
  } finally {
    release();
  }
}

export function append(root, who, items, env) {
  return appendWith(root, who, () => items, env);
}

export function appendWith(root, who, build, env = process.env, { dry = false } = {}) {
  const writer = writerId(root);
  const file = path.join(recDir(root), 'events', `${writer}.jsonl`);
  return withRecordLock(root, () => {
    const events = readEvents(root);
    if (events.some((e) => e.do === 'close')) throw new Refusal('the board is closed: nothing more is recorded', 'do: read it with minions next, or start a new board with minions init');
    const items = build(events) ?? [];
    if (items.length && !events.length && sharedLoop(root)) throw unsyncedClone(root);
    let n = events.reduce((m, e) => Math.max(m, e.n), 0);
    let seq = events.reduce((m, e) => {
      const i = e.id.lastIndexOf('.');
      return e.id.slice(0, i) === writer ? Math.max(m, Number(e.id.slice(i + 1))) : m;
    }, 0);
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
    const nextNo = (kind) => (labelled ? `${alias(kind).stem}${alias(kind).seq + 1}` : (max[kind] ?? 0) + 1);
    let kindOf = null;
    const kindOfTarget = (id) => {
      if (!kindOf) kindOf = new Map(events.filter((e) => KIND_BY_DO[e.do]).map((e) => [e.id, KIND_BY_DO[e.do]]));
      return kindOf.get(id) ?? KIND_BY_DO[written.find((e) => e.id === id)?.do] ?? 'card';
    };
    const written = [];
    for (const item of items) {
      const made = typeof item === 'function' ? item(written, nextNo) : item;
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
      const kind = ev.do === 'number' ? kindOfTarget(ev.target) : KIND_BY_DO[ev.do];
      if (kind && ev.no === NEXT && ev.do !== 'number' && labelled) ev.no = `${alias(kind).stem}${++alias(kind).seq}`;
      else if (kind && ev.no === NEXT) {
        max[kind] = (max[kind] ?? 0) + 1;
        ev.no = max[kind];
      }
      written.push(ev);
    }
    if (dry) return written;
    ensureDir(path.dirname(file));
    if (written.length) {
      fs.appendFileSync(file, (endsOpen(file) ? '\n' : '') + written.map((e) => JSON.stringify(e)).join('\n') + '\n');
      noteWriter(root);
    }
    return written;
  });
}
