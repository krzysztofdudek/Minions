import { compareNos } from './ids.mjs';
import { STOP_FREES } from './state.mjs';
import { CONSOLE_LEADS } from './flags.mjs';
import { offeredProposals, liveAgent, debtStill, checkoutWait, markersHeld, byHand, handHeld, handHeldText, handedOut, holderName, sessionName, staleBatches, leftoverMove, prText } from './moves.mjs';
import { runnerOf, removedRunnerLine } from './runners.mjs';
import { waitsForSeat } from './seats.mjs';
import { creditOut, creditLine, clock } from './credit.mjs';
import { holds, unreachable } from './holds.mjs';
import { budgetUse, budgetReached, serverRecord, engineDriver, drivenElsewhere, stallText, workerTries, liveWorkers, roundsUsed, escalated, escalationState, reviewerDue, leadStarts, reviewStalled, stallCalled } from './engine.mjs';
import { NEWS_WAIT, waitsNews, toldNews } from './news.mjs';
import { cardJson, changelogJson, exhibitUrl, evidence, feedLine, ownerItems, ownTasks, outsideItems, awayCards, refCards, cardNos, consideredText, onceRulingsAbout } from './views.mjs';
import { reachText, acceptReason } from './cmd-board.mjs';
import { consoleThings, thingLabel } from './settle.mjs';
import { stuckDue, stuckStale, stuckWaits, stuckCalls } from './calls.mjs';
import { holderLine } from './waits.mjs';
import { criterionText } from './input.mjs';
import { farCards } from './boards.mjs';
import { runLine } from './runs.mjs';
import { pidAlive, plural, short, Refusal } from './util.mjs';
import { clockMs, clockNow } from './clock.mjs';
import { cardRules, tagRules, rulesView } from './worktree.mjs';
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
  if (b.engine.on && (serverRecord(ctx) || engineDriver(ctx.root) || drivenElsewhere(b, ctx.env))) return { who: 'engine', sessions: [] };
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
  const leadWait = (ref) => (leadStarts(b, ref) ? null : 'whoever leads the board');
  const stall = (r, cards) => {
    if (reviewStalled(b, r) && !stallCalled(b, r)) add('lead', `V${r.no}`, `a lead call on V${r.no}: its reviewer ended without a verdict`, cards, leadWait(r.id));
  };
  const escalation = (x, cards, why) => {
    if (x.takeovers.length >= b.config.get('takeovers')) add('lead', `B${x.no}`, `a decision on B${x.no}: ${why}, and it has used its takeovers`, cards, 'whoever leads the board');
    else if (!escalated(b, x)) add('lead', `B${x.no}`, `a lead call on B${x.no}: ${why}`, cards, leadWait(x.id));
    else if (escalationState(b, x).stale) add('lead', `B${x.no}`, `a lead call on B${x.no}: ${why}`, cards, NEWS_WAIT, { news: true });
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
      } else if (roundsUsed(b, x)) escalation(x, cards, `it has used its ${plural(b.config.get('rounds'), 'review round')}`);
      else add('review', `B${x.no}`, `a review of B${x.no}`, cards, down ?? window ?? reviewerWait);
      continue;
    }
    if (handHeld(b, x)) add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}${checkoutWait(x) ? ' in a checkout of its own' : ''}`, cards, handHeldText(b, x), { hand: true });
    else if (b.answerWait(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `the answer to Q${b.answerWait(x).question.no}`);
    else if (b.cardWait(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `card ${b.cardWait(x).on.no} to be done`);
    else if (b.stopWait(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `card ${b.stopWait(x).card.no} stopped on the same question again, and it waits until ${STOP_FREES}`);
    else if (x.state === 'back' && b.markersWaiting(x)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, `a word on its conflict markers, from whoever leads the board`);
    else if (x.state === 'back' && roundsUsed(b, x)) escalation(x, cards, `it has used its ${plural(b.config.get('rounds'), 'review round')}`);
    else if (workerTries(b, x) >= attempts) escalation(x, cards, `it came back ${plural(x.backs, 'time')}`);
    else if (waitsNews(b, x, ctx)) add('worker', `B${x.no}`, `worker ${x.worker} again on B${x.no}`, cards, NEWS_WAIT, { news: true });
    else if (toldNews(ctx, x)) add('worker', `B${x.no}`, `worker ${x.worker} goes on with B${x.no} in its own thread`, cards, down ?? window ?? (workerSlots-- > 0 ? null : 'a free slot'), { told: true });
    else add('worker', `B${x.no}`, `worker ${x.worker} ${x.state === 'back' ? 'again ' : ''}on B${x.no}${checkoutWait(x) ? ' in a checkout of its own' : ''}`, cards, down ?? window ?? (workerSlots-- > 0 ? null : 'a free slot'));
  }
  for (const q of b.questionsOpen()) {
    if (stuckDue(b, q)) add('lead', `Q${q.no}`, `a lead call on Q${q.no}`, refCards(b, q.id), leadWait(q.id));
    else if (q.to === 'lead' && stuckWaits(b, q) && stuckStale(b, q) && !stuckCalls(b, q).some((l) => l.state === 'open')) add('lead', `Q${q.no}`, `a lead call on Q${q.no}`, refCards(b, q.id), NEWS_WAIT, { news: true });
  }
  for (const l of b.leads.values()) {
    if (l.state !== 'open' || liveAgent(b, l.id)) continue;
    const byConsole = CONSOLE_LEADS.has(l.situation) && !leadStarts(b, l.id);
    add('lead', `L${l.no}`, `the lead on L${l.no} (${l.situation})`, l.cards.length ? b.cardsOf(l.cards) : refCards(b, l.id), byConsole ? 'the session' : leadWait(l.id), byConsole ? { hand: true } : {});
  }
  if (runnerOf(b, 'lead')) {
    for (const t of consoleThings(ctx)) {
      if (t.kind !== 'stalled' && t.raise) add('lead', null, `a lead call on ${thingLabel(b, t)}: ${t.line}`, t.group ? t.fresh : t.cards);
      else if (t.stale.length && !t.open.length && !t.spent.length) add('lead', null, `a lead call on ${thingLabel(b, t)}: ${t.line}`, t.stale, NEWS_WAIT, { news: true });
    }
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

export function heldByOwner(ctx) {
  const b = ctx.board();
  const holds = (q) => b.leads.has(q.lead) || b.heldCards(q).some((c) => !['done', 'dropped', 'parked'].includes(b.column(c)));
  const parts = [
    [b.ownerQuestions().filter(holds).length, 'question'],
    [b.cardsIn('owner').filter((c) => !b.laterOf(`task:${c.id}`) && [...b.cards.values()].some((x) => x.after.includes(c.id) && !b.isDone(x) && x.mark !== 'dropped')).length, 'task of your own', 'tasks of your own'],
    [b.prBatches().filter((x) => b.ownerMerges(x) && !b.laterOf(`merge:${x.id}`)).length, 'pull request to merge', 'pull requests to merge'],
  ].filter(([n]) => n);
  return { total: parts.reduce((s, [n]) => s + n, 0), text: parts.map(([n, one, many]) => plural(n, one, many)).join(', ') };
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

export function engineStatus(ctx) {
  const b = ctx.board();
  const on = !!b.engine.on;
  const live = running(b);
  const plan = enginePlan(ctx);
  const x = budgetReached(b);
  let why;
  const stop = stopState(ctx);
  if (stop) why = stop.text;
  else if (!on) why = 'the engine is off';
  else if (!runnerOf(b, 'worker')) why = 'no worker runner';
  else if (removedRunnerLine(ctx)) why = removedRunnerLine(ctx);
  else if (drivenElsewhere(b, ctx.env)) why = `it runs on ${b.engine.machine}`;
  else if (!serverRecord(ctx) && !engineDriver(ctx.root)) why = `no server runs the engine: ${ctx.m} serve, or ${ctx.m} hub`;
  else if (holds(b).some((h) => h.stops)) why = holds(b).find((h) => h.stops).line(clock);
  else if (x) why = `the daily budget of ${x} is used`;
  else if (live.length) why = `${plural(live.length, 'agent')} at work`;
  else if (plan.some((p) => !p.waits)) why = 'starting work';
  const idle = on && !live.length && !plan.some((p) => !p.waits);
  const held = heldByOwner(ctx);
  if (idle && !why && held.total) why = `waits on the owner: ${held.text}`;
  if (idle && !why) {
    const waiting = ownerItems(ctx).length + ownTasks(b).length;
    const settle = consoleThings(ctx).length;
    why = waiting ? `nothing to start: ${plural(waiting, 'thing')} ${waiting === 1 ? 'waits' : 'wait'} on the owner` : settle ? `nothing to start: ${plural(settle, 'thing')} ${settle === 1 ? 'waits' : 'wait'} for whoever leads the board` : 'nothing to start';
  }
  return { on, idle: idle && !stop, why, waitsOnOwner: held.total, ...(stop ? { stop: stop.state } : {}) };
}

export const STANDS = ['credit', 'owner', 'gates', 'outside', 'away'];

export function standsOn(ctx) {
  const b = ctx.board();
  const m = ctx.m;
  const agents = running(b).length;
  const elsewhere = drivenElsewhere(b, ctx.env);
  const driven = !!(serverRecord(ctx) || engineDriver(ctx.root));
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
  const settle = consoleThings(ctx).length;
  const leads = settle ? `${plural(settle, 'thing')} ${settle === 1 ? 'waits' : 'wait'} for whoever leads the board` : '';
  const waiting = b.engineTags()?.length ? 0 : b.cardsIn('ready').filter((c) => b.outsideEngine(c)).length;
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
    line = on === 'owner' ? `the owner: the engine is off${things ? `, ${things}` : ''}` : leads ? `nothing on the owner: the engine is off; ${leads}` : waiting ? `nothing: the engine is off; ${plural(waiting, 'ready card')} ${waiting === 1 ? 'waits' : 'wait'} until a tag is listed for the engine` : 'nothing: the engine is off and nothing is left to do';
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
    line = on !== 'nothing' ? text[on] : leads ? `nothing on the owner: ${leads}` : waiting ? `nothing: ${plural(waiting, 'ready card')} ${waiting === 1 ? 'waits' : 'wait'} until a tag is listed for the engine` : 'nothing: nothing is left to do';
  }
  const also = STANDS.filter((k) => k !== on && k !== 'credit' && counts[k]).map((k) => text[k]);
  const stale = [
    ...staleBatches(b).map((x) => ({ label: `B${x.no}`, text: `B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min`, move: `${m} ${leftoverMove(b, x).args}` })),
    ...b.openReviews().filter((r) => reviewStalled(b, r)).map((r) => {
      const l = [...b.leads.values()].filter((x) => x.ref === r.id && x.situation === 'stalled').pop();
      const again = r.kind === 'batch' ? `review ${b.label(r.batch)}` : 'review --debt';
      return { label: `V${r.no}`, text: `V${r.no} is stalled: ${stallText(b, r)}`, move: l?.state === 'open' ? `${m} show L${l.no}` : `${m} ${again}` };
    }),
  ];
  return { on, line: also.length ? `${line} · also ${also.join(', ')}` : line, counts, agents, starting: on === 'nothing' && line === 'nothing: work is starting', held, stale, waiting };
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

function batchOutcome(x) {
  if (x.landed && x.state === 'landed') return 'landed';
  if (x.state === 'back') return 'came back';
  return x.state;
}

function byHandFinished(b) {
  const out = [];
  const entry = (label, role, ref, model, from, at, outcome, session) => out.push({
    label, role, on: label, cards: cardNos(b, ref), model, secs: Math.max(0, Math.round((Date.parse(at) - Date.parse(from)) / 1000)), tokens: null, outcome, at, by: 'session', session,
  });
  for (const x of b.batches.values()) {
    if (x.state === 'open' || !byHand(b, x)) continue;
    const end = x.cancelled?.at ?? x.reports[x.reports.length - 1]?.at;
    if (end) entry(`B${x.no}`, 'worker', x.id, x.model ?? null, x.at, end, batchOutcome(x), sessionName(x.by, x.via));
  }
  for (const r of b.reviews.values()) {
    if (!r.verdict || r.opener === 'engine' || [...b.agents.values()].some((a) => a.ref === r.id && a.by === 'engine')) continue;
    entry(`V${r.no}`, 'reviewer', r.id, r.model ?? null, r.at, r.verdict.at, r.verdict.verdict, sessionName(r.opener, r.via));
  }
  return out;
}

function finished(b) {
  const day = clockNow().toDateString();
  const today = (at) => new Date(at).toDateString() === day;
  const out = [...b.agents.values()].filter((a) => a.state !== 'running' && a.endAt && today(a.endAt)).reverse().map((a) => ({
    label: `A${a.no}`, role: a.role, on: b.label(a.ref), model: a.model, secs: a.secs, tokens: a.usage ? (a.usage.input ?? 0) + (a.usage.output ?? 0) : null,
    outcome: outcome(b, a), at: a.endAt, by: a.by === 'engine' ? 'engine' : 'session',
  }));
  for (const x of byHandFinished(b).filter((h) => today(h.at))) {
    const i = out.findIndex((o) => o.at <= x.at);
    out.splice(i < 0 ? out.length : i, 0, x);
  }
  return out.slice(0, 20);
}

function startedBy(b, batchId) {
  const x = b.batches.get(batchId);
  return x && byHand(b, x) ? 'session' : 'engine';
}

function landings(b) {
  const out = [];
  for (let i = b.events.length - 1; i >= 0 && out.length < 10; i--) {
    const e = b.events[i];
    if (e.do === 'batch.land') {
      const r = e.run ? b.runs.get(e.run) : null;
      out.push({ batch: b.label(e.batch), by: startedBy(b, e.batch), cards: cardNos(b, e.batch), commit: short(e.commit), ok: true, kind: 'landed', check: r ? { run: `R${r.no}`, name: r.check, green: r.exit === 0, secs: r.secs } : null, at: e.at });
    } else if (e.do === 'batch.fail' && ['red', 'probe', 'guard', 'conflict'].includes(e.kind)) {
      const r = e.run ? b.runs.get(e.run) : null;
      if (e.kind === 'probe' && r?.where !== 'target' && r?.where !== 'landing') continue;
      out.push({ batch: b.label(e.batch), by: startedBy(b, e.batch), cards: cardNos(b, e.batch), commit: null, ok: false, kind: e.kind, detail: e.detail ?? null, check: r ? { run: `R${r.no}`, name: r.probe ? b.label(r.probe) : r.check, green: false, secs: r.secs } : null, at: e.at });
    }
  }
  return out;
}

function rules(b, view = null) {
  const batches = b.openBatches();
  const reviews = [...b.reviews.values()].filter((r) => !r.verdict);
  return b.decisionsInForce().filter((d) => !b.decisionReach(d).once).map((d) => {
    const inBatches = batches.filter((x) => b.reaches(d, 'worker', b.cardsOf(x.active))).length;
    const inReviews = reviews.filter((r) => b.reaches(d, 'reviewer', b.reviewCards(r))).length;
    return {
      label: `D${d.no}`, text: d.text, scope: d.scope.map((s) => (s.startsWith('card:') ? `card:${b.cardsOf(s.slice(5).split(',')).map((c) => c.no).join(',')}` : s)),
      boundary: d.boundary, by: d.by, words: d.words ?? null, via: d.via ?? null, at: d.at, accepts: d.accepts, until: d.until ? (b.endDate(d) ?? b.label(d.until)) : null,
      answers: d.answers ? b.label(d.answers) : null, reach: reachText(b, d), now: { batches: inBatches, reviews: inReviews, lead: b.reaches(d, 'lead', []) }, holds: b.heldIfEnded(d.id).length,
      ...(view?.live.get(d.id) ?? {}),
    };
  });
}

function recordedOnce(b) {
  return b.decisionsInForce().filter((d) => b.decisionReach(d).once).map((d) => {
    const subject = d.about ?? d.answers;
    return {
      label: `D${d.no}`, text: d.text, scope: d.scope, by: d.by, words: d.words ?? null, via: d.via ?? null, at: d.at,
      about: subject ? (b.cards.has(subject) ? `card ${b.cards.get(subject).no}` : b.label(subject)) : null,
      reach: reachText(b, d), holds: b.heldIfEnded(d.id).length,
    };
  });
}

function isFail(b, e) {
  if (e.do !== 'batch.fail' || !['red', 'probe', 'guard', 'conflict'].includes(e.kind)) return false;
  if (e.kind !== 'probe') return true;
  return b.runs.get(e.run)?.where === 'target';
}

function sinceSeen(b) {
  const from = b.since.n;
  const landedCards = new Set();
  const batches = new Set();
  const red = new Set();
  let reverts = 0;
  for (const e of b.events) {
    if (e.n <= from) continue;
    if (e.do === 'batch.land') {
      const x = b.batches.get(e.batch);
      batches.add(e.batch);
      for (const id of x?.active ?? []) landedCards.add(id);
    } else if (isFail(b, e)) red.add(e.batch);
    else if (e.do === 'batch.revert') reverts++;
  }
  const fixed = [...red].filter((id) => b.batches.get(id)?.state === 'landed').length;
  return { at: b.since.at, cards: landedCards.size, batches: batches.size, red: red.size, fixed, reverts, words: b.ownerActsSince(from).length };
}

function today(b) {
  const day = clockNow().toDateString();
  const isToday = (at) => at && new Date(at).toDateString() === day;
  let landed = 0;
  let red = 0;
  const cards = new Set();
  for (const e of b.events) {
    if (!isToday(e.at)) continue;
    if (e.do === 'batch.land') {
      landed++;
      for (const id of b.batches.get(e.batch)?.active ?? []) cards.add(id);
    } else if (e.do === 'card.done') for (const id of e.cards ?? []) cards.add(id);
    else if (isFail(b, e)) red++;
  }
  return { landed, cards: [...cards].filter((id) => { const c = b.cards.get(id); return c && b.column(c) === 'done'; }).length, red };
}

// The rules, what changed in them and what changed since a page's moment: the parts of the state that depend on the moment.
export function liveSince(ctx) {
  const b = ctx.board();
  const view = rulesView(b);
  return { rules: rules(b, view), rulesEnded: view.ended, since: sinceSeen(b) };
}

export function liveState(ctx) {
  const b = ctx.board();
  return { next: enginePlan(ctx), finished: finished(b), landings: landings(b), ...liveSince(ctx), recordedOnce: recordedOnce(b), today: today(b) };
}

export { budgetUse };

export function proofOf(b, card) {
  const st = b.cardStatus(card);
  const r = st.items.map((x) => x.detail?.run).find(Boolean);
  return r ? { run: `R${r.no}`, text: runLine(b, r) } : null;
}

// The Work tree's No tag branch asks for this name: the cards with no tag, which no tag's state holds, so their evidence comes from here.
const NO_TAG = '~notag';

export function seriesState(ctx, tag) {
  const b = ctx.board();
  if (tag === NO_TAG) {
    const cards = [...b.cards.values()].filter((c) => !c.tags.length).sort(compareNos);
    return { tag: { tag, title: null, state: null, declared: false, by: null, words: null, done: null, total: null, criteria: [], rules: [], parent: null, ancestors: [] }, reach: [], rows: cardRows(ctx, cards) };
  }
  const s = b.series.get(tag);
  const cards = b.tagCards(tag).sort(compareNos);
  if (!s && !cards.length) throw new Refusal(`there is no tag ${tag}`, ctx.cmd('list tags'));
  const p = b.seriesProgress(tag);
  return {
    tag: {
      tag, title: s?.title ?? null, state: b.tagState(tag), declared: !!s?.declared, by: s?.by ?? null, words: s?.words ?? null, done: p.done, total: p.total,
      criteria: (s?.criteria ?? []).map((c, i) => ({ text: criterionText(c), by: c.by, ok: c.by === 'owner' ? s.ticks.has(i) || s.ticks.has('all') : null })),
      rules: rules(b).filter((d) => d.scope.includes(`tag:${tag}`)),
      parent: b.tagParent(tag), ancestors: b.tagAncestors(tag),
    },
    reach: tagRules(b, tag),
    rows: cardRows(ctx, cards),
  };
}

function cardRows(ctx, cards) {
  const b = ctx.board();
  return cards.map((c) => ({
    ...cardJson(ctx, c), column: b.column(c),
    landed: c.landed ? { batch: b.label(c.landed.batch), commit: short(c.landed.commit), at: c.landed.at } : c.done ? { batch: null, commit: null, at: c.done.at, note: c.done.note } : null,
    proof: proofOf(b, c),
  }));
}

function cardEvents(b, card) {
  const batches = new Set([...b.batches.values()].filter((x) => x.cards.includes(card.id)).map((x) => x.id));
  const rulings = new Set(onceRulingsAbout(b, card).map((d) => d.id));
  return b.events.filter((e) => e.id === card.id || e.card === card.id || (Array.isArray(e.cards) && e.cards.includes(card.id))
    || (e.batch && batches.has(e.batch) && ['batch.adopt', 'batch.report', 'batch.green', 'batch.pr', 'batch.fail', 'batch.land', 'batch.reverting', 'batch.unreverting', 'batch.revert', 'batch.takeover', 'batch.cancel'].includes(e.do))
    || (e.do === 'batch.open' && batches.has(e.id))
    || (e.do === 'decision' && rulings.has(e.id))
    || (e.do === 'sift' && e.on === card.id));
}

export function cardState(ctx, no, { hubbed = false } = {}) {
  const b = ctx.board();
  const card = b.cardOf(no);
  if (!card) throw new Refusal(`there is no card ${no}`, ctx.cmd('list cards'));
  const batch = card.batch ? b.batches.get(card.batch) : null;
  const probes = card.probes.map((id) => b.probes.get(id)).filter(Boolean).map((p) => ({
    label: `P${p.no}`, cmd: p.cmd, retired: !!p.retired,
    runs: [...b.runs.values()].filter((r) => r.probe === p.id || r.id === p.run).map((r) => ({ label: `R${r.no}`, exit: r.exit, expect: r.expect, commit: short(r.commit), at: r.at, tampered: r.tampered ?? null })),
  }));
  return {
    card: {
      ...cardJson(ctx, card), column: b.column(card), plain: card.plain ?? null, why: card.why, words: card.words ?? null, via: card.via ?? null, at: card.at, accepted: acceptReason(ctx, card),
      rank: card.rank, for: card.for ?? null, after: b.cardsOf(card.after).map((c) => c.no), caused_by: b.cardsOf(card.caused_by).map((c) => c.no), from: card.from ? b.label(card.from) : null,
      considered: consideredText(b, card),
      holder: holderLine(ctx, card),
      changelog: changelogJson(card),
      doc: card.doc ?? null,
      far: farCards(ctx, card, { hubbed }),
      linked: Object.fromEntries([['from', b.cameFrom(card)], ['to', b.ledTo(card)], ['related', b.relatedOf(card)]].map(([k, list]) => [k, list.map((c) => ({ no: c.no, title: c.title, column: b.column(c) }))])),
      criteria: card.criteria.map((c, i) => ({ index: i, text: c.text, by: c.by, check: c.check ?? null, evidence: evidence(ctx, card)[i] ?? null })),
      probes,
      exhibits: card.exhibits.map((x) => ({ file: x.file, caption: x.caption, url: exhibitUrl(x), at: x.at, batch: x.batch ? b.label(x.batch) : null })),
      returns: card.returns.map((r) => ({ words: r.words ?? r.why, why: r.why ?? null, by: r.by ?? null, at: r.at })),
      history: cardEvents(b, card).reverse().map((e) => feedLine(b, e)),
      rules: cardRules(b, card),
      batch: batch ? {
        label: `B${batch.no}`, state: batch.state, session: holderName(b, batch) ?? (byHand(b, batch) ? sessionName(batch.by, batch.via) : null), atWork: handHeld(b, batch), worker: batch.worker, model: batch.model, branch: batch.branch, worktree: batch.worktree, bring: batch.bring, checkout: checkoutWait(batch), pr: batch.pr?.url ?? null, checks: batch.pr ? b.lastLook(batch)?.gates ?? null : null,
        runs: [...b.runs.values()].filter((r) => r.batch === batch.id || !!r.group?.includes(batch.id)).map((r) => ({ label: `R${r.no}`, text: runLine(b, r) })),
        reviews: b.batchReviews(batch).map((r) => ({ label: `V${r.no}`, round: r.round, reviewer: r.reviewer, verdict: r.verdict?.verdict ?? null })),
        agents: [...b.agents.values()].filter((a) => a.ref === batch.id).map((a) => ({ label: `A${a.no}`, role: a.role, state: a.state, alive: a.state === 'running' && pidAlive(a.pid) })),
      } : null,
    },
  };
}
