// Whether two boards are one and the same: a board that was written down, read back and gone on from beside the board that went on without it.
import path from 'node:path';
import { Board, HANDLED, fold } from '../lib/state.mjs';
import { actsOf } from './record.mjs';
import { lengthenRecord } from './Long record kit.mjs';
import { goOnWaiting } from '../lib/kept-waits.mjs';
import { gitStore } from '../lib/record/adapters/store/git.mjs';
import { act } from '../lib/record/use-cases/act.mjs';
import { settled, standingAfter } from '../lib/record/use-cases/standing.mjs';
import { ACTS } from '../lib/record/domain/gate.mjs';
import { cardKept } from '../lib/record/domain/cards.mjs';
import { changeKept, pruningKept } from '../lib/record/domain/changes.mjs';
import { NOT_WRITTEN } from '../lib/record/domain/kinds.mjs';
import { cardOfMerge } from '../lib/record/domain/put-offs.mjs';
import { GONE_SETTINGS, isOfMachine } from '../lib/record/domain/settings.mjs';
import { changesBetween, readBoard, readThing, writeBoard as writeAsItStands } from '../lib/record/domain/board.mjs';

const byKey = (map) => new Map([...map].sort(([a], [b]) => (a < b ? -1 : 1)));
const inOrder = (set) => new Set([...set].sort());

// Worked out again from what is written, so it has to come out the same too. Each is only ever asked for one key, so the order of their keys is no part of them.
const WORKED_OUT = { endedRuns: inOrder, travelling: inOrder, bringing: inOrder, runIdx: ({ probe, check, batch }) => ({ probe: byKey(probe), check: byKey(check), batch: byKey(batch) }), siftIdx: byKey };

const nested = (x) => (x instanceof Map ? byKey(new Map([...x].map(([key, inner]) => [key, nested(inner)]))) : x);

// Kept in a file for each name, or worked out: asked for by their key too, and one that holds nothing is one that is missing. A requirement that had others
// under it once is asked about like one that has.
const filled = (map) => byKey(new Map([...map].filter(([, value]) => value.size ?? value.length)));
// the criteria of a dropped requirement wait for nothing until it is brought back
const standing = (slots, board) => slots.filter((slot) => board.cards.get(slot.req).mark !== 'dropped').sort((a, b) => (`${a.req} ${a.c.text}` < `${b.req} ${b.c.text}` ? -1 : 1));
const BY_NAME = {
  releases: byKey,
  sources: byKey,
  cis: byKey,
  lasts: (lasts) => ({ ...lasts, redCi: byKey(lasts.redCi), known: byKey(lasts.known) }),
  proofs: (p, board) => ({ ...p, last: byKey(p.last), whole: byKey(p.whole), tests: nested(p.tests), waiting: filled(new Map([...p.waiting].map(([id, slots]) => [id, standing(slots, board)]))), hears: new Map([...filled(p.hears)].map(([check, ids]) => [check, inOrder(ids)])), defects: byKey(p.defects), parents: inOrder([...p.parents].filter((id) => p.requirements.some((req) => req.from_cards.includes(id)))), requirements: p.requirements.map((req) => req.id).sort() }),
};

// What a file says in fields of the record's own comes back as the same thing in new objects: a field that holds nothing is one that is missing, and nobody asks
// for the order of the fields.
function bare(x) {
  if (x instanceof Map) return new Map([...x].map(([key, value]) => [key, bare(value)]));
  if (Array.isArray(x)) return x.map(bare);
  if (x === null || typeof x !== 'object' || x instanceof Set) return x;
  return Object.fromEntries(Object.entries(x).filter(([, value]) => value != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => [key, bare(value)]));
}
// the settings of the board stand before those of the machine; among each their order says which check is the first
const byHome = (raw) => new Map(Object.entries(raw).filter(([key]) => !GONE_SETTINGS.includes(key)).sort(([a], [b]) => isOfMachine(a) - isOfMachine(b)).map(([key, one]) => [key, bare(one)]));
const TOLD = { decisions: bare, questions: bare, duties: bare, dups: bare, series: bare, init: bare, cfgRaw: byHome, laters: (map) => bare(byKey(map)), waits: (map) => bare(byKey(map)) };

