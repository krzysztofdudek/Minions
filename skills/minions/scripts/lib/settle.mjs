import { byRank } from './state.mjs';
import { markersHeld, noOneRefText, sessionName } from './moves.mjs';
import { awayCards } from './views.mjs';
import { clockMs } from './clock.mjs';
import { cut, plural } from './util.mjs';
import { worksInOwnFolder } from './ownfolder.mjs';

// what waits for whoever leads the board and has moves of its own in next (7.3)
export const THINGS = ['tick', 'considering', 'markers', 'refs', 'away'];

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
  for (const g of consideredGroups(b)) out.push(g);
  for (const x of markersHeld(b)) {
    if (ctx.awayBatch(x)) continue;
    const cards = b.cardsOf(x.active);
    out.push({ kind: 'markers', key: `markers:${x.id}`, ref: x.id, batch: x, cards, about: cards, since: x.lastBack.n });
  }
  const unnamed = worksInOwnFolder(ctx) ? [] : b.noOneRef();
  if (unnamed.length) out.push({ kind: 'refs', key: 'refs', ref: null, group: true, cards: unnamed });
  for (const x of awayCards(ctx)) out.push({ kind: 'away', key: `away:${x.repo}`, ref: null, repo: x.repo, group: true, cards: x.cards });
  return out;
}

// the cards in consideration of one tag are planned together, so they are one thing; a card of no tag is one of its own
function consideredGroups(b) {
  const groups = new Map();
  // a card taken out of Ready while it is analysed is the lead's already: nothing more is decided about it here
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

// A session that takes cards into consideration plans them with the owner: the lead is sent nothing about them until it has left them alone for stale minutes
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

// a tick is written up as a question naming its card (--card) or its tag (--tag); everything else as one holding its cards (--blocks)
function writes(q, t) {
  if (t.kind === 'tick') return t.tag ? q.series === t.tag : t.cards.some((c) => q.card === c.id);
  return q.blocks.some((id) => t.about.some((c) => c.id === id)) || t.about.some((c) => accepts(q, c));
}

function ownerQuestionsOn(b, t) {
  return [...b.questions.values()].filter((q) => q.to === 'owner' && writes(q, t));
}

function lastAnswer(b, t) {
  return ownerQuestionsOn(b, t).filter((q) => q.answer && q.answer.by === 'owner' && !q.answer.rewritten).sort((x, y) => x.answer.n - y.answer.n).pop() ?? null;
}

// a tick whose answer did not tick it waits for the cards filed from that answer (--from <Q>)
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

export { rawThings as settleThings };

// a thing waits until it moved, or a question to the owner about it is open, or a card filed from his answer about it is still at work
export function consoleThings(ctx) {
  const b = ctx.board();
  const out = [];
  for (const t of rawThings(ctx)) {
    if (t.group) {
      const live = t.cards.filter((c) => !writtenUp(b, { ...t, cards: [c], about: [c] }) && !inWork(b, { ...t, cards: [c] }));
      if (!live.length) continue;
      const plan = t.kind === 'considering' ? planningSession(b, t.cards) : null;
      out.push({ ...t, cards: live, about: live, planning: plan?.on ? plan : null, answer: lastAnswer(b, { ...t, cards: live, about: live }) });
      continue;
    }
    if (writtenUp(b, t) || inWork(b, t)) continue;
    const fromAnswer = filedFrom(b, t);
    if (fromAnswer.some((c) => !finished(c))) continue;
    out.push({ ...t, answer: fromAnswer.length ? null : lastAnswer(b, t) });
  }
  for (const t of out) t.line = thingLine(ctx, t);
  return out;
}

export function thingLabel(b, t) {
  if (t.kind === 'tick') return t.tag ? `the tag ${t.tag}` : `card ${t.cards[0].no}`;
  if (t.kind === 'considering') return t.tag ? `the cards of ${t.tag} in consideration` : `card ${t.cards[0].no}`;
  if (t.kind === 'markers') return `B${t.batch.no}`;
  if (t.kind === 'away') return `the cards of ${t.repo}`;
  return t.kind;
}

function nos(cards, n = 6) {
  return `${cards.slice(0, n).map((c) => c.no).join(' ')}${cards.length > n ? ' …' : ''}`;
}

function thingLine(ctx, t) {
  const b = ctx.board();
  if (t.kind === 'tick') return t.tag ? `the tag ${t.tag} waits for the owner's tick on ${t.pending.map((x) => `"${cut(x.c.text, 40)}"`).join(', ')}` : `card ${t.cards[0].no} waits for the owner's tick on ${plural(t.pending.length, 'criterion', 'criteria')}`;
  if (t.kind === 'considering') return t.cards.length > 1 || t.tag ? `${plural(t.cards.length, 'card')} of ${t.tag ? `the tag ${t.tag}` : 'no tag'} ${t.cards.length > 1 ? 'are' : 'is'} in consideration: ${nos(t.cards)}` : `card ${t.cards[0].no} is in consideration: ${cut(t.cards[0].title, 40)}`;
  if (t.kind === 'markers') return `B${t.batch.no} came back for conflict markers in ${t.batch.lastBack.detail}`;
  if (t.kind === 'refs') return `${noOneRefText(t.cards)}: ${nos(t.cards)}`;
  if (t.kind === 'away') return `card${t.cards.length > 1 ? 's' : ''} ${nos(t.cards)} stay${t.cards.length > 1 ? '' : 's'} in Ready: no checkout of ${t.repo} here`;
  return t.kind;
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
  if (t.kind === 'refs' || t.kind === 'away') return askLine(ctx, `--blocks ${t.cards.map((c) => c.no).join(',')}`);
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
