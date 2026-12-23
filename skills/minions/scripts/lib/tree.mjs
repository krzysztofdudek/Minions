import { cardsAbout } from './about.mjs';
import { cut } from './util.mjs';
import { notMetJson } from './outcomes.mjs';
import { isMatter } from './door.mjs';

const DAY_MS = 24 * 3600 * 1000;
export const PERIODS = { day: DAY_MS, week: 7 * DAY_MS, all: null };

const inTree = (c) => c.kind === 'requirement' && !!c.accepted && !c.mark;

// The branches of the requirement tree: a top branch is an agreed requirement that hangs under no agreed requirement and holds at least one;
// each agreed requirement under it, at any depth, belongs to it and to the branch right under the top that leads to it.
export function treeIndex(b) {
  return b.m('tree', () => {
    const below = (c) => b.ledTo(c).filter(inTree);
    const tops = [...b.cards.values()].filter((c) => inTree(c) && !b.requirementsOf(c).some(inTree) && below(c).length).sort((x, y) => Number(x.no) - Number(y.no));
    const at = new Map();
    const subs = [];
    for (const top of tops) {
      if (at.has(top.id)) continue;
      at.set(top.id, { top: top.id, sub: null });
      for (const sub of below(top)) {
        if (at.has(sub.id)) continue;
        at.set(sub.id, { top: top.id, sub: sub.id });
        subs.push(sub);
        for (let level = below(sub); level.length;) {
          const next = [];
          for (const c of level) {
            if (at.has(c.id)) continue;
            at.set(c.id, { top: top.id, sub: sub.id });
            next.push(...below(c));
          }
          level = next;
        }
      }
    }
    return { tops, subs, at };
  });
}

// every requirement a card came from, at any depth, nearest first; a requirement counts too, agreed or not
export function requirementsCameFrom(b, card) {
  const reqs = [];
  const seen = new Set([card.id]);
  for (let level = b.cameFrom(card); level.length;) {
    const next = [];
    for (const c of level) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (c.kind === 'requirement') reqs.push(c);
      next.push(...b.cameFrom(c));
    }
    level = next;
  }
  return reqs;
}

// Where a card hangs in the tree: a requirement in the tree is its own place; a card that came from one belongs to the nearest, which is behind it;
// any other card where a hand put it before home made that link, else where the decision model read it, with no requirement behind it.
// A matter has no place in the tree, whatever it came from.
export function homeOf(b, card) {
  if (isMatter(card)) return null;
  const { at } = treeIndex(b);
  const where = (req, by, extra = {}) => ({ req, by, ...at.get(req.id), ...extra });
  if (at.has(card.id)) return where(card, 'requirement');
  const r = requirementsCameFrom(b, card).find((x) => at.has(x.id));
  if (r) {
    const link = card.linked?.[r.id] ?? null;
    return where(r, 'came', { who: link?.by ?? card.by, confirmed: !!link?.home, card });
  }
  // a requirement outside the tree has no place in it, whatever the decision model or a hand wrote in its place record
  if (card.kind === 'requirement') return null;
  const h = card.home;
  const req = h?.req ? b.cards.get(h.req) : null;
  if (req && at.has(req.id)) return where(req, h.hand ? 'hand' : 'sifted', { p: h.p ?? null, who: h.by });
  return null;
}

// a place a card's origin fixes: a requirement of the tree, or the requirement it came from
export function fixedHome(b, card) {
  const h = homeOf(b, card);
  return h && (h.by === 'requirement' || h.by === 'came') ? h : null;
}

export const linkN = (card, req) => card.linked?.[req.id]?.n ?? card.n;

// A card under a requirement restores its text in force when each criterion of it had been proven on the target before the card was put under it;
// otherwise the card builds it, a change on its way.
export function tenseOf(b, card, req) {
  if (b.holdsOthers(req)) return null;
  if (b.onItsWay(req).some((w) => w.ch.cards.includes(card.id))) return 'builds';
  const proven = b.provenOnce(req);
  return proven && proven.n < linkN(card, req) ? 'restores' : 'builds';
}

const tenseIn = (b, h) => (h.card.kind === 'requirement' ? null : tenseOf(b, h.card, h.req));

export const TENSE_TEXT = { restores: 'restores a text in force', builds: 'builds a change on its way' };
export const NOT_BEHIND = 'no requirement behind it';

// a place the decision model gave, or one a hand set before home linked cards, puts no requirement behind a card: it only says which branch counts it
export const backed = (h) => !!h && (h.by === 'came' || h.by === 'requirement');

export function homeText(b, h) {
  if (!h) return null;
  const top = b.cards.get(h.top);
  const req = `requirement ${h.req.no} (${cut(h.req.title, 60)})`;
  const branch = h.req.id === h.top ? 'a top branch' : `in the branch of ${top.no} (${cut(top.title, 60)})`;
  if (h.by === 'sifted') return `${NOT_BEHIND} · the decision model reads it under ${req}, ${branch}${h.p != null ? ` (${h.p.toFixed(2)})` : ''}`;
  if (h.by === 'hand') return `${NOT_BEHIND} · set by hand${h.who ? ` (${h.who})` : ''} under ${req}, ${branch}`;
  if (h.by === 'requirement') return `${req}, ${branch} · a requirement of the tree`;
  const how = h.confirmed ? `put under it by ${h.who}` : `it came from it, linked by ${h.who}`;
  const tense = tenseIn(b, h);
  return `${req}, ${branch} · ${how}${tense ? ` · ${TENSE_TEXT[tense]}` : ''}`;
}

export function homeJson(b, h) {
  if (!h) return null;
  const json = { requirement: h.req.no, top: b.cards.get(h.top).no, sub: h.sub ? b.cards.get(h.sub).no : null, by: h.by, ...(h.by === 'sifted' ? { p: h.p } : {}) };
  if (h.by === 'requirement') return json;
  return { ...json, behind: backed(h), ...(h.by === 'came' ? { who: h.who, confirmed: h.confirmed, tense: tenseIn(b, h) } : {}) };
}

// grown: a card that came from other work (a finding, a found entry, a card filed from a batch, a review, a run or a question); a card cut from a requirement is ordered
export function grown(b, card) {
  if (card.kind === 'requirement' && !card.beyond && !card.argues && !card.from) return false;
  if ((card.caused_by ?? []).length) return true;
  if (b.cameFrom(card).some((c) => c.kind !== 'requirement')) return true;
  const src = card.from ? b.entity(card.from) : null;
  return !!src && ['batch', 'review', 'run', 'question', 'lead'].includes(src.kind_);
}

export function agentCards(b, a) {
  const batch = b.batches.get(a.ref);
  if (batch) return batch.cards;
  const review = b.reviews.get(a.ref);
  if (review) return review.batch ? (b.batches.get(review.batch)?.cards ?? []) : [...review.covered.flatMap((id) => b.batches.get(id)?.cards ?? []), ...review.looks];
  const lead = b.leads.get(a.ref);
  if (lead) return lead.ref ? agentCards(b, { ref: lead.ref }) : [];
  const q = b.questions.get(a.ref);
  if (q) return cardsAbout(b, q).map((c) => c.id);
  return b.cards.has(a.ref) ? [a.ref] : [];
}

// A requirement in force is not met when a named test of one of its criteria failed or is gone in the last run on the target that speaks for it:
// which tests, and the run that said so
export function notMet(b, r) {
  const s = b.requirementState(r);
  return s.holds ? null : notMetJson(s.notMet);
}