const ended = (keptOf) => (map, board) => new Map([...map].map(([id, thing]) => [id, keptOf(thing, board)]));
// what stood beside a thing that ended went with its file: the texts of a matter, and that it was put off
const hasEnded = {
  task: (board, id) => !!board.cards.get(id) && !!cardKept(board.cards.get(id), board).ended,
  change: (board, id) => !!board.changes.get(id) && !!changeKept(board.changes.get(id), board).over,
};
const textStands = (board, id) => !hasEnded.task(board, board.duties.get(id)?.card);
const putOffStands = (board, key) => {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  return !(kind === 'merge' ? hasEnded.task(board, cardOfMerge(board, key)) : hasEnded[kind]?.(board, id));
};
const lastOf = (nos) => Math.max(0, ...[...nos.keys()].filter(Number.isInteger));
const STANDING = {
  duties: (map, board) => bare(new Map([...map].filter(([id]) => textStands(board, id)))),
  laters: (map, board) => TOLD.laters(new Map([...map].filter(([key]) => putOffStands(board, key)))),
  nos: (nos, board) => ({ ...nos, duty: { of: new Map([...nos.duty].filter(([, id]) => id !== null && board.duties.has(id) && textStands(board, id))), last: lastOf(nos.duty) } }),
};
const asKept = { ...WORKED_OUT, ...BY_NAME, ...TOLD, ...STANDING, cards: ended(cardKept), changes: ended(changeKept), prunings: ended(pruningKept) };

const shown = (value) => (typeof value === 'object' && value !== null ? value.constructor?.name ?? 'object' : JSON.stringify(value) ?? String(value));

// A card is told field by field, each only where somebody did something to it, so a field that is null is one it has not, and their order is no part of it.
const TOLD_BY_FIELD = new Set(['card', 'change', 'pruning']);
const whatItHas = (thing) => Object.entries(thing).filter(([, value]) => value !== null && value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));

// Where two parts differ, no more than most places: another value, another order of a map, a set or the fields of an object, and one object in two places where
// the other board has two. An object that is frozen cannot change, so for it copies are the same.
function compare(got, want, at, { pairs, found, most, told = false }) {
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
  const byField = told || TOLD_BY_FIELD.has(got.kind_);
  const entries = (value) => (value instanceof Map ? [...value] : value instanceof Set ? [...value].map((item, i) => [i, item]) : byField && !Array.isArray(value) ? whatItHas(value) : Object.entries(value));
  const [a, b] = [entries(got), entries(want)];
  const first = a.findIndex(([key], i) => key !== b[i]?.[0]);
  const other = first < 0 && a.length !== b.length ? a.length : first;
  if (other >= 0) {
    found.push(`${at}: ${a.length} entries with ${String(a[other]?.[0])} at ${other}, and not ${b.length} with ${String(b[other]?.[0])}`);
    return;
  }
  a.forEach(([key, value], i) => compare(value, b[i][1], `${at} > ${String(key)}`, { pairs, found, most, told: byField }));
}

const partsOf = (board) => Object.keys(board).filter((part) => !Object.hasOwn(NOT_WRITTEN, part) || Object.hasOwn(WORKED_OUT, part));

// { parts: how many were compared, found: the places that differ, by part }
export function differences(got, want, most = 5) {
  const pairs = new Map();
  const parts = [...new Set([...partsOf(got), ...partsOf(want)])];
  const found = parts.flatMap((part) => {
    const here = [];
    const [a, b] = [got, want].map((board) => (asKept[part] ?? ((value) => value))(board[part], board));
    compare(a, b, part, { pairs, found: here, most, told: part === 'cards' || part === 'changes' });
    return here;
  });
  if (got.config.raw !== got.cfgRaw || got.config.history !== got.cfgHistory) found.push('config: its settings are not those of the board');
  return { parts: parts.length, found };
}

