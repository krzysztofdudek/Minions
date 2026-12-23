// Whether an act still fits a shared board that others changed after its writer had read it. Each state is asked for the shared files of a board
// (board.mjs), and three of them tell it all: the one the writer saw, the newest one, and the newest one with the act on it.
//
//   files a thing, adds to a list or takes from it                    fits
//   changes a field that still reads as the writer saw it             fits, whatever else changed in the thing
//   changes a field that reads otherwise now                          a clash, with both texts
//   changes a thing that ended meanwhile, or is not there any more    a clash, with what ended it
//   must happen once (ONCE), and somebody was first                   a clash too, marked once
import { KINDS } from './kinds.mjs';

const MARK = '~';

// What every act stamps and what the board works out from the rest: two acts that meet only there do not meet.
const STAMP = /^(n|at|by|via|words|id|no|first|kind_)$|[a-z](N|At)$/;
const WORKED_OUT = new Set([
  'thing', 'agreed', 'said', 'standing', 'held', 'named', 'did', 'aside', 'whence', 'linked', 'untouched', 'reread', 'refs', 'proof', 'released', 'stuck', 'shelved', 'twinOf',
  'tickWhen', 'cut', 'cuts', 'classGiven', 'handedBack', 'demoted', 'numbered', 'was', 'ahead', 'readAgain', 'awaitsProof', 'account', 'touched', 'heldThen',
  // lists that only grow by one entry of an act
  'items', 'sees', 'verdicts', 'exhibits', 'returns', 'findings', 'passed', 'knocks', 'rewrites', 'outs', 'attached',
  // how a mark was given stands beside the mark
  'markBy', 'markWhy', 'markWords',
]);
const isFree = (key) => WORKED_OUT.has(key) || STAMP.test(key);

// The parts of the files shared by many fields that a person writes. Every other part there is worked out from the acts, whoever makes them.
const WRITTEN = { goal: 'the goal', closed: 'the board', paused: 'the pause', trace: 'the tracing', cfgRaw: 'the setting', series: 'the tag', laters: 'what is put off', owedLines: 'the line of a day', releases: 'the release' };

const FOLDERS = KINDS.filter(({ lies, shape }) => lies === 'shared' && shape.folder).map(({ file }) => `${file}/`);

const own = (value, key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined);

// One view of a value and of the marks of the spelling: its fields by their key, the texts of its items, or neither for a plain value.
function viewOf(value) {
  if (value === null || typeof value !== 'object') return {};
  if (Array.isArray(value)) return { items: value };
  const mark = value[MARK];
  if (!mark) return { fields: new Map(Object.entries(value)) };
  const [what, ...rest] = mark;
  if (what === 'map' || what === 'object') return { fields: new Map(rest) };
  return what === 'set' ? { items: rest } : {};
}

const isUndefined = (value) => value === undefined || own(value, MARK)?.[0] === 'undefined';
const textOf = (value) => (isUndefined(value) ? '' : JSON.stringify(value));
const same = (a, b) => textOf(a) === textOf(b);

// the places at which all three states differ in what a person wrote, each { place, was, now, wanted }
function differ(states, place, found) {
  const [seen, now, after] = states;
  if (same(seen, now) || same(now, after)) return;
  const views = states.map(viewOf);
  if (views.every(({ fields }) => fields)) {
    for (const key of new Set(views.flatMap(({ fields }) => [...fields.keys()]))) {
      if (!isFree(String(key))) differ(views.map(({ fields }) => fields.get(key)), [...place, key], found);
    }
    return;
  }
  if (views.every(({ items }) => items)) {
    const lists = views.map(({ items }) => items);
    const things = lists.every((items) => items.length === lists[0].length && items.every((item) => viewOf(item).fields));
    if (things) lists[0].forEach((_, i) => differ(lists.map((items) => items[i]), [...place, i], found));
    else if (undoes(lists)) found.push({ place, was: seen, now, wanted: after });
    return;
  }
  found.push({ place, was: seen, now, wanted: after });
}

// the first place that an act writes in a thing, whatever others did to it, as { place, now, wanted }, or null
function writes(now, after, place = []) {
  if (same(now, after)) return null;
  const [a, b] = [now, after].map(viewOf);
  if (!a.fields || !b.fields) return { place, now, wanted: after };
  for (const key of new Set([...a.fields.keys(), ...b.fields.keys()])) {
    const found = isFree(String(key)) ? null : writes(a.fields.get(key), b.fields.get(key), [...place, key]);
    if (found) return found;
  }
  return null;
}

