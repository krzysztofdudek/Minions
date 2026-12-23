import { offeredProposals, liveAgent, debtStill, checkoutWait, markersHeld, handHeld, handHeldText, handedOut, holderName, sessionName, staleBatches, leftoverMove, prText, workGone, workGoneText, workGoneMove } from './moves.mjs';
import { runnerOf } from './runners.mjs';
import { waitsForSeat } from './seats.mjs';
import { creditOut, creditLine, clock } from './credit.mjs';
import { holds, unreachable } from './holds.mjs';
import { budgetUse, budgetReached, engineDriver, drivenElsewhere, stallText, liveWorkers, reviewerDue, reviewStalled } from './engine.mjs';
import { NEWS_WAIT, waitsNews, toldNews } from './news.mjs';
import { ownerItems, ownTasks, outsideItems, awayCards, refCards } from './views.mjs';
import { leadMatters, escalationWhy } from './matters.mjs';
import { pidAlive, plural } from './util.mjs';
import { clockMs } from './clock.mjs';
import { shutText } from './windows.mjs';

function running(b) {
  return [...b.agents.values()].filter((a) => a.state === 'running' && pidAlive(a.pid));
}

export function handedList(ctx) {
  const b = ctx.board();
  return handedOut(b).map((x) => {
    const session = holderName(b, x);
    const lack = ctx.lacks(b.cardsOf(x.active));
    const waits = lack.length ? `waits for a machine that reaches ${lack.join(' and ')}` : x.state === 'back' ? 'came back: its worker fixes it and reports again' : null;
    return {
      batch: `B${x.no}`, text: `worker ${x.worker} on B${x.no}${checkoutWait(x) ? ' in a checkout of its own' : ''}`, worker: x.worker, session, model: x.model ?? null, at: x.at, cards: b.cardsOf(x.active).map((c) => c.no),
      waits, line: checkoutWait(x) ?? waits ?? `at work, led by the session ${session}`,
    };
  });
}

export function boardLead(ctx) {
  const b = ctx.board();
  if (b.engine.on && (engineDriver(ctx.root) || drivenElsewhere(b, ctx.env))) return { who: 'engine', sessions: [] };
  const fresh = b.config.get('stale') * 60 * 1000;
  const reviewing = b.openReviews().filter((r) => r.opener !== 'engine' && clockMs() - Date.parse(r.at) < fresh).map((r) => sessionName(r.opener, r.via));
  const sessions = [...new Set([...handedList(ctx).map((x) => x.session), ...reviewing])];
  return { who: sessions.length ? 'session' : 'nobody', sessions };
}

