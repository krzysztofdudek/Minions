// The keeper of a record that holds only what stands now: the board as files, in a store that keeps their past (lib/record/). It is handed to the tool here
// (lib/trial.mjs) and lives with the tests until the form is in force. A command that runs as a program of its own gets it by --import of this file.
//
// What all machines of a board share lies in .minions/record. What is this machine's own lies beside it, whole for each write that is in force: it is written
// under the name of the write before the tip moves there, so a reader finds both parts of one write, or looks again when another write came between the two.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REC } from '../lib/root.mjs';
import { sharedLoop } from '../lib/store.mjs';
import { Board, fold } from '../lib/state.mjs';
import { realMs } from '../lib/clock.mjs';
import { git } from '../lib/git.mjs';
import { processCache, randomBase36, readJson, Refusal, sleepSync } from '../lib/util.mjs';
import { handKeeper } from '../lib/trial.mjs';
import { goOnWaiting } from '../lib/kept-waits.mjs';
import { leadOf } from '../lib/watch.mjs';
import { act } from '../lib/record/use-cases/act.mjs';
import { pastOf } from '../lib/record/use-cases/past.mjs';
import { settled, standingAfter, writesFrom } from '../lib/record/use-cases/standing.mjs';
import { namesOn, readBoard, writeBoard } from '../lib/record/domain/board.mjs';
import { lineOf } from '../lib/record/domain/lines.mjs';
import { readable, touched } from '../lib/record/use-cases/readable.mjs';
import { gitStore, newRecord, SEEN } from '../lib/record/adapters/store/git.mjs';

// what the door of the record hands over (lib/record/door.mjs)
let shared = null;

const recordDir = (root) => path.join(root, REC, 'record');
const ownDir = (root) => path.join(root, REC, 'local', 'own');
const ownFile = (root, tip) => path.join(ownDir(root), `${tip}.json`);

// Each act as it was given, for the tests that ask what a command wrote as they ask it of the event files. The tool never reads it.
const actsFile = (root) => path.join(root, REC, 'local', 'acts.jsonl');

const storeOf = (root) => gitStore(recordDir(root));

// a clone of the folder brings the board's key and not its record, which stays empty until the first look at the place the machines meet in
function made(root) {
  if (!fs.existsSync(recordDir(root))) newRecord(recordDir(root));
}

// the texts of the newest state this process has read or written, so that a command starts git only for what is new
const texts = processCache();

function stateOf(root, store = storeOf(root)) {
  const pin = shared.pinnedAt(root);
  if (pin) return pin;
  if (!fs.existsSync(recordDir(root))) return { tip: null, files: new Map(), own: new Map() };
  for (;;) {
    const tip = store.tip();
    if (tip === null) return { tip, files: new Map(), own: new Map() };
    const mark = shared.ownMark(root);
    const held = texts.get(root);
    if (held?.tip === tip && held.mark === mark) return held;
    const { tip: read, ...raw } = store.read();
    const { files, bad } = readable(store, { tip: read, files: raw.files });
    const own = readJson(ownFile(root, read), null);
    // on a shared board another machine may have made the newest write, and then nothing here is this machine's own yet
    if (own || (sharedLoop(root) && store.tip() === read)) {
      const state = { tip: read, files, bad, own: own ? new Map(Object.entries(own)) : writeBoard(fold([])).own, mark };
      texts.set(root, state);
      return state;
    }
    // another write came between the two readings, and took away what belonged to the one before it
    if (store.tip() === read) throw new Error(`the record in ${recordDir(root)} cannot be read: what this machine keeps of its own for the newest write ${read} is not there`);
  }
}

// an older write of the record, each file of it that does not read put back to its last version that did
function olderRead(store, tip, unread = new Map()) {
  const state = store.read(tip);
  const { files, bad } = readable(store, state);
  for (const { file, why } of bad) unread.set(file, why);
  return { tip: state.tip, files };
}

function boardOf(root, state) {
  const { tip, files, own } = state;
  const board = tip === null ? fold([]) : readBoard({ shared: files, own }, new Board());
  const store = storeOf(root);
  board.past = pastOf({
    store, tip, files,
    boardAt: (then, unread) => boardOf(root, then === null ? { tip: then } : { ...olderRead(store, then, unread), own: writeBoard(fold([])).own }),
    boardWith: (whole) => boardOf(root, { ...state, files: whole }),
  });
  board.unread = (state.bad ?? []).map((one) => ({ ...one, store: recordDir(root) }));
  return board;
}

