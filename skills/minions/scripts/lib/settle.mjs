import { doorOn } from './door.mjs';
import { byRank } from './state.mjs';
import { markersHeld, leftoverMove, noOneRefText } from './moves.mjs';
import { reviewStalled, reviewerRuns } from './engine.mjs';
import { runnerOf } from './runners.mjs';
import { awayCards, untaggedNote } from './views.mjs';
import { askedBy, callState, coveringCalls, holds, leadCards, namedOf } from './calls.mjs';
import { sessionName } from './moves.mjs';
import { clockMs } from './clock.mjs';
import { cut, plural } from './util.mjs';
import { worksInOwnFolder } from './ownfolder.mjs';
import { NEWS_WAIT } from './news.mjs';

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
      const about = b.tagCards(tag).filter((c) => c.mark !== 'dropped');
      if (about.some((c) => !(c.landed || c.done))) continue;
      out.push({ kind: 'tick', key: `tick:${tag}`, ref: null, tag, cards: [], about, pending: t.pending });
    }
  }
  const ideas = b.cardsIn('ideas').filter((c) => !c.finding && (!c.plain || b.aboutCommissioned(c))).sort(byRank);
  if (ideas.length) out.push({ kind: 'ideas', key: 'ideas', ref: null, group: true, cards: ideas });
  for (const g of consideredGroups(b)) out.push(g);
  for (const x of markersHeld(b)) {
    if (ctx.awayBatch(x)) continue;
    const cards = b.cardsOf(x.active);
    out.push({ kind: 'markers', key: `markers:${x.id}`, ref: x.id, batch: x, cards, about: cards, since: x.lastBack.n });
  }
  const unnamed = worksInOwnFolder(ctx) ? [] : b.noOneRef();
  if (unnamed.length) out.push({ kind: 'refs', key: 'refs', ref: null, group: true, cards: unnamed });
  for (const x of awayCards(ctx)) out.push({ kind: 'away', key: `away:${x.repo}`, ref: null, repo: x.repo, group: true, cards: x.cards });
  for (const r of b.openReviews()) {
    if (!reviewStalled(b, r) || ctx.noCheckout(r.kind === 'batch' ? b.batches.get(r.batch)?.repo : r.repo)) continue;
    const cards = b.reviewCards(r);
    out.push({ kind: 'stalled', key: `stalled:${r.id}`, ref: r.id, review: r, cards, about: cards, since: reviewerRuns(b, r).pop()?.n ?? 0 });
  }
  return out;
}

// the cards in consideration of one tag are planned together, so they are one thing; a card of no tag is one of its own
function consideredGroups(b) {
  const groups = new Map();
  // a card taken out of Ready is no lead's call: a call could only bring it back to work
  for (const c of b.cardsIn('considering').filter((x) => !x.accepted).sort(byRank)) {
    const tag = planTag(b, c);
    const key = tag ? `considering:tag:${tag}` : `considering:${c.id}`;
    if (!groups.has(key)) groups.set(key, { kind: 'considering', key, ref: tag ? null : c.id, tag: tag ?? undefined, group: true, cards: [], about: [] });
    groups.get(key).cards.push(c);
    groups.get(key).about.push(c);
  }
  return [...groups.values()];
}

function planTag(b, c) {
  const open = c.tags.filter((t) => b.series.get(t)?.declared && b.series.get(t).state !== 'closed');
  return open[0] ?? c.tags.find((t) => t !== 'blocker') ?? null;
}

const touched = new WeakMap();

// the last act on each card in consideration made by anyone but the engine
function lastTouches(b) {
  let m = touched.get(b);
  if (m) return m;
  m = new Map();
  const ids = new Set(b.cardsIn('considering').map((c) => c.id));
  for (const e of b.events) {
    if (e.by === 'engine' || e.do === 'lead.open' || e.do === 'lead.close') continue;
    for (const id of [e.id, ...Object.entries(e).flatMap(([k, v]) => (k === 'id' ? [] : Array.isArray(v) ? v : [v]))]) if (ids.has(id)) m.set(id, e);
  }
  touched.set(b, m);
  return m;
}

// A session that takes cards into consideration plans them with the owner: no lead is raised on them until it has left them alone for stale minutes
export function planningSession(b, cards, nowMs = clockMs()) {
  const touches = lastTouches(b);
  const last = cards.map((c) => touches.get(c.id)).filter(Boolean).sort((x, y) => x.n - y.n).pop();
  if (!last) return null;
  const until = Date.parse(last.at) + b.config.get('stale') * 60000;
  return { session: sessionName(last.by, last.via), at: last.at, until: new Date(until).toISOString(), on: nowMs < until };
}

// a question to the owner whose option would accept the card already asks him about it
function accepts(q, c) {
  return (q.acts ?? []).some((x) => x?.do === 'accept' && x.cards?.includes(c.id));
}

function matches(l, t) {
  if (l.situation !== t.kind) return false;
  return t.ref ? l.ref === t.ref : (l.key ?? null) === t.key;
}

