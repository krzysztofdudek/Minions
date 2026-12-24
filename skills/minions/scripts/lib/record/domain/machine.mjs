// What one machine keeps for its own work, and never sends: its batches, runs, reviews and agents, and the calls of a lead.
//
//   work/1322.json              an open batch with everything it needs to go on: its fields, "its reviews" and "its agents"
//   work/V7.json, work/A3.json  what is still at work with no open batch: a review that was not given or whose finding still stands somewhere, an agent that runs
//   work/R9.json                a run that still speaks: how a check stands on the target is read from it with its tests
//   log/2026-12-20/R12.json     what is only history, a file for each run, review, agent, call of a lead and ended batch, under the day it became that
//   log/2026-12-20/B1322 report 1.json, V7 verdict.json    of a batch or a review: the texts that nothing it still has to do asks for
//
// The log may go at any time, a day of it or all: what lies in work/ names nothing there that it cannot do without. So the file of an open batch holds the whole
// last report, of an earlier one what a landing or a review still reads, and of a verdict all but the findings nobody confirmed and what it did not look at.
// A thing whose number another has too, or that waits for its number, is named with its id.
import { idsOf, labelsOf } from './labels.mjs';
import { before, inOneLine, inOrder, plain } from './shapes.mjs';

// Every field a thing may have. One that is not here is written all the same and told to whoever writes the board, which in the tests is an error, so nothing
// lies in these files for long that nobody described.
const MADE = ['id', 'kind_', 'no', 'first', 'n', 'at', 'by', 'words', 'via'];
const FIELDS = {
  batches: [
    'state', 'cards', 'active', 'joined', 'left', 'prior', 'brought', 'result', 'area', 'repo', 'branch', 'base', 'on', 'onTip', 'tip', 'worktree', 'machine', 'here', 'own', 'snapshot', 'copyOf', 'bring', 'adopted',
    'worker', 'workers', 'model', 'carrier', 'stands', 'built', 'reports', 'links', 'marks', 'fails', 'backs', 'lastBack', 'takeovers', 'tally', 'markersFine', 'reviews', 'verdicts', 'coveredBy',
    'landing', 'busy', 'remote', 'green', 'pr', 'looks', 'wakes', 'blind', 'landed', 'reverting', 'reverted', 'cancelled', 'kept', 'sweep', 'lastEventN', 'lastEventAt',
  ],
  reviews: ['kind', 'batch', 'repo', 'from', 'to', 'paths', 'folder', 'area', 'reviewer', 'model', 'worktree', 'borrowed', 'round', 'passed', 'merged', 'verdict', 'covered', 'looks', 'code', 'codeBy', 'opener', 'taken', 'flags', 'machine', 'finding', 'why'],
  runs: [
    'check', 'cmd', 'repo', 'where', 'batch', 'group', 'review', 'probe', 'commit', 'depth', 'lacks', 'dirty', 'state', 'exit', 'secs', 'tail', 'not_covered', 'pid', 'expect', 'flaky', 'refused', 'detached', 'endCommit',
    'log', 'failing', 'machine', 'configured', 'asked', 'began', 'tests', 'tests_note', 'ciBranch', 'endN', 'endAt', 'failedLanding',
  ],
  agents: ['role', 'ref', 'runner', 'model', 'pid', 'attempt', 'state', 'exit', 'secs', 'usage', 'key', 'machine', 'seen', 'checkout', 'limit', 'gap', 'endAt', 'endN', 'thread', 'resumes', 'resumedN', 'told', 'gone'],
  leads: ['situation', 'ref', 'entry', 'key', 'cards', 'sentences', 'state', 'note', 'outcome', 'closedAt', 'closedN'],
};

// The rules and the questions that a batch was built under and an agent has met are named by their labels, so one that has gone still has the name a person knows.
const mapped = (value, turn) => Object.fromEntries(Object.entries(value).map(([key, one]) => [key, turn(one)]));
const named = (turn) => ({
  write: (value, thing, { spell, place }, board) => spell(plain(turn(value, (ids) => labelsOf(board, ids))), place),
  read: (held, thing, board) => turn(held, (labels) => idsOf(board, labels)),
});
const FORMS = {
  batches: { built: named((built, names) => mapped(built, names)) },
  agents: { seen: named((seen, names) => mapped(seen, ({ rules, criteria }) => ({ rules: names(rules), criteria }))) },
};

const LETTER = { batches: 'B', runs: 'R', reviews: 'V', agents: 'A', leads: 'L' };
const OPEN = new Set(['open', 'reported', 'back']);
const ITS = { reviews: 'its reviews', agents: 'its agents' };

// the texts of a report that nobody asks of an earlier one once a later one is there
const PAST = ['not_covered', 'test_rewrites', 'disputes', 'ruling', 'placed', 'accounts', 'renames', 'edits'];
// and those nobody asks of any once the batch has ended
const DONE = [...PAST, 'cards', 'probe_twins', 'commits', 'message'];
const UNCONFIRMED = { title: '', confirmed: false };

