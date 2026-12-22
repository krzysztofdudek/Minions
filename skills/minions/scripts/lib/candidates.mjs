import { criterionText } from './input.mjs';
import { cut, plural } from './util.mjs';
import { changeParts, partBase } from './state.mjs';
import { textOf as baseOf, meets as textsMeet } from './rebase.mjs';

const SHOWN = 20;
const live = (c) => c.mark !== 'dropped';
const open = (ch) => !ch.applied && !ch.dropped;

// what a text names that another text could name too: words in backticks, flags and dotted setting keys, and the word after the tool's name
const NAMED = [/`([^`\n]{2,60})`/g, /(?<![\w-])(--[a-z][\w-]*)/g, /(?<![\w.])([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+)(?![\w(])/g, /\bminions ([a-z][a-z-]+)/g];
const FILES = /\.(?:m?js|json|md|ya?ml|txt|sh|html|css)$/;

export function namedIn(text) {
  const out = new Set();
  for (const re of NAMED) {
    for (const m of String(text ?? '').matchAll(re)) {
      const name = m[1].trim().toLowerCase();
      if (name.length > 1 && !FILES.test(name) && !/^\d/.test(name)) out.add(name);
    }
  }
  return out;
}

const textOf = (c) => [c.title, c.plain, ...(c.criteria ?? []).map((k) => k.text), c.doc].filter(Boolean).join('\n');

function below(b, card) {
  const out = [];
  const seen = new Set([card.id]);
  for (let level = b.ledTo(card); level.length;) {
    const next = [];
    for (const c of level) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (live(c)) out.push(c);
      next.push(...b.ledTo(c));
    }
    level = next;
  }
  return out;
}

function changedText(b, ch) {
  const card = b.cards.get(ch.on);
  if (ch.what === 'edit' && card) return textOf({ ...card, ...(ch.set ?? {}), criteria: ch.set?.criteria ?? card.criteria });
  return [ch.summary, ...(ch.rules ?? []).map((id) => b.decisions.get(id)?.text)].filter(Boolean).join('\n');
}

// the parts a change writes: a change above is its one part; a change that travels with cards is the part it was filed with and those that joined it
function partsOfChange(ch) {
  return ch.travels ? changeParts(ch) : [{ what: ch.what, on: ch.on, set: ch.set, primary: true }];
}

function partText(b, ch, p) {
  if (p.primary && !ch.travels) return changedText(b, ch);
  const card = p.on ? b.cards.get(p.on) : null;
  if (p.what === 'edit' && card) return textOf({ ...card, ...(p.set ?? {}), criteria: p.set?.criteria ?? card.criteria });
  if (p.what === 'new' && card) return textOf(card);
  if (p.what === 'rule' || p.what === 'narrow') return b.decisions.get(p.decision)?.text ?? '';
  return p.primary ? ch.summary : '';
}

// two changes that travel with cards meet where their texts of one requirement change the same part; a change above meets by the places it alters
function travelMeets(b, x, y) {
  for (const p of changeParts(x).filter((q) => q.what === 'edit')) {
    const req = b.cards.get(p.on);
    if (!req) continue;
    for (const q of changeParts(y).filter((r) => r.on === p.on)) {
      if (q.what === 'retire') return true;
      if (q.what !== 'edit') continue;
      const pb = partBase(req, p) ?? baseOf(req);
      const qb = partBase(req, q) ?? baseOf(req);
      if (textsMeet(pb, p.set ?? {}, qb, q.set ?? {})) return true;
    }
  }
  return changeParts(x).some((p) => p.what === 'retire' && changeParts(y).some((q) => q.on === p.on));
}

// the parts of a requirement a change alters: its keys, and for its criteria the places that differ from the agreed text
function partsOf(b, ch) {
  if (ch.what !== 'edit') return null;
  const card = b.cards.get(ch.on);
  const keys = new Set(Object.keys(ch.set ?? {}));
  const crit = new Set();
  if (keys.has('criteria') && card) {
    const was = card.agreed?.parts?.criteria ?? card.criteria;
    const now = ch.set.criteria ?? [];
    for (let i = 0; i < Math.max(was.length, now.length); i++) if (was[i]?.text !== now[i]?.text || was[i]?.by !== now[i]?.by) crit.add(i);
    keys.delete('criteria');
  }
  return { keys, crit };
}

function meets(b, x, y) {
  if (x.what === 'rule' && y.what === 'rule') return x.rules.some((id) => y.rules.includes(id));
  if (x.on !== y.on) return false;
  const p = partsOf(b, x);
  const q = partsOf(b, y);
  if (!p || !q) return true;
  return [...p.keys].some((k) => q.keys.has(k)) || [...p.crit].some((i) => q.crit.has(i));
}

// the owner's rules in force whose scope stands on the requirement, a requirement above it, a card under it, or a tag it hangs under
function rulesReaching(b, req, under) {
  if (!req) return [];
  const cards = [req, ...[...b.lineage(req)].map((id) => b.cards.get(id)).filter(Boolean), ...under];
  return [...b.decisions.values()].filter((d) => d.by === 'owner' && b.decisionInForce(d) && (d.scope ?? []).some((s) => {
    if (s.startsWith('tag:')) return b.hangsUnderTag(req, s.slice(4));
    return s.startsWith('card:') && cards.some((c) => b.filterMatches(s, c));
  })).sort((x, y) => x.no - y.no);
}

// What a change must account for, found with no model: every requirement under a text that changes, the requirements whose text names
// the same commands, settings or screens, the changes on their way to the same criterion, and the owner's rules in force that reach its cards or branch.
// A change that travels with cards accounts for what each of its parts touches.
export function candidatesOf(b, ch) {
  const parts = partsOfChange(ch);
  const own = new Set(parts.filter((p) => p.on && ['edit', 'retire', 'new'].includes(p.what)).map((p) => p.on));
  const reqs = parts.filter((p) => p.on && ['edit', 'retire', 'new'].includes(p.what)).map((p) => b.cards.get(p.on)).filter(Boolean);
  const below_ = new Map();
  for (const p of parts.filter((q) => q.what === 'edit' || q.what === 'retire')) {
    const req = b.cards.get(p.on);
    if (req) for (const c of below(b, req)) below_.set(c.id, c);
  }
  const under = [...below_.values()];
  const underReqs = under.filter((c) => c.kind === 'requirement' && c.accepted && !own.has(c.id)).sort((x, y) => x.no - y.no);
  const names = new Set(parts.flatMap((p) => [...namedIn(partText(b, ch, p))]));
  const skip = new Set([...own, ...underReqs.map((c) => c.id)]);
  const named = !names.size ? [] : [...b.cards.values()]
    .filter((c) => c.kind === 'requirement' && live(c) && c.accepted && !skip.has(c.id))
    .map((c) => ({ c, names: [...namedIn(textOf(c))].filter((n) => names.has(n)) }))
    .filter((x) => x.names.length)
    .sort((x, y) => x.c.no - y.c.no);
  const changes = [...b.changes.values()].filter((x) => x.id !== ch.id && open(x) && !x.inForce && (ch.travels && x.travels ? travelMeets(b, ch, x) || travelMeets(b, x, ch) : meets(b, ch, x))).sort((x, y) => x.no - y.no);
  const rules = new Map();
  for (const req of reqs.length ? reqs : [b.cards.get(ch.on) ?? null]) for (const d of rulesReaching(b, req, under)) rules.set(d.id, d);
  return { under: underReqs, named, changes, rules: [...rules.values()].sort((x, y) => x.no - y.no) };
}

const some = (list, line) => (!list.length ? 'none' : `${list.slice(0, SHOWN).map(line).join(' · ')}${list.length > SHOWN ? ` · and ${list.length - SHOWN} more` : ''}`);

export function candidateLines(b, k) {
  return [
    `candidates it accounts for, found with no model: ${plural(k.under.length + k.named.length, 'requirement')}, ${plural(k.changes.length, 'change')} on their way and ${plural(k.rules.length, 'rule')} of the owner`,
    `  under a text that changes: ${some(k.under, (c) => `${c.no} (${cut(c.title, 50)})`)}`,
    `  naming the same commands, settings or screens: ${some(k.named, (x) => `${x.c.no} (${x.names.slice(0, 3).join(', ')})`)}`,
    `  changes on their way to the same criterion: ${some(k.changes, (x) => `C${x.no} (${cut(x.summary, 50)})`)}`,
    `  rules of the owner that reach its cards or branch: ${some(k.rules, (d) => `D${d.no} (${cut(d.text.replace(/\s+/g, ' '), 50)})`)}`,
  ];
}

export function candidatesJson(b, k) {
  return {
    under: k.under.map((c) => c.no),
    named: k.named.map((x) => ({ card: x.c.no, names: x.names })),
    changes: k.changes.map((x) => `C${x.no}`),
    rules: k.rules.map((d) => `D${d.no}`),
  };
}

// the criteria of the requirements a change names as candidates, each with the line of its requirement, for the model to pick against
export function candidateCriteria(b, k) {
  const out = [];
  for (const c of [...k.under, ...k.named.map((x) => x.c)]) {
    if (!c.criteria.length) out.push({ id: `R${c.no}`, req: c, index: null, text: `requirement ${c.no}: ${cut(c.title, 120)}` });
    c.criteria.forEach((x, i) => out.push({ id: `R${c.no}.${i + 1}`, req: c, index: i, text: `requirement ${c.no} (${cut(c.title, 80)}): ${cut(criterionText(x), 200)}` }));
  }
  return out;
}
