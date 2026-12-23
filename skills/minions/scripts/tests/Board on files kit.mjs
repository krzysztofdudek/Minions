// Whether two boards are one and the same: a board that was written down, read back and gone on from beside the board that went on without it.
import { Board, fold } from '../lib/state.mjs';
import { readEvents } from '../lib/store.mjs';
import { lengthenRecord } from './Long record kit.mjs';
import { act } from '../lib/record/use-cases/act.mjs';
import { NOT_WRITTEN } from '../lib/record/domain/kinds.mjs';
import { changesBetween, readBoard, writeBoard } from '../lib/record/domain/board.mjs';

// Worked out again from what is written, so it has to come out the same too. Each is only ever asked for one key, so the order of their keys is no part of them.
const WORKED_OUT = { endedRuns: (set) => new Set([...set].sort()), runIdx: ({ probe, check, batch }) => ({ probe: byKey(probe), check: byKey(check), batch: byKey(batch) }), siftIdx: (map) => byKey(map) };
const byKey = (map) => new Map([...map].sort(([a], [b]) => (a < b ? -1 : 1)));

const shown = (value) => (typeof value === 'object' && value !== null ? value.constructor?.name ?? 'object' : JSON.stringify(value) ?? String(value));

// Where two parts differ, no more than most places: another value, another order of a map, a set or the fields of an object, and one object in two places where
// the other board has two. An object that is frozen cannot change, so for it copies are the same.
function compare(got, want, at, { pairs, found, most }) {
  if (found.length >= most || Object.is(got, want)) return;
  if (typeof got !== 'object' || typeof want !== 'object' || got === null || want === null || Object.getPrototypeOf(got) !== Object.getPrototypeOf(want)) {
    found.push(`${at}: ${shown(got)} and not ${shown(want)}`);
    return;
  }
  if (!Object.isFrozen(got) && !Object.isFrozen(want)) {
    if (pairs.has(got) || pairs.has(want)) {
      if (pairs.get(got) !== want || pairs.get(want) !== got) found.push(`${at}: held together with another place on one board only`);
      return;
    }
    pairs.set(got, want).set(want, got);
  }
  const entries = (value) => (value instanceof Map ? [...value] : value instanceof Set ? [...value].map((item, i) => [i, item]) : Object.entries(value));
  const [a, b] = [entries(got), entries(want)];
  const other = a.length === b.length ? a.findIndex(([key], i) => key !== b[i][0]) : Math.min(a.length, b.length);
  if (other >= 0) {
    found.push(`${at}: ${a.length} entries with ${String(a[other]?.[0])} at ${other}, and not ${b.length} with ${String(b[other]?.[0])}`);
    return;
  }
  a.forEach(([key, value], i) => compare(value, b[i][1], `${at} > ${String(key)}`, { pairs, found, most }));
}

export const partsOf = (board) => Object.keys(board).filter((part) => !Object.hasOwn(NOT_WRITTEN, part) || Object.hasOwn(WORKED_OUT, part));

// { parts: how many were compared, found: the places that differ, by part }
export function differences(got, want, most = 5) {
  const pairs = new Map();
  const parts = [...new Set([...partsOf(got), ...partsOf(want)])];
  const found = parts.flatMap((part) => {
    const here = [];
    const [a, b] = [got, want].map((board) => (WORKED_OUT[part] ?? ((value) => value))(board[part]));
    compare(a, b, part, { pairs, found: here, most });
    return here;
  });
  if (got.config.raw !== got.cfgRaw || got.config.history !== got.cfgHistory) found.push('config: its settings are not those of the board');
  return { parts: parts.length, found };
}

export { writeBoard };

// a store hands the files over in the order of their names, not in that of the board
const byName = (files) => new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
export const readFiles = ({ shared, own }) => readBoard({ shared: byName(shared), own: byName(own) }, new Board());
export const writtenAndRead = (board) => readFiles(writeBoard(board));

