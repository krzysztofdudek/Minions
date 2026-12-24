// Whether an act still fits a shared board that others changed after its writer had read it. Each state is asked for the shared files of a board
// (board.mjs), and four of them tell it all: the one the writer saw, that one with the act on it, the newest one, and the newest one with the act on it.
//
//   files a thing, adds to a list or takes from it                    fits
//   changes a field that still reads as the writer saw it             fits, whatever else changed in the thing
//   changes a field that reads otherwise now                          a clash, with both texts
//   changes a thing that ended meanwhile, or is not there any more    a clash, with what ended it
//   writes what the board does not take from it any more              a clash, with what stands in its way
//   must happen once (ONCE), and somebody was first                   a clash too, marked once
//
// Of a thing that ended the shared files hold a line. A state may hold the whole of it beside, as the history has it or as the act leaves it there, and the whole
// is what is asked then.
//
// The fifth line asks no list of acts: whatever the act changes on the state its writer saw is on the newest one after it, or the act does not fit. So an act that
// the fold passes over, or takes in part, is never told as done.
import { KINDS } from './kinds.mjs';

const MARK = '~';

// What every act stamps and what the board works out from the rest: two acts that meet only there do not meet.
const STAMP = /^(n|at|by|via|person|words|id|no|first|kind_)$|[a-z](N|At)$/;
const WORKED_OUT = new Set([
  'thing', 'agreed', 'said', 'standing', 'held', 'did', 'aside', 'whence', 'linked', 'untouched', 'reread', 'refs', 'proof', 'released', 'stuck', 'shelved', 'twinOf',
  'holder', 'over', 'tickWhen', 'cut', 'cuts', 'classGiven', 'handedBack', 'demoted', 'numbered', 'was', 'ahead', 'readAgain', 'awaitsProof', 'account', 'touched', 'heldThen',
  // lists that only grow by one entry of an act
  'items', 'sees', 'verdicts', 'exhibits', 'returns', 'findings', 'passed', 'knocks', 'rewrites', 'outs', 'attached',
  // how a mark was given stands beside the mark, and so does who put a tag away first
  'markBy', 'markWhy', 'markWords', 'parkedBy',
  // two acts that bring lines of a source are both kept, matched by their words
  'copies', 'context', 'overrides',
  // what is left to do about an answer, and the tick that waits for a card
  'owes', 'filed', 'tickAfter',
  // that a thing waits for a person, and the questions that were passed on to one
  'waits', 'joined', 'spoken',
]);
// what is worked out in one kind of thing and a person's word in another
const SAID = { change: new Set(['agreed', 'held', 'account', 'ahead']), duty: new Set(['agreed']) };
// what a run of its command showed: two machines may run it at once, and the later run speaks
const SHOWN = { probe: new Set(['last', 'greens']) };
const isFree = (key, kind) => !SAID[kind]?.has(key) && (WORKED_OUT.has(key) || SHOWN[kind]?.has(key) || STAMP.test(key));

// The parts of the board that a person writes, by their name in a file they share or, where each thing has a file, by their name on the board. Every other part is
// worked out from the acts, whoever makes them.
const WRITTEN = { goal: 'the goal', closed: 'the board', paused: 'the pause', settings: 'the setting', series: 'the tag', later: 'what is put off', owedLines: 'the line of a day', releases: 'the release',
  sources: 'the source', outsideHeld: 'the requirement that holds' };
// the parts whose things stand under one another, by the field that says so: none of them ever stands under itself
const UNDER = { series: 'parent', sources: 'under' };

const IN_FOLDERS = KINDS.filter(({ lies, shape }) => lies === 'shared' && shape.folder);
const folderAt = (path) => IN_FOLDERS.find(({ file, shape }) => (shape.takes ? shape.takes(path) : path.startsWith(`${file}/`))) ?? null;
// Things with an id have a file each. Of the other folders only those of a part that a person writes are asked: what a check, a gate, a CI or a landing showed
// (checks/, known/, ci/, flags/, debt/) is worked out from the runs of every machine.
const KIND_IN = { cards: 'card', questions: 'question', rules: 'decision', duties: 'duty', changes: 'change', prunings: 'pruning', probes: 'probe' };
const isPart = ({ part }) => Object.hasOwn(WRITTEN, part);
const isLines = (path) => path.endsWith('.jsonl');