// an item that came or went since the writer looked, and that the act takes off or puts back without knowing it
function undoes(lists) {
  const [seen, now, after] = lists.map((items) => new Set(items.map(textOf)));
  return [...new Set([...seen, ...now])].some((item) => seen.has(item) !== now.has(item) && now.has(item) !== after.has(item));
}

// What ended a thing, in a word, or null while it stands.
const ENDS = {
  card: (c) => (c.mark && c.mark !== 'open' ? c.mark : c.landed ? 'landed' : c.done ? 'done' : null),
  question: (q) => (q.answer ? 'answered' : q.withdrawn ? 'withdrawn' : null),
  decision: (d) => (d.ended ? 'ended' : null),
  probe: (p) => (p.retired ? 'retired' : null),
  duty: (d) => (d.state && d.state !== 'open' ? d.state : null),
  change: (c) => (c.dropped ? 'dropped' : c.applied ? 'applied' : c.inForce ? 'in force' : null),
  pruning: (p) => (p.dropped ? 'dropped' : p.lifted ? 'lifted' : null),
};
const endOf = (thing) => ENDS[thing.kind_]?.(thing) ?? null;

const TEXT = ['title', 'plain', 'why', 'criteria', 'doc', 'kind', 'result'];
const TAKEN = ['batch', 'carried'];
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

// What an act stands on without changing it, so that nothing else would show that it reads otherwise now: the things and their fields, no fields for how it ended.
const STANDS_ON = {
  answer: (e) => [[e.question]],
  withdraw: (e) => [[e.question]],
  'answer.taken': (e) => [[e.question, ['answer']]],
  'answer.act': (e) => [[e.question, ['answer']]],
  'card.accept': (e) => list(e.cards).map((id) => [id, TEXT]),
  'card.agree': (e) => list(e.cards).map((id) => [id, TEXT]),
  'card.carry': (e) => [[e.card, TAKEN]],
  'card.done': (e) => list(e.cards).map((id) => [id]),
  'card.mark': (e) => list(e.cards).map((id) => [id]),
  'card.return': (e) => [[e.card]],
  'batch.open': (e) => list(e.cards).map((id) => [id, TAKEN]),
  'batch.join': (e) => list(e.cards).map((id) => [id, TAKEN]),
  decision: (e) => list(e.replaces).map((id) => [id]),
  tick: (e) => list(e.cards ?? e.card).map((id) => [id, ['criteria']]),
  'change.agree': (e) => [[e.change, ['set', 'parts', 'cards']]],
  'change.apply': (e) => [[e.change]],
  'change.drop': (e) => [[e.change]],
  'prune.accept': (e) => list(e.prunings ?? e.pruning).map((id) => [id, ['on', 'branch', 'until', 'what', 'why']]),
  'duty.done': (e) => [[e.duty]],
  'duty.skip': (e) => [[e.duty]],
  'duty.agree': (e) => [[e.duty, ['text', 'place', 'to']]],
  'probe.retire': (e) => [[e.probe]],
};

// the thing an act is about, by the fields that name one
const ABOUT = ['card', 'question', 'duty', 'change', 'probe', 'pruning', 'target'];

// The acts whose repeat would make a second thing. While the place where the machines meet is away nobody can tell whether another was first, so none of them
// waits on one machine: taking cards, giving them back, landing, filing a card for a criterion or a red test, taking a debt review, the result of a CI run, an
// answer and carrying it out, and what the board does by itself. A landing is refused at its first act, before it moves a branch. That a lead took an answer is
// noted after it has reached him, so the note waits.
const ONCE = new Set(['batch.open', 'batch.join', 'batch.cancel', 'batch.landing', 'batch.land', 'card.carry', 'withdraw', 'answer.act', 'ci', 'duty.done', 'duty.skip']);
const namesCriterion = (e) => e.do === 'card.add' && (list(e.brings).length > 0 || Boolean(e.breaks?.ref));
// asking anew ends the question it takes the place of, and waits as any other text does
function happensOnce(e) {
  if (e.do === 'answer') return !e.rewritten;
  if (e.do === 'review.open') return e.kind === 'debt';
  return ONCE.has(e.do) || namesCriterion(e) || (e.do === 'card.add' && Boolean(e.red_test));
}