function tipOf(root) {
  const pin = shared.pinnedAt(root);
  if (pin) return pin.tip;
  return fs.existsSync(recordDir(root)) ? storeOf(root).tip() : null;
}
// the process that wrote last still sees what ended with its own write, as a command that tells what it did has to
const readPresent = (root) => {
  const state = stateOf(root);
  return boardOf(root, { ...state, files: state.seen ?? state.files });
};
const titleOf = (root) => leadOf(root)?.title ?? null;

// an act as a line of JSON gives it back: a board keeps parts of the acts it takes in, so each board gets its own
const asRead = (events) => events.map((e) => JSON.parse(JSON.stringify(e)));
const goOn = (board, events) => board.more(asRead(events));

function linesOf(machine, board, person = null) {
  const { isAgent } = namesOn(board);
  return (e) => lineOf(e, { board, person, machine, isAgent, work: board.isItsWork(e) });
}
const chance = () => parseInt(randomBase36(4), 36) / 36 ** 4;

// One act, worked out on the newest state and there whole or not at all. plan(state) says what stands after it, as standing.mjs gives it, with its
// lines, or null when nothing is written.
function put(root, plan) {
  const held = storeOf(root);
  let from = null;
  let planned = null;
  let unread = null;
  const store = {
    ...held,
    read: () => (from = stateOf(root, held)),
    move(was, tip) {
      shared.writeOwn(root, [[tip, planned.first.own]]);
      return held.move(was, tip);
    },
  };
  const { tip, gaveUp } = act({ store, now: realMs, pause: sleepSync, chance }, () => {
    planned = plan(from);
    if (!planned) return { refused: 'nothing to write' };
    const writes = writesFrom(from.files, planned);
    unread = touched(from.bad, writes.changes);
    if (unread) return { refused: unread };
    if (writes.after) writes.after = new Map([...writes.after].filter(([name]) => !from.bad?.some(({ file }) => file === name)));
    return { ...writes, lines: planned.lines };
  });
  if (unread) throw new Refusal(`${unread}; nothing is written`, 'do: minions doctor');
  if (gaveUp) throw new Refusal(gaveUp, 'do: run the command again');
  if (tip !== undefined) settle(root, from, { tip, bad: from.bad, files: planned.standing.shared, own: planned.first.own, seen: planned.kept.shared });
  return tip;
}

function settle(root, from, state) {
  texts.set(root, { ...state, mark: shared.ownMark(root) });
  if (from.tip !== null && from.tip !== state.tip) fs.rmSync(ownFile(root, from.tip), { force: true });
}

// the author of a write is the person, whoever of the board's agents made the act
const names = processCache();
const personOf = (root) => {
  if (!names.has(root)) names.set(root, git(root, ['config', 'user.name'], { allowFail: true }).out || os.userInfo().username);
  return names.get(root);
};

function sharedOf(root, limit = Infinity) {
  made(root);
  const { config } = readPresent(root);
  const secs = config.get('remote.timeout');
  return shared.sharedRecord(root, {
    recordDir: recordDir(root), branch: branchOf(root), limit: Number.isFinite(limit) || secs > 0 ? Math.min(limit, secs > 0 ? secs * 1000 : Infinity) : undefined, store: storeOf(root), seen: () => seenOf(root),
    kept: (tip) => (texts.get(root)?.tip === tip && texts.get(root).mark === shared.ownMark(root) ? texts.get(root) : null),
    keep: (state) => texts.set(root, { tip: state.tip, files: state.files, bad: state.bad, own: state.own, seen: state.seen, mark: shared.ownMark(root) }),
    boardOf: (state) => boardOf(root, state), goOn: (board, events, asks) => goOnWaiting(board, asRead(events), asks), pause: sleepSync, chance, lineOf: (machine, board) => linesOf(machine, board, personOf(root)),
  });
}

const branchOf = (root) => `minions-board/${sharedLoop(root)}`;

// One act of a shared board. What became of it is heard by the command that made it, or thrown when it is not written
function appendShared(root, machine, decide, options = {}) {
  const given = new Set();
  const said = sharedOf(root, options.limit).run(decide, { ...options, machine, asks: titleOf(root), give: (board) => given.add(board) });
  if (said.nothing) return [];
  if (said.tip === undefined) throw shared.refusalOf(said);
  for (const board of given) board.past.tip = tipOf(root);
  fs.appendFileSync(actsFile(root), asLines(said.written));
  return Object.assign(said.written, { said });
}