// The things that a file tells, each with its fields as the board names them, or null for a file of anything else. Those of a line are told with it.
function thingsOf(path) {
  const { file, shape } = folderAt(path) ?? {};
  if (!shape || shape.keyOf || (isLines(path) && !shape.takes)) return null;
  // a card has something else of its own under said, so what stands beside it there goes by another name
  const seen = (content) => ({ kind_: KIND_IN[file], ...(shape.seen ? { ...shape.seen(content, path), spoken: content.said } : content) });
  return (text, files) => (isLines(path) ? text.trimEnd().split('\n') : [text]).map((one) => seen(files ? writtenOut(JSON.parse(one), files) : JSON.parse(one)));
}

const own = (value, key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined);

// One view of a value and of the marks of the spelling: its fields by their key, the texts of its items, or neither for a plain value.
function viewOf(value) {
  if (value === null || typeof value !== 'object') return {};
  if (Array.isArray(value)) return { items: value };
  if (value instanceof Map) return { fields: value };
  if (value instanceof Set) return { items: [...value] };
  const mark = value[MARK];
  if (!mark) return { fields: new Map(Object.entries(value)) };
  const [what, ...rest] = mark;
  if (what === 'map' || what === 'object') return { fields: new Map(rest) };
  return what === 'set' ? { items: rest } : {};
}

const isUndefined = (value) => value === undefined || own(value, MARK)?.[0] === 'undefined';
const inJson = (key, value) => (value instanceof Map || value instanceof Set ? [...value] : value);
const textOf = (value) => (isUndefined(value) ? '' : JSON.stringify(value, inJson));
const same = (a, b) => textOf(a) === textOf(b);

// the places at which all three states differ in what a person wrote, each { place, was, now, wanted }
function differ(states, place, found, kind) {
  const [seen, now, after] = states;
  if (same(seen, now) || same(now, after)) return;
  const views = states.map(viewOf);
  if (views.every(({ fields }) => fields)) {
    for (const key of new Set(views.flatMap(({ fields }) => [...fields.keys()]))) {
      if (!isFree(String(key), kind)) differ(views.map(({ fields }) => fields.get(key)), [...place, key], found, kind);
    }
    return;
  }
  if (views.every(({ items }) => items)) {
    const lists = views.map(({ items }) => items);
    const things = lists.every((items) => items.length === lists[0].length && items.every((item) => viewOf(item).fields));
    if (things) lists[0].forEach((_, i) => differ(lists.map((items) => items[i]), [...place, i], found, kind));
    else if (undoes(lists)) found.push({ place, was: seen, now, wanted: after });
    return;
  }
  found.push({ place, was: seen, now, wanted: after });
}

// the first place that an act writes in a thing, whatever others did to it, as { place, now, wanted }, or null
function writes(now, after, kind, place = []) {
  if (same(now, after)) return null;
  const [a, b] = [now, after].map(viewOf);
  if (!a.fields || !b.fields) return { place, now, wanted: after };
  for (const key of new Set([...a.fields.keys(), ...b.fields.keys()])) {
    const found = isFree(String(key), kind) ? null : writes(a.fields.get(key), b.fields.get(key), kind, [...place, key]);
    if (found) return found;
  }
  return null;
}

// an item that came or went since the writer looked, and that the act takes off or puts back without knowing it
function undoes(lists) {
  const [seen, now, after] = lists.map((items) => new Set(items.map(textOf)));
  return [...new Set([...seen, ...now])].some((item) => seen.has(item) !== now.has(item) && now.has(item) !== after.has(item));
}

const isNothing = (value) => isUndefined(value) || value === null;

// what a file of every machine says of a thing that one machine has names the act that made it (names.mjs), and an act made again has another number
const FACT_ACT = /(?<= of [^\s,"]+, act )\d+/g;

// a value without what every act stamps, so that one act reads the same on two states
function plain(value, kind) {
  const { fields, items } = viewOf(value);
  if (items) return JSON.stringify(items.map((item) => plain(item, kind)));
  if (!fields) return isNothing(value) ? '' : textOf(value).replace(FACT_ACT, '');
  return JSON.stringify([...fields].filter(([key]) => !isFree(String(key), kind)).map(([key, one]) => [key, plain(one, kind)]).filter(([, text]) => text !== '').sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)));
}

