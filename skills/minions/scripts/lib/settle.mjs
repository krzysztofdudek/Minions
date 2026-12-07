import { byRank } from './state.mjs';
import { markersHeld, leftoverMove, noOneRefText } from './moves.mjs';
import { reviewStalled, reviewerRuns } from './engine.mjs';
import { runnerOf } from './runners.mjs';
import { awayCards } from './views.mjs';
import { askedBy, callState, holds } from './calls.mjs';
import { cut, plural } from './util.mjs';

export const SETTLE = ['tick', 'ideas', 'considering', 'markers', 'refs', 'away', 'stalled'];

export function settles(situation) {
  return SETTLE.includes(situation);
}

function rawThings(ctx) {
  const b = ctx.board();
  const out = [];
  for (const t of b.ownerTicksWaiting()) {
    if (t.card) out.push({ kind: 'tick', key: `tick:${t.card.id}`, ref: t.card.id, cards: [t.card], about: [t.card], pending: t.pending });
    else {
      const tag = t.series.tag;
      const about = [...b.cards.values()].filter((c) => c.tags.includes(tag) && c.mark !== 'dropped');
      if (about.some((c) => !(c.landed || c.done))) continue;
      out.push({ kind: 'tick', key: `tick:${tag}`, ref: null, tag, cards: [], about, pending: t.pending });
    }
  }
  const ideas = b.cardsIn('ideas').filter((c) => !c.plain || b.aboutCommissioned(c)).sort(byRank);
  if (ideas.length) out.push({ kind: 'ideas', key: 'ideas', ref: null, group: true, cards: ideas });
  for (const c of b.cardsIn('considering').sort(byRank)) out.push({ kind: 'considering', key: `considering:${c.id}`, ref: c.id, cards: [c], about: [c] });
  for (const x of markersHeld(b)) {
    if (ctx.awayBatch(x)) continue;
    const cards = b.cardsOf(x.active);
    out.push({ kind: 'markers', key: `markers:${x.id}`, ref: x.id, batch: x, cards, about: cards, since: x.lastBack.n });
  }
  const unnamed = b.noOneRef();
  if (unnamed.length) out.push({ kind: 'refs', key: 'refs', ref: null, group: true, cards: unnamed });
  for (const x of awayCards(ctx)) out.push({ kind: 'away', key: `away:${x.repo}`, ref: null, repo: x.repo, group: true, cards: x.cards });
  for (const r of b.openReviews()) {
    if (!reviewStalled(b, r) || ctx.noCheckout(r.kind === 'batch' ? b.batches.get(r.batch)?.repo : r.repo)) continue;
    const cards = b.reviewCards(r);
    out.push({ kind: 'stalled', key: `stalled:${r.id}`, ref: r.id, review: r, cards, about: cards, since: reviewerRuns(b, r).pop()?.n ?? 0 });
  }
  return out;
}

function matches(l, t) {
  if (l.situation !== t.kind) return false;
  return t.ref ? l.ref === t.ref : (l.key ?? null) === t.key;
}

// a tick is written up as a question naming its card (--card) or its tag (--tag); everything else as one holding its cards (--blocks)
function writes(q, t) {
  if (t.kind === 'tick') return t.tag ? q.series === t.tag : t.cards.some((c) => q.card === c.id);
  return q.blocks.some((id) => t.about.some((c) => c.id === id));
}

function callsOn(b, t) {
  return [...b.leads.values()].filter((l) => matches(l, t) && (!t.group || t.cards.some((c) => (l.cards ?? []).includes(c.id))));
}

function thingIds(t) {
  return [...new Set([...(t.ref ? [t.ref] : []), ...t.about.map((c) => c.id)])];
}

function ownerQuestionsOn(b, t) {
  const asked = new Set(askedBy(b, callsOn(b, t), (t.about ?? t.cards).map((c) => c.id)));
  return [...b.questions.values()].filter((q) => q.to === 'owner' && (writes(q, t) || asked.has(q)));
}

function lastAnswer(b, t) {
  return ownerQuestionsOn(b, t).filter((q) => q.answer && q.answer.by === 'owner' && !q.answer.rewritten).sort((x, y) => x.answer.n - y.answer.n).pop() ?? null;
}

