import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { CONSOLE_LEADS } from './flags.mjs';
import path from 'node:path';
import { Ctx, dropKeptBoard } from './context.mjs';
import { thisCopy, beatLost, beatFile, BEAT_MS, BEAT_LOST_MS } from './copies.mjs';
import { parseArgs } from './args.mjs';
import { NEXT, eventsMark } from './store.mjs';
import { reconcileRuns, CODE_MARK } from './runs.mjs';
import { reconcileAgents, startAgent, runnerOf, settleThread, threadEnd, removedRunnerLine, AGENT_TOKEN } from './runners.mjs';
import { proposals, liveAgent, debtStill, handHeld, handHolder, isStale } from './moves.mjs';
import { dispatch, targetOf, startOf, deliversPr, freshTarget, squashFound, bringTip, land, landLock, landTogether, recoverLanding, runnerPrompt, bringPrompt, rootArg, agentTitle, newCode, hashCode, reportInFlight } from './batches.mjs';
import { budgetQuestion, budgetTexts, cannotStartQuestion, decisionQuestion, spentQuestion, takeoverQuestion, partsEvent } from './asked.mjs';
import { commonDir, isAncestor, revParse } from './git.mjs';
import { notToWorker } from './cmd-board.mjs';
import { openReview, openDebtReview } from './reviews.mjs';
import { withheldWaits, unphrasedSentences } from './views.mjs';
import { phraseEnding } from './phrases.mjs';
import { openLead, leadSituation } from './briefs.mjs';
import { consoleThings, settles, thingStands } from './settle.mjs';
import { isCardWait, unheldWaits, unshownWaits, waitState } from './waits.mjs';
import { callState, closedAsMoved, stuckDue, stuckSpent, stuckWaits, answeredElsewhere } from './calls.mjs';
import { enginePlan } from './live.mjs';
import { withdrawalFor } from './withdrawals.mjs';
import { sweepOwed } from './owed.mjs';
import { creditOut } from './credit.mjs';
import { remoteDown, remoteTryDue } from './holds.mjs';
import { landsAfter, byTurn, conflicted, turnText } from './turns.mjs';
import { pushBranch, pushTarget, pushRefusedQuestion, followCi, unpushed } from './pushes.mjs';
import { dueGates, runGate, checkingProbesDue, checkingProbesRun, ciChecksOwed, runCiCheck } from './gates.mjs';
import { beginRound, endRound } from './rounds.mjs';
import { Lander } from './lander.mjs';
import { isAttempt } from './state.mjs';
import { lookDue, lookPr, visitWhy } from './care.mjs';
import { chooseAgent, choiceText, unplaced } from './agents.mjs';
import { machineName } from './machine.mjs';
import { markDoorStart } from './door.mjs';
import { engineSweep } from './leftovers.mjs';
import { takeSeat, fillSeat, freeSeat, leaveLine } from './seats.mjs';
import { giveNumbers, handNumbers, handedText } from './cmd-board.mjs';
import { dirLock, OWNERLESS_MS, sleepSync, randomBase36, pidAlive, readJson, writeJson, nowIso, cut, plural, short, Refusal, LockHeld, localDay, processCache } from './util.mjs';
import { clockMs, clockNow, realMs } from './clock.mjs';

export const TICK_SECS = 15;

// The engine folds the whole board many times a round, in its main thread and in each lane. Left to itself, V8 keeps a large
// nursery for new objects in every thread, lets the garbage of many folds pile up and keeps the heap it grew once it is free
// again, and glibc keeps what each thread freed in an arena of that thread's: on a board of 80,000 events that held the engine
// at 500 to 900 MB. Whatever starts an engine passes these; a round or a pass that ends collects and gives the free heap back
// (the last-resort kind, about 0.1 s against a fold's second), once the function that held its board has returned.
export const ENGINE_NODE_FLAGS = ['--max-semi-space-size=4', '--expose-gc'];
const ARENAS = 'MALLOC_ARENA_MAX';
export function engineEnv(env) {
  return { ...env, [ARENAS]: '2' };
}
export function collectGarbage() {
  globalThis.gc?.({ type: 'major', execution: 'sync', flavor: 'last-resort' });
}
let collecting = false;
function collectSoon() {
  if (collecting) return;
  collecting = true;
  setImmediate(() => {
    collecting = false;
    collectGarbage();
  });
}

const fetchedAt = processCache();
const lookedAt = processCache();

// the engine's own thread keeps its board from round to round; a lane folds its own for each pass and lets go of it after
export function engineCtx(root, env = process.env, { keep = false } = {}) {
  const ctx = new Ctx({ args: parseArgs(['--by', 'engine']), cwd: root, env, stdin: () => '', command: 'engine' });
  ctx.root = root;
  ctx.keepsBoard = keep;
  ctx.beforeFold = () => globalThis.gc?.();
  return ctx;
}

export function budgetUse(b, now = clockNow()) {
  const day = localDay(now);
  const today = [...b.agents.values()].filter((a) => localDay(a.at) === day && a.state !== 'limit');
  return { agents: { used: today.length, limit: b.config.get('budget.agents.day') } };
}

const BUDGETS = ['agents'];
// a removed runner is told once in an engine's life, not at every round
const told = new Set();

function usedUp(u, k) {
  return u[k].limit != null && u[k].used >= u[k].limit;
}

export function budgetReached(b) {
  const u = budgetUse(b);
  return BUDGETS.find((k) => usedUp(u, k)) ?? null;
}

function unshapedInTags(b) {
  return b.cardsIn('ready').filter((c) => b.inEngineTags(c) && b.unshaped(c));
}

function shapingDue(b) {
  const unshaped = unshapedInTags(b);
  if (!unshaped.length) return false;
  const shapes = shapeCalls(b);
  if (shapes.some((l) => l.state === 'open')) return false;
  const last = shapes[shapes.length - 1];
  return !last || unshaped.some((c) => c.n > last.n) || (!!runnerOf(b, 'lead') && shapeState(b).raise);
}

function shapeCalls(b) {
  return [...b.leads.values()].filter((l) => l.situation === 'shape');
}

// the ready cards inside the engine's tags with no criterion that no open question holds
export function toShape(b) {
  return unshapedInTags(b).filter((c) => !b.holdsOn(c).length);
}

// the calls are counted from the newest card that has to be shaped
export function shapeState(b) {
  const cards = toShape(b);
  if (!cards.length) return { raise: false, spent: false };
  return callState(b, shapeCalls(b), cards.map((c) => c.id), Math.max(...cards.map((c) => c.n)));
}

function leftToStart(ctx) {
  if (enginePlan(ctx, { gated: false }).some((p) => !p.waits || p.waits === 'a free slot')) return true;
  const b = ctx.board();
  return !!runnerOf(b, 'lead') && shapingDue(b);
}

function agentsOn(b, ref, role, sinceN = 0) {
  return [...b.agents.values()].filter((a) => a.ref === ref && (!role || a.role === role) && isAttempt(a) && a.n > sinceN);
}

function lastTakeoverN(batch) {
  return batch.takeovers.length ? batch.takeovers[batch.takeovers.length - 1].n : 0;
}

export function liveWorkers(b) {
  return [...b.agents.values()].filter((a) => a.role === 'worker' && a.state === 'running' && pidAlive(a.pid)).length;
}

export function roundsUsed(b, batch) {
  if (b.roundsSpent(batch) < b.config.get('rounds')) return false;
  if (batch.state === 'reported') return b.needsReview(batch) && !b.openReview(batch) && !b.afterPass(batch);
  if (batch.lastBack?.kind !== 'changes') return false;
  const v = b.lastVerdict(batch);
  return !!v && v.verdict.findings.some((f) => f.confirmed && !f.probe);
}

export function workerTries(b, batch) {
  return b.workerAttempts(batch);
}

export function escalationState(b, batch) {
  const since = lastTakeoverN(batch);
  const calls = [...b.leads.values()].filter((l) => l.ref === batch.id && l.situation === 'escalated' && l.n > since);
  return { calls: calls.filter((l) => !closedAsMoved(l)), ...callState(b, calls, [batch.id, ...batch.cards], since) };
}

