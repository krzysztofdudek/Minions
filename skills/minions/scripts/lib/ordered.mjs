import { asOne } from './about.mjs';
import { cut, localDay } from './util.mjs';

export const ORIGINS = ['source', 'owner', 'exists'];
export const ORIGIN_TEXT = { source: 'a line of a source', owner: "the owner's own words", exists: 'written from what exists' };
export const NO_REASON = 'no reason recorded';
const EXISTS_TEXT = 'written from what the product already does';

// "1", "Tak" or "ok" agree without saying why: such a yes needs the question it answered beside it
export function shortYes(words) {
  const w = String(words ?? '').trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return w.length <= 3;
}

const scopeCards = (scope) => (scope ?? []).flatMap((s) => (String(s).startsWith('card:') ? String(s).slice(5).split(',') : []));

function questionCards(b, q) {
  const pick = q.answer.pick ? q.acts[q.answer.pick - 1] : null;
  return new Set([...(pick?.cards ?? []), ...scopeCards(q.answer.scope), ...asOne(b, q).flatMap((x) => [...x.blocks, ...(x.card ? [x.card] : [])])]);
}

// the questions the owner answered, by every card each one names
function answeredIndex(b) {
  return b.m('ordered.questions', () => {
    const by = new Map();
    for (const q of b.questions.values()) {
      if (!q.answer || q.answer.by !== 'owner' || q.answer.rewritten) continue;
      for (const id of questionCards(b, q)) {
        const list = by.get(id) ?? [];
        list.push(q);
        by.set(id, list);
      }
    }
    return by;
  });
}

// the question whose answer agreed the card: answered with the same words, before the acceptance
function questionBehind(b, c) {
  const a = c.accepted;
  const words = String(a.words ?? '').trim();
  const found = (answeredIndex(b).get(c.id) ?? []).filter((q) => q.answer.n <= a.n && String(q.answer.words ?? '').trim() === words);
  return found.sort((x, y) => y.answer.n - x.answer.n)[0] ?? null;
}

function agreedOf(c) {
  const a = c.accepted;
  const at = a.at ?? (c.agreed && c.agreed.n === a.n ? c.agreed.at : null);
  return { by: a.by, at, day: at ? localDay(at) : null };
}

// What ordered a requirement and who: the lines of a source it quotes, the owner's sentence, the question he answered when his yes was short,
// or the session writing from what the product already does; one agreed with nothing of these behind its yes has no reason recorded.
export function orderedOf(b, c) {
  if (c.kind !== 'requirement' || !c.accepted) return null;
  const a = c.accepted;
  const agreed = agreedOf(c);
  const quotes = c.quotes ?? [];
  const origin = quotes.length ? 'source' : a.rule === 'session' ? 'exists' : a.rule === 'owner' ? 'owner' : null;
  let reason;
  if (quotes.length) reason = { kind: 'source', quotes: quotes.map((q) => ({ ref: q.ref, day: q.day, lines: q.lines, text: q.text })) };
  else if (a.rule === 'session') reason = { kind: 'exists' };
  else if (a.rule === 'owner' && a.words && !shortYes(a.words)) reason = { kind: 'words', words: a.words };
  else {
    const q = a.rule === 'owner' && a.words ? questionBehind(b, c) : null;
    reason = q
      ? { kind: 'question', words: a.words, question: { label: b.label(q.id), text: q.text, picked: q.answer.pick ? q.options[q.answer.pick - 1] : null, answer: q.answer.text ?? null, day: localDay(q.answer.at) } }
      : { kind: 'none', words: a.words ?? null };
  }
  return { origin, reason, agreed };
}

const whoText = (agreed) => `${agreed.by === 'owner' ? 'the owner' : agreed.by}${agreed.day ? ` on ${agreed.day}` : ''}`;

// the lines of show: what ordered it, then its origin with who agreed and when; the quotes of a source are told by the lines that list them
export function orderedLines(b, c) {
  const o = orderedOf(b, c);
  if (!o) return [];
  const r = o.reason;
  const out = [];
  if (r.kind === 'words') out.push(`comes from: the owner's words on ${o.agreed.day}: "${cut(r.words, 200)}"`);
  if (r.kind === 'question') {
    const q = r.question;
    out.push(`comes from: the question the owner answered on ${q.day} (${q.label}): "${cut(q.text, 200)}" · ${q.picked != null ? `he picked: "${cut(q.picked, 120)}"` : `his answer: "${cut(q.answer ?? '', 120)}"`} · his words: "${cut(r.words, 60)}"`);
  }
  if (r.kind === 'exists') out.push(`comes from: ${EXISTS_TEXT}`);
  if (r.kind === 'none') out.push(`comes from: ${NO_REASON}${r.words ? `: his yes was "${cut(r.words, 60)}", and the record holds no question, sentence or source line behind it` : ''}; listed for the lead`);
  out.push(`ordered by: ${o.origin ? ORIGIN_TEXT[o.origin] : 'nobody the record names'} · agreed by ${whoText(o.agreed)}`);
  return out;
}

export function orderedJson(b, c) {
  const o = orderedOf(b, c);
  if (!o) return null;
  const r = o.reason;
  const reason = r.kind === 'exists' ? { kind: 'exists', text: EXISTS_TEXT } : r.kind === 'none' ? { kind: 'none', text: NO_REASON, words: r.words } : r;
  return { origin: o.origin, reason, agreed: { by: o.agreed.by, day: o.agreed.day } };
}

export function unreasoned(b, cards = [...b.cards.values()]) {
  return cards.filter((c) => c.kind === 'requirement' && c.mark !== 'dropped' && orderedOf(b, c)?.reason.kind === 'none');
}

export function originCounts(b, cards) {
  const out = { source: 0, owner: 0, exists: 0, none: 0 };
  for (const c of cards) {
    const o = orderedOf(b, c);
    if (o) out[o.origin ?? 'none']++;
  }
  return out;
}
