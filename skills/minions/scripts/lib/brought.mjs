import { fixed, sameCriterion, sameWords, standing } from './rebase.mjs';

// A card that changes the product holds no text: it names requirements and which of their criteria it brings the code to, and reads as they do.

const OWN_TEXT = ['title', 'why', 'plain', 'criteria', 'doc'];

export function withoutText(set) {
  return Object.fromEntries(Object.entries(set).filter(([k]) => !OWN_TEXT.includes(k)));
}

// what a record names, kept with each criterion as it read when last followed; one named with no criterion takes those its change brings
export function namedLeaves(brings, before = []) {
  return brings.filter((x) => x && typeof x.ref === 'string').map((x) => {
    const ns = [...new Set(Array.isArray(x.criteria) ? x.criteria : [])].filter(Number.isInteger);
    return { ref: x.ref, whole: !ns.length, points: ns.map((n) => ({ n, c: null, named: null })), seen: null, ...remembered(before.find((y) => y.ref === x.ref)) };
  });
}

// the tests a card named stand on the words they were named on: known keeps each with those words, and now is the criterion that stands there in the text as it reads, or null
function remembered(x) {
  if (!x) return { known: [], read: null };
  const said = x.points.filter((p) => p.c);
  const left = x.known.filter((k) => !said.some((p) => sameWords(k.c, p.c)));
  return { known: [...left, ...said.filter((p) => p.named).map((p) => ({ c: p.c, named: p.named, now: p.c }))], read: x.read };
}

function moved(k, read, at, now) {
  const i = k.now && read ? read.findIndex((c) => sameWords(c, k.now)) : -1;
  if (i < 0) return k;
  const j = at.from.includes(i) ? at.from.indexOf(i) : at.took.findIndex((list) => list.includes(i));
  return { ...k, now: now[j] ?? null };
}

const coversCheck = (named, c) => !c.check || named.check === c.check;

const knownOn = (x, c) => x.known.find((k) => sameWords(k.c, c) && coversCheck(k.named, c))?.named ?? null;

// the tests a card named on an earlier text of a criterion it names
export function namedOnEarlier(x, c) {
  return x.known.filter((k) => k.now && sameWords(k.now, c) && !(sameWords(k.c, c) && coversCheck(k.named, c))).map((k) => k.named);
}

// a criterion is followed by its words; one whose words are gone is the one that took its place, unless that one stood there before under another number
function stand(p, seen, now) {
  const i = p.c ? now.findIndex((c) => sameCriterion(c, p.c)) : -1;
  if (i >= 0) return { ...p, n: i + 1, c: now[i] };
  const at = p.n != null ? now[p.n - 1] : null;
  if (at && !(seen ?? []).some((c) => sameCriterion(c, at))) return { ...p, c: at };
  return { ...p, n: null };
}

export function follow(x, now, brought) {
  const before = x.points;
  const { known, read } = remembered(x);
  const at = read ? standing(read, now) : null;
  x.known = at ? known.map((k) => moved(k, read, at, now)) : known;
  x.points = x.whole ? brought.map((i) => ({ n: i + 1, c: now[i] })) : before.map((p) => stand(p, x.seen, now));
  for (const p of x.points) p.named = p.c ? knownOn(x, p.c) : null;
  x.seen = now;
  x.read = now;
}

function pointsOf(x) {
  const out = [];
  for (const p of x.points) if (p.n != null && !out.some((y) => y.n === p.n)) out.push(p);
  return out.sort((y, z) => y.n - z.n);
}

const numbers = (ns) => (ns.length > 1 ? `criteria ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}` : `criterion ${ns[0]}`);

const SHOWN = 5;
const forItems = (about) => (about.length ? ` for ${about.slice(0, SHOWN).map((x) => `"${x}"`).join(', ')}${about.length > SHOWN ? ` and ${about.length - SHOWN} more` : ''}` : '');

// what the card reads as, and for each criterion where it comes from: a criterion of a requirement, or the failing test of a defect
export function textBrought(card, leaves) {
  const all = leaves.map((x) => ({ ...x, points: pointsOf(x) }));
  const said = all.filter((x) => x.points.length);
  const use = said.length ? said : all;
  const names = use.map((x) => `${x.text.title ?? ''} (${x.points.length ? numbers(x.points.map((p) => p.n)) : 'no criterion yet'})`).join('; ') + forItems(card.about ?? []);
  const test = card.kind === 'defect' ? card.redTest?.test ?? null : null;
  const each = use.flatMap((x) => x.points.map((p) => ({ c: p.c, from: { ref: x.ref, point: p } })));
  if (test) {
    const { check } = card.redTest;
    each.push({ c: fixed({ text: `the test "${test}" passes`, by: 'run', ...(check ? { check } : {}) }), from: { test: check ? { check, tests: card.redTest.tests ?? [test] } : null } });
  }
  const join = (key, by) => [...new Set(use.map((x) => x.text[key]).filter(Boolean))].join(by) || null;
  return {
    title: card.kind !== 'defect' ? names : test ? `${names}: ${test === card.redTest.check ? `the check ${test}` : `the test "${test}"`} ${card.redTest.gone ? 'is gone' : 'fails'}` : `${names}: broken`,
    why: null, plain: join('plain', ' '), criteria: each.map((x) => x.c), doc: join('doc', '\n\n'),
    whence: each.map((x) => x.from),
  };
}