// with no lead runner the call is a question to the owner, and his answer is for whoever leads the board
export function escalated(b, batch) {
  const st = escalationState(b, batch);
  return st.calls.length > 0 && !(runnerOf(b, 'lead') && st.raise);
}

// a batch no worker is started on again until someone decides about it; one handed out by hand that went stale is the lead's to give to the engine
export function escalates(b, batch) {
  if (!batch || !b.openBatches().some((x) => x.id === batch.id)) return false;
  return roundsUsed(b, batch) || (batch.state !== 'reported' && (workerTries(b, batch) >= b.config.get('attempts') || staleByHand(b, batch)));
}

export function staleByHand(b, batch) {
  return !!handHolder(b, batch) && isStale(b, batch);
}

// the engine raises the reviewer of its own reviews, and of a debt review opened by hand while it is on; a review a lead took over (taken) is no longer the engine's
export function engineStarts(b, review) {
  if (review.taken) return false;
  return review.opener === 'engine' || (review.kind === 'debt' && b.engine.on);
}

export function reviewerDue(b, review) {
  return engineStarts(b, review) && !liveAgent(b, review.id) && agentsOn(b, review.id, 'reviewer').length < b.config.get('attempts');
}

export function reviewerRuns(b, review) {
  return agentsOn(b, review.id, 'reviewer').sort((x, y) => x.n - y.n);
}

export function reviewStalled(b, review) {
  return !review.verdict && engineStarts(b, review) && !liveAgent(b, review.id) && reviewerRuns(b, review).length >= b.config.get('attempts');
}

export function stallText(b, review) {
  const runs = reviewerRuns(b, review);
  const last = runs[runs.length - 1];
  return `its reviewer ended ${plural(runs.length, 'time')} without a verdict${last ? ` (last: ${last.state}, ${b.label(last)})` : ''}`;
}

export function stallCalled(b, review) {
  return !stallState(b, review).raise;
}

export function stallState(b, review) {
  const since = reviewerRuns(b, review).pop()?.n ?? 0;
  const batches = review.kind === 'batch' ? [review.batch] : review.covered;
  const calls = [...b.leads.values()].filter((l) => l.ref === review.id && l.situation === 'stalled');
  const cards = batches.flatMap((id) => b.batches.get(id)?.active ?? []);
  return callState(b, calls, [review.id, ...cards], since);
}

export function leadStarts(b, ref) {
  return !!runnerOf(b, 'lead') && !stuckSpent(b, b.leads.get(ref)) && agentsOn(b, ref, 'lead').length < b.config.get('attempts');
}

// the work an agent was raised for is in: a worker's batch has landed or been dropped, a lead's call has closed and asked the owner nothing still open, a reviewer's verdict is recorded
function handedIn(b, a) {
  if (a.role === 'worker') return ['landed', 'cancelled'].includes(b.batches.get(a.ref)?.state);
  if (a.role === 'lead') {
    const l = b.leads.get(a.ref);
    const asked = l?.outcome?.question ? b.questions.get(l.outcome.question) : null;
    return l?.state === 'closed' && !(asked && !asked.answer);
  }
  if (a.role === 'reviewer') return (b.reviews.get(a.ref)?.verdict?.n ?? 0) > a.n;
  return false;
}

function agentLog(ctx, a) {
  try {
    return fs.readFileSync(ctx.local('agents', `A${a.first}.log`), 'utf8');
  } catch {
    return '';
  }
}

const SETTLES_A_ROUND = 10;

export class Tick {
  constructor(ctx, lander = null, sweeper = null) {
    this.ctx = ctx;
    this.lander = lander;
    this.sweeper = sweeper;
    this.checking = false;
    ctx.endsAgents = true;
    ctx.invalidate();
    this.done = [];
    this.started = 0;
    this.stopped = null;
  }

  get b() {
    return this.ctx.board();
  }

  say(text) {
    this.done.push(text);
  }

  away(repo) {
    return this.ctx.noCheckout(repo) || !!remoteDown(this.b, repo);
  }

  canStart(pastBudget = false) {
    if (this.full || (this.stopped && !(pastBudget && BUDGETS.includes(this.stopped)))) return false;
    const c = creditOut(this.b);
    if (c && (c.trying || clockMs() < c.next)) {
      this.stopped = 'credit';
      return false;
    }
    if (pastBudget) return true;
    const x = budgetReached(this.b);
    if (x) {
      this.stopped = x;
      if (leftToStart(this.ctx)) this.askOnce(budgetQuestion(x), { day: true, same: budgetTexts(x) });
      return false;
    }
    return true;
  }

  askOnce(parts, { lead, card, blocks = [], day = false, same = [parts.text], since = 0, about, detail } = {}) {
    const b = this.b;
    const { text } = parts;
    const today = localDay(clockNow());
    const sameBlocks = (q) => q.blocks.length === blocks.length && blocks.every((id) => q.blocks.includes(id));
    const asked = [...b.questions.values()].some((q) => {
      if (day && (localDay(q.at) !== today || b.lastOf(q).answer?.by === 'engine')) return false;
      if (lead) return q.lead === lead && (!card || q.card === card) && (!q.answer || q.answer.by === 'owner' || !!q.answer.rewritten);
      if (about && q.about) return q.about === about && q.detail === detail;
      return q.n > since && same.includes(q.text) && sameBlocks(q);
    });
    if (asked) return null;
    const [q] = this.ctx.append([{ do: 'question', no: NEXT, ...partsEvent(parts), waits: parts.meanwhile != null ? 'option' : blocks.length ? 'held' : 'nothing', default: undefined, blocks, to: 'owner', lead: lead ?? undefined, card, about, detail }]);
    this.say(`Q${q.no} to the owner: ${cut(detail ?? text, 80)}`);
    return q;
  }

  withdrawBudgetQuestions() {
    const kinds = new Map(BUDGETS.flatMap((k) => budgetTexts(k).map((t) => [t, k])));
    const today = localDay(clockNow());
    for (const q of this.b.questionsOpen()) {
      const first = this.b.originOf(q);
      if (first.by !== 'engine' || !kinds.has(first.text)) continue;
      const kind = kinds.get(first.text);
      const why = localDay(q.at) !== today ? 'a new day began'
        : !usedUp(budgetUse(this.b), kind) ? `the daily budget of ${kind} is no longer used up`
        : leftToStart(this.ctx) ? null : 'nothing is left to start';
      if (!why) continue;
      this.ctx.append([{ do: 'answer', question: q.id, text: `withdrawn: ${why}` }]);
      this.say(`Q${q.no} withdrawn: ${why}`);
    }
  }

  withdrawStanding() {
    for (const q of this.b.questionsOpen()) {
      const w = withdrawalFor(this.b, q);
      if (!w) continue;
      this.ctx.append([{ do: 'withdraw', question: q.id, why: w.why }]);
      this.say(`Q${q.no} withdrawn: ${w.why}`);
    }
  }

  // the question the engine asked about a call goes once what the call was raised for has moved, before any batch is looked at: it may hold that batch
  withdrawMoved() {
    for (const q of this.b.questionsOpen()) {
      const l = this.b.leads.get(q.lead);
      if (!l || this.b.originOf(q).by !== 'engine' || liveAgent(this.b, l.id) || this.stands(l, q.card)) continue;
      const why = l.situation === 'stuck' && this.b.questions.get(l.ref)?.answer ? `Q${this.b.questions.get(l.ref).no} is answered` : 'what it was about no longer waits';
      if (l.state === 'open') this.closeAnswered(l);
      const others = this.b.questionsOpen().some((x) => x.id !== q.id && x.lead === l.id);
      this.ctx.append([...(this.b.leads.get(l.id).state === 'open' && !others ? [{ do: 'lead.close', lead: l.id, note: why }] : []), { do: 'answer', question: q.id, text: `withdrawn: ${why}` }]);
      this.say(`Q${q.no} withdrawn: ${why}`);
    }
  }

