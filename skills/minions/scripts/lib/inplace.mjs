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

export function actInPlace(b, act) {
  if (gone(b, act)) return false;
  const cards = (act.cards ?? []).map((id) => b.cards.get(id));
  switch (act.do) {
    case 'accept': return cards.every((c) => c.accepted);
    case 'drop': return cards.every((c) => c.mark === 'dropped');
    case 'park': return act.tag ? b.series.get(act.tag)?.state === 'parked' : cards.every((c) => c.mark === 'deferred');
    case 'unpark': return act.tag ? b.series.get(act.tag)?.state !== 'parked' : cards.every((c) => !c.mark || c.mark === 'open');
    case 'done': return cards.every((c) => !!c.done || !!c.landed);
    case 'engine': return !!b.engine?.on;
    case 'overturn': return !b.decisionInForce(b.decisions.get(act.rule));
    case 'fine': return b.fine?.has?.(act.ref) ?? false;
    case 'retire': return (act.probes ?? []).every((id) => !!b.probes.get(id)?.retired);
    case 'rule': return [...b.decisions.values()].some((d) => d.text === act.text && [...d.scope].sort().join(' ') === [...act.scope].sort().join(' '));
    case 'after': return cards.every((c) => act.after.every((id) => c.after.includes(id)));
    default: return false;
  }
}

