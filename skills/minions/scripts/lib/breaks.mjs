import { parseLabel } from './ids.mjs';
import { cut } from './util.mjs';

export const BREAKS_HOW = 'name and quote what it breaks: "breaks": {"requirement": <n>, "quote": "<its words>"}, {"card": <n>, "criterion": <k>, "quote": "<its words>"} for a criterion of an accepted card, or {"owner": "<D or Q>", "quote": "<his words>"} for words of the owner in a decision or an answer; or, when it breaks nothing written, "beyond": true';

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
  return p?.kind === 'card' ? b.findLabel(p) : null;
}

// returns { breaks } or { beyond: true }, or { problem } that names what to add
export function breaksOf(b, raw) {
  const has = raw.breaks != null;
  if (raw.beyond != null && typeof raw.beyond !== 'boolean') return { problem: '"beyond" is true or false' };
  if (has && raw.beyond) return { problem: 'it says both what it breaks and that it is beyond: give one' };
  if (raw.beyond) return { beyond: true };
  if (!has) return { problem: `it names nothing it breaks; ${BREAKS_HOW}` };
  const x = raw.breaks;
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { problem: `"breaks" is one object; ${BREAKS_HOW}` };
  if (typeof x.quote !== 'string') return { problem: `"breaks" carries the quote as one string; ${BREAKS_HOW}` };
  const named = ['requirement', 'card', 'owner'].filter((k) => x[k] != null);
  if (named.length !== 1) return { problem: `"breaks" names one of requirement, card or owner; ${BREAKS_HOW}` };
  if (x.requirement != null) {
    const c = cardFrom(b, x.requirement);
    if (!c || c.kind !== 'requirement') return { problem: `"breaks" names requirement ${x.requirement}, and there is no such requirement` };
    if (c.mark === 'dropped') return { problem: `requirement ${c.no} is dropped: it promises nothing` };
    const q = quoted(x.quote, [c.title, c.plain, ...c.criteria.map((k) => k.text), c.doc].filter(Boolean));
    return q.problem ? { problem: `requirement ${c.no}: ${q.problem}` } : { breaks: { ref: c.id, quote: x.quote.trim() } };
  }
  if (x.card != null) {
    const c = cardFrom(b, x.card);
    if (!c) return { problem: `"breaks" names card ${x.card}, and there is no such card` };
    if (!c.accepted) return { problem: `card ${c.no} is not accepted: only a criterion of an accepted card is something it breaks` };
    if (x.criterion != null && !(Number.isInteger(x.criterion) && x.criterion >= 1 && x.criterion <= c.criteria.length)) return { problem: `card ${c.no} has criteria 1 to ${c.criteria.length}, got ${JSON.stringify(x.criterion)}` };
    const picks = x.criterion != null ? [x.criterion] : c.criteria.map((_, i) => i + 1);
    const k = picks.find((i) => quoted(x.quote, [c.criteria[i - 1].text]).ok);
    if (k == null) {
      const q = picks.length ? quoted(x.quote, picks.map((i) => c.criteria[i - 1].text)) : { problem: 'it has no criterion' };
      return { problem: `card ${c.no}${x.criterion != null ? `, criterion ${x.criterion}` : ''}: ${q.problem ?? 'its quote is not in one criterion'}` };
    }
    return { breaks: { ref: c.id, criterion: k, quote: x.quote.trim() } };
  }
  const p = parseLabel(String(x.owner));
  const ent = p && ['decision', 'question'].includes(p.kind) ? b.findLabel(p) : null;
  if (!ent) return { problem: `"owner" names a decision or a question (D<n> or Q<n>) that holds his words, got ${JSON.stringify(x.owner)}` };
  const texts = p.kind === 'decision'
    ? (ent.words != null || ent.by === 'owner' ? [ent.words, ent.text] : [])
    : (ent.answer && !ent.answer.takenBack && (ent.answer.by === 'owner' || ent.answer.words != null) ? [ent.answer.text, ent.answer.words] : []);
  const label = b.label(ent);
  if (!texts.filter(Boolean).length) return { problem: `${label} holds no words of the owner` };
  const q = quoted(x.quote, texts.filter(Boolean));
  return q.problem ? { problem: `${label}: ${q.problem}` } : { breaks: { ref: ent.id, quote: x.quote.trim() } };
}

export function breaksText(b, f) {
  if (f.beyond) return 'beyond: it breaks nothing written';
  const x = f.breaks;
  if (!x) return null;
  const ent = b.entity(x.ref);
  const what = !ent ? 'something gone' : ent.kind_ === 'card' ? (x.criterion ? `criterion ${x.criterion} of card ${ent.no}` : `requirement ${ent.no}`) : `the owner's words in ${b.label(ent)}`;
  return `breaks ${what}: "${cut(x.quote, 300)}"`;
}

export function breaksJson(b, f) {
  if (f.beyond) return { beyond: true };
  const x = f.breaks;
  if (!x) return null;
  const ent = b.entity(x.ref);
  return { breaks: { ...(ent ? { [ent.kind_ === 'card' ? (x.criterion ? 'card' : 'requirement') : 'owner']: ent.kind_ === 'card' ? ent.no : b.label(ent) } : {}), ...(x.criterion ? { criterion: x.criterion } : {}), quote: x.quote } };
}