// The acts of a record on two boards: one takes them in as they come, the other is written down after each of the cuts, read back and gone on from. cuts are
// counts of acts, in order; what comes back is where the two differ, at the first cut or end that shows it.
export function goneOnFrom(events, cuts) {
  const plain = fold([]);
  let read = fold([]);
  let from = 0;
  for (const to of [...cuts, events.length]) {
    const more = events.slice(from, to);
    // each board gets acts of its own, since it keeps parts of them
    plain.more(structuredClone(more));
    read.more(structuredClone(more));
    const before = differences(read, plain).found;
    if (before.length) return before.map((one) => `after ${to} acts, gone on from ${from}: ${one}`);
    read = writtenAndRead(read);
    const { found } = differences(read, plain);
    if (found.length) return found.map((one) => `read back after ${to} acts: ${one}`);
    from = to;
  }
  return [];
}

export const actsIn = (e) => structuredClone(readEvents(e.dir));
export const boardOf = (acts) => fold(structuredClone(acts));
export const afterEach = (acts) => acts.map((_, i) => i + 1);

// the record of a board of a test made longer, to so many acts
export const longer = (e, total) => lengthenRecord(e.dir, total, { tree: true });

// What the commands of one machine cannot write, after the acts of a board: two clones that wrote at one moment, so that two cards hold one number and one waits
// for its number under a label; the readings of the decision model; and the numbers put right.
export function metAnotherClone(acts) {
  const { n, at } = acts.at(-1);
  const card = acts.find((x) => x.do === 'card.add');
  const other = (seq, more) => ({ id: `garret.${seq}`, n: n + seq, at, by: 'lead', ...more });
  const filed = (seq, no) => other(seq, { ...structuredClone(card), id: `garret.${seq}`, n: n + seq, at, no, title: `from garret ${seq}` });
  return [
    ...acts,
    { ...filed(1, card.no), id: 'attic.1' },
    filed(1, 'garret-3'),
    ...[2, 3, 4].map((seq) => other(seq, { do: 'sift', on: seq === 3 ? 'garret.1' : card.id, task: 'place', model: 'small', answers: [] })),
    other(5, { do: 'number', target: 'garret.1', no: 70 }),
    other(6, { do: 'renumber', target: 'attic.1', no: 71 }),
    other(7, { do: 'card.edit', card: 'attic.1', set: { why: 'both are here' } }),
  ];
}

// The acts of a board with those of two other clones laid between them at random places, each clone's in their order: the board is shared, the clones name their
// machines, one of them moves to another machine, the numbering is handed over and taken, and the checks they started end or are lost.
export function amongOtherClones(events, roll) {
  const [first] = events[0].id.split('.');
  const seqs = {};
  const act = (writer, more) => ({ id: `${writer}.${writer === first ? 'share' : ''}${seqs[writer] = (seqs[writer] ?? 0) + 1}`, at: events[0].at, by: 'lead', ...more });
  const run = (writer, no) => act(writer, { do: 'run', no, check: 'slow', cmd: 'exit 0', where: 'other', state: 'running', by: 'w9' });
  const [ran, lost] = [run('garret', 901), run('attic', 902)];
  const on = act('garret', { do: 'engine', on: true, machine: 'loft' });
  const theirs = [
    act(first, { do: 'share', loop: 'shop', by: 'owner', words: 'yes' }),
    act('garret', { do: 'clone', machine: 'den' }),
    act('attic', { do: 'clone', machine: 'barn' }),
    ran,
    act('garret', { do: 'clone', machine: 'loft' }),
    on,
    lost,
    act('garret', { do: 'run.end', run: ran.id, state: 'done', exit: 0, secs: 1, tail: '', by: 'w9' }),
    act(first, { do: 'numbers.hand', engine: on.id, to: 'loft' }),
    act('attic', { do: 'run.end', run: lost.id, state: 'lost', exit: null, secs: null, tail: '', by: 'w9' }),
    act('attic', { do: 'numbers.take', machine: 'barn', from: 'loft' }),
  ];
  const places = theirs.map(() => 1 + roll(events.length)).sort((a, b) => a - b);
  return events.flatMap((e, i) => [e, ...theirs.filter((_, j) => places[j] === i + 1)]).map((e, i) => ({ ...e, n: i + 1 }));
}