// a tick is written up as a question naming its card (--card) or its tag (--tag); everything else as one holding its cards (--blocks)
function writes(q, t) {
  if (t.kind === 'tick') return t.tag ? q.series === t.tag : t.cards.some((c) => q.card === c.id);
  return q.blocks.some((id) => t.about.some((c) => c.id === id)) || t.about.some((c) => accepts(q, c));
}

function callsOn(b, t) {
  return [...b.leads.values()].filter((l) => matches(l, t) && (!t.group || t.cards.some((c) => leadCards(l).includes(c.id))));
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
  return t.about.length > 0 && t.about.every((c) => open.some((q) => q.blocks.includes(c.id) || accepts(q, c)));
}

// a card in consideration while a card that came from it is in work waits for that card
function inWork(b, t) {
  return t.kind === 'considering' && !!b.considered(t.cards[0])?.inWork;
}

function stateOf(b, t) {
  const ids = thingIds(t);
  const named = callsOn(b, t);
  const calls = [...named, ...coveringCalls(b, named, ids)].sort((x, y) => x.n - y.n);
  const st = callState(b, calls, ids, Math.max(t.since ?? 0, lastAnswer(b, t)?.answer.n ?? 0, ...filedFrom(b, t).map((c) => c.n)));
  return st.closed.length && inWork(b, t) ? { ...st, held: true, raise: false, spent: false, stale: false } : st;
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
      const each = t.cards.map((c) => ({ ...t, cards: [c], about: [c] })).filter((one) => !(forOwner && t.kind === 'ideas' && one.cards[0].plain && b.aboutCommissioned(one.cards[0])) && !writtenUp(b, one)).map((one) => ({ c: one.cards[0], st: stateOf(b, one) })).filter((x) => !x.st.held);
      if (!each.length) continue;
      const live = each.map((x) => x.c);
      const open = [...new Set(each.flatMap((x) => x.st.open))].sort((x, y) => x.n - y.n);
      const plan = t.kind === 'considering' ? planningSession(b, t.cards) : null;
      const planning = plan?.on ? plan : null;
      out.push({ ...t, cards: live, open, planning, fresh: planning ? [] : each.filter((x) => x.st.raise).map((x) => x.c), stale: each.filter((x) => x.st.stale).map((x) => x.c), spent: each.filter((x) => x.st.spent).map((x) => ({ card: x.c, lead: x.st.last })), answer: lastAnswer(b, { ...t, cards: live, about: live }) });
      continue;
    }
    if (writtenUp(b, t)) continue;
    const fromAnswer = filedFrom(b, t);
    if (fromAnswer.some((c) => !finished(c))) continue;
    const st = stateOf(b, t);
    if (st.held) continue;
    const filed = fromAnswer.length > 0 || (t.kind === 'tick' && st.closed.some((l) => b.cards.has(namedOf(l))));
    out.push({ ...t, open: st.open, fresh: st.raise ? t.cards : [], first: st.raise, stale: st.stale ? t.cards : [], spent: st.spent ? [{ card: t.ref === t.cards[0]?.id ? t.cards[0] : null, lead: st.last }] : [], answer: filed ? null : lastAnswer(b, t) });
  }
  for (const t of out) {
    t.raise = t.group ? t.fresh.length > 0 : t.first;
    // a thing its last lead looked at waits for something new; until then it is the console's, not another lead's
    t.console = !runnerOf(b, 'lead') || t.spent.length > 0 || !!t.planning || (t.stale.length > 0 && !t.raise && !t.open.length);
    t.line = thingLine(ctx, t);
  }
  return out;
}

// whether what a call was raised for still stands on the board, whoever holds it; a tick waiting for a card filed from the owner's answer does not
export function thingStands(ctx, lead, card = null) {
  const t = rawThings(ctx).find((x) => matches(lead, x));
  if (!t || filedFrom(ctx.board(), t).some((c) => !finished(c))) return false;
  return !t.group || t.cards.some((c) => (card ? c.id === card : leadCards(lead).includes(c.id)));
}

// why a call may not close yet: its thing, or the cards of it that still wait
export function unsettled(ctx, lead, made) {
  const b = ctx.board();
  const t = waitingThing(ctx, lead);
  if (!t) return null;
  if (!t.group) return inWork(b, t) || holds(b, made, thingIds(t)) ? null : t;
  const mine = leadCards(lead);
  const cards = t.cards.filter((c) => (!mine.length || mine.includes(c.id)) && !(t.kind === 'considering' && b.considered(c)?.inWork));
  if (!cards.length || (cards.length === 1 && holds(b, made, [cards[0].id]))) return null;
  return { ...t, cards, line: thingLine(ctx, { ...t, cards }) };
}