// a tick the console acts on has no lead call to close: the cards filed from his answer (--from <Q>) stand in for one
function filedFrom(b, t) {
  const q = t.kind === 'tick' ? lastAnswer(b, t) : null;
  return q ? [...b.cards.values()].filter((c) => c.from === q.id) : [];
}

function finished(c) {
  return !!(c.landed || c.done || c.mark === 'dropped');
}

function writtenUp(b, t) {
  const open = [...b.questions.values()].filter((q) => q.to === 'owner' && writes(q, t) && b.awaitsAnswer(q));
  if (t.kind === 'tick') return open.length > 0;
  return t.about.length > 0 && t.about.every((c) => open.some((q) => q.blocks.includes(c.id)));
}

// a card in consideration while a card that came from it is in work waits for that card
function inWork(b, t) {
  return t.kind === 'considering' && !!b.considered(t.cards[0])?.inWork;
}

function stateOf(b, t) {
  const st = callState(b, callsOn(b, t), thingIds(t), Math.max(t.since ?? 0, lastAnswer(b, t)?.answer.n ?? 0, ...filedFrom(b, t).map((c) => c.n)));
  return st.closed.length && inWork(b, t) ? { ...st, held: true, raise: false, spent: false } : st;
}

export { rawThings as settleThings };

// how the calls on one card stand, for the thing of this kind that the card is part of
export function cardCalls(ctx, kind, card, things) {
  const t = things.find((x) => x.kind === kind && x.cards.some((c) => c.id === card.id));
  if (!t) return null;
  const one = t.group ? { ...t, cards: [card], about: [card] } : t;
  const st = stateOf(ctx.board(), one);
  return { ...st, held: st.held || writtenUp(ctx.board(), one) };
}

// a thing waits until it moved, a question to the owner about it is open, or what its last call named holds it; that a call was raised for it settles nothing
export function consoleThings(ctx, { forOwner = false } = {}) {
  const b = ctx.board();
  const out = [];
  for (const t of rawThings(ctx)) {
    if (t.group) {
      const each = t.cards.map((c) => ({ ...t, cards: [c], about: [c] })).filter((one) => !(forOwner && one.cards[0].plain && b.aboutCommissioned(one.cards[0])) && !writtenUp(b, one)).map((one) => ({ c: one.cards[0], st: stateOf(b, one) })).filter((x) => !x.st.held);
      if (!each.length) continue;
      const live = each.map((x) => x.c);
      const open = [...new Set(each.flatMap((x) => x.st.open))].sort((x, y) => x.n - y.n);
      out.push({ ...t, cards: live, open, fresh: each.filter((x) => x.st.raise).map((x) => x.c), spent: each.filter((x) => x.st.spent).map((x) => ({ card: x.c, lead: x.st.last })), answer: lastAnswer(b, { ...t, cards: live, about: live }) });
      continue;
    }
    if (writtenUp(b, t)) continue;
    const fromAnswer = filedFrom(b, t);
    if (fromAnswer.some((c) => !finished(c))) continue;
    const st = stateOf(b, t);
    if (st.held) continue;
    const filed = fromAnswer.length > 0 || (t.kind === 'tick' && st.closed.some((l) => b.cards.has(l.outcome?.made)));
    out.push({ ...t, open: st.open, fresh: st.raise ? t.cards : [], first: st.raise, spent: st.spent ? [{ card: t.ref === t.cards[0]?.id ? t.cards[0] : null, lead: st.last }] : [], answer: filed ? null : lastAnswer(b, t) });
  }
  for (const t of out) {
    t.raise = t.group ? t.fresh.length > 0 : t.first;
    t.console = !runnerOf(b, 'lead') || t.spent.length > 0;
    t.line = thingLine(ctx, t);
  }
  return out;
}

// whether what a call was raised for still stands on the board, whoever holds it; a tick waiting for a card filed from the owner's answer does not
export function thingStands(ctx, lead, card = null) {
  const t = rawThings(ctx).find((x) => matches(lead, x));
  if (!t || filedFrom(ctx.board(), t).some((c) => !finished(c))) return false;
  return !t.group || t.cards.some((c) => (card ? c.id === card : (lead.cards ?? []).includes(c.id)));
}