// The first place where an act writes something on the state its writer saw and nothing of it is on the newest one, as { place, now, wanted }, or null. A field
// that reads there as the act wants it is no such place, whoever wrote it, and neither is one that the act writes otherwise there.
function leftOut(states, kind, place = []) {
  const [seen, now, after, meant] = states;
  if (same(seen, meant)) return null;
  const there = states.filter((value) => !isNothing(value)).map(viewOf);
  if (!isNothing(meant) && !isNothing(after) && there.every(({ fields }) => fields)) {
    const views = states.map((value) => viewOf(value).fields ?? new Map());
    for (const key of new Set(views.flatMap((fields) => [...fields.keys()]))) {
      const found = isFree(String(key), kind) ? null : leftOut(views.map((fields) => fields.get(key)), kind, [...place, key]);
      if (found) return found;
    }
    return null;
  }
  const lost = { place, now, wanted: meant };
  if (there.length && there.every(({ items }) => items)) {
    const [was, is, wanted] = [seen, after, meant].map((value) => new Set((viewOf(value).items ?? []).map((item) => plain(item, kind))));
    return [...wanted].some((item) => !was.has(item) && !is.has(item)) || [...was].some((item) => !wanted.has(item) && is.has(item)) ? lost : null;
  }
  return same(now, after) && plain(after, kind) !== plain(meant, kind) ? lost : null;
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
// a thing that has no file on the newest state
const AWAY = 'not on the board';
const endOf = (thing) => ENDS[thing.kind_]?.(thing) ?? null;

const TEXT = ['title', 'plain', 'why', 'criteria', 'doc', 'kind', 'result'];
const TAKEN = ['batch', 'carried'];
// what he said in his own words, by the moment of it: an act that had not seen it does not fit
const HIS_WORDS = [['said', 'at'], ['spoken', 'at']];
// one criterion by its place, or all of them
const criterion = (i) => [Number.isInteger(i) ? ['criteria', i] : ['criteria']];
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

// What an act stands on without changing it, so that nothing else would show that it reads otherwise now: the things and their fields, each a name or the way to it, no fields for how it ended.
const STANDS_ON = {
  answer: (e) => [[e.question, HIS_WORDS], [e.points, HIS_WORDS]],
  'answer.words': (e) => [[e.on, HIS_WORDS]],
  'answer.read': (e) => [[e.on, HIS_WORDS]],
  withdraw: (e) => [[e.question, HIS_WORDS]],
  'answer.taken': (e) => [[e.question, ['answer']]],
  'answer.act': (e) => [[e.question, ['answer']]],
  'card.accept': (e) => list(e.cards).map((id) => [id, [...TEXT, ...HIS_WORDS]]),
  'card.agree': (e) => list(e.cards).map((id) => [id, TEXT]),
  'card.carry': (e) => [[e.card, TAKEN]],
  'card.done': (e) => list(e.cards).map((id) => [id, [...TAKEN, ...HIS_WORDS]]),
  'card.mark': (e) => list(e.cards).map((id) => [id, e.state === 'open' ? [] : TAKEN]),
  'card.return': (e) => [[e.card]],
  'card.under': (e) => [[e.card], [e.on, criterion(e.criterion)]],
  'criterion.tests': (e) => [[e.card, criterion(e.criterion)]],
  'batch.open': (e) => list(e.cards).map((id) => [id, TAKEN]),
  'batch.join': (e) => list(e.cards).map((id) => [id, TAKEN]),
  'batch.cancel': (e) => list(e.cards).map((id) => [id, TAKEN]),
  decision: (e) => list(e.replaces).map((id) => [id]),
  tick: (e) => list(e.cards ?? e.card).map((id) => [id, criterion(e.index)]),
  'change.agree': (e) => [[e.change, ['set', 'parts', 'cards']]],
  'change.apply': (e) => [[e.change]],
  'change.drop': (e) => [[e.change]],
  'prune.accept': (e) => list(e.prunings ?? e.pruning).map((id) => [id, ['on', 'branch', 'until', 'what', 'why']]),
  'prune.knock': (e) => [[e.pruning], [e.card, ['accepted']]],
  'duty.done': (e) => [[e.duty]],
  'duty.skip': (e) => [[e.duty]],
  'duty.agree': (e) => [[e.duty, ['text', 'place', 'to', ...HIS_WORDS]]],
  'probe.retire': (e) => [[e.probe]],
};

// the thing an act is about, by the fields that name one
const ABOUT = ['card', 'question', 'duty', 'change', 'probe', 'pruning', 'target'];

// The acts whose repeat would make a second thing. While the place where the machines meet is away nobody can tell whether another was first, so none of them
// waits on one machine: taking cards, giving them back, landing, filing a card for a criterion or a red test, taking a debt review, the result of a CI run, an
// answer, how his words read and carrying it out, and what the board does by itself. A landing is refused at its first act, before it moves a branch. That a lead took an answer is
// noted after it has reached him, so the note waits.
const ONCE = new Set(['batch.open', 'batch.join', 'batch.cancel', 'batch.landing', 'batch.land', 'card.carry', 'withdraw', 'answer.act', 'answer.read', 'answer.words', 'ci', 'duty.done', 'duty.skip']);
const namesCriterion = (e) => e.do === 'card.add' && (list(e.brings).length > 0 || Boolean(e.breaks?.ref));
// asking anew ends the question it takes the place of, and waits as any other text does
function happensOnce(e) {
  if (e.do === 'answer') return !e.rewritten;
  if (e.do === 'review.open') return e.kind === 'debt';
  return ONCE.has(e.do) || namesCriterion(e) || (e.do === 'card.add' && Boolean(e.red_test));
}

export const isOnce = (events) => events.some(happensOnce);

const parsed = (text) => (text === undefined ? undefined : JSON.parse(text));

// A value of one state with what stands at each place it names (spelling.mjs) written out, since that place may be another one on the other states. What this
// machine keeps of its own is in no shared file and stays named.
function writtenOut(value, files, within = []) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => writtenOut(item, files, within));
  const mark = value[MARK];
  if (!mark) return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, writtenOut(one, files, within)]));
  const [what, ...rest] = mark;
  if (what === 'map' || what === 'object') return { [MARK]: [what, ...rest.map(([key, one]) => [key, writtenOut(one, files, within)])] };
  const name = rest.join(' ');
  const kind = what === 'same' && !within.includes(name) ? KINDS.find(({ lies, place, shape }) => shape.at && lies === 'shared' && place.every((key, i) => key === rest[i])) : undefined;
  if (!kind) return value;
  const [thing, keys] = kind.shape.at(kind, files, rest.slice(kind.place.length));
  const found = keys.reduce((at, key) => viewOf(at).fields?.get(key) ?? viewOf(at).items?.[key], thing);
  return found === undefined ? value : writtenOut(found, files, [...within, name]);
}

