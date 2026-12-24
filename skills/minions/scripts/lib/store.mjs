import fs from 'node:fs';
import path from 'node:path';
import { REC, sharedLoop } from './root.mjs';
import { splitId, KIND_BY_DO } from './ids.mjs';
import { machineName } from './machine.mjs';
import { noteWriter } from './copies.mjs';
import { append as appendTo, ask, branchOf, forgetBoard, forgetDays, goOn, look, readBoard, keepHere, markOf, sweepRecord, tipOf } from './record/door.mjs';
import { dirLock, ensureDir, nowIso, pidAlive, randomBase36, Refusal, hasWords, processCache, sleepSync } from './util.mjs';

export const NEXT = '+';

// how an act that lost its turn to another one waits before it is worked out again
const waits = { pause: sleepSync, chance: () => parseInt(randomBase36(4), 36) / 36 ** 4 };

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

// a clone of a shared board that has read nothing of it yet
export const awaitsFirstSync = (root) => !!sharedLoop(root) && tipOf(root) === null;

export const unsyncedClone = (root) => new Refusal(`this clone has not synced the record yet: it is on ${branchOf(root)}`, 'do: minions sync');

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

// What the acts of this process on a shared board left to say, taken once: { waits } with why an act stays on this machine for now, { aside }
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
  if (!heldHere.has(root) && sharedLoop(root)) ask(root, options);
}

// a look at the place where the machines of a shared board meet: it brings what is new and sends what waits; null on a local board
export function lookThere(root, options) {
  if (!sharedLoop(root)) return null;
  askFirst(root, { ...options, fresh: true });
  return withRecordLock(root, () => hear(root, look(root, waits, options)));
}

// a reader that keeps its board reads it again only once the board has another write
const keptBoards = processCache();

// while a lane reads a board of its own the record moves under it anyway, and two boards held at once cost more than the readings saved
export function dropKeptBoard(root) {
  keptBoards.delete(root);
  forgetBoard(root);
}

// `ahead`: acts an act of this command would record, read as if it had
export function readKept(root, { keep, ahead, beforeRead }) {
  const mark = markOf(root);
  const kept = keep && !ahead.length ? keptBoards.get(root) : null;
  if (kept?.mark === mark) return kept.board.reused();
  keptBoards.delete(root);
  beforeRead?.();
  const board = readBoard(root);
  if (ahead.length) return goOn(board, ahead);
  if (keep) keptBoards.set(root, { mark, board });
  return board;
}

// once a day: what this machine keeps of its own goes with the days of its log, and the store lets go of what no write needs. A command that writes meanwhile waits
// for the first and not for the second.
export function tidyRecord(root, days) {
  withRecordLock(root, () => forgetDays(root, days));
  dropKeptBoard(root);
  sweepRecord(root);
}

const openOf = (writer, map) => [...map.values()].filter((x) => x.state === 'running' && writer != null && x.id.startsWith(`${writer}.`)).map((x) => x.id);

// What comes into a record, followed by one long-lived reader: what the hub has to know of a board to drive it and to clear its logs, and its board for who asks
// for one. The board is read once for each write, whoever asks first, and held until the reader lets go of it.
export function followBoard(root) {
  let facts = null;
  let held = null;
  const board = () => {
    const mark = markOf(root);
    if (held?.mark === mark) return held.board.reused();
    held = null;
    held = { mark, board: readBoard(root) };
    return held.board;
  };
  return {
    board,
    letGo: () => { held = null; },
    facts(writer) {
      const place = markOf(root);
      if (facts?.writer === writer && facts.place === place) return facts;
      const b = board();
      const pushes = Object.entries(b.cfgRaw).filter(([key]) => /^push\.branch(\.|$)/.test(key));
      facts = { writer, place, mode: b.mode, on: b.engine.on, pushes: new Map(pushes), logDays: b.cfgRaw['log.days'] ?? null, open: new Set([...openOf(writer, b.agents), ...openOf(writer, b.runs)]) };
      return facts;
    },
  };
}

// a test hears here each act as it was given; a person's tool tells it to nobody
let hears = null;
export const hearActs = (fn) => { hears = fn; };

// the entries of an act, written on the newest state; decide and options as the door of the record takes them
export function appendActs(root, env, decide, options) {
  const written = appendTo(root, { machine: machineName(env), waits }, decide, options);
  if (written.length) {
    noteWriter(root);
    hears?.(root, written);
  }
  return written;
}

export function append(root, who, items, env) {
  return appendWith(root, who, () => items, env);
}

// The highest number an entry of this clone took. The count of the board says less: a draft may have reached the remote when nobody here knows it yet, and an act of
// this machine alone is not counted there. No other entry takes these ids.
const drafted = (root) => localDir(root, 'drafted');

