// The keeper of a record that holds only what stands now: the board as files, in a store that keeps their past (lib/record/). It is handed to the tool here
// (lib/trial.mjs) and lives with the tests until the form is in force. A command that runs as a program of its own gets it by --import of this file.
//
// What all machines of a board share lies in .minions/record. What is this machine's own lies beside it, whole for each write that is in force: it is written
// under the name of the write before the tip moves there, so a reader finds both parts of one write, or looks again when another write came between the two.
import fs from 'node:fs';
import path from 'node:path';
import { REC } from '../lib/root.mjs';
import { Board, fold } from '../lib/state.mjs';
import { splitId } from '../lib/ids.mjs';
import { realMs } from '../lib/clock.mjs';
import { processCache, randomBase36, readJson, Refusal, sleepSync, writeJson } from '../lib/util.mjs';
import { handKeeper } from '../lib/trial.mjs';
import { goOnWaiting } from '../lib/kept-waits.mjs';
import { leadOf } from '../lib/watch.mjs';
import { act, goneIn } from '../lib/record/use-cases/act.mjs';
import { settled, standingAfter } from '../lib/record/use-cases/standing.mjs';
import { changesBetween, readBoard } from '../lib/record/domain/board.mjs';
import { fileOfLabel } from '../lib/record/domain/leaving.mjs';
import { gitStore, newRecord } from '../lib/record/adapters/store/git.mjs';

const recordDir = (root) => path.join(root, REC, 'record');
const ownDir = (root) => path.join(root, REC, 'local', 'own');
const ownFile = (root, tip) => path.join(ownDir(root), `${tip}.json`);

// Each act as it was given, for the tests that ask what a command wrote as they ask it of the event files. The tool never reads it.
const actsFile = (root) => path.join(root, REC, 'local', 'acts.jsonl');

const storeOf = (root) => gitStore(recordDir(root));

// the texts of the newest state this process has read or written, so that a command starts git only for what is new
const texts = processCache();

function stateOf(root, store = storeOf(root)) {
  for (;;) {
    const tip = store.tip();
    if (tip === null) return { tip, files: new Map(), own: new Map() };
    const held = texts.get(root);
    if (held?.tip === tip) return held;
    const { tip: read, files } = store.read();
    const own = readJson(ownFile(root, read), null);
    if (own) {
      const state = { tip: read, files, own: new Map(Object.entries(own)) };
      texts.set(root, state);
      return state;
    }
    // another write came between the two readings, and took away what belonged to the one before it
    if (store.tip() === read) throw new Error(`the record in ${recordDir(root)} cannot be read: what this machine keeps of its own for the newest write ${read} is not there`);
  }
}

// what was before this board was read, by the lines of the writes under its tip and by the texts they left
function pastOf(root, state) {
  let lines = null;
  const all = () => (lines ??= storeOf(root).lines(null, state.tip));
  const textOf = (file) => storeOf(root).versions(file, 2, state.tip).find((one) => typeof one.text === 'string')?.text ?? null;
  return {
    // the number of the last act that is over by this moment
    lastBy: (ms) => all().reduce((n, line) => (Date.parse(line.at) + 1000 <= ms ? Math.max(n, splitId(line.id)[1]) : n), 0),
    gone: () => goneIn(all()),
    textOf,
    // this board with a question or a rule that has gone, as it stood last, or null when there was none of that number
    withGone(label) {
      const file = fileOfLabel(label);
      const text = file && state.tip !== null ? textOf(file) : null;
      return text === null ? null : boardOf(root, { ...state, files: new Map(state.files).set(file, text) });
    },
  };
}

function boardOf(root, state) {
  const { tip, files, own } = state;
  const board = tip === null ? fold([]) : readBoard({ shared: files, own }, new Board());
  board.past = pastOf(root, state);
  return board;
}

const tipOf = (root) => storeOf(root).tip();
// the process that wrote last still sees what ended with its own write, as a command that tells what it did has to
const readPresent = (root) => {
  const state = stateOf(root);
  return boardOf(root, { ...state, files: state.seen ?? state.files });
};

// an act as a line of JSON gives it back: a board keeps parts of the acts it takes in, so each board gets its own
const asRead = (events) => events.map((e) => JSON.parse(JSON.stringify(e)));
const goOn = (board, events) => board.more(asRead(events));

const lineOf = (machine) => (e) => ({ id: e.id, person: e.by, machine, at: e.at, act: e.do, words: e.words ?? null });
const chance = () => parseInt(randomBase36(4), 36) / 36 ** 4;

// One act, worked out on the newest state and there whole or not at all. plan(state) says what stands after it, { first, standing, gone, lines } as
// standing.mjs gives them, or null when nothing is written.
function put(root, plan) {
  const held = storeOf(root);
  let from = null;
  let planned = null;
  const store = {
    ...held,
    read: () => (from = stateOf(root, held)),
    move(was, tip) {
      writeJson(ownFile(root, tip), Object.fromEntries(planned.first.own));
      return held.move(was, tip);
    },
  };
  const { tip, gaveUp } = act({ store, now: realMs, pause: sleepSync, chance }, () => {
    planned = plan(from);
    if (!planned) return { refused: 'nothing to write' };
    const { first, standing, gone, lines } = planned;
    return { changes: changesBetween(from.files, first.shared), lines, ...(gone ? { after: changesBetween(first.shared, standing.shared), gone } : {}) };
  });
  if (gaveUp) throw new Refusal(gaveUp, 'do: run the command again');
  if (tip !== undefined) settle(root, from, { tip, files: planned.standing.shared, own: planned.first.own, seen: planned.first.shared });
  return tip;
}

function settle(root, from, state) {
  texts.set(root, state);
  if (from.tip !== null && from.tip !== state.tip) fs.rmSync(ownFile(root, from.tip), { force: true });
}

// decide(latest) gives the entries of an act; latest() gives the board as it stands, the same at each call, and with advance one that the caller may take further
function append(root, machine, decide) {
  let written = null;
  const asks = leadOf(root)?.title ?? null;
  put(root, (from) => {
    let now = null;
    written = decide(({ advance = false } = {}) => (advance ? boardOf(root, from) : (now ??= boardOf(root, from))));
    if (!written.length) return null;
    const hands = { boardOf: ({ shared, own }) => boardOf(root, { ...from, files: shared, own }), goOn: (board, acts) => goOnWaiting(board, asRead(acts), asks), past: pastOf(root, from) };
    return { ...standingAfter(hands, { shared: from.files, own: from.own }, written, now ?? boardOf(root, from)), lines: written.map(lineOf(machine)) };
  });
  fs.appendFileSync(actsFile(root), asLines(written));
  return written;
}

const asLines = (events) => events.map((e) => `${JSON.stringify(e)}\n`).join('');

export const actsGiven = (root) => {
  const file = actsFile(root);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};

// the board as other acts would have left it, for a test that needs a record no command makes any more
export function standAfter(root, events) {
  const stands = settled(goOnWaiting(fold([]), asRead(events), leadOf(root)?.title ?? null));
  put(root, () => ({ ...stands, lines: events.slice(-1).map(lineOf('test')) }));
  fs.writeFileSync(actsFile(root), asLines(events));
}

handKeeper({
  url: import.meta.url,
  make: (root) => newRecord(recordDir(root)),
  tip: tipOf,
  read: readPresent,
  goOn,
  append,
  forget: (root) => texts.delete(root),
  // the folder in which a file changes with every write
  watched: (root) => path.join(recordDir(root), 'refs', 'heads'),
});