const DAY = /^\d{4}-\d\d-\d\d(?=T|$)/;
const dayOf = (at) => String(at).match(DAY)?.[0] ?? 'undated';

const isEmpty = (value) => value === null || value === '' || (typeof value === 'object' && Object.keys(value).length === 0);
const blank = (value) => (Array.isArray(value) ? [] : typeof value === 'object' ? {} : null);

const endedAt = {
  batches: (x) => (x.reverted ?? x.landed ?? x.cancelled ?? x).at,
  runs: (x) => x.at,
  reviews: (x) => (x.verdict ?? x).at,
  agents: (x) => x.endAt ?? x.at,
  leads: (x) => x.closedAt ?? x.at,
};

// Where each thing of this machine lies, worked out once for a board: { batch } inside the file of that open batch, { file } in one of its own.
export function placesOf(board) {
  const isOpen = (batch) => !!batch && OPEN.has(batch.state);
  const names = new Map();
  for (const part of Object.keys(LETTER)) {
    const taken = new Set();
    for (const thing of board[part].values()) {
      const own = Number.isInteger(thing.no) && !taken.has(thing.no);
      taken.add(thing.no);
      names.set(thing, own ? { own, name: `${LETTER[part]}${thing.no}` } : { own, name: `${LETTER[part]} ${encodeURIComponent(thing.id)}` });
    }
  }
  // the reviews whose findings still have to be mended, on an open batch or by the batch that takes the card next
  const asked = new Set();
  const ask = (key) => asked.add(key.slice(0, key.lastIndexOf(':')));
  for (const batch of board.batches.values()) if (isOpen(batch)) for (const x of batch.tally.mends) if (!x.end) ask(x.key);
  for (const list of board.cardFindings.values()) for (const x of list) if (!board.endedFindings.has(x.key)) ask(x.key);

  // The last verdict of each check on the target and the one before it, each with the last before it that lists tests: what is red there now, and what the next
  // run is compared with. And the red run an open defect was filed from, which says since when the check is known red.
  const speaks = new Set();
  const asks = new Map([...board.lasts.results.values()].flat().filter((r) => !r.probe).map(({ check, repo }) => [JSON.stringify([check, repo]), [check, repo ?? null]]));
  for (const [check, repo] of asks.values()) {
    const now = board.verdictOnTarget(check, repo);
    if (!now) continue;
    const all = board.verdictsOf(check, repo);
    const older = all.filter((r) => r.n < now.n);
    for (const run of [now, ...[all, older].flatMap((list) => [list[0], list.find((r) => r.tests?.length)])]) if (run) speaks.add(run.id);
  }
  for (const card of board.cards.values()) if (card.redTest && card.from && !card.landed && !card.done && card.mark !== 'dropped') speaks.add(card.from);

  const batchOf = {
    batches: (x) => x,
    runs: () => null,
    reviews: (x) => board.batches.get(x.batch),
    agents: (x) => board.batches.get(x.ref) ?? board.batches.get(board.reviews.get(x.ref)?.batch),
    leads: () => null,
  };
  const atWork = {
    batches: () => false,
    runs: (x) => x.state === 'done' && speaks.has(x.id),
    reviews: (x) => !x.verdict || asked.has(x.id),
    agents: (x) => x.state === 'running',
    leads: (x) => x.state === 'open',
  };
  const workFile = (batch) => (names.get(batch).own ? `work/${batch.no}.json` : `work/${names.get(batch).name}.json`);
  return {
    of(part, thing) {
      const batch = batchOf[part](thing);
      if (isOpen(batch)) return { work: true, file: workFile(batch), its: ITS[part] ?? null };
      const { name } = names.get(thing);
      if (atWork[part](thing)) return { work: true, file: `work/${name}.json`, its: null };
      return { work: false, file: `log/${dayOf(endedAt[part](thing))}/${name}.json`, its: null };
    },
    name: (thing) => names.get(thing).name,
  };
}

// The texts of a thing that lie in the log beside it: which, under what name, in which file, and what stands for each when the log is gone.
const LOGGED = {
  batches(batch, open, name) {
    const days = batch.reports.map((_, i) => dayOf(batch.reports[i + 1]?.at ?? endedAt.batches(batch)));
    return ([list, i, field, more], value) => {
      if (list !== 'reports' || field === undefined || more !== undefined || (open && i === batch.reports.length - 1)) return null;
      return (open ? PAST : DONE).includes(field) && !isEmpty(value) ? { file: `log/${days[i]}/${name} report ${i + 1}.json`, instead: blank(value) } : null;
    };
  },
  reviews(review, atWork, name) {
    if (!atWork || !review.verdict) return null;
    const file = `log/${dayOf(review.verdict.at)}/${name} verdict.json`;
    return ([part, field, i, more], value) => {
      if (part !== 'verdict' || more !== undefined) return null;
      if (field === 'not_covered' && i === undefined && !isEmpty(value)) return { file, instead: null };
      return field === 'findings' && i !== undefined && !value.confirmed ? { file, instead: UNCONFIRMED } : null;
    };
  },
};