// a test does not go on with a board that holds something the gate does not know, though a command would
const throwing = (what) => { throw new Error(`the board cannot be written: ${what}`); };
export const writeBoard = (board, wholes = null) => writeAsItStands(board, throwing, wholes);

// what a board asks of its history where no store holds one: the things that ended, each as it stood in the last file it had
const historyOf = (wholes) => ({
  acts: () => [],
  brought: new Map(),
  whole(thing, board) {
    const name = [...wholes.keys()].findLast((file) => file.endsWith('.json') && JSON.parse(wholes.get(file)).id === thing.id);
    return readThing(name, wholes.get(name), board);
  },
});

// a store hands the files over in the order of their names, not in that of the board
const byName = (files) => new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
export const readFiles = ({ shared, own }) => readBoard({ shared: byName(shared), own: byName(own) }, new Board());
export function writtenAndRead(board, wholes = new Map()) {
  const read = readFiles(writeBoard(board, wholes));
  read.past = historyOf(wholes);
  return read;
}

const LEADS = 'Shop • Lead';
const taken = (board, acts) => goOnWaiting(board, structuredClone(acts), LEADS);

// what the store of a record keeps of the files that went, for boards that no store holds
function pastInMemory() {
  const [texts, said] = [new Map(), []];
  return {
    ...historyOf(texts),
    gone: () => said,
    textOf: (file) => texts.get(file) ?? null,
    keep({ first, standing, gone }) {
      if (gone) said.push(gone);
      for (const [file, text] of first.shared) {
        if (standing.shared.has(file)) continue;
        texts.delete(file);
        texts.set(file, text);
      }
    },
  };
}

// the first files that read otherwise in the two, with what they say
function otherFiles(got, want, most = 5) {
  const names = [...new Set([...got.keys(), ...want.keys()])].filter((name) => got.get(name) !== want.get(name));
  return names.slice(0, most).map((name) => {
    const [a, b] = [got, want].map((files) => files.get(name)?.split('\n') ?? ['no such file']);
    const at = a.findIndex((line, i) => line !== b[i]);
    return `${name}: ${a[at]?.slice(0, 300)} and not ${b[at]?.slice(0, 300)}`;
  });
}

// The acts of a record on two boards. One takes them in as they come, and is written whole after each of the cuts: read back, it has to be in every part the board
// that was written. The other goes on each time from what the record keeps of it, from which what ended has gone: its files have to say what the record keeps of
// the first. cuts are counts of acts, in order; what comes back is where the two differ, at the first cut or end that shows it.
export function goneOnFrom(events, cuts) {
  const plain = fold([]);
  const past = pastInMemory();
  const boardWithPast = (files) => Object.assign(readFiles(files), { past });
  const hands = { boardOf: boardWithPast, goOn: taken, past, unknown: throwing };
  let files = settled(fold([]), { unknown: throwing }).standing;
  let next = fold([]);
  let from = 0;
  for (const to of [...cuts, events.length]) {
    const more = events.slice(from, to);
    // each board gets acts of its own, since it keeps parts of them
    taken(plain, more);
    const whole = settled(plain, { unknown: throwing });
    const kept = standingAfter(hands, files, more, next ?? undefined);
    past.keep(kept);
    const read = boardWithPast(whole.kept);
    const { found } = differences(read, plain);
    if (found.length) return found.map((one) => `read back after ${to} acts: ${one}`);
    if (otherFiles(kept.standing.shared, whole.standing.shared).length || otherFiles(kept.standing.own, whole.standing.own).length) {
      const [got, want] = [kept, whole].map(({ standing }) => readFiles(standing));
      const apart = differences(got, want).found;
      if (apart.length) return apart.map((one) => `after ${to} acts, gone on from ${from}: ${one}`);
    }
    files = kept.standing;
    next = whole.gone ? null : read;
    from = to;
  }
  return [];
}

