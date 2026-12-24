// The door of the record: the one file here that a module of the tool may use. It puts the record of a shared board together from the parts of this area.
//
// Every act of a command goes to the place the machines of the board meet in, on the newest state there, whole or not at all, and one made while that place is
// away waits here and goes with the next look (use-cases/shared-act.mjs). Only the boards of the tests take this form yet (lib/trial.mjs).
//
// Beside the record, in .minions/local:
//   own/<tip>.json       what this machine keeps of its own for the state of that write, written before the write is sent or the board's tip moves there. The state
//                        of a write that another machine made goes on with what stood at the nearest write under it that this machine has such a file for.
//   waiting/<id>.json    an act that waits: its entries, the write it was made on and the title of the thread that led the board then, so that it can be done
//                        again on another state
//   aside.json           the acts that waited and fit no more, each with why
//   sent.json            the write that was sent and got no answer
import fs from 'node:fs';
import path from 'node:path';
import { REC } from '../root.mjs';
import { KIND_BY_DO } from '../ids.mjs';
import { realMs } from '../clock.mjs';
import { atTheDoor, carrierAround } from '../carrier.mjs';
import { nowIso, processCache, readJson, Refusal, writeJson } from '../util.mjs';
import { sharedAct } from './use-cases/shared-act.mjs';
import { LONGEST_ACT } from './use-cases/act.mjs';
import { standingAfter, writesFrom } from './use-cases/standing.mjs';
import { readable, touched } from './use-cases/readable.mjs';
import { clashes, endedAs, firstOf, isOnce, madeAgain, saidOf } from './domain/clash.mjs';
import { withWholes, writeBoard } from './domain/board.mjs';
import { gitRemote } from './adapters/remote/git.mjs';

export { homeOf, isOfMachine } from './domain/settings.mjs';

const local = (root, ...parts) => path.join(root, REC, 'local', ...parts);
const waitingFile = (root, id) => local(root, 'waiting', `${id}.json`);
const asideFile = (root) => local(root, 'aside.json');
const sentFile = (root) => local(root, 'sent.json');
const ownFile = (root, tip) => local(root, 'own', `${tip}.json`);

// What a command saw at the place a moment ago is taken for the newest state: a hand-over to a line that moved since is not taken, and then it looks again.
const LOOK_HOLDS = 10_000;
// how far back the writes of a file are read to say who was first
const PAST = 50;

// A write of what this machine keeps of its own may leave the tip where it was, so it has a mark of its own: whoever asks whether anything changed asks for both
const markFile = (root) => local(root, 'own', 'mark');

export function ownMark(root) {
  try {
    return Number(fs.readFileSync(markFile(root), 'utf8')) || 0;
  } catch {
    return 0;
  }
}

// parts: what each of these states keeps of its own, by its tip
export function writeOwn(root, parts) {
  for (const [tip, own] of parts) writeJson(ownFile(root, tip), Object.fromEntries(own));
  fs.writeFileSync(markFile(root), String(ownMark(root) + 1));
}

const looks = processCache();
const carriers = processCache();
// the writes this process made on each other, so that a command is not told that its own act came between
const ownSteps = processCache();
const pinned = processCache();

export const pinnedAt = (root) => pinned.get(root) ?? null;

function namesIn(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
}

// the settings of the repository around come first in the record's own file, so that git reads the record's after them
function takeSettings(recordDir, settings) {
  const file = path.join(recordDir, 'config');
  const line = `[include]\n\tpath = ${JSON.stringify(settings.split(path.sep).join('/'))}\n`;
  const text = fs.readFileSync(file, 'utf8');
  if (!text.startsWith(line)) fs.writeFileSync(file, line + text.replace(/^\[include\]\n\tpath = .*\n/, ''));
}

// what a host answered, on one line: its own words and then git's
function inOneLine(said) {
  if (said?.answer === 'away') return { ...said, words: atTheDoor(said.words) };
  if (said?.answer !== 'refused') return said;
  const lines = said.words.split('\n').map((line) => line.trim()).filter(Boolean);
  return { ...said, words: [...new Set([...lines.filter((line) => line.startsWith('remote:')), lines.at(-1)])].join(' · ') };
}

// a file that does not read stays in the store also when what it held has ended
const without = (changes, bad) => new Map([...changes].filter(([name]) => !bad?.some(({ file }) => file === name)));