function draftedSeq(root) {
  try {
    return Number(fs.readFileSync(drafted(root), 'utf8')) || 0;
  } catch {
    return 0;
  }
}

const noteDrafted = (root, entries) => fs.writeFileSync(drafted(root), `${splitId(entries.at(-1).id)[1]}\n`);

// the entries of a draft in one write, as long as the record is the one they were made on; false when something came since
export function appendDraft(root, draft, env = process.env) {
  return withRecordLock(root, () => {
    const written = appendActs(root, env, (latest) => (latest().n >= draft[0].n ? [] : draft));
    hear(root, written.said);
    return written.length > 0;
  });
}

const refuseClosed = (closed) => {
  if (closed) throw new Refusal('the board is closed: nothing more is recorded', 'do: read it with minions next, or start a new board with minions init');
};

// `draft`: the entries of one act so far, which stand nowhere yet. What is built comes after them and is written nowhere either. `here`: on a shared board
// the act goes out with the next look and not now, for a program that must not wait for the remote. ofMachine: the act sets only keys this machine holds, which are
// written beside the record and never into it, so that no share sends them.
export function appendWith(root, who, build, env = process.env, { dry = false, judge, held = null, draft = null, here = false, ofMachine = false } = {}) {
  if (ofMachine && !dry && !draft) return withRecordLock(root, () => keepOfMachine(root, who, build, env));
  if (!dry && !draft && !here) askFirst(root);
  return withRecordLock(root, () => appendBuilt(root, who, build, env, { dry, judge, held, draft, here }));
}

// The entries of an act, each with its id, its number on the board, its moment and who made it. nextNo(kind, taken) gives the next number that is free, counted as
// taken when it is asked to be.
function stamped(items, who, env, { writer, n, seq, nextNo }) {
  const written = [];
  for (const item of items) {
    const made = typeof item === 'function' ? item(written, (kind) => nextNo(kind)) : item;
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
    const kind = KIND_BY_DO[ev.do];
    if (kind && ev.no === NEXT) ev.no = nextNo(kind, true);
    written.push(ev);
  }
  return written;
}

// a number is given on the newest state, so two machines never give one twice
function numbersOf(board) {
  const max = {};
  const last = (kind) => (max[kind] ??= [...board.nos[kind].keys()].reduce((m, no) => (typeof no === 'number' && no > m ? no : m), 0));
  return (kind, taken = false) => {
    const no = last(kind) + 1;
    if (taken) max[kind] = no;
    return no;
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

function keepOfMachine(root, who, build, env) {
  const board = readBoard(root);
  refuseClosed(board.closed);
  const items = build(() => board) ?? [];
  if (items.length && !board.n && sharedLoop(root)) throw unsyncedClone(root);
  const written = stamped(items, who, env, { writer: writerId(root), n: board.n, seq: Math.max(draftedSeq(root), board.n), nextNo: numbersOf(board) });
  if (written.length) noteDrafted(root, written);
  keepHere(root, written);
  hears?.(root, written);
  return written;
}

function appendBuilt(root, who, build, env, { dry, judge, held, draft, here }) {
  const writer = writerId(root);
  const shared = !!sharedLoop(root);
  let planned = null;
  // on a shared board the number of an act changes when another machine is first, and its id does not
  let seq = null;
  const entries = onceMade();
  const plan = (standing) => {
    const ahead = draft?.length ? goOn(standing({ advance: true }), draft) : null;
    const latest = ahead ? () => ahead : standing;
    const board = latest();
    refuseClosed(board.closed);
    const items = build(latest) ?? [];
    if (items.length && !board.n && shared) throw unsyncedClone(root);
    seq ??= Math.max(draftedSeq(root), board.n);
    planned = stamped(entries.of(items), who, env, { writer, n: board.n, seq, nextNo: numbersOf(board) });
    if (planned.length && (shared || !dry)) noteDrafted(root, planned);
    if (dry || draft) return [];
    judge?.(latest, planned);
    return planned;
  };
  if (dry || draft) {
    let standing = null;
    plan(({ advance = false } = {}) => (advance ? readBoard(root) : (standing ??= readBoard(root))));
    return planned;
  }
  let written;
  try {
    written = appendActs(root, env, plan, { saw: held?.past?.tip, here });
  } catch (e) {
    // an act that was sent and got no answer may stand, and then what it made is in use
    if (e instanceof Refusal && e.came !== 'unsure') entries.undo();
    throw e;
  }
  if (!written.length) entries.undo();
  hear(root, written.said);
  return shared && !written.length ? [] : planned;
}