// a board put into a store of the record as one act, and the board that the store and this machine's own files give back
export function throughStore(hands, board, own = new Map()) {
  let written = null;
  const { refused, gaveUp } = act(hands, (files) => {
    written = writeBoard(board);
    return { changes: changesBetween(files, written.shared), lines: [{ id: `iga-${board.n}`, person: 'Iga', machine: 'attic', at: board.at, act: `brings the board to ${board.n}`, words: null }] };
  });
  if (refused ?? gaveUp) throw new Error(refused ?? gaveUp);
  for (const [name, text] of changesBetween(own, written.own)) text === null ? own.delete(name) : own.set(name, text);
  return { own, back: () => readFiles({ shared: hands.store.read().files, own }) };
}

const MAKES_OWN = new Set(['batch.open', 'run', 'review.open', 'agent.start', 'lead.open']);
const APART = 7_000_000;

// the same acts, where each batch, run, review, agent and call of a lead has a number that nothing else on the board has, so a file that holds one shows it
export const numberedApart = (acts) => structuredClone(acts).map((e) => (MAKES_OWN.has(e.do) && Number.isInteger(e.no) ? { ...e, no: e.no + APART } : e));

// The places in the files every machine gets that hold the number, the id or the name of something only one machine has; board: folded from numberedApart
export function namesInShared(board, { shared }) {
  const own = ['batches', 'runs', 'reviews', 'agents', 'leads'].flatMap((part) => [...board[part].values()]);
  const names = [...board.batches.values()].flatMap((x) => x.workers).concat([...board.reviews.values()].map((r) => r.reviewer)).filter((name) => /\d/.test(name));
  const words = new Set([...own.flatMap((x) => [x.id, String(x.no)]), ...names.map((name) => `"${name}"`)]);
  return [...shared].flatMap(([name, text]) => [...text.matchAll(/"[^"\s]*"|[\w-]+\.\d+|\d+/g)]
    .flatMap((m) => [m[0], ...m[0].split(/["/:,]|\\u0000/)]).filter((word) => words.has(word)).map((word) => `${name}: ${word}`));
}

// what another machine of the board has when it got the shared files and has done nothing itself
export const onAnotherMachine = ({ shared }) => readFiles({ shared, own: writeBoard(fold([])).own });

// the files as they stand once every day of this machine's log is gone
export const withoutLog = ({ shared, own }) => ({ shared, own: new Map([...own].filter(([name]) => !/^log\/[^/]+\/[^/]+\.json$/.test(name))) });

// agents that no command of a test starts: a worker that ran into its limit, one that works now, and a call of the lead that was answered
export function withAgents(acts, ref) {
  const { n, at } = acts.at(-1);
  const act = (seq, more) => ({ id: `attic.a${seq}.${seq}`, n: n + seq, at, by: 'engine', ...more });
  const first = act(1, { do: 'agent.start', no: 1, role: 'worker', ref, runner: 'cmd', model: 'small', pid: 41, attempt: 1 });
  const lead = act(4, { do: 'lead.open', no: 1, situation: 'question', ref: null });
  return [
    ...acts, first,
    act(2, { do: 'agent.end', agent: first.id, state: 'limit', exit: 1, secs: 9, limit: 'the limit of the day is reached' }),
    act(3, { do: 'agent.start', no: 2, role: 'worker', ref, runner: 'cmd', model: 'small', pid: 42, attempt: 2 }),
    lead, act(5, { do: 'lead.close', lead: lead.id, note: 'so be it' }),
  ];
}