export const isOnce = (events) => events.some(happensOnce);

const parsed = (text) => (text === undefined ? undefined : JSON.parse(text));
const isThing = (path) => FOLDERS.some((folder) => path.startsWith(folder)) && path.endsWith('.json');

// the things and the parts that read otherwise in one of the states, by a key that a new number does not change
function gathered(states, paths) {
  const things = new Map();
  const parts = new Map();
  states.forEach((files, i) => {
    for (const path of paths) {
      const content = files.has(path) && !path.endsWith('.jsonl') ? parsed(files.get(path)) : undefined;
      if (content === undefined) continue;
      if (isThing(path)) {
        const id = content.id ?? path;
        if (!things.has(id)) things.set(id, { path, of: [undefined, undefined, undefined] });
        const thing = things.get(id);
        if (i < 2) thing.path = path;
        thing.of[i] = content;
      } else {
        for (const [part, value] of Object.entries(content)) {
          if (!Object.hasOwn(WRITTEN, part)) continue;
          if (!parts.has(part)) parts.set(part, { path, of: [undefined, undefined, undefined] });
          parts.get(part).of[i] = value;
        }
      }
    }
  });
  return { things, parts };
}

const leavesOf = (card) => list(card?.brings).flatMap((one) => (one.whole ? [`${one.ref}`] : list(one.points).map((point) => `${one.ref}.${point.n}`)));
const brokenBy = (card) => (card?.breaks?.ref ? [`${card.breaks.ref}.${card.breaks.criterion}`] : []);

// another unfinished card of the newest state, unknown to the writer, that names a criterion this act files a card for
function filedFirst(event, things) {
  const mine = things.get(event.id)?.of[2];
  if (!mine || !namesCriterion(event)) return null;
  for (const [namesOf, what] of [[leavesOf, 'criterion'], [brokenBy, 'broken criterion']]) {
    const wanted = new Set(namesOf(mine));
    for (const { path, of: [seen, now] } of things.values()) {
      if (!seen && now?.kind_ === 'card' && !endOf(now) && namesOf(now).some((name) => wanted.has(name))) return { path, thing: now, place: [what] };
    }
  }
  return null;
}

// seen, now and after are the shared files of the three states, events the act as it stands on the newest one. Each clash:
//   { how, path, thing, place, was, now, wanted, once }
// how: changed, gone or first. thing: { kind_, no, title } of the newest state, or null for a part of the board, which place names. path is the file that tells
// by its versions who was first.
export function clashes({ seen, now, after, events }) {
  const paths = [...new Set([...now.keys(), ...seen.keys(), ...after.keys()])].filter((path) => seen.get(path) !== now.get(path));
  if (paths.length === 0) return [];
  const { things, parts } = gathered([seen, now, after], [...new Set([...paths, ...[...after.keys()].filter((path) => now.get(path) !== after.get(path))])]);
  const once = isOnce(events);
  const found = [];
  const told = new Set();
  const add = (id, clash) => {
    if (told.has(id)) return;
    told.add(id);
    found.push({ once, thing: null, place: [], ...clash });
  };
  const shown = ({ kind_, no, title, text }) => ({ kind_, no, title: title ?? text ?? null });
  for (const event of events) {
    const first = filedFirst(event, things);
    if (first) add(first.thing.id, { how: 'first', path: first.path, thing: shown(first.thing), place: first.place, once: true });
    for (const key of ABOUT) {
      const [was, is] = things.get(event[key])?.of ?? [];
      if (was && !is) add(event[key], { how: 'gone', path: things.get(event[key]).path, thing: shown(was), place: ['not on the board'] });
    }
    for (const [id, fields] of STANDS_ON[event.do]?.(event) ?? []) {
      const thing = things.get(id);
      if (!thing) continue;
      const [was, is] = thing.of;
      if (was && is && endOf(is) && endOf(is) !== endOf(was)) add(id, { how: 'gone', path: thing.path, thing: shown(is), place: [endOf(is)] });
      for (const field of fields ?? []) {
        if (was && is && !same(was[field], is[field])) add(id, { how: 'changed', path: thing.path, thing: shown(is), place: [field], was: was[field], now: is[field] });
      }
    }
  }
  for (const [id, { path, of }] of things) {
    const [was, is, will] = of;
    if (!was || same(is, will)) continue;
    if (is && will && endOf(is) && endOf(is) !== endOf(was)) {
      const one = writes(is, will);
      if (one) add(id, { how: 'gone', path, thing: shown(is), place: [endOf(is)], wanted: one.wanted });
      continue;
    }
    const here = [];
    differ(of, [], here);
    for (const one of here) add(id, { how: 'changed', path, thing: shown(is ?? was), ...one });
  }
  for (const [part, { path, of }] of parts) {
    const here = [];
    differ(of, [part], here);
    for (const one of here) add(one.place.join(' '), { how: 'changed', path, ...one });
  }
  return found;
}

