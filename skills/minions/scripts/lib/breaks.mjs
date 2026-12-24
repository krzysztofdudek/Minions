import { parseLabel } from './ids.mjs';
import { cut } from './util.mjs';
import { namedOn } from './ending.mjs';

export const BREAKS_HOW = 'quote what it breaks: "breaks": {"card": <n>, "quote": "…"} for a criterion, {"requirement": <n>, "quote": "…"}, {"owner": "D<n>", "quote": "…"} or {"test": "<name>"}; if it breaks nothing written, "beyond": true';
export const SHOWS_HOW = 'exactly one of "test": "<the failing test that shows it, by its exact name>", "cmd": "<a command that exits 1 while the fault is there>" or, on a [see] or [owner] criterion only, "seen": "<what was seen>"';
export const LEAF_HOW = `a finding that blocks nothing takes one of three forms: it breaks the criterion of an agreed requirement, "breaks": {"requirement": <n>, "quote": "<the criterion's words>"} with ${SHOWS_HOW}; or it proposes a requirement, "beyond": true (or "argues" in place of "breaks") with "title", "plain" and "done" criteria; or it adds to a card or proposal that exists, "adds_to": <its number>`;

const ELLIPSIS = /^(?:…|\.{3})+|(?:…|\.{3})+$/g;
const loose = (t) => String(t ?? '').normalize('NFC').toLowerCase().replace(/[“”„«»"]/g, '"').replace(/[‘’`]/g, "'").replace(/\s+/g, ' ').trim();
const words = (t) => (String(t).match(/[\p{L}\p{N}]+/gu) ?? []).length;

function quoted(quote, texts) {
  const q = loose(String(quote).trim().replace(/^["“„«']+|["”»']+$/g, '').replace(ELLIPSIS, ''));
  if (!q) return { problem: 'its quote is empty' };
  const hit = texts.map(loose).find((t) => t.includes(q));
  if (hit == null) return { problem: 'its quote is not in what it names: copy the words exactly' };
  if (words(q) < 3 && q !== hit) return { problem: 'its quote is shorter than three words: quote the whole sentence it breaks' };
  return { ok: true };
}

function cardFrom(b, value) {
  const p = parseLabel(String(value ?? ''));
  return p?.kind === 'card' ? b.wholeOf(b.findLabel(p)) : null;
}

// returns { breaks }, { argues } or { beyond: true }, or { problem } that names what to add
export function breaksOf(b, raw) {
  const has = raw.breaks != null;
  const argues = raw.argues != null;
  if (raw.beyond != null && typeof raw.beyond !== 'boolean') return { problem: '"beyond" is true or false' };
  if (has && argues) return { problem: 'it says both what it breaks and what it argues with: give one' };
  if ((has || argues) && raw.beyond) return { problem: `it says both what it ${has ? 'breaks' : 'argues with'} and that it is beyond: give one` };
  const stops = stopsOf(b, raw, has);
  if (stops.problem) return stops;
  const at = stops.card ? { stops: stops.card } : {};
  if (raw.beyond) return { beyond: true, ...at };
  if (!has && !argues) return { problem: `it names nothing it breaks; ${BREAKS_HOW}` };
  const key = has ? 'breaks' : 'argues';
  const named = namedOf(b, raw[key], key);
  return named.problem ? named : { [key]: named.ref, ...at };
}

// the ordered card that cannot be finished until the owner decides the proposal
function stopsOf(b, raw, has) {
  if (raw.stops == null) return {};
  if (has) return { problem: '"stops" goes with a finding that is beyond or argues with what is written: one that breaks something is a defect of its own' };
  const c = cardFrom(b, raw.stops);
  if (!c) return { problem: `"stops" names the card the owner ordered that cannot be finished without deciding it, got ${JSON.stringify(raw.stops)}` };
  if (!c.accepted || c.kind === 'requirement' || c.mark === 'dropped' || c.landed || c.done) return { problem: `"stops" names card ${c.no}, which is no ordered work still to finish` };
  return { card: c.id };
}

function namedOf(b, x, key) {
  const how = key === 'breaks' ? BREAKS_HOW : `"argues": {"card": <n>, "quote": "…"}, {"requirement": <n>, "quote": "…"} or {"owner": "D<n>", "quote": "…"}`;
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { problem: `"${key}" is one object; ${how}` };
  const named = ['requirement', 'card', 'owner'].filter((k) => x[k] != null);
  if (typeof x.quote !== 'string' && !(key === 'breaks' && x.test != null)) return { problem: `"${key}" carries the quote as one string; ${how}` };
  if (key === 'breaks' && x.test != null) {
    if (typeof x.test !== 'string' || !x.test.trim()) return { problem: `"breaks" names a test by its exact name, as one string; ${how}` };
    if (named.length) return { problem: `"breaks" names one of requirement, card, owner or test; ${how}` };
    return { ref: { test: x.test.trim() } };
  }
  if (named.length !== 1) return { problem: `"${key}" names one of requirement, card or owner; ${how}` };
  if (x.requirement != null) {
    const c = cardFrom(b, x.requirement);
    if (!c || c.kind !== 'requirement') return { problem: `"${key}" names requirement ${x.requirement}, and there is no such requirement` };
    if (c.mark === 'dropped') return { problem: `requirement ${c.no} is dropped: it promises nothing` };
    if (key === 'breaks' && b.suspended(c)) return { problem: `requirement ${c.no} is stale: it is suspended until ${b.suspendedUntil(c)}, and nothing breaks it meanwhile; name a criterion of an accepted card or the owner's words it breaks, or say it is beyond` };
    const way = b.onItsWay(c).filter((w) => w.agreed || w.part.what === 'new');
    const coming = way.find((w) => w.part.what === 'new');
    if (key === 'breaks' && coming) return { problem: `requirement ${c.no} is on its way with C${coming.ch.no}: it holds no text in force until the last of its cards lands, and nothing breaks it meanwhile; name a criterion of an accepted card or the owner's words it breaks, or say it is beyond` };
    const q = quoted(x.quote, [c.title, c.plain, ...c.criteria.map((k) => k.text), c.doc].filter(Boolean));
    const incoming = q.problem ? way.find((w) => w.part.set && quoted(x.quote, [w.part.set.title, w.part.set.plain, ...(w.part.set.criteria ?? []).map((k) => k.text), w.part.set.doc].filter(Boolean)).ok) : null;
    if (incoming) return { problem: `requirement ${c.no}: its quote is in C${incoming.ch.no}, a change on its way, not in the text in force: until it comes into force the earlier text is what a finding ${key === 'breaks' ? 'breaks' : 'argues with'}` };
    return q.problem ? { problem: `requirement ${c.no}: ${q.problem}` } : { ref: { ref: c.id, quote: x.quote.trim() } };
  }
  if (x.card != null) {
    const c = cardFrom(b, x.card);
    if (!c) return { problem: `"${key}" names card ${x.card}, and there is no such card` };
    if (!c.accepted) return { problem: `card ${c.no} is not accepted: only a criterion of an accepted card is ${key === 'breaks' ? 'something it breaks' : 'written'}` };
    if (x.criterion != null && !(Number.isInteger(x.criterion) && x.criterion >= 1 && x.criterion <= c.criteria.length)) return { problem: `card ${c.no} has criteria 1 to ${c.criteria.length}, got ${JSON.stringify(x.criterion)}` };
    const picks = x.criterion != null ? [x.criterion] : c.criteria.map((_, i) => i + 1);
    const k = picks.find((i) => quoted(x.quote, [c.criteria[i - 1].text]).ok);
    if (k == null) {
      const q = picks.length ? quoted(x.quote, picks.map((i) => c.criteria[i - 1].text)) : { problem: 'it has no criterion' };
      return { problem: `card ${c.no}${x.criterion != null ? `, criterion ${x.criterion}` : ''}: ${q.problem ?? 'its quote is not in one criterion'}` };
    }
    return { ref: { ref: c.id, criterion: k, quote: x.quote.trim() } };
  }
  const p = parseLabel(String(x.owner));
  const ent = p && ['decision', 'question'].includes(p.kind) ? namedOn(b, String(x.owner))?.thing : null;
  if (!ent) return { problem: `"owner" names a decision or a question (D<n> or Q<n>) that holds his words, got ${JSON.stringify(x.owner)}` };
  const texts = p.kind === 'decision'
    ? (ent.words != null || ent.by === 'owner' ? [ent.words, ent.text] : [])
    : (ent.answer && (ent.answer.by === 'owner' || ent.answer.words != null) ? [ent.answer.text, ent.answer.words] : []);
  const label = b.label(ent);
  if (!texts.filter(Boolean).length) return { problem: `${label} holds no words of the owner` };
  const q = quoted(x.quote, texts.filter(Boolean));
  return q.problem ? { problem: `${label}: ${q.problem}` } : { ref: { ref: b.entity(ent.id)?.id ?? label, quote: x.quote.trim() } };
}

function whatText(b, x) {
  if (x.test != null) return `the test "${cut(x.test, 200)}"`;
  const ent = b.entity(x.ref) ?? namedOn(b, x.ref)?.thing;
  return !ent ? 'something gone' : ent.kind_ === 'card' ? (x.criterion ? `criterion ${x.criterion} of ${ent.kind === 'requirement' ? 'requirement' : 'card'} ${ent.no}` : `requirement ${ent.no}`) : `the owner's words in ${b.label(ent)}`;
}

function whatJson(b, x) {
  if (x.test != null) return { test: x.test };
  const ent = b.entity(x.ref) ?? namedOn(b, x.ref)?.thing;
  return { ...(ent ? { [ent.kind_ === 'card' ? (x.criterion ? 'card' : 'requirement') : 'owner']: ent.kind_ === 'card' ? ent.no : b.label(ent) } : {}), ...(x.criterion ? { criterion: x.criterion } : {}), quote: x.quote };
}

export function breaksText(b, f) {
  if (f.beyond) return 'beyond: it breaks nothing written';
  if (f.argues) return `argues with ${whatText(b, f.argues)}: "${cut(f.argues.quote, 300)}"`;
  if (f.breaks?.test != null) return `breaks ${whatText(b, f.breaks)}`;
  return f.breaks ? `breaks ${whatText(b, f.breaks)}: "${cut(f.breaks.quote, 300)}"` : null;
}

export function breaksJson(b, f) {
  if (f.beyond) return { beyond: true };
  if (f.argues) return { argues: whatJson(b, f.argues) };
  return f.breaks ? { breaks: whatJson(b, f.breaks) } : null;
}

// where the quoted criterion stands now, or -1: a number alone says nothing once the words are gone, and only chooses among those that carry them
export function quotedAt(card, { criterion, quote }) {
  const exact = card.criteria.map((k, i) => (k.text === quote ? i : -1)).filter((i) => i >= 0);
  const hits = exact.length ? exact : card.criteria.map((k, i) => (quoted(quote ?? '', [k.text]).ok ? i : -1)).filter((i) => i >= 0);
  return hits.includes(criterion - 1) ? criterion - 1 : hits[0] ?? -1;
}

// the criterion a named thing stands on: the one it names, or the one its quote is taken from
export function criterionOf(card, x) {
  if (Number.isInteger(x.criterion)) return x.criterion;
  const i = card.criteria.findIndex((k) => quoted(x.quote ?? '', [k.text]).ok);
  return i < 0 ? null : i + 1;
}