// what lies in the store of a trial board: { file: what it holds }, but for the lists, of its newest state, or of the state before its last write, and what its last writes say
export function keptBy(e) {
  const store = gitStore(path.join(e.dir, '.minions', 'record'));
  const lines = store.lines(null);
  const at = (tip) => Object.fromEntries([...store.read(tip).files].filter(([name]) => name.endsWith('.json')).map(([name, text]) => [name, JSON.parse(text)]));
  return { files: at(), lines: lines.map((line) => line.act), first: () => at(lines.findLast((line) => !line.second).tip) };
}

// the files every machine gets after each of these acts, before what ended has gone from them
export function settledAfterEach(acts) {
  const board = fold([]);
  return acts.map((one) => settled(taken(board, [one]), { unknown: throwing }).first.shared);
}

// the same files when all the acts are taken in one go, as a machine does that wrote them away from the shared record
export const settledInOneGo = (acts) => settled(taken(fold([]), acts), { unknown: throwing }).first.shared;

export const actsIn = (e) => structuredClone(actsOf(e.dir));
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

// The acts of a board with the lead told of each answer of his, soon or later, which the machine that delivers it writes and no command of a person does.
export function heardByLead(events, roll) {
  const line = [...events];
  events.filter((x) => x.do === 'answer' && x.take).forEach((x, i) => {
    const from = line.indexOf(x) + 1;
    // the rules an answer makes are written with it, so nobody hears it before they are there
    const at = Math.max(from + roll(Math.min(8, line.length - from + 1)), line.findLastIndex((y) => y.answers === x.question) + 1);
    line.splice(at, 0, { do: 'answer.taken', id: `told.${i + 1}`, at: x.at, by: 'engine', question: x.question, answer: x.id, thread: 'told' });
  });
  return line.map((x, i) => ({ ...x, n: i + 1 }));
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

const MAKES_OWN = { 'batch.open': 'w', run: 'R', 'review.open': 'r', 'agent.start': 'A', 'lead.open': 'L' };
const APART = 7_000_000;
// the names the tool gives after such a number, whole or in what a rule accepts
const GIVEN_NAME = /^(by:)?([wrAL])(\d+)((?:-\d+)?)$/;
const NAMES_IN = ['by', 'worker', 'reviewer', 'carrier', 'agent', 'accepts'];
const PLACES_IN = ['pid', 'thread', 'log', 'worktree', 'path'];

// The same acts, where whatever only one machine knows can be told by its text: the number of each batch, run, review, agent and call of a lead, the names
// made from them, and each process, thread, log and folder hold a number 7000xxx or 7500xxx, which nothing else on the board has.
export function numberedApart(acts) {
  let places = 0;
  const seen = new Map();
  const marked = (key, value) => {
    const name = `${key} ${value}`;
    if (!seen.has(name)) seen.set(name, APART + 500_000 + (places += 1));
    return key === 'pid' ? seen.get(name) : `${key}-${seen.get(name)}`;
  };
  return structuredClone(acts).map((e) => {
    if (Object.hasOwn(MAKES_OWN, e.do) && Number.isInteger(e.no)) e.no += APART;
    for (const key of NAMES_IN) if (typeof e[key] === 'string') e[key] = e[key].replace(GIVEN_NAME, (_, by = '', letter, no, more) => `${by}${letter}${Number(no) + APART}${more}`);
    for (const key of PLACES_IN) if (e[key] != null && (key !== 'path' || e.do === 'visit.checkout')) e[key] = marked(key, e[key]);
    return e;
  });
}

// The places in the files every machine gets that hold something only one machine has, wherever it stands in a text; board: folded from numberedApart
export function namesInShared(board, { shared }) {
  const ids = ['batches', 'runs', 'reviews', 'agents', 'leads'].flatMap((part) => [...board[part].keys()]);
  const looked = new RegExp(`.{0,40}(?:(?<!\\d)7[05]00\\d{3}(?!\\d)${ids.map((id) => `|(?<![\\w-])${id.replaceAll('.', '\\.')}(?!\\d)`).join('')})`, 'g');
  // the hash of a commit may hold such digits too
  return [...shared].flatMap(([name, text]) => [...text.replace(/\b[0-9a-f]{40}\b/g, 'commit').matchAll(looked)].map((m) => `${name}: ${m[0]}`));
}

// the acts that change a board and that the gate to what every machine gets does not know
export const unlistedActs = () => HANDLED.filter((kind) => !ACTS.has(kind));

// The acts of a board and after them one more, of the owner's: the last one of this kind said again by him, or for a kind that is not among them one that names
// everything such an act may name; ofWork: whether the kind is about the work of one machine
export function saidByHim(acts, kind, ofWork) {
  const said = acts.findLast((e) => e.do === kind);
  const one = (part) => acts.findLast((e) => e.do === part)?.id ?? null;
  const [batch, review, run, agent, lead, card, question] = ['batch.open', 'review.open', 'run', 'agent.start', 'lead.open', 'card.add', 'question'].map(one);
  const names = { batch, review, run, agent, lead, card, cards: [card], question, items: [`merge:${batch}`], until: { day: '2999-01-01' }, ref: batch, finding: `${review}:0`, machine: 'attic', tests: [], rank: 1, set: {}, text: 'so', title: 'so', what: 'so', tag: 'spring', key: 'checks.slow.cmd', value: 'exit 0', priority: 1, index: 0, criterion: 0, no: 90, commit: 'd'.repeat(40), goal: 'a shop', runner: 'cmd', repo: 'shop', role: 'worker', answer: 'none', gate: 'nightly', version: '1.0.0', on: question, of: 'none', read: 1, pick: 1 };
  const places = { pid: 51, thread: 'told', log: 'kept', worktree: '/w', path: '/w' };
  // the only ref that names a card of a tracker and no thing of the board
  if (kind === 'ref.state') names.ref = 'SHOP-1';
  const { n, at } = acts.at(-1);
  return [...acts, { ...(said ?? { ...names, ...(ofWork ? places : {}) }), do: kind, id: 'attic.said.1', n: n + 1, at, by: 'owner', via: 'lead', words: 'yes' }];
}

// A board where the review of what landed looks at a page that a requirement asks somebody to see, a pull request was put off by the owner, he started an agent
// again, a rule takes in what one worker files, that worker's agent asked him, and his answer went to a thread.
export function lookedAtInReview() {
  const at = '2026-12-20T10:00:00Z';
  const [from, to, tip] = ['a', 'b', 'c'].map((x) => x.repeat(40));
  const owner = { by: 'owner', via: 'lead', words: 'yes' };
  const card = { do: 'card.add', tags: [], after: [], caused_by: [] };
  const page = { requirements: [{ requirement: 'm.3', text: 3, tense: 'builds' }], changes: [], commits: [tip], tests: [] };
  return [
    { ...owner, do: 'init', goal: 'a shop', target: 'main', mode: 'local', loop: 'shop', commit: from, standing: true },
    { ...owner, ...card, no: 1, title: 'the shop', plain: 'It sells.', criteria: [], kind: 'requirement', rank: 1 },
    { ...owner, ...card, no: 2, title: 'the page', plain: 'It shows the shop.', criteria: [{ text: 'reads well', by: 'see' }], kind: 'requirement', from_cards: ['m.2'], rank: 2 },
    { ...owner, ...card, no: 3, brings: [{ ref: 'm.3', criteria: [1] }], kind: 'task', from_cards: ['m.3'], rank: 3 },
    { by: 'lead', do: 'batch.open', no: 1, cards: ['m.4'], worker: 'w1', repo: 'shop', branch: 'page', base: from, worktree: '/w/page' },
    { by: 'w1', do: 'batch.report', batch: 'm.5', carrier: 'w1', tip, cards: { 'm.4': { state: 'done' } }, commits: { 'm.4': [tip] } },
    { ...owner, do: 'later', items: ['merge:m.5'], until: { day: '2999-01-01' } },
    { by: 'engine', do: 'agent.start', no: 1, role: 'worker', ref: 'm.5', runner: 'cmd', pid: 41, attempt: 1 },
    { ...owner, do: 'agent.resume', agent: 'm.8', pid: 42, thread: 'first', again: true },
    { ...owner, do: 'decision', no: 1, text: 'what it files goes in', scope: ['all'], accepts: 'by:w1' },
    { by: 'A1', do: 'question', no: 1, text: 'blue or red?', to: 'owner', blocks: [], card: 'm.4' },
    { ...owner, do: 'answer', question: 'm.11', text: 'blue', take: true },
    { by: 'lead', do: 'answer.taken', question: 'm.11', answer: 'm.12', thread: 'second' },
    { by: 'w1', do: 'batch.landing', batch: 'm.5', commit: to, from },
    { by: 'w1', do: 'batch.land', batch: 'm.5', commit: to, depth: 3, auto: true, protect: [], lines: 1, req: 'checkpoint', from, commits: { 'm.4': [tip] }, stood: {}, served: { 'm.4': page }, files: ['page.txt'] },
    { by: 'lead', do: 'review.open', no: 1, kind: 'debt', repo: 'shop', from, to, reviewer: 'r1', worktree: '/w/review', round: 1 },
    { by: 'r1', do: 'review.verdict', review: 'm.16', verdict: 'approve', findings: [], drift: [], entries: true },
    { by: 'lead', do: 'run', no: 1, check: 'fast', cmd: 'exit 0', repo: 'shop', where: 'batch', batch: 'm.5', commit: to, state: 'running', pid: 43, log: 'kept' },
  ].map((e, i) => ({ id: `m.${i + 1}`, n: i + 1, at, ...e }));
}

// A board that has something in every field a question, a rule, a text that goes out, a tag and the board itself may have, in no order that commands would make.
export function withEveryField() {
  const at = '2026-12-20T11:00:00Z';
  const his = { by: 'owner', via: 'lead', words: 'yes' };
  const text = { text: 'it is ready', place: 'the chat', to: 'alice' };
  const more = [
    { ...his, do: 'share', loop: 'shop' },
    { by: 'lead', do: 'door.start', commit: 'd'.repeat(40) },
    { ...his, do: 'duty', no: 1, card: 'm.4', ...text },
    { by: 'lead', do: 'duty', no: 2, system: 'tracker', moment: 'done', ref: 'SHOP-1', text: 'SHOP-1 is done', line: 'm.19', cards: ['m.4'] },
    { by: 'lead', do: 'duty.done', duty: 'm.22', note: 'told' },
    { ...his, do: 'tag', tag: 'spring', title: 'Spring', criteria: [{ text: 'it is warm', by: 'see' }], parent: 'year', window: '09:00-17:00' },
    { ...his, do: 'tag', tag: 'spring', state: 'parked', why: 'not now' },
    { by: 'lead', do: 'question', no: 2, text: 'how wide?', to: 'lead', blocks: ['m.4'], options: [{ choice: 'wide', act: { do: 'accept', cards: ['m.4'] } }, { choice: 'narrow' }] },
    { ...his, do: 'answer', question: 'm.26', text: 'as you like', said: { person: 'alice', at, print: '1:00' } },
    { ...his, do: 'later', items: ['task:m.4', 'q:m.11'], until: { day: '2999-01-01' } },
    { by: 'lead', do: 'pause' },
    { by: 'lead', do: 'close', summary: 'done' },
    { ...his, do: 'card.add', no: 4, title: 'pay the bill', plain: 'The bill is paid.', criteria: [], kind: 'task', for: 'owner', tags: [], after: [], caused_by: [], rank: 4 },
    { ...his, do: 'answer.words', on: 'm.31', words: 'paid half of it', said: { person: 'alice', at, print: '1:01' }, take: true },
    { by: 'lead', do: 'question', no: 3, text: 'how high?', to: 'owner', blocks: ['m.4'], options: [{ choice: 'high' }, { choice: 'low' }] },
    { ...his, do: 'answer.words', on: 'm.33', words: 'low, I think', pick: 2, take: true },
    { by: 'lead', do: 'answer.taken', question: 'm.33', answer: 'm.34' },
  ].map((e, i) => ({ id: `m.${i + 19}`, n: i + 19, at, ...e }));
  const board = taken(fold([]), [...lookedAtInReview(), ...more]);
  const [question, answered] = [board.questions.get('m.11'), board.questions.get('m.26')];
  const clone = { no: 7, first: 1, alias: 'garret-1', dup: true, numbered: { n: 30, at } };
  Object.assign(question, clone, {
    refs: ['SHOP-1'], tags: ['spring'], series: 'spring', to: 'outside', who: 'alice', finished: true, lead: 'm.8', review: 'm.16', about: 'm.5', detail: 'it is red', remark: { batch: 'm.5', url: 'https://example.ts.net/1' }, read: 'm.4',
    refused: 1, unclear: ['wide'], withdrawn: { why: 'settled', by: 'lead', n: 30, at }, rewrites: 'm.26', passed: [{ id: 'm.26', same: 1 }], waits: 'option', meanwhile: 1, default: 'wide', allowed: 'go on',
  });
  Object.assign(answered.answer, { who: 'alice', heldThen: true, points: 'm.11', rewritten: 'm.11', relayed: 'm.11', refused: 'it is done', spoken: { ...board.spoken.get('m.33'), said: { person: 'alice', at, print: '1:02' } }, read: 1, pick: 1, taken: { at } });
  Object.assign(question.answer, { settled: true, over: true, owes: ['tick', 'undo'], filed: true, spoken: board.spoken.get('m.33'), read: ['m.10'] });
  board.waits.get(question.id).again = at;
  Object.assign(board.series.get('spring'), { reopened: at, owedAt: at, askedUntil: at });
  Object.assign(board.decisions.get('m.10'), { ...clone, until: 'm.4', over: ['m.10'], replaces: ['m.10'], about: 'm.4', overturns: 'm.10', change: 'm.10', pending: 'm.10', boundary: true, meets: 'card', imported: 'R1', inForceN: 31, quotes: [{ ref: 'SHOP-1', lines: [1], text: ['wide'] }], ended: { by: 'm.10', n: 31 } });
  Object.assign(board.duties.get('m.21'), { ...clone, agreed: { by: 'owner', words: 'yes', n: 32, at }, out: { at, where: 'the chat' }, edited: at, anew: at });
  board.cards.get('m.31').anew = at;
  board.spoken.set('m.21', board.spoken.get('m.31'));
  // the card has landed, so what stands beside it is in the write before its file goes
  return settled(board, { unknown: throwing }).first.shared;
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

// the board as the record keeps it after each of these acts, once what ended has gone from it
export function standingAfterEach(acts) {
  const past = pastInMemory();
  const boardWithPast = (files) => Object.assign(readFiles(files), { past });
  const hands = { boardOf: boardWithPast, goOn: taken, past, unknown: throwing };
  let files = settled(fold([]), { unknown: throwing }).standing;
  return acts.map((one) => {
    const kept = standingAfter(hands, files, [one]);
    past.keep(kept);
    files = kept.standing;
    return () => boardWithPast(kept.standing);
  });
}
