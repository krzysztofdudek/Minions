import { MARKERS_ITEM, coveredBy, doubtJudged, openRepairs } from './state.mjs';
import { cut } from './util.mjs';

export const CONSOLE_LEADS = new Set(['drift', 'doubt']);

// calls the engine made once and makes no more: one that only wrote a card's line for the owner, rewrote a question in his language, wrote the tool's phrases or read an answer
export const RETIRED_CALLS = ['plain', 'word', 'phrase', 'keeps', 'ideas', 'shape'];

export function landedItems(x) {
  return x.state === 'landed' ? (x.landed.protect ?? []).filter((p) => !p.startsWith(MARKERS_ITEM)) : [];
}

export function unjudgedItems(b, ref, items) {
  const asked = b.flagDoubts(ref).filter(doubtJudged).flatMap((d) => d.items);
  return items.filter((i) => !coveredBy(asked, i));
}

export function reviewersClear(b) {
  return !!b.config.get('review.clears');
}

export function flagSettled(b, ref, items = null) {
  if (b.fine.has(ref)) return { fine: true };
  const cleared = b.flagCleared(ref);
  if (cleared) return { cleared };
  const answered = b.flagAnswered(ref, items);
  if (answered) return { answered };
  return null;
}

export function doubtWaiting(b, ref) {
  return b.flagDoubts(ref).find((d) => d.lead.state === 'open' || (d.question && !d.question.answer)) ?? null;
}

function probeRepo(b, p) {
  return b.cards.get(p.card)?.repo ?? null;
}

function probeArea(b, p) {
  return b.cards.get(p.card)?.area ?? null;
}

export function debtFlags(b, repo, area) {
  const out = [];
  for (const x of b.batches.values()) {
    if (x.state !== 'landed' || (x.repo ?? null) !== (repo ?? null) || (area != null && x.area !== area)) continue;
    const items = landedItems(x);
    if (!items.length || flagSettled(b, x.id, items) || doubtWaiting(b, x.id)) continue;
    out.push({ ref: x.id, items });
  }
  for (const p of b.probes.values()) {
    if (!p.retired || probeRepo(b, p) !== (repo ?? null) || (area != null && probeArea(b, p) !== area)) continue;
    if (flagSettled(b, p.id) || doubtWaiting(b, p.id)) continue;
    const cited = p.retired.decision ? b.decisions.get(p.retired.decision) : null;
    out.push({ ref: p.id, items: [`retired${p.retired.by ? ` by ${p.retired.by}` : ''}${cited ? ` under D${cited.no}` : ''}: ${p.retired.why ?? 'no reason given'}`] });
  }
  return out;
}

export function flagBatches(b, flag) {
  const x = b.batches.get(flag.ref);
  if (x) return [x];
  const p = b.probes.get(flag.ref);
  return p ? openRepairs(p).map((r) => (r.batch ? b.batches.get(r.batch) : null)).filter(Boolean) : [];
}

export function flagAuthors(b, flags) {
  const out = new Set();
  for (const f of flags) {
    for (const x of flagBatches(b, f)) x.workers.forEach((w) => out.add(w));
    const p = b.probes.get(f.ref);
    if (p?.retired?.by) out.add(p.retired.by);
  }
  return out;
}

export function flagLines(b, review) {
  return (review.flags ?? []).map((f) => `${b.label(f.ref)}: ${f.items.join('; ')}`);
}

export function settledText(b, s) {
  if (s.fine) return 'the owner said it is fine';
  if (s.cleared) return `${s.cleared.by} cleared it in ${b.label(s.cleared.review)}, said: ${cut(s.cleared.why, 160)}`;
  const call = s.answered?.lead;
  if (call?.outcome?.card) return `the lead filed card ${b.cards.get(call.outcome.card)?.no ?? '?'} to restore it (L${call.no}): ${cut(call.note ?? '', 120)}`;
  if (call?.outcome?.kept) return `the lead kept the change (L${call.no}): ${cut(call.note ?? '', 120)}`;
  if (s.answered) return `the ${s.answered.question.answer.by === 'owner' ? 'owner' : 'lead'} answered ${b.label(s.answered.question)}: ${cut(s.answered.question.answer.text, 120)}`;
  return '';
}

export function doubtText(b, d) {
  if (!d) return '';
  if (d.question) return `${d.review.reviewer} doubts it in ${b.label(d.review)}; asked the ${d.question.to === 'owner' ? 'owner' : 'lead'} as ${b.label(d.question)}`;
  return `${d.review.reviewer} doubts it in ${b.label(d.review)}; the lead decides it (L${d.lead.no})`;
}
