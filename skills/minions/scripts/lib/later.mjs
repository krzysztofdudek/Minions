import { parseLabel } from './ids.mjs';
import { tagArg } from './tags.mjs';
import { clockNow } from './clock.mjs';
import { Refusal, localDay } from './util.mjs';

export function untilText(b, u) {
  if (u.day) return `until ${u.day}`;
  if (u.card) return `until card ${b.cards.get(u.card)?.no ?? '?'} is done`;
  return `until the cards of ${u.tag} are done`;
}

export function tomorrow(now = clockNow()) {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  return localDay(d);
}

export function parseUntil(ctx, raw, flag) {
  const b = ctx.board();
  const text = String(raw ?? '').trim();
  const refuse = (why) => new Refusal(`--${flag} ${text || '""'}: ${why}; nothing is recorded`, ctx.retry(`--${flag} <YYYY-MM-DD, a card or a tag>`, { drop: [flag] }));
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const at = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== text) throw refuse('it is no date of the calendar');
    if (text <= localDay()) throw refuse(`give a later date than ${localDay()}`);
    return { day: text };
  }
  if (!text) throw refuse('it names no date, card or tag');
  const p = parseLabel(text);
  if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
    const card = ctx.resolve(text, ['card']);
    if (card.mark === 'dropped' || b.isDone(card)) throw refuse(`card ${card.no} is ${card.mark === 'dropped' ? 'dropped' : 'done'} already`);
    return { card: card.id };
  }
  const tag = tagArg(ctx, text);
  if (!b.seriesTags().includes(tag)) throw refuse('there is no such card or tag');
  if (b.series.get(tag)?.state === 'closed' || !b.cardsLeft(tag).length) throw refuse(`no card of ${tag} is left to do`);
  return { tag };
}

export function waitingFor(b, until) {
  return until.card ? [b.cards.get(until.card)] : until.tag ? b.cardsLeft(until.tag) : [];
}

export function behind(b, card, held) {
  const seen = new Set();
  const walk = (c) => {
    for (const id of c.after ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const a = b.cards.get(id);
      if (!a || a.mark === 'dropped' || b.isDone(a)) continue;
      if (held.includes(id) || walk(a)) return true;
    }
    return false;
  };
  return walk(card);
}

// a question that holds a card its put-off waits for, or one that card waits for, would never come back
export function selfWaits(b, until, held) {
  return waitingFor(b, until).some((c) => c && (held.includes(c.id) || behind(b, c, held)));
}

export function refuseSelfWait(ctx, until, held, what, way = null) {
  const b = ctx.board();
  const waits = waitingFor(b, until);
  const stuck = waits.find((c) => held.includes(c.id));
  if (stuck) throw new Refusal(`${what} holds card ${stuck.no}, which cannot be done until it is answered, so ${untilText(b, until)} never comes; nothing is recorded`, way ?? ctx.cmd(`show ${stuck.no}`));
  const behindIt = waits.find((c) => behind(b, c, held));
  if (behindIt) throw new Refusal(`${what} holds a card that card ${behindIt.no} waits for, so card ${behindIt.no} cannot be done until it is answered and ${untilText(b, until)} never comes; nothing is recorded`, way ?? ctx.cmd(`show ${behindIt.no}`));
}