const BATCH_FILE = /^work\/(?:\d+|B [^/]+)\.json$/;
const TEXTS = /^log\/[^/]+\/(?:B.* report \d+|V.* verdict)\.json$/;
const fileOf = (part) => new RegExp(`^(?:work|log/[^/]+)/${LETTER[part]}(?:\\d+| [^/]+)\\.json$`);

// the texts that lie in the log, by their names, from the files of this machine
export const isTexts = (name) => TEXTS.test(name);

// The shape of one part of what a machine keeps: pieces of files, as in shapes.mjs, once for work/ and once for the log.
function things(part) {
  const mine = fileOf(part);
  const known = new Set([...MADE, ...FIELDS[part]]);
  const takes = (name) => !TEXTS.test(name) && (mine.test(name) || (part in { batches: 1, ...ITS } && BATCH_FILE.test(name)));
  return {
    folder: true,
    takes,
    write({ part: name, place }, map, { fields }, { places, work, unknown, board }) {
      const lists = new Map();
      const pieces = [];
      for (const [id, thing] of inOrder({ part: name }, map)) {
        const to = places.of(part, thing);
        if (to.work !== work) continue;
        const odd = Object.keys(thing).filter((key) => !known.has(key));
        if (odd.length) unknown(`${part} > ${id} has ${odd.join(', ')}, which the list of its fields does not name`);
        const texts = [];
        const which = LOGGED[part]?.(thing, to.work, places.name(thing));
        const files = new Map();
        const inLog = which && ((path, value) => {
          const said = which(path, value);
          if (!said) return null;
          const text = [id, ...path].join('/');
          files.set(text, said.file);
          return { name: text, instead: said.instead };
        });
        const spelled = fields(thing, [...place, id], { forms: FORMS[part], board, inLog, toLog: (key, text) => texts.push([files.get(key), key, text]) });
        if (to.its) lists.set(to.file, [...lists.get(to.file) ?? [], inOneLine(spelled)]);
        else pieces.push(...spelled.map(([key, text]) => [to.file, key, text]));
        pieces.push(...texts);
      }
      return [...pieces, ...[...lists].map(([file, list]) => [file, ITS[part], `[\n${list.join(',\n')}\n]`])];
    },
    read(kind, files, { value, after }) {
      const found = [...files].flatMap(([name, content]) => {
        if (part === 'batches') return [Object.fromEntries(Object.entries(content).filter(([key]) => !Object.values(ITS).includes(key)))];
        return mine.test(name) ? [content] : content[ITS[part]] ?? [];
      });
      const all = found.map((thing) => value(thing)).sort(before);
      for (const [field, { read }] of Object.entries(FORMS[part] ?? {})) after((board) => { for (const thing of all) if (thing[field] != null) thing[field] = read(thing[field], thing, board); });
      return new Map(all.map((thing) => [thing.id, thing]));
    },
  };
}

export const THINGS = Object.fromEntries(Object.keys(LETTER).map((part) => [part, things(part)]));

// The files of the log, by their names, of the days that isPast(day) says are over. The runs of a batch that is still open stay with it, and so does
// what stays names by its id.
export function pastLog(names, board, { isPast, stays }) {
  const places = placesOf(board);
  const going = new Set(names.filter((name) => {
    const day = name.match(/^log\/([^/]+)\//)?.[1];
    return day !== undefined && DAY.test(day) && isPast(day);
  }));
  if (!going.size) return going;
  for (const part of Object.keys(LETTER)) {
    for (const thing of board[part].values()) if (stays.has(thing.id) || (part === 'runs' && OPEN.has(board.batches.get(thing.batch)?.state))) going.delete(places.of(part, thing).file);
  }
  return going;
}

// The numbers this machine gave to one part. Almost always they follow from the things, so only the last one is written: the next stands above it, also when
// the log with the thing it was given to is gone.
const given = (map) => {
  const nos = new Map();
  for (const thing of map.values()) if (!nos.has(thing.no)) nos.set(thing.no, thing.id);
  return nos;
};
const sameMap = (a, b) => {
  const other = [...b];
  return a.size === b.size && [...a].every(([key, value], i) => key === other[i][0] && value === other[i][1]);
};
const highest = (nos) => [...nos].reduce((last, one) => (Number.isInteger(one[0]) && !(last?.[0] > one[0]) ? one : last), null);

export const GIVEN = (part) => ({
  folder: false,
  write: ({ file, part: key, place }, nos, { spell }, { board }) => [[file, key, sameMap(nos, given(board[part])) ? `{"last":${JSON.stringify(highest(nos))}}` : `{"all":${spell(nos, place)}}`]],
  read({ part: key, file }, files, { value }, put, board) {
    const said = files.get(file)?.[key];
    if (!said) throw new Error(`the board cannot be read: ${file} holds no ${key}`);
    if (said.all) return value(said.all);
    const nos = given(board[part]);
    if (said.last && !nos.has(said.last[0])) nos.set(...said.last);
    return nos;
  },
});