const awayRemote = (words) => ({ bring: () => ({ answer: 'away', words }), handOver: () => ({ answer: 'away', words }) });

// hands: what belongs to one board and its keeper. recordDir, its store and the branch at the place; limit, how long one call there may take; seen(), the newest
// tip this machine has seen there; kept(tip), a state the process still holds, and keep(state), whose seen holds the files with what ended with that write;
// boardOf(state), whose past gives what use-cases/standing.mjs takes, goOn(board, entries, asks), asks being that title, and lineOf(machine, board); and
// pause(ms) and chance() as act.mjs takes them
export function sharedRecord(root, hands) {
  const { boardOf, goOn, lineOf } = hands;
  // the writes from one tip to another never change, and one act asks for the same ones several times
  const between = new Map();
  const held = {
    ...hands.store,
    lines(from = null, to = hands.store.tip()) {
      if (from !== null && from === to) return [];
      const key = `${from}..${to}`;
      const lines = between.get(key) ?? hands.store.lines(from, to);
      if (lines) between.set(key, lines);
      return lines;
    },
  };
  // the states of this act by their tip, and by their files, which is what an act is asked with
  const states = new Map();
  const byFiles = new WeakMap();
  // the state that the write which is made next leaves
  let next = null;
  let there = null;
  let madeOn;
  const known = (state) => {
    states.set(state.tip, state);
    byFiles.set(state.files, state);
    return state;
  };

  // what this machine keeps of its own at a write it has no file for
  function ownAt(tip) {
    const near = held.lines(held.tip(), tip) ?? [];
    const line = near.findLast((one) => fs.existsSync(ownFile(root, one.tip))) ?? (fs.existsSync(ownFile(root, held.tip())) && held.lines(tip, held.tip())?.length === 0 ? { tip: held.tip() } : null)
      ?? held.lines(null, tip).findLast((one) => fs.existsSync(ownFile(root, one.tip)));
    return line ? new Map(Object.entries(readJson(ownFile(root, line.tip), {}))) : writeBoard(boardOf({ tip: null })).own;
  }

  function stateAt(tip) {
    if (states.has(tip)) return states.get(tip);
    if (tip === null) return known({ tip, files: new Map(), own: new Map() });
    const was = hands.kept(tip);
    if (was) return known(was);
    const { files, bad } = readable(held, held.read(tip));
    const own = readJson(ownFile(root, tip), null);
    return known({ tip, files, bad, own: own ? new Map(Object.entries(own)) : ownAt(tip) });
  }

  const keepOwn = (state) => {
    if (state.tip !== null && !fs.existsSync(ownFile(root, state.tip))) writeOwn(root, [[state.tip, state.own]]);
  };

  const store = {
    ...held,
    read: (tip) => stateAt(tip === undefined ? held.tip() : tip),
    make(write) {
      const tip = held.make(write);
      if (tip === null) return null;
      // it was made on that tip, so nothing there is missing in it
      between.set(`${tip}..${write.from}`, []);
      const { first, kept, standing, events, asks, bad } = next;
      // the first of two writes: what ended goes with the second
      if (standing.shared !== first.shared && write.from !== next.tip) {
        Object.assign(next, { tip, from: write.from });
        return tip;
      }
      const from = standing.shared !== first.shared ? next.from : write.from;
      madeOn = from;
      between.set(`${tip}..${from}`, []);
      keepOwn(known({ tip, files: standing.shared, bad, own: first.own, seen: kept.shared, waits: { events, from, asks } }));
      return tip;
    },
    move(from, to) {
      const state = stateAt(to);
      keepOwn(state);
      if (to !== there && state.waits) writeJson(waitingFile(root, state.waits.events[0].id), state.waits);
      const answer = held.move(from, to);
      if (answer === 'moved') hands.keep(state);
      return answer;
    },
  };

  function remoteOf() {
    let carrier = carriers.get(root);
    if (!carrier || realMs() - carrier.at >= LOOK_HOLDS) carriers.set(root, carrier = { ...carrierAround(root), at: realMs() });
    if (carrier.missing) return { ...awayRemote(carrier.missing), missing: carrier };
    takeSettings(hands.recordDir, carrier.settings);
    const real = gitRemote(hands.recordDir, { place: carrier.place, branch: hands.branch, limit: hands.limit });
    const heard = (said) => {
      if (said.answer === 'brought') there = said.tip;
      return said;
    };
    return {
      name: carrier.remote,
      bring() {
        const last = looks.get(root);
        if (last && realMs() - last.at < LOOK_HOLDS) return heard(last.said);
        const said = inOneLine(real.bring());
        if (['brought', 'away'].includes(said.answer)) looks.set(root, { at: realMs(), said });
        return heard(said);
      },
      handOver(from, to) {
        let said = inOneLine(real.handOver(from, to));
        // the place answers a look and nothing is sent to it: it lets this machine read alone
        if (said?.answer === 'away' && real.bring().answer !== 'away') said = { answer: 'refused', words: said.words };
        if (said?.answer === 'taken') {
          there = to;
          looks.set(root, { at: realMs(), said: { answer: 'brought', tip: to } });
        } else if (said?.answer === 'away') looks.set(root, { at: realMs(), said });
        else looks.delete(root);
        return said;
      },
    };
  }

  // what the act was meant to do: the state its writer read, and that one with the act on it, each with the whole of what ended and the act reached
  function asMeant(seen, before, events, asks) {
    const { board, first } = standsAfter(seen, before, events, asks);
    return { seen: withWholes(seen.files, board.past.brought), meant: first.shared };
  }

  // The write with these entries on a state, or why they do not fit there, seen being the state their writer read. Where others wrote since, an entry that gives a
  // list whole is made again on the list that stands (events), and one that waited gets its number anew (moved).
  function writeOn(state, given, board, seen, machine, asks, { waited = false } = {}) {
    const before = seen && seen.tip !== state.tip ? boardOf(seen) : null;
    const kept = before ? madeAgain(given, before, board) : given;
    const { again: events, moved } = waited ? numberedAnew(kept, board) : { again: kept, moved: [] };
    const after = standsAfter(state, board, events, asks);
    const met = before ? clashes({ ...asMeant(seen, before, numberedAnew(given, before).again, asks), now: withWholes(state.files, after.board.past.brought), after: after.first.shared, events }) : [];
    if (met.length) {
      const why = met.map((clash) => {
        const versions = clash.path ? held.versions(clash.path, PAST, state.tip) : [];
        return saidOf(endedAs(clash, versions), firstOf(clash, versions));
      });
      return { refused: why.join('; '), met };
    }
    const writes = writesFrom(state.files, after);
    const unread = touched(state.bad, writes.changes);
    if (unread) return { refused: unread };
    next = { ...after, events, asks, bad: state.bad };
    return { ...writes, ...(writes.after ? { after: without(writes.after, state.bad) } : {}), lines: events.map(lineOf(machine, after.board)), events, moved };
  }

  // the board of a state taken further by these entries, as the two writes of an act leave it
  function standsAfter(state, board, events, asks) {
    const steps = { boardOf: ({ shared, own }) => boardOf({ ...state, files: shared, own }), goOn: (one, acts) => goOn(one, acts, asks), past: board.past, bad: state.bad };
    return standingAfter(steps, { shared: state.files, own: state.own }, events, board);
  }

  const renumbered = new Map();
  function redo(lines) {
    const { events, from, asks = null, machine } = { ...readJson(waitingFile(root, lines[0].id), {}), machine: lines[0].machine };
    if (!events) throw new Error(`the act ${lines[0].id} waits to be sent, and ${waitingFile(root, lines[0].id)} is not there: it cannot be done again on what others wrote`);
    return (files) => {
      const state = byFiles.get(files);
      const write = writeOn(state, events, boardOf(state), from === null ? null : stateAt(from), machine, asks, { waited: true });
      if (write.refused === undefined) renumbered.set(lines[0].id, write.moved);
      else renumbered.delete(lines[0].id);
      return write;
    };
  }

  function putAside({ lines, why }) {
    const all = readJson(asideFile(root), []);
    if (all.some((one) => one.id === lines[0].id)) return;
    const { events } = readJson(waitingFile(root, lines[0].id), { events: [] });
    writeJson(asideFile(root), [...all, { id: lines[0].id, at: nowIso(), acts: lines.map(({ act, at }) => ({ act, at })), why, events }]);
  }

  // what only the states before the newest one needed
  function tidy() {
    const tip = held.tip();
    if (tip !== there) return;
    const { from, to: sent } = readJson(sentFile(root), {});
    // on another tip than the one it was sent on it never goes in any more
    const open = sent && from === tip;
    if (!open) fs.rmSync(sentFile(root), { force: true });
    for (const name of namesIn(local(root, 'own'))) if (![tip, open ? sent : null].includes(name.slice(0, -5))) fs.rmSync(local(root, 'own', name), { force: true });
    for (const name of namesIn(local(root, 'waiting'))) fs.rmSync(local(root, 'waiting', name), { force: true });
  }

  function note(said) {
    const file = local(root, 'sync.json');
    const was = readJson(file, {});
    const at = nowIso();
    const last = looks.get(root)?.said;
    const why = said.waits ?? said.away ?? (last?.answer === 'away' ? last.words : null) ?? said.hostRefused ?? said.byHand ?? said.gaveUp ?? said.words ?? (said.moved ? MOVED : null);
    if (why) writeJson(file, { at, since: was.since ?? at, seen: (was.since ? was.seen : was.at) ?? null, why, file: null });
    else writeJson(file, { at });
  }

  // decide(latest) gives the entries of an act, saw the tip its writer read; without decide it only looks. More than the use case answers: before and there, the
  // tips of this board's line and of the place when it began and ended, renumbered, and met, what an act that was refused ran into
  //
  // asks: the title of the thread that leads the board now, or null
  // here: an act that is not sent now: it waits for the next look, as one made while the place is away
  // once: an act that is never left on this machine alone. onNewest: its entries are worked out anew on each state, so there is none its writer read before
  function run(decide = null, { saw, machine, longest = LONGEST_ACT, give, once: always = false, onNewest = false, here = false, asks = null } = {}) {
    const from = held.tip();
    // what ask() saw for this very run is new enough
    const asked = looks.get(root);
    if (asked?.fresh) delete asked.fresh;
    else if (!decide || onNewest) looks.delete(root);
    const seenTip = decide ? latestOwn(root, saw ?? from) : null;
    let written = [];
    let met = null;
    let once = null;
    // the entries of an act may make things (a checkout, a process), so they are worked out once on each state
    let tried = null;
    const deed = decide && {
      // asked before the act was tried anywhere when the place is away from the start
      get once() {
        if (once === null) deed.decide(stateAt(held.tip()).files);
        return once;
      },
      decide(files) {
        const state = byFiles.get(files);
        if (tried?.state === state) {
          next = tried.next;
          return tried.write;
        }
        let now = null;
        pinned.set(root, state);
        try {
          written = decide(({ advance = false } = {}) => {
            const board = advance ? boardOf(state) : (now ??= boardOf(state));
            give?.(board);
            return board;
          });
          once = (always || isOnce(written)) && !nobodyElse;
          if (!written.length) return { refused: '' };
          const write = writeOn(state, written, now ?? boardOf(state), onNewest ? null : stateAt(seenTip), machine, asks);
          met = write.met ?? null;
          written = write.events ?? written;
          tried = { state, write, next };
          return write;
        } finally {
          pinned.delete(root);
        }
      },
    };
    const remote = here ? awayRemote('it goes with the next look') : remoteOf();
    // a record that has never left has no other machine that could be first
    const nobodyElse = Boolean(remote.missing) && hands.seen() === null && !fs.existsSync(sentFile(root));
    const said = sharedAct({ store, remote, redo, putAside, now: realMs, pause: hands.pause, chance: hands.chance }, deed, { longest });
    if (said.unanswered) writeJson(sentFile(root), said.unanswered);
    if (said.tip && deed && madeOn === from) ownSteps.set(root, new Map([...ownSteps.get(root) ?? [], [from, held.tip()]]));
    tidy();
    if (!nobodyElse && !here) note(said);
    // how many acts of others came
    const took = () => {
      const mine = new Set((held.lines(there, from) ?? []).map(({ id }) => id));
      return (held.lines(from, held.tip()) ?? held.lines()).filter(({ id, second }) => !second && !mine.has(id)).length;
    };
    return { ...said, here, took, written: said.tip ? written : [], met, nothing: said.refused === '', before: from, there, remote: remote.name, missing: remote.missing, renumbered: [...renumbered.values()].flat() };
  }

  // What only this machine holds is written beside the record and nothing of it is sent. Each state kept here takes it, so that an act that waits, done again
  // on what others wrote, goes on from a state that has it.
  function keep(events) {
    const tip = held.tip();
    const state = stateAt(tip);
    const { own } = writeBoard(goOn(boardOf(state), events, null));
    const changed = [...own].filter(([name, text]) => state.own.get(name) !== text);
    const after = new Map([...state.own, ...changed]);
    const older = namesIn(local(root, 'own')).map((name) => name.slice(0, -5)).filter((name) => name !== tip);
    writeOwn(root, [[tip, after], ...older.map((name) => [name, Object.entries({ ...readJson(ownFile(root, name), {}), ...Object.fromEntries(changed) })])]);
    hands.keep({ ...state, own: after });
  }

  return {
    keep,
    run,
    // looks at the place alone, so that nobody on this machine waits for a place that is slow to answer; the act or the look that follows goes by what it saw
    ask({ fresh = false } = {}) {
      if (fresh) looks.delete(root);
      remoteOf().bring();
      if (fresh && looks.has(root)) looks.get(root).fresh = true;
    },
  };
}

