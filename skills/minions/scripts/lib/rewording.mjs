import { sameWords, sameCriterion, standing } from './rebase.mjs';
import { leafText } from './state.mjs';
import { namedOnEarlier } from './brought.mjs';

// What stands on the words of a requirement's criteria: the results named on each, and since when it reads as it does. Both follow a criterion by its words.
// Results named on words that are gone prove nothing: they are set aside, and come back only when the same words do.

const probesOn = (b, req, index) => req.probes.map((id) => b.probes.get(id)).filter((p) => p && p.card === req.id && p.criterion === index);

// the check its criterion asks for now is another than the one its tests are of
const otherCheck = (named, c) => !!named && !!c.check && named.check !== c.check;

// what the agreement knows of a criterion of these words: since when it is agreed, and the change that brought it
const agreedSince = (agreed, c) => agreed?.said?.[agreed.parts.criteria.findIndex((x) => sameWords(x, c))] ?? null;

export function reword(b, req, was, e) {
  const now = req.criteria;
  if (was === now) return;
  const { from, took } = standing(was, now);
  const held = was.map((c, i) => ({ c, named: req.named?.[i] ?? null, probes: probesOn(b, req, i) }));
  const said = req.said ?? [];
  const aside = (req.aside ?? []).map((x) => {
    const i = x.now ? was.findIndex((c) => sameWords(c, x.now)) : -1;
    return i < 0 || from.includes(i) ? x : { ...x, now: now[took.findIndex((list) => list.includes(i))] ?? null };
  });
  held.forEach((x, i) => {
    const j = from.indexOf(i);
    const left = j < 0 ? x : otherCheck(x.named, now[j]) ? { ...x, probes: [] } : null;
    if (!left || (!left.named && !left.probes.length)) return;
    aside.push({ c: x.c, named: left.named, probes: left.probes.map((p) => p.id), now: now[j < 0 ? took.findIndex((list) => list.includes(i)) : j] ?? null });
    for (const p of left.probes) Object.assign(p, { criterion: null, covers: null });
  });
  req.named = {};
  now.forEach((c, j) => {
    const x = from[j] == null ? null : held[from[j]];
    if (x) {
      if (x.named && !otherCheck(x.named, c)) req.named[j] = x.named;
      for (const p of x.probes) p.criterion = j;
      if (req.named[j] || x.probes.length) return;
    }
    const k = aside.findIndex((y) => sameWords(y.c, c) && !otherCheck(y.named, c));
    if (k < 0) return;
    const [back] = aside.splice(k, 1);
    if (back.named) req.named[j] = back.named;
    for (const id of back.probes) b.probes.get(id).criterion = j;
  });
  req.aside = aside;
  // each time a criterion left the text or came into it: a text changed and changed back reads as it did, and what was said of it before was said of another
  for (const c of [...was.filter((_, i) => !from.includes(i)), ...now.filter((_, j) => from[j] == null)]) (req.reworded ??= []).push({ c, n: e.n });
  req.said = now.map((c, j) => (from[j] == null ? agreedSince(req.agreed, c) ?? { n: e.n } : said[from[j]] ?? null));
}

// an agreement given again leaves each criterion whose words it does not change agreed since when it was
export function saidWhenAgreed(before, criteria, e) {
  return criteria.map((c) => (before && agreedSince(before, c)) ?? { n: e.n, ...(e.change ? { change: e.change } : {}) });
}

export function followSaid(req) {
  req.said = req.criteria.map((c, i) => agreedSince(req.agreed, c) ?? req.said?.[i] ?? null);
}

// what a card named on an earlier text of a criterion it brings is set aside on the requirement too, once the change is in force
export function setAsideByCard(req, x, c) {
  for (const named of namedOnEarlier(x, c)) if (!req.aside?.some((y) => y.named === named)) (req.aside ??= []).push({ c: x.known.find((k) => k.named === named).c, named, probes: [], now: c });
}