// The write that brought what a clash met, from the versions of its file as the store gives them, the newest first: its line, or null.
export function firstOf(clash, versions) {
  const at = (text) => {
    let value = text === null || text === undefined ? undefined : parsed(text);
    if (clash.how === 'gone') return value ? endOf(value) : null;
    if (clash.how === 'first') return Boolean(value);
    for (const key of clash.place) value = viewOf(value).fields?.get(key) ?? viewOf(value).items?.[key];
    return textOf(value);
  };
  const [newest] = versions;
  if (!newest) return null;
  const is = at(newest.text);
  let line = newest.lines.at(-1);
  for (const version of versions.slice(1)) {
    if (at(version.text) !== is) break;
    line = version.lines.at(-1);
  }
  return line ?? null;
}

const keyOf = (item) => (item !== null && typeof item === 'object' ? item.text ?? JSON.stringify(item) : item);

// A list that an act wrote whole, from the one its writer read, as it reads on the newest one: what the act added is there and what it took off is not, whatever
// others added or took off. An item it put in the place of another takes that place; null when that one is gone already, since then the two are texts of one item.
export function listOnNewest(seen, now, wanted) {
  const [was, is, will] = [seen, now, wanted].map((items) => new Map(items.map((item) => [keyOf(item), item])));
  const off = [...was.keys()].filter((key) => !will.has(key));
  const added = [...will.keys()].filter((key) => !was.has(key));
  const inPlace = new Map(seen.length === wanted.length ? seen.map((item, i) => [keyOf(item), keyOf(wanted[i])]).filter(([a, b]) => a !== b && off.includes(a) && added.includes(b)) : []);
  if ([...inPlace.keys()].some((key) => !is.has(key))) return null;
  const taken = new Set(inPlace.values());
  const keys = [...is.keys()].flatMap((key) => (inPlace.has(key) ? [inPlace.get(key)] : off.includes(key) ? [] : [key]));
  return [...new Set([...keys, ...added.filter((key) => !taken.has(key))])].map((key) => will.get(key) ?? is.get(key));
}

const LABEL = { card: 'card ', question: 'Q', decision: 'D', probe: 'P', duty: 'O', change: 'C', pruning: 'X' };
const quoted = (value) => (isUndefined(value) || value === null ? 'nothing' : typeof value === 'string' ? `"${value}"` : JSON.stringify(value));
const FIELDS = { criteria: 'criteria', batch: 'batch', carried: 'carrier', plain: 'words for the owner', cfgRaw: 'value' };

// a clash as a sentence for the person who made the act; line is what firstOf gave
export function saidOf(clash, line) {
  const { how, thing, place, was, now, wanted } = clash;
  const who = line ? `, by ${line.person} on ${line.machine} at ${line.at}` : '';
  const name = thing ? `${LABEL[thing.kind_] ?? `${thing.kind_} `}${thing.no}${thing.title ? ` (${thing.title})` : ''}` : null;
  if (how === 'gone') return `${name} is ${place[0]} since you read it${who}`;
  if (how === 'first') return `${name} was filed first for that ${place[0]}${who}`;
  const what = thing ? `the ${FIELDS[place[0]] ?? place[0]} of ${name}` : `${WRITTEN[place[0]]}${place.length > 1 ? ` ${place[1]}` : ''}`;
  const shown = (value) => (thing || place[0] !== 'cfgRaw' ? value : own(value, 'value') ?? value);
  return `${what} reads otherwise since you read it${who}: it was ${quoted(shown(was))} and is ${quoted(shown(now))}${isUndefined(wanted) ? '' : `; this act writes ${quoted(shown(wanted))}`}`;
}