const MOVED = 'the line of the board on its remote was moved back or written anew, without what this machine has seen there';

function latestOwn(root, tip) {
  const steps = ownSteps.get(root);
  let at = tip;
  while (steps?.has(at) && steps.get(at) !== at) at = steps.get(at);
  return at;
}

// the entries of an act on a board that took others in since: they come after what stands there, and a thing whose number is another's now takes the next one
function numberedAnew(events, board) {
  const taken = {};
  const moved = [];
  const again = events.map((event, i) => {
    const kind = KIND_BY_DO[event.do];
    const n = board.n + i + 1;
    if (!kind || !Number.isInteger(event.no)) return { ...event, n };
    taken[kind] ??= new Set();
    // a number up to the last one given may be that of a thing that has gone
    const last = Math.max(0, ...[...board.nos[kind].keys()].filter(Number.isInteger));
    let { no } = event;
    if (no <= last || taken[kind].has(no)) no = Math.max(last, ...taken[kind]) + 1;
    taken[kind].add(no);
    if (no !== event.no) moved.push({ kind, from: event.no, to: no });
    return { ...event, n, no };
  });
  return { again, moved };
}

export const waitingCount = (store, seen, tip) => (seen === tip ? 0 : (store.lines(seen, tip) ?? store.lines(null, tip)).filter((line) => !line.second).length);
export const asideOf = (root) => readJson(asideFile(root), []);

