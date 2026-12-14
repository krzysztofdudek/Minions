import { clockMs } from './clock.mjs';
import { cut, localDay } from './util.mjs';
import { ownTested } from './state.mjs';
import { originCounts, orderedOf } from './ordered.mjs';
import { namedOutcomes, coversNames } from './outcomes.mjs';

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
export function homeOf(b, card) {
  const { at } = treeIndex(b);
  const where = (req, by, extra = {}) => ({ req, by, ...at.get(req.id), ...extra });
  if (at.has(card.id)) return where(card, 'requirement');
  const r = requirementsCameFrom(b, card).find((x) => at.has(x.id));
  if (r) {
    const link = card.linked?.[r.id] ?? null;
    return where(r, 'came', { who: link?.by ?? card.by, confirmed: !!link?.home, card });
  }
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

const linkN = (card, req) => card.linked?.[req.id]?.n ?? card.n;

// A card under a requirement restores its text in force when the requirement was built before the card was put under it:
// ticked delivered before, or cutting finished before and every card cut before that done; otherwise the card builds it, a change on its way.
export function tenseOf(b, card, req) {
  if (b.holdsOthers(req)) return null;
  if (b.onItsWay(req).some((w) => w.ch.cards.includes(card.id))) return 'builds';
  const s = b.requirementState(req);
  const at = linkN(card, req);
  if (!req.accepted || s.changed || s.earlier?.length) return 'builds';
  if (s.ticked && req.tickedDelivered.n < at) return 'restores';
  const done = s.cutFinished;
  if (!done || done.n >= at) return 'builds';
  return s.cut.filter((c) => c.id !== card.id && linkN(c, req) < done.n).every((c) => b.isDone(c)) ? 'restores' : 'builds';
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
  if (q) return (q.blocks.length || q.refs.length ? b.heldCards(q) : b.cardsOf(q.card ? [q.card] : [])).map((c) => c.id);
  return b.cards.has(a.ref) ? [a.ref] : [];
}

export function runCards(b, r) {
  if (r.probe) return b.probes.get(r.probe)?.cards ?? [];
  if (r.batch) return b.batches.get(r.batch)?.cards ?? [];
  return [];
}

export const wentRed = (r) => r.state === 'done' && r.exit != null && r.exit !== 0 && r.expect !== 'fail';

// how a requirement is proven, one kind each: to prove again, a [run] criterion with no test of its own, the owner's tick, its own proof, or not delivered yet
export function proofKind(b, r) {
  const s = b.requirementState(r);
  if (s.holds) return null;
  if (s.delivered && s.reprove && !s.reproven) return 'reprove';
  if ((s.own?.items ?? []).some((x) => x.c?.by === 'run' && !ownTested(x))) return 'noTest';
  if (s.delivered) return s.by === 'tick' ? 'tick' : 'test';
  return 'open';
}

// A delivered requirement is not met when a named test of one of its criteria failed or is gone in the last run on the target that speaks for it;
// a criterion that a change partly landed is changing is not read so meanwhile.
export function notMet(b, r) {
  return b.m(`notMet:${r.id}`, () => {
    const s = b.requirementState(r);
    if (s.holds || !s.delivered) return false;
    const changing = b.changingCriteria(r);
    return (r.criteria ?? []).some((c, i) => {
      const n = b.namedTests(r, i);
      if (!n?.tests?.length || changing.has(i)) return false;
      const run = [...b.runsOfCheck(n.check)].reverse().find((x) => b.outcomeRun(x, n.check) && coversNames(x, n.tests) && b.onTarget(x) && (x.repo ?? null) === (r.repo ?? null));
      return !!run && namedOutcomes(run, n.tests).some((o) => o.outcome === 'failed' || o.outcome === 'missing');
    });
  });
}

// The board's state for each branch of the tree and each period: agent time and how much of it grew from other work, that time per day,
// the cards new and done, what waits on the owner, who is at work now, the checks that went red, its requirements by how each is proven, and by who ordered each.
// waiting: the items that wait on the owner, each with the numbers of the cards it holds
export function branchesJson(b, { waiting = [] } = {}) {
  const { tops, subs, at } = treeIndex(b);
  const now = clockMs();
  const from = Object.fromEntries(Object.entries(PERIODS).map(([k, ms]) => [k, ms == null ? null : now - ms]));
  const homes = new Map();
  const keysOf = (card) => {
    if (homes.has(card.id)) return homes.get(card.id);
    const h = homeOf(b, card);
    const keys = h ? [h.top, ...(h.sub ? [h.sub] : [])] : ['none'];
    homes.set(card.id, keys);
    return keys;
  };
  const blank = () => ({ cards: 0, waiting: 0, atWork: [], periods: Object.fromEntries(Object.keys(PERIODS).map((k) => [k, { secs: 0, grownSecs: 0, grown: null, perDay: {}, new: 0, done: 0, red: 0 }])) });
  const stats = new Map([...tops, ...subs].map((c) => [c.id, blank()]));
  stats.set('none', blank());
  const within = (ms, k) => from[k] == null || ms >= from[k];
  const each = (cards, fn) => {
    const seen = new Set();
    for (const id of cards) {
      const c = b.cards.get(id);
      if (!c) continue;
      for (const k of keysOf(c)) if (!seen.has(k)) {
        seen.add(k);
        fn(stats.get(k), c);
      }
    }
  };
  const grew = new Set();
  for (const c of b.cards.values()) {
    if (grown(b, c)) grew.add(c.id);
    for (const k of keysOf(c)) {
      const s = stats.get(k);
      s.cards++;
      const added = Date.parse(c.at);
      const done = b.isDone(c) ? Date.parse((c.landed ?? c.done)?.at ?? '') : NaN;
      for (const p of Object.keys(PERIODS)) {
        if (within(added, p)) s.periods[p].new++;
        if (Number.isFinite(done) && within(done, p)) s.periods[p].done++;
      }
    }
  }
  for (const a of b.agents.values()) {
    if (a.state === 'running') {
      each(agentCards(b, a), (s) => s.atWork.includes(`A${a.no}`) || s.atWork.push(`A${a.no}`));
      continue;
    }
    if (!a.secs || !a.endAt) continue;
    const cards = agentCards(b, a).filter((id) => b.cards.has(id));
    if (!cards.length) continue;
    const ended = Date.parse(a.endAt);
    const share = a.secs / cards.length;
    for (const id of cards) {
      const c = b.cards.get(id);
      for (const k of keysOf(c)) {
        const s = stats.get(k);
        for (const p of Object.keys(PERIODS)) {
          if (!within(ended, p)) continue;
          const x = s.periods[p];
          x.secs += share;
          if (grew.has(c.id)) x.grownSecs += share;
          const day = localDay(new Date(ended));
          x.perDay[day] = (x.perDay[day] ?? 0) + share;
        }
      }
    }
  }
  for (const r of b.runs.values()) {
    if (!wentRed(r)) continue;
    const when = Date.parse(r.endAt ?? r.at);
    each(runCards(b, r), (s) => {
      for (const p of Object.keys(PERIODS)) if (within(when, p)) s.periods[p].red++;
    });
  }
  for (const w of waiting) each((w.cards ?? []).map((no) => b.find('card', no)?.id).filter(Boolean), (s) => s.waiting++);
  const proofs = (top, sub) => {
    const out = { test: 0, tick: 0, noTest: 0, reprove: 0, open: 0 };
    for (const [id, x] of at) {
      if (x.top !== top || (sub && x.sub !== sub)) continue;
      const k = proofKind(b, b.cards.get(id));
      if (k) out[k]++;
    }
    return out;
  };
  const delivered = (top, sub) => {
    let n = 0;
    for (const [id, x] of at) {
      if (x.top !== top || (sub && x.sub !== sub)) continue;
      const r = b.cards.get(id);
      if (proofKind(b, r) && b.requirementState(r).delivered) n++;
    }
    return n;
  };
  const origins = (top, sub) => originCounts(b, [...at].filter(([, x]) => x.top === top && (!sub || x.sub === sub)).map(([id]) => b.cards.get(id)));
  const unmet = (top, sub) => [...at].filter(([id, x]) => x.top === top && (!sub || x.sub === sub) && notMet(b, b.cards.get(id))).length;
  // delivered out of how many, for the requirements each origin ordered, counted as the tile counts them
  const byOrigin = (top, sub) => {
    const out = {};
    for (const [id, x] of at) {
      if (x.top !== top || (sub && x.sub !== sub)) continue;
      const r = b.cards.get(id);
      if (!proofKind(b, r)) continue;
      const k = orderedOf(b, r)?.origin ?? 'none';
      out[k] ??= { done: 0, total: 0 };
      out[k].total++;
      if (b.requirementState(r).delivered) out[k].done++;
    }
    return out;
  };
  const tidy = (s) => {
    for (const x of Object.values(s.periods)) {
      x.secs = Math.round(x.secs);
      x.grownSecs = Math.round(x.grownSecs);
      x.grown = x.secs ? Math.round((x.grownSecs / x.secs) * 100) / 100 : null;
      x.perDay = Object.entries(x.perDay).sort(([d1], [d2]) => (d1 < d2 ? -1 : 1)).map(([day, secs]) => [day, Math.round(secs)]);
    }
    return s;
  };
  const node = (c) => ({ no: c.no, title: c.title, plain: c.plain ?? null });
  return {
    periods: Object.fromEntries(Object.entries(from).map(([k, ms]) => [k, ms == null ? null : new Date(ms).toISOString()])),
    tops: tops.map((c) => ({ ...node(c), under: subs.filter((s) => at.get(s.id).top === c.id).map((s) => s.no), requirements: proofs(c.id, null), delivered: delivered(c.id, null), origins: origins(c.id, null), byOrigin: byOrigin(c.id, null), notMet: unmet(c.id, null), ...tidy(stats.get(c.id)) })),
    subs: subs.map((c) => ({ ...node(c), top: b.cards.get(at.get(c.id).top).no, requirements: proofs(at.get(c.id).top, c.id), delivered: delivered(at.get(c.id).top, c.id), origins: origins(at.get(c.id).top, c.id), byOrigin: byOrigin(at.get(c.id).top, c.id), notMet: unmet(at.get(c.id).top, c.id), ...tidy(stats.get(c.id)) })),
    none: tidy(stats.get('none')),
  };
}