  stands(l, card) {
    const b = this.b;
    if (l.situation === 'stuck') return stuckWaits(b, b.questions.get(l.ref));
    if (l.situation === 'escalated') return lastTakeoverN(b.batches.get(l.ref) ?? { takeovers: [] }) < l.n && escalates(b, b.batches.get(l.ref));
    if (l.situation === 'shape') return unshapedInTags(b).length > 0;
    if (l.situation === 'wait') return [...unheldWaits(this.ctx), ...unshownWaits(this.ctx)].some((w) => w.key === l.key);
    return settles(l.situation) ? thingStands(this.ctx, l, card) : true;
  }

  askSpent(kind, { lead, card, cards, tag }) {
    const tries = this.b.config.get('attempts');
    this.askOnce(spentQuestion(kind, tries, card ? [card] : cards, { card, tag }), { lead: lead.id, card: card?.id, detail: `L${lead.no} (${lead.situation}) and the calls before it did not move what they were raised for: ${lead.note ?? 'its leads ended without closing it'}` });
  }

  seat(ref) {
    const id = takeSeat(this.ctx.env, this.ctx.root, ref);
    if (!id) this.full = true;
    return id;
  }

  start(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, bring, prompt, key, seat, pastBudget }) {
    if (!seat && !this.canStart(pastBudget)) return null;
    const taken = seat ?? this.seat(ref);
    if (!taken) return null;
    let a;
    try {
      a = this.launch(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, bring, prompt, key });
    } finally {
      if (a) fillSeat(this.ctx.env, taken, a);
      else freeSeat(this.ctx.env, taken);
    }
    return a;
  }

  launch(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, bring, prompt, key }) {
    const b = this.b;
    const lbl = b.label(ref);
    const repoDir = repo ?? this.ctx.repoDir(null, { quiet: true }) ?? this.ctx.root;
    const remote = runnerOf(b, role)?.session === 'remote';
    const choice = chooseAgent(b, role === 'visit' ? 'worker' : role, cards);
    let a;
    try {
      const text = typeof prompt === 'function' ? prompt(repoDir, AGENT_TOKEN) : prompt ?? runnerPrompt(role, lbl, `${remote ? ' --raised' : ''}${bring || remote ? rootArg(this.ctx, repoDir, { runner: true }) : ''}`, null, AGENT_TOKEN);
      a = startAgent(this.ctx, {
        role, ref, name, cwd: bring ? repoDir : cwd, prompt: text,
        choice, attempt, code, before, repo: repoDir, gitRef: gitRef ?? (b.target ? targetOf(b, repoOfRef(b, ref)).name : ''), title: agentTitle(lbl, role, name), key,
      });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      this.askOnce(cannotStartQuestion(role, cards ?? []), { about: ref, detail: `the ${role} runner cannot start on ${lbl}: ${e.message}` });
      this.stopped = this.stopped ?? 'runner';
      return null;
    }
    if (a) {
      this.started++;
      const lost = choice.from ? unplaced(runnerOf(b, role).cmd, choice) : [];
      this.say(`A${a.no} ${role} ${name} started on ${lbl}${choice.from ? ` · model: ${choiceText(choice)}` : ''}${lost.length ? ` · the runner command takes no ${lost.join(', ')}` : ''}`);
    }
    return a;
  }

  startWorker(batch, seat) {
    const b = this.b;
    if (remoteDown(b, batch.repo)) return null;
    if (liveWorkers(b) >= b.config.get('wip')) return null;
    return this.start('worker', batch.id, {
      seat,
      name: batch.worker, cwd: batch.worktree, cards: b.cardsOf(batch.active), attempt: workerTries(b, batch) + 1,
      repo: this.ctx.repoDir(batch.repo ?? null, { quiet: true }) ?? undefined, gitRef: batch.own ? '' : b.target ? startOf(b, batch) : undefined, bring: batch.bring, prompt: batch.bring ? (repoDir, agent) => bringPrompt(this.ctx, batch, { runner: true, agent }) : batch.own ? (repoDir, agent) => runnerPrompt('worker', b.label(batch.id), rootArg(this.ctx, repoDir, { runner: true, always: true }), null, agent) : undefined,
    });
  }

  startReviewer(review) {
    const b = this.b;
    const batch = review.batch ? b.batches.get(review.batch) : null;
    const cards = b.reviewCards(review);
    const tries = agentsOn(b, review.id, 'reviewer').length;
    const code = newCode();
    const before = [{ do: 'review.code', review: review.id, code: hashCode(code, review.id) }];
    const bring = !!batch?.bring || !!b.config.get('dispatch.bring');
    const remote = runnerOf(b, 'reviewer')?.session === 'remote';
    return this.start('reviewer', review.id, {
      name: review.reviewer, cwd: review.worktree, cards, attempt: tries + 1, code, before, bring,
      prompt: remote ? (repoDir) => runnerPrompt('reviewer', b.label(review.id), ` --code ${CODE_MARK}${rootArg(this.ctx, repoDir, { runner: true, always: true })}`) : undefined,
      repo: this.ctx.repoDir(review.repo ?? null, { quiet: true }) ?? undefined, gitRef: batch?.own ? '' : batch ? batch.branch : review.to,
    });
  }

  // a stuck call whose question is answered is closed here, but only once no lead runs on it: a live lead keeps its call open
  closeAnswered(lead) {
    if (lead.situation !== 'stuck') return false;
    this.ctx.invalidate();
    const q = this.b.questions.get(lead.ref);
    if (!q?.answer) return false;
    const ran = agentsOn(this.b, lead.id, 'lead').length > 0 && !!answeredElsewhere(this.b, lead);
    const note = ran ? 'what it was raised for no longer waits' : 'its question was answered before the lead started';
    this.ctx.append([{ do: 'lead.close', lead: lead.id, note }]);
    this.say(`L${lead.no} closed: ${note}`);
    return true;
  }

  raiseLead(lead) {
    if (liveAgent(this.b, lead.id)) return;
    if (this.closeAnswered(lead)) return;
    const b = this.b;
    const tries = agentsOn(b, lead.id, 'lead').length;
    if (leadStarts(b, lead.id)) {
      const s = leadSituation(this.ctx, lead);
      this.start('lead', lead.id, { name: 'lead', cwd: this.ctx.root, cards: s.cards, attempt: tries + 1, pastBudget: ['word', 'phrase'].includes(lead.situation) });
      return;
    }
    if (settles(lead.situation) || CONSOLE_LEADS.has(lead.situation) || ['wait', 'word', 'keeps', 'plain', 'phrase'].includes(lead.situation)) return;
    this.askDecision(lead);
  }

  askDecision(lead) {
    const b = this.b;
    const s = leadSituation(this.ctx, lead);
    const runner = !!runnerOf(b, 'lead');
    const tries = lead.state === 'closed' || stuckSpent(b, lead) ? b.config.get('attempts') : agentsOn(b, lead.id, 'lead').length;
    const why = runner ? `the lead ended ${plural(tries, 'time')} without a decision` : 'no lead runner is set';
    const blocks = lead.situation === 'stuck' ? s.cards.map((c) => c.id) : [];
    this.askOnce(decisionQuestion(lead.situation, { runner, tries, asked: s.asked }, s.cards), { lead: lead.id, blocks, detail: `L${lead.no} needs a decision and ${why}: ${s.text}` });
  }

  openLeadCall(situation, ref, more) {
    const l = openLead(this.ctx, situation, ref, more);
    this.say(`L${l.no} ${situation}${ref ? ` on ${this.b.label(ref)}` : ''}`);
    this.raiseLead(this.b.leads.get(l.id));
  }

  escalate(batch) {
    const b = this.b;
    if (batch.takeovers.length >= b.config.get('takeovers')) {
      this.askOnce(takeoverQuestion(b, batch), {
        blocks: [...batch.active], since: batch.n, about: batch.id,
        detail: `B${batch.no} (cards ${b.cardsOf(batch.active).map((c) => c.no).join(' ')}) came back after ${plural(batch.takeovers.length, 'takeover')}, the most takeovers allows`,
      });
      return;
    }
    const st = escalationState(b, batch);
    if (st.calls.length && st.spent && !st.open.length) this.askDecision(st.last);
    if (escalated(b, batch)) return;
    this.openLeadCall('escalated', batch.id);
  }

  reconcile() {
    const ctx = this.ctx;
    reconcileRuns(ctx);
    sweepOwed(ctx);
    for (const e of reconcileAgents(ctx)) {
      this.say(`${this.b.label(e.agent)} ended: ${e.state}`);
      if (e.note) this.say(e.note);
    }
    // the landing that runs finishes a half-made one itself
    if (this.lander?.busy || this.sweeper?.busy) return;
    const b = this.b;
    const repos = new Set([null, ...[...b.batches.values()].map((x) => x.repo ?? null)]);
    for (const repo of repos) {
      const dir = ctx.repoDir(repo, { quiet: true });
      if (!dir || !b.target || !commonDir(dir)) continue;
      let release;
      try {
        release = landLock(ctx, dir, { waitMs: 0 });
      } catch {
        continue;
      }
      try {
        for (const l of recoverLanding(ctx, dir)) this.say(l);
      } finally {
        release();
      }
    }
  }

  // a checkout a landing works in is a batch's still open: the sweep waits for a quiet moment all the same, as the recovery of a landing does
  leftovers() {
    if (this.lander?.busy || this.sweeper?.busy) return;
    for (const l of engineSweep(this.ctx)) this.say(l);
  }

  // a finished agent's thread is settled once its work is in (see handedIn), through its runner's settle command when the runner has one
  *threads() {
    let left = SETTLES_A_ROUND;
    for (const a of this.b.agents.values()) {
      if (left <= 0) return;
      if (a.settled || a.state !== 'done' || !handedIn(this.b, a)) continue;
      const runner = runnerOf(this.b, a.role);
      if (!runner?.settle) continue;
      yield;
      const end = threadEnd(runner.output, agentLog(this.ctx, a));
      const kept = !end ? 'no thread is in its log' : end.status !== 'completed' || end.error ? `its thread ended ${end.status ?? 'without a status'}` : null;
      if (!kept) left--;
      const r = kept ? { ok: false, said: kept } : settleThread(this.ctx, runner, end.thread);
      this.ctx.append([{ do: 'agent.settle', agent: a.id, thread: end?.thread ?? null, ok: r.ok, said: cut(r.said, 200) || undefined }]);
      this.say(`${this.b.label(a)} ${r.ok ? 'thread settled' : `thread not settled${r.said ? `: ${cut(r.said, 120)}` : ''}`}`);
    }
  }

  *merged() {
    const waiting = this.b.prBatches().filter((x) => !x.here && !this.away(x.repo));
    const targets = new Map();
    for (const batch of waiting) {
      const repoDir = this.ctx.repoDir(batch.repo ?? null, { quiet: true });
      if (!repoDir) continue;
      yield;
      if (!targets.has(repoDir)) targets.set(repoDir, this.target(repoDir, batch.repo ?? null));
      const t = targets.get(repoDir);
      if (!t.tip) continue;
      const key = `${this.ctx.root}\0${batch.id}`;
      const seen = `${t.tip}\0${batch.tip}`;
      if (lookedAt.get(key) === seen) continue;
      let named = null;
      if (this.ctx.awayBatch(batch)) bringTip(this.ctx, batch, repoDir, t);
      if (!isAncestor(repoDir, batch.tip, t.tip)) {
        named = squashFound(repoDir, batch, t);
        if (!named) {
          lookedAt.set(key, seen);
          continue;
        }
      }
      try {
        const r = land(this.ctx, this.b.batches.get(batch.id), { auto: true, named, lockWait: 0 });
        r.lines.forEach((l) => this.say(l));
        lookedAt.set(key, seen);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        if (e instanceof LockHeld) continue;
        lookedAt.set(key, seen);
        this.say(`${e.message}${e.hint ? ` (${e.hint})` : ''}`);
      }
    }
  }

  // lockWait 0: a landing another command holds is not waited for, the batch is tried on the next round; a batch that could not land is tried again only when its batch or the target moves
  *landings() {
    const auto = this.b.config.get('land.auto');
    const repos = new Map();
    const own = [];
    for (const { id } of this.b.openBatches()) {
      const batch = this.b.batches.get(id);
      if (batch.state !== 'reported' || deliversPr(this.b, batch.repo ?? null) || this.away(batch.repo) || this.ctx.awayBatch(batch) || this.b.needsReview(batch) || this.b.batchHold(batch) || liveAgent(this.b, batch.id) || reportInFlight(this.ctx.root, batch.id)) continue;
      if (batch.own) {
        if (lookedAt.get(this.landKey(batch)) !== batch.lastEventN) own.push(batch);
        continue;
      }
      if (!auto) continue;
      if (!this.ctx.repoDir(batch.repo ?? null, { quiet: true }) || lookedAt.get(this.landKey(batch)) === this.landSeen(batch)) continue;
      const repo = batch.repo ?? '';
      if (!repos.has(repo)) repos.set(repo, []);
      repos.get(repo).push(batch);
    }
    for (const { id } of own) {
      yield;
      const batch = this.b.batches.get(id);
      if (batch?.state !== 'reported') continue;
      try {
        land(this.ctx, batch, { auto: true }).lines.forEach((l) => this.say(l));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        this.say(`${e.message}${e.hint ? ` (${e.hint})` : ''}`);
      }
      lookedAt.set(this.landKey(batch), this.b.batches.get(id)?.lastEventN);
    }
    for (const list of repos.values()) {
      const first = list.filter((x) => conflicted(x).times).sort(byTurn);
      let free = true;
      for (const { id } of first) {
        yield;
        free = yield* this.landOneAndPush(this.b.batches.get(id));
        if (!free) break;
      }
      if (!free) continue;
      yield;
      let rest = list.filter((x) => !first.includes(x)).map(({ id }) => this.b.batches.get(id)).filter((x) => x.state === 'reported' && !this.waitsTurn(x));
      if (rest.length > 1) {
        try {
          const g = landTogether(this.ctx, rest, { turn: (x) => this.turnOf(x) });
          g.lines.forEach((l) => this.say(l));
          rest = g.rest;
        } catch (e) {
          if (!(e instanceof Refusal)) throw e;
          if (e instanceof LockHeld) continue;
          this.say(`${e.message}${e.hint ? ` (${e.hint})` : ''}`);
        }
        yield* this.pushes();
      }
      for (const { id } of rest) {
        yield;
        if (!(yield* this.landOneAndPush(this.b.batches.get(id)))) break;
      }
    }
  }

  *landOneAndPush(batch) {
    const free = this.landOne(batch);
    yield* this.pushes();
    return free;
  }

  landKey(batch) {
    return `${this.ctx.root}\0land\0${batch.id}`;
  }

  landSeen(batch) {
    return `${batch.tip}\0${revParse(this.ctx.repoDir(batch.repo ?? null, { quiet: true }), `refs/heads/${this.b.branchOf(batch.repo ?? null)}`)}`;
  }

  turnOf(batch) {
    return landsAfter(this.ctx, batch, (x) => lookedAt.get(this.landKey(x)) === this.landSeen(x));
  }

  waitsTurn(batch) {
    const turn = this.turnOf(batch);
    const key = `${this.ctx.root}\0turn\0${batch.id}`;
    const text = turn && `B${batch.no} waits: ${turnText(turn)}`;
    if (text && lookedAt.get(key) !== text) this.say(text);
    lookedAt.set(key, text);
    return !!turn;
  }

  landOne(batch) {
    if (batch.state !== 'reported' || this.waitsTurn(batch)) return true;
    const seen = this.landSeen(batch);
    try {
      const r = land(this.ctx, batch, { auto: true, lockWait: 0, turn: (x) => this.turnOf(x) });
      r.lines.forEach((l) => this.say(l));
      if (r.yielded) return true;
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      if (e instanceof LockHeld) return false;
      this.say(`${e.message}${e.hint ? ` (${e.hint})` : ''}`);
    }
    lookedAt.set(this.landKey(batch), seen);
    return true;
  }

  // pushed before each landing check and at the start of each pass: a hub that restarts right after a landing pushes that tip first
  *pushes() {
    const b = this.b;
    for (const repo of repoKeys(b)) {
      if (!pushBranch(b, repo) || this.ctx.noCheckout(repo)) continue;
      yield;
      const r = pushTarget(this.ctx, repo, { pause: this.b.config.get('remote.pause') });
      if (r?.line) this.say(r.line);
      if (r?.state === 'refused') {
        this.askOnce(pushRefusedQuestion(r), { about: `push:${repo ?? ''}`, detail: `${r.target} not pushed: ${r.remote}/${r.branch} at ${short(r.theirs ?? r.tip)} holds commits ${r.target} lacks` });
      }
    }
  }

  // a landing check holds the thread that lands, so the CI of what was pushed is read here, beside it
  *follows() {
    const b = this.b;
    for (const repo of repoKeys(b)) {
      if (!pushBranch(b, repo) || this.ctx.noCheckout(repo)) continue;
      yield;
      const ci = followCi(this.ctx, repo);
      if (ci) this.say(ci);
    }
  }

  *looks() {
    const b = this.b;
    if (!b.config.get('pr.status')) return;
    for (const batch of b.openBatches()) {
      if (batch.here || this.away(batch.repo) || !lookDue(this.b, this.b.batches.get(batch.id))) continue;
      yield;
      try {
        lookPr(this.ctx, this.b.batches.get(batch.id));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        const key = `${this.ctx.root}\0look\0${batch.id}`;
        if (lookedAt.get(key) !== e.message) this.say(e.message);
        lookedAt.set(key, e.message);
      }
    }
  }

  *visits() {
    const b = this.b;
    // a pull request merged on the forge is found between two checks: until then a visit to it would be for nothing
    if (this.checking) return;
    for (const batch of b.openBatches()) {
      if (!deliversPr(b, batch.repo ?? null) || batch.here || this.away(batch.repo) || this.ctx.awayBatch(batch) || b.orphanOf(batch) || !batch.worktree) continue;
      if (liveAgent(b, batch.id)) continue;
      const why = visitWhy(this.b, this.b.batches.get(batch.id));
      if (!why) continue;
      yield;
      if (!this.canStart()) return;
      const x = this.b.batches.get(batch.id);
      const key = randomBase36(10);
      this.start('visit', x.id, {
        key,
        name: x.worker, cwd: x.worktree, cards: this.b.cardsOf(x.active), attempt: 1,
        repo: this.ctx.repoDir(x.repo ?? null, { quiet: true }) ?? undefined, gitRef: x.branch ?? undefined,
        prompt: (repoDir) => runnerPrompt('visit', `B${x.no}`, x.bring || runnerOf(this.b, 'visit')?.session === 'remote' ? rootArg(this.ctx, repoDir, { runner: true }) : '', key),
      });
    }
  }

  target(repoDir, repo) {
    const last = fetchedAt.get(repoDir) ?? 0;
    const t = targetOf(this.b, repo);
    if (realMs() - last < (TICK_SECS - 1) * 1000) return { ...t, tip: revParse(repoDir, t.ref) };
    fetchedAt.set(repoDir, realMs());
    return freshTarget(this.ctx, repoDir, { repo });
  }

  *reviews() {
    const b = this.b;
    for (const batch of b.openBatches()) {
      if (batch.state !== 'reported' || !b.needsReview(batch) || this.away(batch.repo) || this.ctx.awayBatch(batch) || b.orphanOf(batch)) continue;
      yield;
      let review = b.openReview(batch);
      if (!review) {
        if (roundsUsed(b, batch)) {
          this.escalate(batch);
          continue;
        }
        if (!runnerOf(b, 'reviewer')) continue;
        if (b.shut(b.cardsOf(batch.active))) continue;
        if (!this.canStart()) return;
        const opened = openReview(this.ctx, batch, { engine: true });
        review = this.b.reviews.get(opened.review.id);
        this.say(`V${review.no} opened on B${batch.no}`);
        this.reviewer(review);
        continue;
      }
      this.reviewer(review);
    }
  }

  reviewer(review) {
    const b = this.b;
    if (this.away(review.repo)) return;
    if (reviewStalled(b, review)) {
      const st = stallState(b, review);
      if (st.raise && runnerOf(b, 'lead')) this.openLeadCall('stalled', review.id);
      else if (st.spent) this.askSpent('stalled', { lead: st.last, cards: leadSituation(this.ctx, st.last).cards });
      return;
    }
    if (!runnerOf(b, 'reviewer') || !reviewerDue(b, review)) return;
    if (review.batch && b.shut(b.cardsOf(b.batches.get(review.batch)?.active ?? []))) return;
    this.startReviewer(review);
  }

  *backs() {
    const b = this.b;
    const attempts = b.config.get('attempts');
    for (const batch of b.openBatches()) {
      if (batch.state === 'reported' || this.away(batch.repo) || this.ctx.awayBatch(batch) || b.orphanOf(batch)) continue;
      // it works in the target's own checkout, where the check may run
      if (batch.here && this.checking) continue;
      if (this.ctx.lacks(b.cardsOf(batch.active)).length || b.cardsOf(batch.active).some((c) => notToWorker(c))) continue;
      if (liveAgent(b, batch.id) || handHeld(b, batch) || b.answerWait(batch) || b.cardWait(batch) || b.stopWait(batch)) continue;
      if (batch.state === 'back' && b.markersWaiting(batch)) continue;
      // the engine starts no worker of its own on a batch handed out by hand: once it is stale, a lead decides who carries it, and without a lead runner the session that handed it out does
      if (handHolder(b, batch)) {
        if (!runnerOf(b, 'lead')) continue;
        yield;
        this.escalate(batch);
        continue;
      }
      yield;
      if (batch.state === 'back' && roundsUsed(b, batch)) {
        this.escalate(batch);
        continue;
      }
      if (workerTries(b, batch) >= attempts) {
        this.escalate(batch);
        continue;
      }
      if (b.shut(b.cardsOf(batch.active))) continue;
      this.startWorker(batch);
    }
  }

  *stuck() {
    const b = this.b;
    for (const q of b.questionsOpen()) {
      if (!stuckDue(b, q)) continue;
      yield;
      this.openLeadCall('stuck', q.id);
    }
  }

  *plainLines() {
    for (const l of this.b.leads.values()) {
      if (l.state !== 'open' || l.situation !== 'plain' || liveAgent(this.b, l.id)) continue;
      const c = this.b.cards.get(l.ref);
      if (c && !c.plain) continue;
      this.ctx.append([{ do: 'lead.close', lead: l.id, note: 'what it was raised for no longer waits' }]);
      this.say(`L${l.no} closed: what it was raised for no longer waits`);
    }
    for (const c of withheldWaits(this.ctx).flatMap((it) => it.unwritten)) {
      if (c.plain || [...this.b.leads.values()].some((l) => l.situation === 'plain' && l.ref === c.id)) continue;
      yield;
      this.openLeadCall('plain', c.id);
    }
  }

  *leads() {
    for (const l of this.b.leads.values()) {
      if (l.state !== 'open') continue;
      yield;
      this.raiseLead(l);
    }
  }

  // the tool's own questions are English; for an owner who writes in another language a lead writes each in his, and may start past the daily budget, since the budget question is one of them
  *words() {
    for (const l of this.b.leads.values()) {
      if (l.state !== 'open' || l.situation !== 'word' || liveAgent(this.b, l.id)) continue;
      const q = this.b.questions.get(l.ref);
      if (q && this.b.rewriteWhy(q) === 'language') {
        yield;
        this.raiseLead(l);
        continue;
      }
      this.ctx.append([{ do: 'lead.close', lead: l.id, note: 'its question no longer waits to be written in the owner\'s language' }]);
      this.say(`L${l.no} closed: its question no longer waits to be written in the owner's language`);
    }
    if (!runnerOf(this.b, 'lead')) return;
    for (const q of this.b.questionsOpen()) {
      if (this.b.rewriteWhy(q) !== 'language' || [...this.b.leads.values()].some((l) => l.situation === 'word' && l.ref === q.id)) continue;
      yield;
      if (!this.canStart(true)) return;
      this.openLeadCall('word', q.id, { cards: this.b.heldCards(q).map((c) => c.id) });
    }
  }

  // what waits on an owner who writes in another language is told in the board's phrases for the tool's sentences; one lead call at a time writes those still missing, past the daily budget as the tool's own questions are
  *phrases() {
    const wanted = unphrasedSentences(this.ctx);
    for (const l of this.b.leads.values()) {
      if (l.state !== 'open' || l.situation !== 'phrase' || liveAgent(this.b, l.id)) continue;
      if (wanted.length) {
        yield;
        this.raiseLead(l);
        continue;
      }
      const end = phraseEnding(this.ctx, l);
      const said = end.parts.length ? end.parts.join(', and ') : 'no sentence waits for a phrase any more';
      this.ctx.append([{ do: 'lead.close', lead: l.id, note: said, outcome: end.outcome }]);
      this.say(`L${l.no} closed: ${said}`);
    }
    const key = `phrase:${createHash('sha1').update(wanted.join('\n')).digest('hex').slice(0, 12)}`;
    if (!wanted.length || !runnerOf(this.b, 'lead') || [...this.b.leads.values()].some((l) => l.situation === 'phrase' && (l.state === 'open' || l.key === key))) return;
    yield;
    if (!this.canStart(true)) return;
    this.openLeadCall('phrase', null, { key, sentences: wanted });
  }

  // the tool reads an answer against its default only in English words; anything else a lead reads, while the default stays in force
  *reads() {
    if (!runnerOf(this.b, 'lead')) return;
    for (const q of this.b.questions.values()) {
      if (this.b.defaultRead(q) !== 'unread' || [...this.b.leads.values()].some((l) => l.state === 'open' && l.situation === 'keeps' && l.ref === q.id)) continue;
      yield;
      if (!this.canStart()) return;
      this.openLeadCall('keeps', q.id, { cards: this.b.builtUnder(q.id).flatMap((x) => x.active.length ? x.active : x.cards) });
    }
  }

  *settle() {
    const things = consoleThings(this.ctx);
    for (const l of this.b.leads.values()) {
      if (l.state !== 'open' || !settles(l.situation) || l.situation === 'stalled' || liveAgent(this.b, l.id)) continue;
      if (things.some((t) => t.open.some((x) => x.id === l.id))) continue;
      const q = this.b.questionsOpen().find((x) => x.lead === l.id);
      const note = q ? `the owner is asked about it as Q${q.no}` : 'what it was raised for no longer waits';
      this.ctx.append([{ do: 'lead.close', lead: l.id, note }]);
      this.say(`L${l.no} closed: ${note}`);
    }
    if (!runnerOf(this.b, 'lead')) return;
    for (const t of things) {
      if (t.kind === 'stalled') continue;
      if (t.kind === 'considering' && t.tag) {
        for (const lead of new Set(t.spent.map((x) => x.lead))) {
          yield;
          this.askSpent(t.kind, { lead, card: null, cards: t.spent.filter((x) => x.lead === lead).map((x) => x.card) });
        }
      } else {
        for (const x of t.spent) {
          yield;
          this.askSpent(t.kind, { lead: x.lead, card: ['ideas', 'tick', 'considering'].includes(t.kind) ? x.card : null, cards: t.cards, tag: t.tag });
        }
      }
      if (!t.raise) continue;
      yield;
      if (!this.canStart()) return;
      this.openLeadCall(t.kind, t.ref, { key: t.ref ? undefined : t.key, cards: (t.group ? t.fresh : t.cards).map((c) => c.id) });
    }
  }

  // before the leads of open calls are started: a call whose wait has ended needs none
  *endedWaits() {
    const calls = [...this.b.leads.values()].filter((l) => l.state === 'open' && l.situation === 'wait' && !liveAgent(this.b, l.id));
    if (!calls.length) return;
    const all = [...unheldWaits(this.ctx), ...unshownWaits(this.ctx)];
    for (const l of calls) {
      if (all.some((w) => w.key === l.key)) continue;
      this.ctx.append([{ do: 'lead.close', lead: l.id, note: 'what it was raised for no longer waits' }]);
      this.say(`L${l.no} closed: what it was raised for no longer waits`);
    }
  }

  // a wait nobody holds gets a lead call each time it has waited wait.limit minutes; a defect nothing shows gets one at once; once attempts calls did not end it the owner is asked.
  // The cards nobody holds come last in a round: until then this round may still take them up itself
  *waits({ cards = false } = {}) {
    if (!runnerOf(this.b, 'lead')) return;
    for (const w of [...unheldWaits(this.ctx), ...unshownWaits(this.ctx)].filter((x) => isCardWait(x) === cards)) {
      // it may be the one being checked, or next in line behind it
      if (w.kind === 'unlanded' && this.checking) continue;
      const st = waitState(this.b, w);
      if (st.spent) {
        yield;
        this.askSpent(w.kind, { lead: st.last, card: w.kind === 'unshown' ? this.b.cards.get(w.ref) : null, cards: this.b.cardsOf(w.cards) });
      }
      if (!st.raise) continue;
      yield;
      if (!this.canStart()) return;
      this.openLeadCall('wait', w.ref, { key: w.key, cards: w.cards });
    }
  }

  *debt() {
    const b = this.b;
    for (const repo of b.debtRepos()) {
      if (this.away(repo)) continue;
      yield;
      const open = [...b.reviews.values()].find((r) => r.kind === 'debt' && !r.verdict && (r.repo ?? null) === repo);
      if (open) {
        this.reviewer(open);
        continue;
      }
      const d = b.debt(repo);
      if (!b.debtDue(d) && !(d.cards && debtStill(b, repo))) continue;
      if (!runnerOf(b, 'reviewer')) continue;
      if (!this.canStart()) return;
      // the review covers what is written down as landed, up to the target's tip: both must tell of the same landings
      if (this.lander) yield* this.landingQuiet();
      const opened = openDebtReview(this.ctx, { repo: repo ?? undefined, engine: true });
      const r = this.b.reviews.get(opened.review.id);
      this.say(`V${r.no} opened on the debt`);
      this.reviewer(r);
    }
  }

  shaping() {
    if (shapingDue(this.b)) this.openLeadCall('shape', null);
    else if (runnerOf(this.b, 'lead')) {
      const st = shapeState(this.b);
      if (st.spent && !st.open.length) this.askDecision(st.last);
    }
  }

  *dispatches() {
    const unreproduced = new Set();
    for (;;) {
      yield;
      const b = this.b;
      if (!b.dispatchSlots()) return;
      const p = proposals(b, { every: true, lacks: (cs) => this.ctx.lacks(cs) })
        .map((x) => ({ ...x, cards: x.cards.filter((c) => !unreproduced.has(c.id)) }))
        .find((x) => x.cards.length && !x.shut && !this.away(x.repo) && !this.ctx.lacks(x.cards).length);
      if (!p) return;
      if (!this.canStart()) return;
      const seat = this.seat(null);
      if (!seat) return;
      const here = !this.ctx.repoDir(p.repo, { quiet: true });
      let batch;
      try {
        batch = dispatch(this.ctx, p.cards, { here }).batch;
      } catch (e) {
        freeSeat(this.ctx.env, seat);
        if (!(e instanceof Refusal)) throw e;
        if (e.reproduction) {
          unreproduced.add(e.reproduction.id);
          continue;
        }
        this.say(`could not dispatch ${p.cards.map((c) => c.no).join(' ')}: ${e.message}`);
        this.blocked = e.message;
        return;
      }
      this.say(`B${batch.no} dispatched: ${plural(p.cards.length, 'card')}`);
      const started = this.startWorker(this.b.batches.get(batch.id), seat);
      if (!started) {
        freeSeat(this.ctx.env, seat);
        return;
      }
    }
  }

  *remotes() {
    for (const [key, down] of [...this.b.remotes]) {
      const repo = key || null;
      if (!deliversPr(this.b, repo)) continue;
      const dir = this.ctx.repoDir(repo, { quiet: true });
      if (!dir || !this.b.target || clockMs() < remoteTryDue(this.b, down)) continue;
      yield;
      if (!freshTarget(this.ctx, dir, { repo }).unfetched) this.say(`${down.remote} answers again`);
    }
    for (const batch of this.b.openBatches()) {
      if (batch.state !== 'reported' || !batch.remote || !deliversPr(this.b, batch.repo ?? null) || this.away(batch.repo) || this.ctx.awayBatch(batch) || this.b.needsReview(batch) || !this.b.config.get('land.auto')) continue;
      yield;
      this.ctx.append([{ do: 'batch.retry', batch: batch.id }]);
      try {
        land(this.ctx, this.b.batches.get(batch.id), { auto: true }).lines.forEach((l) => this.say(l));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        this.say(e.message);
      }
    }
  }

  // each yield stands between two steps: the engine's loop looks there whether it was told to stop, and a round ended there runs its finally.
  // No yield stands where a lock or a seat is held
  *run() {
    this.claim();
    const away = drivenElsewhere(this.b, this.ctx.env);
    if (away) {
      reconcileRuns(this.ctx);
      for (const e of reconcileAgents(this.ctx)) {
        this.say(`${this.b.label(e.agent)} ended: ${e.state}`);
        if (e.note) this.say(e.note);
      }
      return { done: this.done, started: 0, stop: 'elsewhere', machine: away };
    }
    beginRound(this.ctx);
    try {
      return yield* this.round();
    } finally {
      endRound(this.ctx, this.lander?.busy || this.sweeper?.busy);
      if (!this.full) leaveLine(this.ctx.env, this.ctx.root);
    }
  }

  claim() {
    const b = this.b;
    if (b.mode !== 'shared' || !b.engine.on || b.engine.machine) return;
    const machine = machineName(this.ctx.env);
    this.ctx.append([{ do: 'engine', on: true, machine }]);
    this.say(`the engine of this shared board is driven on ${machine}: the record named no machine`);
  }

  *lands({ sweeps = true } = {}) {
    yield* this.remotes();
    yield* this.merged();
    yield* this.pushes();
    yield* this.landings();
    if (sweeps) yield* this.gates();
    yield* this.looks();
  }

  // an interval gate runs on the target's tip beside the landings: a red one stops none, it files what broke it
  *gates() {
    const ran = [];
    for (const repo of repoKeys(this.b)) {
      if (this.away(repo) || !this.ctx.repoDir(repo, { quiet: true })) continue;
      ran.push(repo);
      for (const g of dueGates(this.b, repo)) {
        yield;
        runGate(this.ctx, repo, g).forEach((l) => this.say(l));
      }
      yield;
      runCiCheck(this.ctx, repo).forEach((l) => this.say(l));
    }
    yield;
    checkingProbesRun(this.ctx, ran).forEach((l) => this.say(l));
  }

  // the board is read again once the lane is quiet, for what the lane wrote
  *quietOf(lane) {
    this.ctx.invalidate();
    if (lane.busy) globalThis.gc?.();
    yield lane.quiet();
    this.ctx.invalidate();
  }

  *landingQuiet() {
    yield* this.quietOf(this.lander);
  }

  // the target tips a lane reads, and all it reads besides the clock and the forge
  laneState() {
    const tips = new Map([...repoKeys(this.b)].map((repo) => {
      const dir = this.ctx.repoDir(repo, { quiet: true });
      return [repo, dir ? revParse(dir, `refs/heads/${this.b.branchOf(repo)}`) : null];
    }));
    return { tips, mark: `${eventsMark(this.ctx.root)}\n${[...tips.values()].join(' ')}` };
  }

  // a landing pass has work with a batch the engine may land or a tip not pushed; the probes a sweep runs write the record often, and none of them lands anything
  landWork(tips) {
    const b = this.b;
    const lands = b.openBatches().some((x) => x.state === 'reported' && (x.own || b.config.get('land.auto')) && !b.needsReview(x) && !b.batchHold(x));
    return lands || [...tips].some(([repo, tip]) => unpushed(b, repo, tip));
  }

  // the round goes on once the landings are done or one of them is in its check; the rest of that pass runs beside this round and the next ones
  // a pull request merged or looked at on the forge is seen only by asking it, so with pull requests a pass runs every round
  *landsBeside() {
    yield* this.landingQuiet();
    if (this.lander.busy) this.lander.again = true;
    else {
      const { tips, mark } = this.laneState();
      if (this.b.deliversAnyPr() || this.b.config.get('pr.status') || this.lander.due(mark, this.landWork(tips))) {
        this.lander.start(mark);
        yield* this.landingQuiet();
      }
    }
    this.checking = this.lander.busy;
  }

  // a sweep runs in a thread of its own, beside the landings: in the landing thread, no landing could start until it ended
  *sweepsBeside() {
    yield* this.quietOf(this.sweeper);
    if (this.sweeper.busy) this.sweeper.again = true;
    else {
      const repos = [...repoKeys(this.b)];
      if (repos.some((repo) => dueGates(this.b, repo).length || ciChecksOwed(this.b, repo).length) || this.sweeper.due() || checkingProbesDue(this.ctx, this.b, repos)) {
        this.sweeper.start();
        yield* this.quietOf(this.sweeper);
      }
    }
    this.checking ||= this.sweeper.busy;
  }

  *round() {
    const handed = handNumbers(this.ctx);
    if (handed) this.say(handedText(handed));
    const given = giveNumbers(this.ctx);
    if (given.length) this.say(`numbered: ${given.join(', ')}`);
    this.reconcile();
    yield* this.threads();
    this.leftovers();
    this.withdrawBudgetQuestions();
    this.withdrawStanding();
    if (!this.b.engine.on) return this.result('off');
    if (this.b.paused) return this.result('paused');
    const day = markDoorStart(this.ctx);
    if (day) this.say(day);
    this.withdrawMoved();
    if (this.lander) {
      yield* this.landsBeside();
      yield* this.sweepsBeside();
    } else yield* this.lands();
    yield* this.follows();
    if (!runnerOf(this.b, 'worker')) return this.result('no worker runner');
    const removed = removedRunnerLine(this.ctx);
    if (removed) {
      if (!told.has(removed)) this.say(removed);
      told.add(removed);
      return this.result('removed runner');
    }
    if (!this.canStart()) {
      yield* this.words();
      yield* this.phrases();
      return this.result(this.stopped === 'credit' ? 'credit' : 'budget');
    }
    yield* this.visits();
    yield* this.reviews();
    yield* this.backs();
    yield* this.stuck();
    yield* this.plainLines();
    yield* this.endedWaits();
    yield* this.leads();
    yield* this.words();
    yield* this.phrases();
    yield* this.reads();
    yield* this.settle();
    yield* this.waits();
    yield* this.debt();
    yield;
    this.shaping();
    yield* this.dispatches();
    yield* this.waits({ cards: true });
    return this.result(['runner', 'credit'].includes(this.stopped) ? this.stopped : this.stopped ? 'budget' : null);
  }

  result(stop) {
    sweepOwed(this.ctx);
    return { done: this.done, started: this.started, stop: stop ?? null };
  }
}

