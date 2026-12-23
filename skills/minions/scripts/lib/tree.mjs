import { cut } from './util.mjs';
import { isMatter } from './door.mjs';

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

// why a card cannot stand under a requirement, or null when it can: only an agreed requirement of the tree with criteria of its own backs work
// laid: its first criteria come from an agreed change the card travels with, and count as its own, as they do once that change is in force
export function unprovable(b, r, { laid = false } = {}) {
  if (r.mark === 'dropped') return 'is retired: it was dropped';
  if (r.mark === 'deferred' || b.column(r) === 'parked') return 'is put away';
  if (!r.accepted) return 'is proposed, not agreed';
  if (b.prunedBy(r).length) return 'is pruned';
  if (b.requirementStage(r) === 'stale') return 'is stale';
  if (!laid && b.holdsOthers(r)) return 'only holds others: it has no criteria of its own';
  if (!laid && !r.criteria.length) return 'has no criteria of its own';
  if (!treeIndex(b).at.has(r.id)) return 'is outside the tree: no branch holds it';
  return null;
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

// Where a card hangs in the tree: a requirement in the tree is its own place, and a card that came from one belongs to the nearest.
// A matter has no place in the tree, whatever it came from.
export function homeOf(b, card) {
  if (isMatter(card)) return null;
  const { at } = treeIndex(b);
  const where = (req, by, extra = {}) => ({ req, by, ...at.get(req.id), ...extra });
  if (at.has(card.id)) return where(card, 'requirement');
  const r = requirementsCameFrom(b, card).find((x) => at.has(x.id));
  if (!r) return null;
  const link = card.linked?.[r.id] ?? null;
  return where(r, 'came', { who: link?.by ?? card.by, confirmed: !!link?.home, card });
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

export function homeText(b, h) {
  if (!h) return null;
  const top = b.cards.get(h.top);
  const req = `requirement ${h.req.no} (${cut(h.req.title, 60)})`;
  const branch = h.req.id === h.top ? 'a top branch' : `in the branch of ${top.no} (${cut(top.title, 60)})`;
  if (h.by === 'requirement') return `${req}, ${branch} · a requirement of the tree`;
  const how = h.confirmed ? `put under it by ${h.who}` : `it came from it, linked by ${h.who}`;
  const tense = tenseIn(b, h);
  return `${req}, ${branch} · ${how}${tense ? ` · ${TENSE_TEXT[tense]}` : ''}`;
}

export function homeJson(b, h) {
  if (!h) return null;
  const json = { requirement: h.req.no, top: b.cards.get(h.top).no, sub: h.sub ? b.cards.get(h.sub).no : null, by: h.by };
  if (h.by === 'requirement') return json;
  return { ...json, who: h.who, confirmed: h.confirmed, tense: tenseIn(b, h) };
}
