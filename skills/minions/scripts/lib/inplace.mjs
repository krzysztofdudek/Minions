import { cut } from './util.mjs';

export const hasSeries = (b, tag) => b.series.has(tag) || [...b.cards.values()].some((c) => c.tags.includes(tag));

export function lineOf(text, empty) {
  const said = String(text ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").replace(/[.!?…]+$/, '').trim();
  return said ? `“${cut(said, 160)}”` : empty;
}

// the owner reads these sentences, so a card is named by its own line, never by its number
export function cardLine(c) {
  return lineOf(c.plain, 'a card with no description yet');
}

export function gone(b, act) {
  for (const id of act.cards ?? []) {
    const c = b.cards.get(id);
    if (!c) return 'a card it names is no longer on the board';
    if (c.mark === 'dropped' && !['drop', 'unpark'].includes(act.do)) return `${cardLine(c)} is dropped`;
  }
  for (const id of act.after ?? []) {
    const c = b.cards.get(id);
    if (!c) return 'a card it names is no longer on the board';
    if (c.mark === 'dropped') return `${cardLine(c)} is dropped`;
  }
  if (act.tag && !hasSeries(b, act.tag)) return `the tag ${act.tag} is no longer on the board`;
  if (act.rule && !b.decisions.has(act.rule)) return 'the decision it names is no longer on the board';
  if ((act.probes ?? []).some((id) => !b.probes.has(id))) return 'a probe it names is no longer on the board';
  return null;
}

// whether the owner's tick is still waited for: the criterion is his and has no tick, and nothing ended the asking since that act of the board. index: of one criterion
export function tickOwed(b, { tag = null, card = null, index = null }, since) {
  if (tag) {
    const s = b.series.get(tag);
    return !!s && !b.tagInClosedBranch(tag) && !s.ticks.has('all') && s.criteria.some((c, i) => c.by === 'owner' && !s.ticks.has(i) && (index == null || i === index));
  }
  const c = b.cards.get(card);
  if (!c || c.mark === 'dropped' || c.returns.some((r) => r.n > since)) return false;
  return b.cardStatus(c).items.some((x) => x.type === 'criterion' && x.c.by === 'owner' && !x.ok && (index == null || x.index === index));
}

// what these acts ask for is over in more ways than one, so they are asked before a thing that is gone counts as in the way
function overInPlace(b, act, since) {
  if (act.do === 'overturn') return !b.decisionInForce(b.decisions.get(act.rule) ?? { ended: true });
  if (act.do === 'tick') return act.tag ? !tickOwed(b, { tag: act.tag, index: act.index }, since) : (act.cards ?? []).every((id) => !tickOwed(b, { card: id, index: act.index }, since));
  // a card he would send back is back at work, was sent back since, or got the tick he was asked for
  if (act.do === 'return') return (act.cards ?? []).map((id) => b.cards.get(id)).every((c) => !c || !(c.landed || c.done) || c.mark === 'dropped' || c.returns.some((r) => r.n > since) || b.cardTickedAfter(c, null, since));
  return null;
}

// since: the act of the board that asked for it, for what a later act can end as well as do
export function actInPlace(b, act, since = Infinity) {
  const over = overInPlace(b, act, since);
  if (over !== null) return over;
  if (gone(b, act)) return false;
  const cards = (act.cards ?? []).map((id) => b.cards.get(id));
  switch (act.do) {
    case 'accept': return cards.every((c) => c.accepted);
    case 'drop': return cards.every((c) => c.mark === 'dropped');
    case 'park': return act.tag ? b.series.get(act.tag)?.state === 'parked' : cards.every((c) => c.mark === 'deferred');
    case 'unpark': return act.tag ? b.series.get(act.tag)?.state !== 'parked' : cards.every((c) => !c.mark || c.mark === 'open');
    case 'done': return cards.every((c) => !!c.done || !!c.landed);
    case 'fine': return b.fine?.has?.(act.ref) ?? false;
    case 'retire': return (act.probes ?? []).every((id) => !!b.probes.get(id)?.retired);
    case 'rule': return [...b.decisions.values()].some((d) => d.text === act.text && [...d.scope].sort().join(' ') === [...act.scope].sort().join(' '));
    case 'after': return cards.every((c) => act.after.every((id) => c.after.includes(id)));
    default: return false;
  }
}