// why a call may not close yet: its thing, or the cards of it that still wait
export function unsettled(ctx, lead, made) {
  const b = ctx.board();
  const t = waitingThing(ctx, lead);
  if (!t) return null;
  if (!t.group) return inWork(b, t) || holds(b, made, thingIds(t)) ? null : t;
  const cards = t.cards.filter((c) => !lead.cards?.length || lead.cards.includes(c.id));
  if (!cards.length || (cards.length === 1 && holds(b, made, [cards[0].id]))) return null;
  return { ...t, cards, line: thingLine(ctx, { ...t, cards }) };
}

export function thingLabel(b, t) {
  if (t.kind === 'tick') return t.tag ? `the tag ${t.tag}` : `card ${t.cards[0].no}`;
  if (t.kind === 'considering') return `card ${t.cards[0].no}`;
  if (t.kind === 'markers') return `B${t.batch.no}`;
  if (t.kind === 'stalled') return b.label(t.review);
  if (t.kind === 'away') return `the cards of ${t.repo}`;
  return t.kind;
}

function nos(cards, n = 6) {
  return `${cards.slice(0, n).map((c) => c.no).join(' ')}${cards.length > n ? ' …' : ''}`;
}

function thingLine(ctx, t) {
  const b = ctx.board();
  if (t.kind === 'tick') return t.tag ? `the tag ${t.tag} waits for the owner's tick on ${t.pending.map((x) => `"${cut(x.c.text, 40)}"`).join(', ')}` : `card ${t.cards[0].no} waits for the owner's tick on ${plural(t.pending.length, 'criterion', 'criteria')}`;
  if (t.kind === 'ideas') {
    const held = t.cards.filter((c) => holdsRelease(b, c));
    return `${plural(t.cards.length, 'idea')} wait${t.cards.length > 1 ? '' : 's'} for a word: ${nos(t.cards)}${held.length ? `; ${held.map((c) => c.no).join(' ')} ${held.length > 1 ? 'hold' : 'holds'} the release` : ''}`;
  }
  if (t.kind === 'considering') return `card ${t.cards[0].no} is in consideration: ${cut(t.cards[0].title, 40)}`;
  if (t.kind === 'markers') return `B${t.batch.no} came back for conflict markers in ${t.batch.lastBack.detail}`;
  if (t.kind === 'refs') return `${noOneRefText(t.cards)}: ${nos(t.cards)}`;
  if (t.kind === 'away') return `card${t.cards.length > 1 ? 's' : ''} ${nos(t.cards)} stay${t.cards.length > 1 ? '' : 's'} in Ready: no checkout of ${t.repo} here`;
  return `${b.label(t.review)} ${t.review.kind === 'batch' ? `of ${b.label(t.review.batch)}` : 'of the debt'} is stalled`;
}

export function askLine(ctx, waits, question = '<one question>?', extra = '', acts = []) {
  return ctx.cmd(`ask "${question}" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>"${acts.map((x) => ` --act "${x}"`).join('')} --recommend <n> --because "…" ${waits}${extra ? ` ${extra}` : ''}`);
}

// his pick does the act itself: no agent may record a tick or a return for him afterwards
export function tickAsk(ctx, t, look = '') {
  const c = t.cards[0];
  const acts = c ? [`1 tick ${c.no}`, ...(c.kind === 'requirement' ? [] : [`2 return ${c.no}`])] : [`1 tick tag:${t.tag}`];
  return askLine(ctx, '--nothing-waits', '<one question>?', `${c ? `--card ${c.no}` : `--tag ${t.tag}`}${look}`, acts);
}

export function thingAsk(ctx, t) {
  if (t.kind === 'tick') return tickAsk(ctx, t, ' [--look <card>/<exhibit>]');
  if (t.kind === 'ideas' || t.kind === 'refs' || t.kind === 'away') return askLine(ctx, `--blocks ${t.cards.map((c) => c.no).join(',')}`);
  return askLine(ctx, `--blocks ${t.cards.map((c) => c.no).join(',') || '<cards>'}`);
}

