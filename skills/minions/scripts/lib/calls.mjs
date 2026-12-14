import { runnerOf } from './runners.mjs';
import { liveAgent } from './moves.mjs';
import { leadStarts } from './engine.mjs';

function finished(b, c) {
  return !!(c.landed || c.done || c.mark) || ['done', 'delivered', 'dropped', 'parked'].includes(b.column(c));
}

// what a closed call named as holding its thing: an open question to someone else, or an open batch or card other than the thing itself
export function holds(b, ent, ids) {
  if (!ent || ids.includes(ent.id)) return false;
  if (ent.kind_ === 'question') return !ent.answer && ent.to !== 'lead' && !b.takeable(ent);
  if (ent.kind_ === 'batch') return b.openBatches().some((x) => x.id === ent.id);
  return ent.kind_ === 'card' && !finished(b, ent);
}

// the questions the engine asked the owner about these calls, and those a call named as what it made
export function askedBy(b, calls, ids) {
  const leads = new Set(calls.map((l) => l.id));
  const made = new Set(calls.map((l) => l.outcome?.made).filter(Boolean));
  return [...b.questions.values()].filter((q) => q.to === 'owner' && (made.has(q.id) || (leads.has(q.lead) && (!q.card || ids.includes(q.card)))));
}

export function saidAbout(b, calls, ids) {
  return askedBy(b, calls, ids).filter((q) => q.answer?.by === 'owner' && !q.answer.rewritten).sort((x, y) => x.answer.n - y.answer.n).pop() ?? null;
}

export function exhausted(b, l) {
  return l.state === 'open' && !liveAgent(b, l.id) && !leadStarts(b, l.id);
}

// the engine closes a call itself, with no outcome, once its thing moved
export function closedAsMoved(l) {
  return l.state === 'closed' && !l.outcome && l.closedN != null;
}

// how the calls on one waiting thing stand. They are counted from its last move or the owner's last word on it, never from what a lead wrote:
// a lead that writes something each time would otherwise be called without end
export function callState(b, calls, ids, since = 0) {
  const said = saidAbout(b, calls, ids);
  const movedN = calls.filter(closedAsMoved).reduce((n, l) => Math.max(n, l.closedN ?? 0), 0);
  const from = Math.max(since, movedN, said?.answer.n ?? 0);
  const after = calls.filter((l) => l.n > from);
  const open = after.filter((l) => l.state === 'open');
  const closed = after.filter((l) => l.state === 'closed');
  const asked = askedBy(b, calls.filter((l) => l.state === 'closed' || open.includes(l)), ids).some((q) => !q.answer && b.leads.has(q.lead));
  const left = !!said && said.answer.n >= from && b.leads.has(said.lead) && said.meanwhile != null && said.answer.pick === said.meanwhile;
  const held = asked || left || closed.some((l) => holds(b, b.entity(namedOf(l)), ids));
  // a lead that could not decide closed its call as waiting for the lead: the thing is the session's, never another lead call's nor the owner's
  const waited = !held && closed.some((l) => l.outcome?.waits);
  const spent = !held && !waited && !!runnerOf(b, 'lead') && (open.length ? open.every((l) => exhausted(b, l)) : closed.length > 0 && closed.length >= b.config.get('attempts'));
  return { open, closed, said, held, spent, waited, last: after[after.length - 1] ?? null, raise: !held && !open.length && !spent && !waited };
}

export function stuckCalls(b, q) {
  return [...b.leads.values()].filter((l) => l.situation === 'stuck' && l.ref === q.id);
}

export function stuckWaits(b, q) {
  if (!q || q.answer) return false;
  const cards = b.heldCards(q);
  return !cards.length || cards.some((c) => !finished(b, c));
}

// an answer the call's own lead gave does not count: that lead closes the call itself
export function answeredElsewhere(b, l) {
  if (l?.situation !== 'stuck') return null;
  const q = b.questions.get(l.ref);
  if (!q?.answer) return null;
  const given = b.events.find((e) => e.id === q.answer.id);
  return given?.agent && callOfMark(b, given.agent) === l.id ? null : q;
}

export function answeredAs(b, q) {
  return [...b.decisions.values()].find((d) => d.answers === q.id) ?? null;
}

export function stuckDue(b, q) {
  const calls = stuckCalls(b, q);
  return q.to === 'lead' && stuckWaits(b, q) && !calls.some((l) => l.state === 'open' || l.outcome?.waits || b.questionsOpen().some((x) => x.lead === l.id));
}

// the calls before this one on the same stuck question used up the attempts: this one goes to the owner
export function stuckSpent(b, lead) {
  if (lead?.situation !== 'stuck') return false;
  const q = b.questions.get(lead.ref);
  return !!q && stuckCalls(b, q).filter((l) => l.n < lead.n && l.state === 'closed').length >= b.config.get('attempts');
}

export function leadCards(l) {
  return l.cards?.length ? l.cards : l.ref ? [l.ref] : [];
}

export function coveringCalls(b, calls, ids) {
  const named = new Set(calls.map((l) => l.id));
  return [...b.leads.values()].filter((l) => l.state === 'open' && !named.has(l.id) && leadCards(l).some((id) => ids.includes(id)));
}

export function namedOf(l) {
  return l.outcome?.made ?? l.outcome?.holds ?? null;
}

export function callOfMark(b, mark) {
  if (/^L\d+$/.test(mark ?? '')) return [...b.leads.values()].find((l) => b.label(l) === mark)?.id ?? null;
  if (/^A\d+$/.test(mark ?? '')) {
    const a = [...b.agents.values()].find((x) => b.label(x) === mark);
    return a?.role === 'lead' ? a.ref ?? null : null;
  }
  return null;
}