export function engineTick(ctx) {
  const steps = new Tick(ctx).run();
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

// a signal and the end of the input reach a process only when its event loop turns
const turn = () => new Promise((r) => setImmediate(() => setImmediate(r)));

async function engineRound(ctx, lander, sweeper, ends, log) {
  const t = new Tick(ctx, lander, sweeper);
  const steps = t.run();
  try {
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
      await s.value;
      await turn();
      if (ends()) {
        steps.return();
        return null;
      }
    }
  } finally {
    t.done.forEach((l) => log(l));
  }
}

export function drivenElsewhere(b, env = process.env) {
  if (b.mode !== 'shared' || !b.engine.on || !b.engine.machine) return null;
  return b.engine.machine === machineName(env) ? null : b.engine.machine;
}

export function engineLockDir(root) {
  return path.join(root, '.minions', 'local', 'engine.lock');
}

export { BEAT_MS, BEAT_LOST_MS } from './copies.mjs';

// Windows gives the number of an engine ended outright to a new process within seconds, so a live process with the lock's number
// proves nothing: an engine that beats holds the lock only while its beat is fresh
// the beat comes from a thread of its own, so a round that blocks the engine for minutes does not stop it
function beating(dir) {
  const file = beatFile(dir);
  fs.writeFileSync(file, '');
  const w = new Worker(new URL('./beat.mjs', import.meta.url), { workerData: { file, ms: BEAT_MS } });
  w.on('error', () => {});
  w.unref();
  return () => w.terminate();
}