export function enginePlan(ctx, { gated = true } = {}) {
  const b = ctx.board();
  const out = [];
  const attempts = b.config.get('attempts');
  const reviewerWait = runnerOf(b, 'reviewer') ? null : 'a reviewer runner';
  const add = (kind, label, text, cards = [], waits = null, more = {}) => out.push({ kind, label, text, cards: cards.map((c) => c.no), waits, ...more });
  // what waits for the lead's decision starts nothing: it is in the plan with what it waits for, and the watch sends it to the lead
  const stall = (r, cards) => {
    if (reviewStalled(b, r)) add('reviewer', `V${r.no}`, `reviewer ${r.reviewer} on ${r.kind === 'batch' ? b.label(r.batch) : 'the debt'}`, cards, `the lead's decision: ${stallText(b, r)}`, { hand: true });
  };
  const escalation = (x, cards) => {
    const why = escalationWhy(ctx, b, x);
    if (why) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `the lead's decision: ${why}`, { hand: true });
  };
  let workerSlots = b.config.get('wip') - liveWorkers(b);
  for (const x of b.openBatches()) {
    if (liveAgent(b, x.id)) continue;
    const cards = b.cardsOf(x.active);
    if (ctx.noCheckout(x.repo)) {
      const r = x.state === 'reported' && b.needsReview(x) ? b.openReview(x) : null;
      if (x.state !== 'reported') add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}`, cards, `a checkout of ${x.repo} here`, handHeld(b, x) ? { hand: true } : {});
      else if (r) add('reviewer', `V${r.no}`, `reviewer ${r.reviewer} on B${x.no}`, cards, `a checkout of ${x.repo} here`);
      else if (b.needsReview(x)) add('review', `B${x.no}`, `a review of B${x.no}`, cards, `a checkout of ${x.repo} here`);
      continue;
    }
    const lack = ctx.lacks(cards);
    if (lack.length && x.state !== 'reported') {
      add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}`, cards, `a machine that reaches ${lack.join(' and ')}`);
      continue;
    }
    const down = unreachable(b, x.repo);
    const shut = b.shut(cards);
    const window = shut ? shutText(shut, { whose: 'their' }) : null;
    if (x.state === 'reported') {
      if (!b.needsReview(x)) continue;
      const r = b.openReview(x);
      if (r) {
        if (reviewerDue(b, r)) add('reviewer', `V${r.no}`, `reviewer ${r.reviewer} on B${x.no}`, cards, down ?? window ?? reviewerWait);
        else stall(r, cards);
      } else if (escalationWhy(ctx, b, x)) escalation(x, cards);
      else add('review', `B${x.no}`, `a review of B${x.no}`, cards, down ?? window ?? reviewerWait);
      continue;
    }
    if (handHeld(b, x)) add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}${checkoutWait(x) ? ' in a checkout of its own' : ''}`, cards, handHeldText(b, x), { hand: true });
    else if (b.answerWait(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `the answer to Q${b.answerWait(x).question.no}`);
    else if (b.cardWait(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `card ${b.cardWait(x).on.no} to be done`);
    else if (x.state === 'back' && b.markersWaiting(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `a word on its conflict markers, from whoever leads the board`);
    else if (escalationWhy(ctx, b, x)) escalation(x, cards);
    else if (waitsNews(b, x, ctx)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, NEWS_WAIT, { news: true });
    else if (toldNews(ctx, x)) add('worker', `B${x.no}`, `worker ${x.worker} goes on with B${x.no} in its own thread`, cards, down ?? window ?? (workerSlots-- > 0 ? null : 'a free slot'), { told: true });
    else add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}${checkoutWait(x) ? ' in a checkout of its own' : ''}`, cards, down ?? window ?? (workerSlots-- > 0 ? null : 'a free slot'));
  }
  for (const repo of b.debtRepos()) {
    const away = ctx.noCheckout(repo) ? `a checkout of ${repo} here` : null;
    const open = [...b.reviews.values()].find((r) => r.kind === 'debt' && !r.verdict && (r.repo ?? null) === repo);
    if (open) {
      if (away) add('reviewer', `V${open.no}`, `reviewer ${open.reviewer} on the debt`, refCards(b, open.id), away);
      else if (reviewerDue(b, open)) add('reviewer', `V${open.no}`, `reviewer ${open.reviewer} on the debt`, refCards(b, open.id), reviewerWait);
      else stall(open, refCards(b, open.id));
    } else {
      const d = b.debt(repo);
      if (b.debtDue(d) || (d.cards && debtStill(b, repo))) add('review', null, `a debt review: ${plural(d.cards, 'card')}, ${plural(d.lines, 'line')}`, [...d.batches.flatMap((x) => b.cardsOf(x.active)), ...d.looks], away ?? reviewerWait);
    }
  }
  let slots = Math.max(0, b.config.get('wip') - b.slotBatches().length);
  for (const p of offeredProposals(ctx)) {
    const where = p.area ? ` in ${p.area}` : ', no area';
    const away = ctx.noCheckout(p.repo);
    const lack = ctx.lacks(p.cards);
    add('dispatch', null, `${plural(p.cards.length, 'card')}${where}`, p.cards, away ? `a checkout of ${p.repo} here` : unreachable(b, p.repo) ?? (lack.length ? `a machine that reaches ${lack.join(' and ')}` : p.shut ? shutText(p.shut, { whose: 'their' }) : slots-- > 0 ? null : 'a free slot'));
  }
  const gate = !b.engine.on ? 'the engine to be on' : !runnerOf(b, 'worker') ? 'a worker runner' : budgetReached(b) ? `tomorrow: the daily budget of ${budgetReached(b)} is used` : null;
  const seat = gated && !gate && waitsForSeat(ctx.env, ctx.root);
  if (seat) for (const x of out) if (!x.hand && !x.news && !x.waits) x.waits = seat;
  if (gated && gate) {
    const session = !b.engine.on && boardLead(ctx).who === 'session';
    for (const x of out) {
      if (x.hand || x.news) continue;
      if (!session) x.waits = gate;
      else if (!x.waits || x.waits === 'a reviewer runner') x.waits = x.kind === 'dispatch' ? 'the session to hand it out' : 'the session';
    }
  }
  return out;
}

