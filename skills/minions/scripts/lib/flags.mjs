import { MARKERS_ITEM, coveredBy, doubtJudged } from './state.mjs';
import { cut, nowIso, personAt } from './util.mjs';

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

export function debtFlags(b, repo, area) {
  const out = [];
  for (const x of b.batches.values()) {
    if (x.state !== 'landed' || !b.sameRepo(x.repo, repo) || (area != null && x.area !== area)) continue;
    const items = landedItems(x);
    if (!items.length || flagSettled(b, x.id, items) || doubtWaiting(b, x.id)) continue;
    out.push({ ref: x.id, items });
  }
  return out;
}

const landedHere = (b) => [...b.batches.values()].filter((x) => x.state === 'landed' && x.landed.commit);
const whatLanded = (b, x) => ({ repo: b.repoKey(x.repo), commit: x.landed.commit, at: x.landed.at, cards: [...x.active] });

// each landing of this machine that holds something nobody judged yet, with the doubt a reviewer has of it
export function landedFlags(b) {
  return landedHere(b).flatMap((x) => {
    const items = landedItems(x);
    if (!items.length || flagSettled(b, x.id, items)) return [];
    return [{ ...whatLanded(b, x), items, doubt: doubtWaiting(b, x.id)?.doubt ?? null }];
  });
}

// each landing of this machine that no review has looked at yet; taken: since when a machine reviews it
export function landedDebt(b) {
  const reviews = [...b.reviews.values()].filter((r) => r.kind === 'debt' && !r.verdict);
  return landedHere(b).filter((x) => b.debtBatches(x.repo ?? null).includes(x)).map((x) => {
    const review = reviews.find((r) => b.sameRepo(r.repo, x.repo) && (!r.area || r.area === x.area));
    return { ...whatLanded(b, x), lines: x.landed.lines, taken: review ? { at: review.at, machine: review.machine } : null };
  });
}

export function flagBatches(b, flag) {
  const x = b.batches.get(flag.ref);
  return x ? [x] : [];
}

export function flagAuthors(b, flags) {
  const out = new Set();
  for (const f of flags) for (const x of flagBatches(b, f)) x.workers.forEach((w) => out.add(w));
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
  if (s.answered) return `${personAt(s.answered.question.answer)?.name ?? (s.answered.question.answer.by === 'owner' ? 'the owner' : 'the lead')} answered ${b.label(s.answered.question)}: ${cut(s.answered.question.answer.text, 120)}`;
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
