import { cut } from './util.mjs';
import { entryLabel } from './flags.mjs';

// an older record keeps a drift entry as its question alone and asked it to the owner at once
export function driftEntries(review) {
  return (review?.verdict?.drift ?? []).map((d) => (typeof d === 'string' ? { question: d } : d));
}

function became(b, x) {
  const name = entryLabel(b, x);
  if (x.state === 'open') return `waits for the lead (${name})`;
  const why = x.note ? `: ${cut(x.note, 120)}` : '';
  const o = x.outcome ?? {};
  if (o.criterion) return `asked for by ${b.cards.get(o.criterion.ref)?.no}.${o.criterion.n} (${name})${why}`;
  if (o.words) return `kept by his words: "${cut(o.words, 80)}" (${name})${why}`;
  if (o.card) return `filed as card ${b.label(o.card)} (${name})${why}`;
  if (o.question) return `${askedText(b, b.questions.get(o.question) ?? o.gone)} (${name})${why}`;
  return `closed (${name})${why}`;
}

function askedText(b, q) {
  return `asked the owner as ${b.label(q)}${q.answer ? `, answered: ${cut(q.answer.text, 80)}` : ', not answered yet'}`;
}

export function driftOf(b, review) {
  const entries = b.reviewEntries(review.id, 'drift');
  return driftEntries(review).map((d, i) => {
    const x = entries.find((y) => y.entry === i + 1);
    if (x) return { question: d.question, entry: x, call: x.call, became: became(b, x) };
    const q = [...b.questions.values()].find((y) => y.review === review.id && y.text === d.question);
    return { question: d.question, entry: null, call: null, became: q ? askedText(b, q) : 'not recorded' };
  });
}