// the owner may say these in any language: what counts is what he means
export function stopIntents() {
  return 'a plain stop of his is a soft stop (stop --words: each agent ends at its next safe point, its work committed), stop now or kill a hard stop (stop --hard --words: all at once, T3 runs cancelled), go on or resume a start (start --words: each goes on in its own T3 thread); engine off is none of these';
}

// a stopped board shows "stopping" while an agent a stop asked to end still works, and "stopped" once none does
export function stopState(ctx) {
  const b = ctx.board();
  if (!b.paused) return null;
  const left = [...b.agents.values()].filter((a) => a.state === 'running');
  const names = left.map((a) => b.label(a));
  const text = left.length
    ? `the board is stopping: ${names.join(', ')} ${left.length === 1 ? 'ends at its next safe point' : 'end at their next safe point'} and nothing new starts; ${ctx.m} start lets its agents go on`
    : `the board is stopped: nothing starts until ${ctx.m} start lets its agents go on`;
  return { state: left.length ? 'stopping' : 'stopped', soft: !!b.paused.soft, since: b.paused.at, agents: names, text };
}

export const STANDS = ['credit', 'owner', 'gates', 'outside', 'away'];

// Ready cards the engine's tags leave out, named with the list they are left out of
export function outsideWaitText(n, list) {
  const verb = n === 1 ? 'waits' : 'wait';
  return list.length ? `${plural(n, 'ready card')} ${verb} outside the engine's tags (${list.join(' ')})` : `${plural(n, 'ready card')} ${verb} until a tag is listed for the engine`;
}