function fileMissing(ctx, t, extra = '') {
  const cause = t.cards[0]?.no ?? t.about[0]?.no ?? '<a card of the tag>';
  return ctx.cmd(`add "<what is missing>" --c "<what he can check>"${t.tag ? ` --tag ${t.tag}` : ''} --caused-by ${cause} --plain "<what goes wrong for him, and what he loses>"${extra}`);
}

export function missingMove(ctx, t) {
  if (t.kind !== 'tick' || !t.answer) return null;
  const q = `Q${t.answer.no}`;
  return { text: `${t.tag ? `the tag ${t.tag}` : `card ${t.cards[0].no}`}: the owner answered ${q} "${cut(t.answer.answer.text, 60)}"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done`, cmd: fileMissing(ctx, t, ` --from ${q}`) };
}

export function thingMove(ctx, t) {
  return { text: `${t.line}: settle it, or write it up for the owner`, cmd: thingAsk(ctx, t) };
}

function thingOf(things, lead) {
  return things.find((x) => x.open.some((l) => l.id === lead.id)) ?? things.find((x) => matches(lead, x)) ?? null;
}

// the thing a call was raised for, for as long as it still waits on the board
export function waitingThing(ctx, lead) {
  return thingOf(consoleThings(ctx), lead);
}

export function settleSituation(ctx, lead) {
  const b = ctx.board();
  const things = consoleThings(ctx);
  const t = thingOf(things, lead);
  const cards = t ? t.cards.filter((c) => !t.group || (lead.cards ?? []).includes(c.id)) : b.cardsOf(lead.cards ?? []);
  if (!t) return { cards, text: `What this call was raised for no longer waits on the board.`, moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`] };
  const plainOf = (c) => `${c.no} ${c.title}${holdsRelease(b, c) ? ` (a confirmed blocker of ${b.label(c.from)}: it holds the release)` : ''}${c.plain ? `: ${c.plain.replace(/[.!?]+$/, '')}` : ''}`;
  const heard = t.answer ? ` The owner answered Q${t.answer.no} about it: "${cut(t.answer.answer.text, 300)}"; act on what he said.` : '';
  const ask = (waits) => `write it up for the owner, one question in the five parts: ${askLine(ctx, waits)}`;
  const list = cards.map((c) => c.no).join(',');
  if (t.kind === 'tick') {
    const c = t.cards[0];
    const what = t.pending.map((x) => `"${x.c.text}"`).join('; ');
    const shows = c ? exhibitsText(c) : '';
    const filed = t.answer ? [`file a card for what he says is missing: ${fileMissing(ctx, t)}; take it into Ready as the finish of work he commissioned: ${ctx.cmd('accept <card> --note "…" --line "…"')}. --line is one plain sentence for his daily line of what was taken, in the language he writes in: what you did with the card and why; then close this call with it: ${ctx.cmd(`lead L${lead.no} --note "…" --made <card>`)}`] : [];
    return {
      cards: c ? [c] : t.about,
      text: `${c ? `Card ${c.no} (${c.title}) is done` : `The tag ${t.tag} is open`}, and ${plural(t.pending.length, 'criterion', 'criteria')} of the owner wait${t.pending.length > 1 ? '' : 's'} for his tick: ${what}.${shows}${heard}`,
      moves: [
        ...filed,
        `write it up for the owner, one question in the five parts: ${tickAsk(ctx, t, ' --look <card>/<exhibit>')}, with what he looks at and where`,
      ],
    };
  }
  if (t.kind === 'ideas') {
    return {
      cards,
      text: `${plural(cards.length, 'idea')} wait${cards.length > 1 ? '' : 's'} for a word: ${cards.map(plainOf).join('; ')}.${heard}`,
      moves: [
        `take into Ready what is about work he commissioned, a defect in it or the finish of it: ${ctx.cmd('accept <cards> --note "…" --line "…"')}`,
        `put away or drop what is not worth doing: ${ctx.cmd('defer <cards> --why "…" --line "…"')}, ${ctx.cmd('drop <cards> --why "…" --line "…"')}`,
        `--line is one plain sentence for his daily line of what was taken, put away and dropped, in the language he writes in: what you did with the card and why`,
        `an idea with no plain line gets one, so that he can read it: ${ctx.cmd('edit <card> --plain "…"')}`,
      ],
    };
  }
  if (t.kind === 'considering') {
    const c = t.cards[0];
    return {
      cards: [c],
      text: `Card ${c.no} (${c.title}) is in consideration: ${b.considered(c) ? considerWhy(b, c) : 'taken in'}.${c.plain ? ` For the owner: ${c.plain}` : ''}${exhibitsText(c)}${heard}`,
      moves: [
        `send it back to ideas: ${ctx.cmd(`consider ${c.no} --back`)}`,
        `put it away or drop it when the analysis rules it out: ${ctx.cmd(`defer ${c.no} --why "…" --line "…"`)}, ${ctx.cmd(`drop ${c.no} --why "…" --line "…"`)}`,
        b.aboutCommissioned(c)
          ? `it is about work he commissioned: take it into Ready: ${ctx.cmd(`accept ${c.no} --note "…" --line "…"`)}`
          : `letting it into Ready is the owner's: ${ask(`--blocks ${c.no}`)}`,
        `--line is one plain sentence for his daily line of what was taken, put away and dropped, in the language he writes in: what you did with the card and why`,
      ],
    };
  }
  if (t.kind === 'markers') {
    const x = t.batch;
    const out = leftoverMove(b, x);
    return {
      cards,
      text: `Batch B${x.no} (cards ${cards.map((c) => c.no).join(' ')}) came back for conflict markers in ${x.lastBack.detail}. No worker starts on it until someone says whether they are meant to be there.${heard}`,
      moves: [
        `read them on its branch ${x.branch ?? ''}: when they are leftovers, ${out.kind === 'takeover' ? 'a fresh worker takes it over' : 'no takeover is left: cancel it'}: ${ctx.cmd(out.args)}`,
        `letting them land as they are is the owner's (${ctx.cmd(`fine B${x.no} --words "…"`)}): ${ask(`--blocks ${list}`)}`,
      ],
    };
  }
  if (t.kind === 'refs') {
    return {
      cards,
      text: `${noOneRefText(cards)}: ${cards.map((c) => `${c.no} ${c.title} (${c.refs.length ? c.refs.join(' ') : 'none'})`).join('; ')}.${heard}`,
      moves: [
        `a card with no reference gets its one: ${ctx.cmd('edit <card> --ref <reference>')} (a reference reads system:key); a card with two keeps the one it goes out under: ${ctx.cmd('edit <card> --out <one of its references>')}`,
        `where only the owner knows the reference: ${ask(`--blocks ${list}`)}`,
      ],
    };
  }
  if (t.kind === 'away') {
    return {
      cards,
      text: `Card${cards.length > 1 ? 's' : ''} ${cards.map(plainOf).join('; ')} stay${cards.length > 1 ? '' : 's'} in Ready: no checkout of ${t.repo} is recorded on this machine, so no worker starts on ${cards.length > 1 ? 'them' : 'it'}.${heard}`,
      moves: [
        `when ${t.repo} is checked out on this machine, record where: ${ctx.cmd(`repo add ${t.repo} <its folder>`)}`,
        `when it is not, and getting it needs the owner: ${ask(`--blocks ${list}`)}`,
      ],
    };
  }
  return null;
}

function holdsRelease(b, c) {
  return c.tags.includes('blocker') && b.entity(c.from)?.kind_ === 'review';
}

function exhibitsText(c) {
  return c.exhibits.length ? ` Its exhibits: ${c.exhibits.map((e) => `${e.file}${e.caption ? ` (${e.caption})` : ''}`).join(', ')}.` : '';
}

function considerWhy(b, c) {
  const x = b.considered(c);
  const parts = [];
  if (x.explicit) parts.push(`taken in by ${x.by} at ${x.at}${x.note ? `: ${x.note}` : ''}`);
  if (x.inWork) parts.push(`held there while card ${x.inWork.no} is in work`);
  return parts.join(', ');
}