const nothing = { tests: [], probes: [], every: [] };

function together(b, list) {
  const out = { tests: [], probes: [], every: [] };
  for (const x of list) {
    for (const t of x.named?.tests ?? []) if (!out.tests.includes(t)) out.tests.push(t);
    if (x.named?.every && !out.every.includes(x.named.check)) out.every.push(x.named.check);
    for (const p of x.probes) if (!p.retired && !out.probes.includes(p)) out.probes.push(p);
  }
  return out;
}

export const isNamed = (x) => !!(x.tests.length || x.probes.length || x.every.length);

const setAside = (b, req, c) => (req.aside ?? []).filter((x) => x.now && sameWords(x.now, c)).map((x) => ({ named: x.named, probes: x.probes.map((id) => b.probes.get(id)) }));

// the results named on the text a criterion of a requirement had before its words changed
export function namedEarlier(b, req, index) {
  return req.aside?.length && req.criteria[index] ? together(b, setAside(b, req, req.criteria[index])) : nothing;
}

// the same for a criterion a card names that only a change on its way says yet: what stands on the criteria that change takes the place of
export function namedBeforeChange(b, req, criteria, index) {
  const taken = standing(req.criteria, criteria).took[index] ?? [];
  return together(b, taken.flatMap((i) => [{ named: req.named?.[i] ?? null, probes: probesOn(b, req, i) }, ...setAside(b, req, req.criteria[i])]));
}

// the results named before on the criterion a card or a requirement reads there: on its own earlier text, on the text the change it builds takes the place of, or by a card on a text it read before
export function earlierOf(b, card, index) {
  const isReq = card.kind === 'requirement';
  const at = isReq ? { req: card, index } : b.leafAt(card, index);
  const ref = isReq ? card.id : card.whence?.[index]?.ref;
  const theirs = at ? namedEarlier(b, at.req, at.index) : beforeChange(b, card, index, b.cards.get(ref));
  const cards = isReq ? b.ledTo(card).filter((c) => c.mark !== 'dropped') : [card];
  const mine = cards.flatMap((c) => c.brings ?? []).filter((x) => x.ref === ref).flatMap((x) => namedOnEarlier(x, card.criteria[index]));
  const own = together(b, mine.map((named) => ({ named, probes: [] })));
  const both = (key) => [...new Set([...theirs[key], ...own[key]])];
  return { tests: both('tests'), probes: theirs.probes, every: both('every') };
}

function beforeChange(b, card, index, req) {
  const text = req ? leafText(b, card, req).text : null;
  const i = text ? text.criteria.findIndex((c) => sameCriterion(c, card.criteria[index])) : -1;
  return i < 0 ? nothing : namedBeforeChange(b, req, text.criteria, i);
}

const quoted = (names) => names.map((n) => `"${n}"`).join(', ');

export function earlierText(x) {
  return [...(x.tests.length ? [quoted(x.tests)] : []), ...x.probes.map((p) => `P${p.no}`), ...x.every.map((check) => `every item ${check} lists`)].join(', ');
}

// what a criterion whose words changed waits for, and the two commands that give it
export function renameText(m, req, index, earlier) {
  const same = earlier.tests.length ? `--test ${JSON.stringify(earlier.tests[0])}` : earlier.probes.length ? JSON.stringify(earlier.probes[0].cmd) : '--every';
  return `its text changed, and ${earlierText(earlier)}, named on the earlier text, no longer ${earlier.tests.length + earlier.probes.length + earlier.every.length > 1 ? 'prove' : 'proves'} it: name a result on the text as it reads now: ${renameMove(m, req, index)}, or the same one with why it still covers it: ${m} probe ${req.no} ${same} --criterion ${index + 1} --why "…"`;
}

export const renameMove = (m, req, index) => `${m} probe ${req.no} --test "<test name>" --criterion ${index + 1}`;