// a part whose things have a file each, as it reads in one state: the view of a map, by the keys of the things
const partIn = (files, kind) => ({ [MARK]: ['map', ...[...files].filter(([path]) => folderAt(path) === kind).map(([path, text]) => [kind.shape.keyOf(kind, path), writtenOut(parsed(text), files)])] });
const fileIn = (states, kind, key) => states.flatMap((files) => [...files.keys()]).find((path) => folderAt(path) === kind && kind.shape.keyOf(kind, path) === key) ?? null;

// The things and the parts that read otherwise in one of the states, by a key that a new number does not change. Of a part: { of, at(place) }, at giving the file
// that holds this place of the board and the way to it there. inside: the id of a text in the file of its matter.
function gathered(states, paths) {
  const things = new Map();
  const parts = new Map();
  for (const kind of new Set(paths.map(folderAt))) {
    if (kind && isPart(kind)) parts.set(kind.part, { of: states.map((files) => partIn(files, kind)), at: ([, key, ...inside]) => ({ path: fileIn(states, kind, key), inFile: inside }) });
  }
  // the whole of a thing goes before its line
  for (const path of [...paths].sort((a, b) => isLines(a) - isLines(b))) {
    const read = thingsOf(path);
    if (!read && (folderAt(path) || isLines(path))) continue;
    states.forEach((files, i) => {
      if (!files.has(path)) return;
      const add = (id, value, inside) => {
        if (!things.has(id)) things.set(id, { path, inside, of: Array(states.length).fill() });
        const one = things.get(id);
        if (i < 2 && !isLines(path)) one.path = path;
        one.of[i] ??= value;
      };
      for (const { texts = [], ...thing } of read?.(files.get(path), files) ?? []) {
        if (thing.id === undefined) continue;
        add(thing.id, thing);
        for (const text of texts) add(text.id, { ...text, kind_: 'duty' }, text.id);
      }
      for (const [part, value] of read ? [] : Object.entries(parsed(files.get(path)))) {
        if (!Object.hasOwn(WRITTEN, part)) continue;
        if (!parts.has(part)) parts.set(part, { at: (place) => ({ path, inFile: place }), of: Array(states.length).fill() });
        parts.get(part).of[i] = writtenOut(value, files);
      }
    });
  }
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

// The first place that reads otherwise on the newest state than its writer saw, as { place, was, now }, or null: what kept the board from taking an act.
function changed(was, now, kind, place = []) {
  if (same(was, now)) return null;
  const [a, b] = [was, now].map(viewOf);
  if (!a.fields || !b.fields) return { place, was, now };
  for (const key of new Set([...a.fields.keys(), ...b.fields.keys()])) {
    const found = isFree(String(key), kind) ? null : changed(a.fields.get(key), b.fields.get(key), kind, [...place, key]);
    if (found) return found;
  }
  return null;
}

// For the things of a part that stand under one another: the act that puts one under a thing that stands under it by now, as { key, under, place, now }, the
// place being the link that others made.
function turnedRound(part, [seen, now, , meant]) {
  const field = UNDER[part];
  const above = (state, key) => own(viewOf(state).fields?.get(key), field) ?? null;
  for (const key of viewOf(meant).fields?.keys() ?? []) {
    const under = above(meant, key);
    if (under === null || under === above(seen, key)) continue;
    const links = [];
    for (let at = under; at !== null && at !== key && !links.includes(at); at = above(now, at)) links.push(at);
    const made = links.length && above(now, links.at(-1)) === key ? links.find((at) => above(now, at) !== above(seen, at)) : undefined;
    if (made !== undefined) return { key, under, place: [part, made, field], now: above(now, made) };
  }
  return null;
}

// seen, now and after are the shared files of the three states, meant those of the first with the act on it, events the act as it stands on the newest one.
// Each clash:
//   { how, path, inFile, inside, thing, place, was, now, wanted, once }
// how: changed, gone, first, left (the act writes to its field left, which the board does not take since the place changed) or round (it puts key under a thing
// that stands under it). thing: { kind_, no, title } of the newest state, or null for a part of the board, which place names. path is the file that tells by its
// versions who was first, inFile the way to the place in it where that is not the place itself, and inside the id of the text it is of, when it is one of a matter.
export function clashes({ seen, meant, now, after, events }) {
  const paths = [...new Set([...now.keys(), ...seen.keys(), ...after.keys()])].filter((path) => seen.get(path) !== now.get(path));
  if (paths.length === 0) return [];
  const touched = [...meant.keys()].filter((path) => seen.get(path) !== meant.get(path) || now.get(path) !== after.get(path));
  const { things, parts } = gathered([seen, now, after, meant], [...new Set([...paths, ...touched, ...[...after.keys()].filter((path) => now.get(path) !== after.get(path))])]);
  const once = isOnce(events);
  const found = [];
  const told = new Set();
  const add = (id, clash) => {
    if (told.has(id)) return;
    told.add(id);
    found.push({ once, thing: null, place: [], ...clash });
  };
  const shown = ({ kind_, no, title, text, waits }) => ({ kind_, no, title: title ?? text ?? waits?.shown?.text ?? waits?.asked?.text ?? null });
  const away = (id, { path, inside, of: [was] }) => add(id, { how: 'gone', path, inside, thing: shown(was), place: [AWAY] });
  for (const event of events) {
    const first = filedFirst(event, things);
    if (first) add(first.thing.id, { how: 'first', path: first.path, thing: shown(first.thing), place: first.place, once: true });
    for (const key of ABOUT) {
      const [was, is] = things.get(event[key])?.of ?? [];
      if (was && !is) away(event[key], things.get(event[key]));
    }
    for (const [id, fields] of STANDS_ON[event.do]?.(event) ?? []) {
      const thing = things.get(id);
      if (!thing) continue;
      const { path, inside, of: [was, is] } = thing;
      if (was && !is) away(id, thing);
      if (was && is && endOf(is) && endOf(is) !== endOf(was)) add(id, { how: 'gone', path, inside, thing: shown(is), place: [endOf(is)] });
      for (const place of was && is ? (fields ?? []).map((field) => [field].flat()) : []) {
        const [before, there] = [was, is].map((one) => place.reduce(own, one));
        if (!same(before, there)) add(id, { how: 'changed', path, inside, thing: shown(is), place, was: before, now: there });
      }
    }
    if (event.do === 'card.return') {
      const { path, of: [was, is] } = things.get(event.card) ?? { of: [] };
      if (was && is && endOf(was) && !endOf(is)) add(event.card, { how: 'gone', path, thing: shown(is), place: [`not ${endOf(was)} any more`] });
    }
    if (event.do === 'tick' && event.tag && parts.has('series')) {
      const { at, of } = parts.get('series');
      const [place] = criterion(event.index);
      const [was, is] = of.map((tags) => place.reduce(own, viewOf(tags).fields?.get(event.tag)));
      if (!same(was, is)) add(`series ${event.tag}`, { how: 'changed', ...at(['series', event.tag, ...place]), place: ['series', event.tag, ...place], was, now: is });
    }
  }
  for (const [id, one] of things) {
    const { path, inside, of } = one;
    const [was, is, will] = of;
    if (!was) continue;
    if (!is) {
      if (!same(was, of[3])) away(id, one);
      continue;
    }
    const thing = shown(is);
    const kind = is.kind_;
    const left = leftOut(of, kind);
    if (endOf(is) && endOf(is) !== endOf(was)) {
      const wrote = writes(is, will, kind) ?? left;
      if (wrote) add(id, { how: 'gone', path, inside, thing, place: [endOf(is)], wanted: wrote.wanted });
      continue;
    }
    const here = [];
    differ(of.slice(0, 3), [], here, kind);
    // an edit made while the requirement was proposed takes back a yes given meanwhile to the text before it: the yes stands in no way of the edit
    const takesBack = events.some((e) => e.do === 'card.edit' && e.proposed && e.card === id);
    for (const met of here) if (!takesBack || met.place[0] !== 'accepted') add(id, { how: 'changed', path, inside, thing, ...met });
    if (left) add(id, { inside, thing, ...asLeft(left, () => ({ path }), changed(was, is, kind)) });
  }
  for (const [part, { at, of }] of parts) {
    const round = UNDER[part] ? turnedRound(part, of) : null;
    if (round) add([part, round.key, UNDER[part]].join(' '), { how: 'round', ...at(round.place), ...round });
    const here = [];
    differ(of.slice(0, 3), [part], here);
    for (const one of here) add(one.place.join(' '), { how: 'changed', ...at(one.place), ...one });
    const left = leftOut(of, undefined, [part]);
    if (left) add(left.place.join(' '), asLeft(left, at, changed(of[0], of[1], undefined, [part])));
  }
  return found;
}

// what the board does not take from an act: its own place reads otherwise now, or cause is what else does, and with neither nobody can say what stands in its way
function asLeft({ place, wanted }, at, cause) {
  if (cause?.place.join(' ') === place.join(' ')) return { how: 'changed', ...at(cause.place), ...cause, wanted };
  return { how: 'left', ...(cause ? at(cause.place) : { path: null }), ...(cause ?? { place }), left: place, wanted };
}

// A thing that is not on the board any more left it with the act that ended it (leaving.mjs), so how it ended stands in the version before: the clash as it is told.
export function endedAs(clash, versions) {
  if (clash.how !== 'gone' || clash.place[0] !== AWAY || versions[0]?.text !== null) return clash;
  const last = versions.find(({ text }) => typeof text === 'string');
  return last ? { ...clash, place: [endOf({ ...parsed(last.text), kind_: clash.thing.kind_ }) ?? 'over'] } : clash;
}

// The write that brought what a clash met, from the versions of its file as the store gives them, the newest first: its line, or null.
export function firstOf(clash, versions) {
  const read = clash.path && !clash.inFile ? thingsOf(clash.path) : null;
  const at = (text) => {
    let value = text === null || text === undefined ? undefined : read ? read(text)[0] : parsed(text);
    if (clash.inside) value = value?.texts?.find(({ id }) => id === clash.inside);
    // the file of a thing goes when it ends
    if (clash.how === 'gone') return value ? endOf({ ...value, kind_: clash.thing.kind_ }) : AWAY;
    if (clash.how === 'first') return Boolean(value);
    for (const key of clash.inFile ?? clash.place) {
      // what a version names stands in another file, and it is named anew when it changes
      if (own(value, MARK)?.[0] === 'same') break;
      value = viewOf(value).fields?.get(key) ?? viewOf(value).items?.[key];
    }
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

// What an act writes as its writer read it is left as it stands now: an edit writes a list whole, and made again it adds and takes off what it did for the writer;
// a tag is given its title, its criteria and where it stands together, whichever of them the act changes. seen and now are boards.
export function madeAgain(events, seen, now) {
  return events.map((event) => {
    if (event.do === 'tag' && event.declare) {
      const [was, is] = [seen, now].map((board) => board.series.get(event.tag));
      const alike = was && is ? ['title', 'criteria', 'state'].filter((field) => field in event && JSON.stringify(event[field]) === JSON.stringify(was[field])) : [];
      return { ...event, ...Object.fromEntries(alike.map((field) => [field, is[field]])) };
    }
    const [was, is] = event.do === 'card.edit' ? [seen, now].map((board) => board.cards.get(event.card)) : [];
    if (!was || !is) return event;
    const set = Object.fromEntries(Object.entries(event.set ?? {}).map(([field, wanted]) => {
      const lists = [was[field] ?? [], is[field] ?? [], wanted];
      return [field, lists.every(Array.isArray) ? listOnNewest(...lists) ?? wanted : wanted];
    }));
    return { ...event, set };
  });
}

const LABEL = { card: 'card ', question: 'Q', decision: 'D', probe: 'P', duty: 'O', change: 'C', pruning: 'X' };
// a value as a person reads it: a text for whatever has one, and of the rest what a person wrote
function readable(value) {
  if (Array.isArray(value)) return value.map(readable);
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.text === 'string') return value.text;
  const said = Object.entries(value).filter(([key, one]) => !isFree(key) && !isNothing(one));
  return said.length ? Object.fromEntries(said.map(([key, one]) => [key, readable(one)])) : value.words ?? value.by ?? '';
}
// a text is quoted whole, since the person needs both to choose, and the inside of a bigger thing only as far as tells it from another
const INSIDE = 160;
function quoted(value) {
  const shown = isNothing(value) ? null : readable(value);
  if (shown === null) return 'nothing';
  const text = JSON.stringify(shown);
  return typeof shown === 'string' ? `"${shown}"` : text.length > INSIDE ? `${text.slice(0, INSIDE)}…` : text;
}
const FIELDS = { named: 'tests', accepted: 'yes', proposed: 'proposal', dropped: 'end', agreed: 'yes', set: 'new text', landing: 'landing', criteria: 'criteria', batch: 'batch', carried: 'carrier', plain: 'words for the owner', later: 'put-off', until: 'end' };

// a clash as a sentence for the person who made the act; line is what firstOf gave
export function saidOf(clash, line) {
  const { how, thing, place, was, now, wanted } = clash;
  const who = line ? `, by ${line.person} on ${line.machine} at ${line.at}` : '';
  const name = thing ? `${LABEL[thing.kind_] ?? `${thing.kind_} `}${thing.no}${thing.title ? ` (${thing.title})` : ''}` : null;
  if (how === 'gone') return `${name} is ${place[0]} since you read it${who}`;
  if (how === 'first') return `${name} was filed first for that ${place[0]}${who}`;
  if (how === 'round') {
    const [part, made] = place;
    return `${WRITTEN[part]} ${made} was put under ${now} since you read it${who}, so ${clash.key} cannot go under ${clash.under}: it would stand under itself`;
  }
  const named = (at) => (thing ? `the ${FIELDS[at[0]] ?? at[0]} of ${name}` : `${WRITTEN[at[0]]}${at.length > 1 ? ` ${at[1]}` : ''}`);
  const shown = (value) => (thing || place[0] !== 'settings' ? value : own(value, 'value') ?? value);
  if (how === 'left' && !clash.path) return `the board does not take what this act writes to ${named(clash.left)}: ${quoted(shown(wanted))}`;
  const reads = `${named(place)} reads otherwise since you read it${who}: it was ${quoted(shown(was))} and is ${quoted(shown(now))}`;
  if (how === 'left') return `${reads}, so the board does not take what this act writes to ${named(clash.left)}: ${quoted(shown(wanted))}`;
  return `${reads}${isUndefined(wanted) ? '' : `; this act writes ${quoted(shown(wanted))}`}`;
}