const LOOK_AGAIN = 'do: read the thing as it stands now, and run the command again if it still holds';

// What a command says when its act is not written. came: away, refused, stopped or unsure; why: the reason alone
export function refusalOf(said) {
  const words = said.missing?.missing ?? said.away ?? said.words ?? said.hostRefused ?? said.byHand ?? said.gaveUp ?? (said.moved ? MOVED : 'nobody answered');
  const refuse = (came, message, move) => Object.assign(new Refusal(message, move), { came, why: words });
  if (said.refused !== undefined) return refuse('refused', `${said.refused}; nothing is written`, LOOK_AGAIN);
  if (said.missing) return refuse('away', `${said.missing.missing}, so this act cannot be made: it has to happen once for all machines of the board; nothing is written`, `do: ${said.missing.move}, then run the command again`);
  if (said.away) return refuse('away', `the remote of the shared record was not reached (${said.away}), and this act has to happen once for all machines of the board, so it is made only there; nothing is written`, 'do: run the command again when the remote answers; a matter, a question or a change of a text can be written meanwhile and is sent later');
  if (said.unanswered) return refuse('unsure', `the act was sent and no answer came, so nobody knows yet whether it is in the shared record${said.words ? ` (${said.words})` : ''}`, 'do: minions sync when the remote answers, and look whether the act stands before you make it again');
  if (said.hostRefused) return refuse('stopped', `the host of the shared record does not take the act: ${said.hostRefused}; nothing is written`, 'do: settle what the host says, then run the command again');
  if (said.moved) return refuse('stopped', `${MOVED}; nothing is written`, 'do: say who changed that line; no machine of the board writes until the line holds what was there');
  if (said.byHand) return refuse('stopped', `${said.byHand}; nothing is written`, 'do: take that write off the branch, then run the command again');
  return refuse('away', said.gaveUp, 'do: run the command again');
}
