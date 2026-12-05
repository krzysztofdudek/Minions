import { cut } from './util.mjs';

// an older record keeps a drift entry as its question alone and asked it to the owner at once
export function driftEntries(review) {
  return (review?.verdict?.drift ?? []).map((d) => (typeof d === 'string' ? { question: d } : d));
}

function became(b, call) {
  if (call.state === 'open') return `waits for the lead (L${call.no})`;
  const why = call.note ? `: ${cut(call.note, 120)}` : '';
  const o = call.outcome ?? {};
  if (o.left) return `left as it is (${b.label(o.left)}, L${call.no})${why}`;
  if (o.card) return `filed as card ${b.label(o.card)} (L${call.no})${why}`;
  if (o.question) return `${askedText(b, b.questions.get(o.question))} (L${call.no})${why}`;
  return `closed (L${call.no})${why}`;
}

function askedText(b, q) {
  return `asked the owner as ${b.label(q)}${q.answer ? `, answered: ${cut(q.answer.text, 80)}` : ', not answered yet'}`;
}

export function driftOf(b, review) {
  const calls = b.driftCalls(review.id);
  return driftEntries(review).map((d, i) => {
    const call = calls.find((l) => l.entry === i + 1);
    if (call) return { question: d.question, call: call.id, became: became(b, call) };
    const q = [...b.questions.values()].find((x) => x.review === review.id && x.text === d.question);
    return { question: d.question, call: null, became: q ? askedText(b, q) : 'not recorded' };
  });
}
