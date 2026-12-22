import { MARKERS_ITEM, coveredBy, doubtJudged, openRepairs } from './state.mjs';
import { cut, nowIso } from './util.mjs';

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

const collapsed = (text) => String(text).trim().replace(/\s+/g, ' ');

export function ruleOfWords(b, words) {
  if (words == null) return null;
  return [...b.decisions.values()].findLast((d) => d.words && collapsed(d.words) === collapsed(words) && b.decisionInForce(d, nowIso())) ?? null;
}

export function clearsGround(b) {
  const words = b.config.raw['review.clears']?.words;
  if (!reviewersClear(b) || !words) return null;
  const rule = ruleOfWords(b, words);
  return `on his words "${collapsed(words)}"${rule ? ` (rule ${b.label(rule.id)})` : ''}`;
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
  return b.flagDoubts(ref).find((d) => d.entry.state === 'open' || (d.question && !d.question.answer)) ?? null;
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
  const x = s.answered?.entry;
  if (x?.outcome?.card) return `the lead filed card ${b.cards.get(x.outcome.card)?.no ?? '?'} to restore it (${entryLabel(b, x)}): ${cut(x.note ?? '', 120)}`;
  if (x?.outcome?.kept) return `the lead kept the change (${entryLabel(b, x)}): ${cut(x.note ?? '', 120)}`;
  if (s.answered) return `the ${s.answered.question.answer.by === 'owner' ? 'owner' : 'lead'} answered ${b.label(s.answered.question)}: ${cut(s.answered.question.answer.text, 120)}`;
  return '';
}

export function doubtText(b, d) {
  if (!d) return '';
  if (d.question) return `${d.review.reviewer} doubts it in ${b.label(d.review)}; asked the ${d.question.to === 'owner' ? 'owner' : 'lead'} as ${b.label(d.question)}`;
  return `${d.review.reviewer} doubts it in ${b.label(d.review)}; the lead decides it (${entryLabel(b, d.entry)})`;
}

// a drift entry or a doubt named the way its command takes it: V12 doubt 2
export function entryLabel(b, x) {
  return `${b.label(x.review)} ${x.kind} ${x.entry}`;
}