export function engineDriver(root) {
  const dir = engineLockDir(root);
  let owner;
  try {
    owner = fs.readFileSync(path.join(dir, 'owner'), 'utf8').split('\n');
  } catch {
    return null;
  }
  const pid = Number(owner[0]);
  if (!pid || !pidAlive(pid)) return null;
  // a holder that could not take its folder away leaves this mark: its number may belong to another process by now
  if (owner[2] && fs.existsSync(path.join(dir, `released.${owner[2]}`))) return null;
  const h = readJson(path.join(dir, 'holder.json'), null);
  if (beatLost(dir, pid, h)) return null;
  return h && h.pid === pid ? h : { pid, via: null, url: null, parent: null };
}

export function orphaned(d) {
  return !!d.parent && !pidAlive(d.parent);
}

export function driverText(d) {
  if (orphaned(d)) return `the engine of a stopped ${d.via === 'hub' ? 'hub' : 'server'} (pid ${d.pid})`;
  const who = d.via === 'hub' ? 'the hub' : d.via === 'serve' ? 'a server' : 'an engine';
  return `${who}${d.url ? ` at ${d.url}` : ''} (pid ${d.parent ?? d.pid})`;
}

// a lock with no live engine in it is one being taken or left by a process killed while taking it: wait until it can be taken
// an engine whose server or hub is gone stops after its current step: wait for it too
function takeEngineLock(root, parent, log) {
  const end = realMs() + OWNERLESS_MS + 5000;
  let said = null;
  for (;;) {
    try {
      return dirLock(engineLockDir(root), { waitMs: 0, staleMs: null, pidCheck: true, lost: (dir, pid) => beatLost(dir, pid) });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      if (parent && !pidAlive(parent)) return null;
      const d = engineDriver(root);
      if (d && !orphaned(d)) return null;
      if (d && said !== d.pid) {
        said = d.pid;
        log(`waiting for the engine of a stopped ${d.via === 'hub' ? 'hub' : 'server'} (pid ${d.pid}) to end`);
      }
      if (!d && realMs() > end) return null;
    }
    sleepSync(200);
  }
}

