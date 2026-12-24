// Who ended a thing of the board, on which machine, when and with which words, from the history of the board.
import { parseLabel } from './ids.mjs';

const last = (acts) => acts.filter(Boolean).reduce((a, x) => (!a || x.n > a.n ? x : a), null);

const byChange = (ch) => ch.dropped ?? ch.applied ?? ch.inForce ?? undefined;

// a rule that is a part of a change ends with the change when that is dropped, and ends another when the change comes into force, not when it was written
function byRule(b, d) {
  const change = b.changes.get(b.decisions.get(d.ended.by)?.change ?? d.ended.by);
  return change ? byChange(change) : { id: d.ended.by };
}

// the act that ended a thing by itself, by its id or by its number and moment; null for one that ended with what it hung on, undefined for one that stands
const ENDS = {
  question: (b, q) => (q.answer ? { id: q.answer.id } : b.withdrawnOf(q) ? q.withdrawn ?? null : undefined),
  decision: (b, d) => (d.ended ? byRule(b, d) : b.endsWithNothing(d) ? { id: d.id } : !b.decisionInForce(d) || b.past.isGone(b.label(d)) ? null : undefined),
  card(b, c) {
    if (c.mark === 'dropped') return c.retired ?? { n: c.markN, at: c.markAt };
    return c.kind !== 'requirement' && b.isDone(c) ? last([c.landed, c.done, ...c.sees, ...Object.values(c.tickWhen ?? {})]) : undefined;
  },
  change: (b, ch) => byChange(ch),
  pruning: (b, p) => p.dropped ?? p.lifted ?? undefined,
  duty: (b, d) => d.closed ?? undefined,
};

const told = ({ person, machine, at, act, words = null, with: names }) => ({ person, machine, at, act, words, with: names });

// { person, machine, at, act, words, with }, with being the names of what it hung on; { ranOut: day } for a rule nobody ended; null for a thing that stands
export function endOf(b, thing) {
  const by = ENDS[thing.kind_]?.(b, thing);
  if (by === undefined || (thing.pending && !thing.ended)) return null;
  const label = b.label(thing);
  const line = b.past.endedBy({ ...(by ?? {}), label });
  const day = by === null && thing.kind_ === 'decision' ? b.endDate(thing) : null;
  // a rule may have left with a card, come back with it, and then reached its last day, which no act is named for
  if (day && !(line?.with.length && b.past.isGone(label))) return { ranOut: day };
  return line && told(line);
}

// what a label or an id names, with the board to read it on: when it has gone, the one that has it again. null when there was none
export function namedOn(b, name) {
  const label = parseLabel(b.label(name));
  const thing = b.findLabel(label);
  if (thing) return { on: b, thing };
  const on = label ? b.past.withGone(b.label({ kind_: label.kind, no: label.no })) : b.past.withNamed([name]);
  const gone = label ? on?.findLabel(label) : on?.entity(name);
  return gone ? { on, thing: gone } : null;
}

// the label of the thing with this id, also of one that has gone
export function labelEver(b, id) {
  const named = b.entity(id) ? null : namedOn(b, id);
  return named ? named.on.label(named.thing) : b.label(id);
}

export function endOfTag(b, tag) {
  const state = b.series.get(tag)?.state;
  const line = state && state !== 'open' ? b.past.tagTurned(tag, state) : null;
  return line && told(line);
}

const NAMES = { card: 'card ', tag: 'the tag ', ref: 'the reference ' };
const nameText = (name) => (/^\d+$/.test(name) ? `${NAMES.card}${name}` : name.replace(/^(tag|ref):/, (_, kind) => NAMES[kind]));

export function endedByText(end) {
  if (end.ranOut) return `ran out by itself on ${end.ranOut}`;
  const { person, machine, at, act, words, with: names } = end;
  return `ended by ${person} on ${machine} at ${at} (${act})${names.length ? `, with ${names.map(nameText).join(', ')}` : ''}${words ? `: "${words}"` : ''}`;
}