// decide(latest) gives the entries of an act; latest() gives the board as it stands, the same at each call, and with advance one that the caller may take further
function append(root, machine, decide, options) {
  if (sharedLoop(root)) return appendShared(root, machine, decide, options);
  let written = null;
  const asks = titleOf(root);
  put(root, (from) => {
    let now = null;
    written = decide(({ advance = false } = {}) => (advance ? boardOf(root, from) : (now ??= boardOf(root, from))));
    if (!written.length) return null;
    const board = now ?? boardOf(root, from);
    const hands = { boardOf: ({ shared: files, own }) => boardOf(root, { ...from, files, own }), goOn: (one, acts) => goOnWaiting(one, asRead(acts), asks), past: board.past, bad: from.bad };
    const after = standingAfter(hands, { shared: from.files, own: from.own }, written, board);
    return { ...after, lines: written.map(linesOf(machine, after.board, personOf(root))) };
  });
  fs.appendFileSync(actsFile(root), asLines(written));
  return written;
}

function refusal(root, events) {
  const from = stateOf(root);
  if (!from.bad?.length || !events.length) return null;
  const board = boardOf(root, from);
  const hands = { boardOf: ({ shared: files, own }) => boardOf(root, { ...from, files, own }), goOn: (one, acts) => goOnWaiting(one, asRead(acts), titleOf(root)), past: board.past, bad: from.bad };
  return touched(from.bad, writesFrom(from.files, standingAfter(hands, { shared: from.files, own: from.own }, events, board)).changes);
}

const asLines = (events) => events.map((e) => `${JSON.stringify(e)}\n`).join('');

export const actsGiven = (root) => {
  const file = actsFile(root);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};

// The board as other acts would have left it, for a test that needs a record no command makes any more. Its history is that of those acts too; of a shared board
// the others have the history already, and it goes on from there.
export function standAfter(root, events) {
  const alone = !sharedLoop(root);
  if (alone) {
    for (const dir of [recordDir(root), ownDir(root)]) fs.rmSync(dir, { recursive: true, force: true });
    texts.delete(root);
    made(root);
  }
  const stands = settled(goOnWaiting(fold([]), asRead(events), titleOf(root)));
  put(root, () => ({ ...stands, lines: (alone ? events : events.slice(-1)).map(linesOf('test', stands.board, personOf(root))) }));
  fs.writeFileSync(actsFile(root), asLines(events));
}

// the board as it stood before the write with this entry, with what this machine keeps of its own now; null when no write holds it
function before(root, id) {
  const store = storeOf(root);
  const state = stateOf(root, store);
  const tips = [...new Set(store.lines(null, state.tip).map((line) => (line.id === id ? null : line.tip)))];
  const at = tips.indexOf(null);
  if (at < 0) return null;
  return boardOf(root, at === 0 ? { tip: null } : { ...olderRead(store, tips[at - 1]), own: state.own });
}

// the newest tip this machine has seen at the place, from the file of its note
function seenOf(root) {
  try {
    return fs.readFileSync(path.join(recordDir(root), SEEN), 'utf8').trim();
  } catch {
    return null;
  }
}

await handKeeper((door) => {
  shared = door;
  return {
    url: import.meta.url,
    make: (root) => newRecord(recordDir(root)),
    tip: tipOf,
    ownMark: (root) => shared.ownMark(root),
    // changes with every write of the board, of its record or of this machine's own part
    mark: (root) => `${tipOf(root)} ${shared.ownMark(root)}`,
    // a shared board: look() brings what is new and sends what waits, and answers as the use case of a shared act does
    look: (root, options = {}) => sharedOf(root, options.limit).run(null, options),
    ask: (root, options = {}) => sharedOf(root, options.limit).ask(options),
    waiting: (root) => (sharedLoop(root) && tipOf(root) !== null ? shared.waitingCount(storeOf(root), seenOf(root), tipOf(root)) : 0),
    aside: shared.asideOf,
    branch: branchOf,
    before,
    read: readPresent,
    goOn,
    keep: (root, events) => sharedOf(root).keep(events),
    append,
    refusal,
    forget: (root) => texts.delete(root),
    // the folders in which a file changes with every write
    watched: (root) => [path.join(recordDir(root), 'refs', 'heads'), ownDir(root)],
  };
});