export function standsOn(ctx) {
  const b = ctx.board();
  const m = ctx.m;
  const agents = running(b).length;
  const elsewhere = drivenElsewhere(b, ctx.env);
  const driven = !!engineDriver(ctx.root);
  const left = enginePlan(ctx, { gated: false }).some((p) => !p.waits || p.waits === 'a free slot');
  const credit = creditOut(b);
  const budget = budgetReached(b);
  const away = awayCards(ctx);
  const remotes = holds(b).filter((h) => h.kind === 'remote');
  const counts = {
    credit: credit || budget ? 1 : 0,
    owner: ownerItems(ctx).length + ownTasks(b).length,
    gates: b.openBatches().filter((x) => prText(b, x)).length,
    outside: outsideItems(ctx).length,
    away: away.length + remotes.length,
  };
  const things = counts.owner ? `${plural(counts.owner, 'thing')} ${counts.owner === 1 ? 'waits' : 'wait'} on the owner` : '';
  const settle = leadMatters(ctx).length;
  const leads = settle ? `${plural(settle, 'thing')} ${settle === 1 ? 'waits' : 'wait'} for whoever leads the board` : '';
  const waiting = b.cardsIn('ready').filter((c) => b.outsideEngine(c)).length;
  const text = {
    credit: credit ? `credit: ${creditLine(b, credit)}` : budget ? `credit: the daily budget of ${budget} is used` : '',
    owner: `the owner: ${plural(counts.owner, 'thing')}`,
    gates: `the gates of ${plural(counts.gates, 'pull request')}`,
    outside: `people outside: ${plural(counts.outside, 'question')}`,
    away: `a place this machine cannot reach: ${[...away.map((x) => `${x.repo} (${plural(x.cards.length, 'card')})`), ...remotes.map((h) => h.short(clock))].join(', ')}`,
  };
  let on;
  let line;
  let held = null;
  if (!b.engine.on) {
    on = left || counts.owner ? 'owner' : 'nothing';
    held = on === 'owner' && left ? 'off' : null;
    line = on === 'owner' ? `the owner: the engine is off${things ? `, ${things}` : ''}` : leads ? `nothing on the owner: the engine is off; ${leads}` : waiting ? `nothing: the engine is off; ${outsideWaitText(waiting, b.engineTags() ?? [])}` : 'nothing: the engine is off and nothing is left to do';
  } else if (elsewhere) {
    on = 'nothing';
    line = `nothing here: it runs on ${elsewhere}`;
  } else if (counts.credit) {
    on = 'credit';
    line = text.credit;
  } else if (agents) {
    on = 'nothing';
    line = `nothing: ${plural(agents, 'agent')} at work`;
  } else if (left && !driven) {
    on = 'owner';
    held = 'undriven';
    line = `the owner: the engine is on, but nothing drives it${things ? `; ${things}` : ''}`;
  } else if (left && waitsForSeat(ctx.env, ctx.root)) {
    on = 'nothing';
    line = `nothing: it waits for ${waitsForSeat(ctx.env, ctx.root)}`;
  } else if (left) {
    on = 'nothing';
    line = 'nothing: work is starting';
  } else {
    on = STANDS.find((k) => counts[k]) ?? 'nothing';
    line = on !== 'nothing' ? text[on] : leads ? `nothing on the owner: ${leads}` : waiting ? `nothing: ${outsideWaitText(waiting, b.engineTags() ?? [])}` : 'nothing: nothing is left to do';
  }
  const also = STANDS.filter((k) => k !== on && k !== 'credit' && counts[k]).map((k) => text[k]);
  const stale = [
    ...staleBatches(b).map((x) => (workGone(ctx, x)
      ? { label: `B${x.no}`, text: `B${x.no} is stale, and ${workGoneText(x)}: no worker can take it over`, move: workGoneMove(ctx, x) }
      : { label: `B${x.no}`, text: `B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min`, move: `${m} ${leftoverMove(b, x).args}` })),
    ...b.openReviews().filter((r) => reviewStalled(b, r)).map((r) => {
      const again = r.kind === 'batch' ? `review ${b.label(r.batch)}` : 'review --debt';
      return { label: `V${r.no}`, text: `V${r.no} is stalled: ${stallText(b, r)}`, move: `${m} ${again}` };
    }),
  ];
  return { on, line: also.length ? `${line} · also ${also.join(', ')}` : line, counts, agents, starting: on === 'nothing' && line === 'nothing: work is starting', held, stale, waiting, engineTags: b.engineTags() ?? [] };
}

function outcome(b, a) {
  const after = (n) => n != null && n > a.n;
  if (a.role === 'worker') {
    const x = b.batches.get(a.ref);
    if ([...b.leads.values()].some((l) => l.ref === a.ref && l.situation === 'escalated' && l.n > a.n)) return 'escalated';
    if (x?.landed && after(x.landed.n)) return 'landed';
    if (x?.lastBack && after(x.lastBack.n)) return 'came back';
    if (x?.reports.some((r) => r.n > a.n)) return 'reported';
  } else if (a.role === 'reviewer') {
    const r = b.reviews.get(a.ref);
    if (r?.verdict && after(r.verdict.n)) return r.verdict.verdict;
  } else if (a.role === 'lead') {
    const l = b.leads.get(a.ref);
    if (l?.state === 'closed') return 'decided';
  }
  return a.state === 'done' ? 'ended' : a.state;
}

export { budgetUse };
