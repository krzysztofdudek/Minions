import { planChanges, planWord } from './planchanges.mjs';
import { byRank } from './state.mjs';

export const PLAN_CHANGES_LOOK = 'plan-changes';
export const PLAN_LOOK = /^plan:(.+)$/i;

export function lookEntry(raw) {
  const s = String(raw);
  if (/^https?:\/\//i.test(s)) return { url: s };
  if (s === PLAN_CHANGES_LOOK) return { changes: true };
  const m = s.match(PLAN_LOOK);
  return m ? { plan: m[1] } : { exhibit: s };
}

export function lookWords(l) {
  if (l.url) return l.url;
  if (l.changes) return 'the changes of the Plan';
  if (l.plan) return `the Plan of ${l.plan}`;
  return `exhibit ${l.exhibit}`;
}

export function lookRaw(l) {
  return l.url ?? (l.changes ? PLAN_CHANGES_LOOK : l.plan ? `plan:${l.plan}` : l.exhibit);
}

const row = (b, c) => ({ no: c.no, title: c.title, plain: c.plain ?? null, word: planWord(b, c), column: b.column(c) });

// What the owner opens in place from a question: the cards of a tag as the Plan lists them now, or the cards the Plan marks as changed since he last marked it seen.
export function lookJson(b, l) {
  if (l.plan) {
    const cards = [...b.cards.values()].filter((c) => c.tags.includes(l.plan) && c.mark !== 'dropped').sort(byRank).map((c) => row(b, c));
    return { ...l, title: b.series.get(l.plan)?.title ?? null, cards, accepted: cards.filter((c) => !['idea', 'being considered'].includes(c.word)).length };
  }
  if (l.changes) {
    const ch = planChanges(b);
    return { ...l, since: ch.since, start: ch.start, counts: ch.counts, cards: ch.cards.map((x) => ({ ...row(b, b.find('card', x.no)), kinds: x.kinds })) };
  }
  return l;
}