export function thingLabel(b, t) {
  if (t.kind === 'tick') return t.tag ? `the tag ${t.tag}` : `card ${t.cards[0].no}`;
  if (t.kind === 'considering') return t.tag ? `the cards of ${t.tag} in consideration` : `card ${t.cards[0].no}`;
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
  if (t.kind === 'considering') return t.cards.length > 1 || t.tag ? `${plural(t.cards.length, 'card')} of ${t.tag ? `the tag ${t.tag}` : 'no tag'} ${t.cards.length > 1 ? 'are' : 'is'} in consideration: ${nos(t.cards)}` : `card ${t.cards[0].no} is in consideration: ${cut(t.cards[0].title, 40)}`;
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
  const stale = t.console && runnerOf(ctx.board(), 'lead') && !t.spent.length && !t.planning && t.stale.length > 0;
  return { text: `${t.line}${stale ? `; its last lead call left it as it was, so no lead is called on it again until ${NEWS_WAIT.replace(/^something new: /, '')}` : ''}: settle it, or write it up for the owner`, cmd: thingAsk(ctx, t) };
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
  const cards = t ? t.cards.filter((c) => !t.group || leadCards(lead).includes(c.id)) : b.cardsOf(lead.cards ?? []);
  // an ideas call is about the ideas it names: the other ideas still in Ideas are not what it was raised for, so once none of its own waits it is over
  if (t?.kind === 'ideas' && !cards.length) {
    const named = b.cardsOf(leadCards(lead));
    return { cards: named, gone: true, text: named.length ? `None of the ideas this call was raised for waits for a word any more (${nos(named)}), so what it was raised for no longer waits on the board.` : 'What this call was raised for no longer waits on the board.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`] };
  }
  if (!t) return { cards, gone: true, text: `What this call was raised for no longer waits on the board.`, moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`] };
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
        `take into Ready what is about work he commissioned, a defect in it or the finish of it, only when a person using the product would plausibly hit it; the note says who hits it and when: ${ctx.cmd('accept <cards> --note "<who using the product hits it, and when>" --line "…"')}`,
        ...(doorOn(b) ? [
          `a card enters Ready only with an agreed requirement behind it: a task or an idea stands under the requirement it builds or keeps (${ctx.cmd('home <card> <requirement>')}); a defect names the criterion of a text in force it breaks: ${ctx.cmd('accept <defect> --under <requirement>.<n> --note "…" --line "…"')}`,
          `when nothing written covers a defect, bring the missing criterion only if a person using the product would plausibly meet the fault, and only in a branch set to decide, with the write-up for the owner: ${ctx.cmd('edit <requirement> --add-c "<criterion>"')}, then ${ctx.cmd('change apply C<n> --note "<who meets it, and when>" --about "…" --decided "…" --means "…"')}; for a missing requirement, ${ctx.cmd('add "<title>" --kind requirement --from <branch> --c "<criterion>" --plain "…"')}, then ${ctx.cmd('accept <requirement> --note "…" --about "…" --decided "…" --means "…"')}. Otherwise the finding stays a proposal: no work and no question. A defect that says a text is wrong is a proposed change to that text, never work`,
          `a new task or a change to what is promised takes the owner's words: one item to him, and his yes agrees the card and its requirement together`,
        ] : []),
        `put away or drop what is not worth doing, and every case a person using the product would not plausibly hit (one that would never happen, or once a year to one person in a thousand): ${ctx.cmd('defer <cards> --why "…" --line "…"')}, ${ctx.cmd('drop <cards> --why "…" --line "…"')}`,
        `--line is one plain sentence for his daily line of what was taken, put away and dropped, in the language he writes in: what you did with the card and why`,
        `an idea with no plain line gets one, so that he can read it: ${ctx.cmd('edit <card> --plain "…"')}`,
        ...b.readyUntagged().map((c) => untaggedNote(ctx, c, true)),
      ],
    };
  }
  if (t.kind === 'considering') {
    const one = (c) => `Card ${c.no} (${c.title}) is in consideration: ${b.considered(c) ? considerWhy(b, c) : 'taken in'}.${c.plain ? ` For the owner: ${c.plain}` : ''}${exhibitsText(c)}`;
    const commissioned = cards.filter((c) => b.aboutCommissioned(c));
    const his = cards.filter((c) => !b.aboutCommissioned(c));
    const several = cards.length > 1;
    return {
      cards,
      text: `${t.tag ? `${plural(cards.length, 'card')} of the tag ${t.tag} ${several ? 'are' : 'is'} in consideration, and ${several ? 'they are' : 'it is'} settled together. ` : ''}${cards.map(one).join(' ')}${heard}`,
      moves: [
        `send ${several ? 'them' : 'it'} back to ideas: ${ctx.cmd(`consider ${list} --back`)}`,
        `put away or drop what the analysis rules out: ${ctx.cmd(`defer <cards> --why "…" --line "…"`)}, ${ctx.cmd(`drop <cards> --why "…" --line "…"`)}`,
        ...(commissioned.length ? [`${commissioned.map((c) => c.no).join(' ')} ${commissioned.length > 1 ? 'are' : 'is'} about work he commissioned: take ${commissioned.length > 1 ? 'them' : 'it'} into Ready: ${ctx.cmd(`accept ${commissioned.map((c) => c.no).join(' ')} --note "…" --line "…"`)}`] : []),
        ...(his.length ? [`letting ${his.map((c) => c.no).join(' ')} into Ready is the owner's: ${ask(`--nothing-waits${t.tag ? ` --look plan:${t.tag}` : ''} --act "1 accept ${his.map((c) => c.no).join(' ')}"`)}`] : []),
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