export async function engineLoop(root, { once = false, log = () => {}, signal, parent, parentPipe = null, via = null, url = null } = {}) {
  if (once) {
    const r = engineTick(engineCtx(root));
    r.done.forEach((l) => log(l));
    if (r.stop === 'elsewhere') log(elsewhereText(r.machine));
    return r;
  }
  let release;
  try {
    release = takeEngineLock(root, parent, log);
  } catch (e) {
    log(`the engine cannot take its lock ${engineLockDir(root)}: ${e.message}`);
    return null;
  }
  if (!release) {
    const d = engineDriver(root);
    log(`another engine runs for this record${d ? `: ${driverText(d)}` : ''}`);
    return null;
  }
  const stopBeat = beating(engineLockDir(root));
  writeJson(path.join(engineLockDir(root), 'holder.json'), { pid: process.pid, via, url, parent: parent ?? null, machine: machineName(), started: nowIso(), beat: BEAT_MS, ...thisCopy() });
  let timer = null;
  let pending = false;
  let running = false;
  let stopped = false;
  let paused = false;
  let lastStop = null;
  const watchers = [];
  const tick = async () => {
    if (stopped || paused) return;
    if (!release.held()) {
      log(`another engine took the lock ${engineLockDir(root)}: this one stops`);
      stop();
      return;
    }
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      const r = await engineRound(engineCtx(root, process.env, { keep: true }), lander, sweeper, () => {
        if (parent && !pidAlive(parent)) stop();
        return stopped || paused;
      }, log);
      const said = r?.stop === 'elsewhere' ? elsewhereText(r.machine) : null;
      if (said && said !== lastStop) log(said);
      lastStop = said;
    } catch (e) {
      log(`engine: ${e.message}`);
    }
    running = false;
    if (!idle()) dropKeptBoard(root);
    collectSoon();
    if (stopped) {
      if (idle()) leave();
      return;
    }
    if (pending) {
      pending = false;
      setTimeout(tick, 50);
    }
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(tick, 300);
  };
  const idle = () => !lander.busy && !sweeper.busy;
  const passEnded = (lane) => {
    if (running) {
      pending ||= lane.again;
      return;
    }
    try {
      endRound(engineCtx(root, process.env, { keep: true }), !idle());
    } catch (e) {
      log(`engine: ${e.message}`);
    }
    if (!idle()) dropKeptBoard(root);
    collectSoon();
    if (stopped) {
      if (idle()) leave();
    } else if (lane.again) soon();
  };
  const lander = new Lander(root, { log, ended: () => passEnded(lander) });
  const sweeper = new Lander(root, { log, lane: 'sweep', stopFile: path.join(root, '.minions', 'local', 'sweep.stop'), ended: () => passEnded(sweeper) });
  for (const d of [path.join(root, '.minions', 'events'), path.join(root, '.minions', 'local', 'shared', 'events'), path.join(root, '.minions', 'local', 'agents')]) {
    try {
      fs.mkdirSync(d, { recursive: true });
      watchers.push(fs.watch(d, soon));
    } catch {}
  }
  const interval = setInterval(tick, TICK_SECS * 1000);
  let watch = null;
  let stop = () => {};
  let leave = () => {};
  const ended = new Promise((resolve) => {
    leave = () => {
      stopBeat();
      lander.close();
      sweeper.close();
      release();
      resolve();
    };
    stop = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(interval);
      clearInterval(watch);
      clearTimeout(timer);
      for (const w of watchers) w.close();
      parentPipe?.destroy();
      lander.stop();
      sweeper.stop();
      // a round that runs ends at its next step, a pass of landings after the landing it is in; the last of them lets go of the lock
      if (!running && idle()) leave();
    };
    if (signal) signal.addEventListener('abort', stop, { once: true });
    if (parentPipe) {
      for (const ev of ['end', 'close', 'error']) parentPipe.once(ev, stop);
      // all a hub ever writes is the pause before its restart; the lock stays held, or a report made meanwhile would land its batch itself
      parentPipe.once('data', () => {
        paused = true;
        lander.stop();
        sweeper.stop();
      });
      parentPipe.resume();
    }
    if (parent) {
      watch = setInterval(() => {
        if (!pidAlive(parent)) stop();
      }, 1000);
    }
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  });
  tick();
  await ended;
  return null;
}

export async function cmdEngineLoop(ctx) {
  // glibc read it when this process started; the checks and agents the engine starts do not get it
  delete process.env[ARENAS];
  // the hub or server that reads this output may be gone: the engine still ends its step and lets go of its lock
  for (const s of [process.stdout, process.stderr]) s.on('error', () => {});
  const root = ctx.root;
  const once = ctx.args.bool('once');
  const parent = ctx.args.has('parent') ? Number(ctx.args.get('parent')) : null;
  const r = await engineLoop(root, { once, parent, parentPipe: ctx.args.bool('parent-pipe') ? process.stdin : null, via: ctx.args.get('via') ?? null, url: ctx.args.get('url') ?? null, log: (l) => process.stdout.write(`${clockNow().toISOString().slice(11, 19)} ${l}\n`) });
  ctx.quiet = true;
  return r;
}

export function elsewhereText(machine) {
  return `the engine of this shared board runs on ${machine}: this machine does not drive it; the owner's words move it here (engine on --words "…")`;
}

export function serverRecord(ctx) {
  const s = readJson(ctx.local('server.json'), null);
  return s && pidAlive(s.pid) ? s : null;
}

function repoKeys(b) {
  return new Set([null, ...[...b.batches.values()].map((x) => x.repo ?? null)]);
}

function repoOfRef(b, ref) {
  const x = b.batches.get(ref) ?? b.reviews.get(ref);
  return x?.repo ?? null;
}
