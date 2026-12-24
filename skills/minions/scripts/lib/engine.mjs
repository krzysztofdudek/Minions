import fs from 'node:fs';
import { matterBatch } from './ownfolder.mjs';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { Ctx } from './context.mjs';
import { thisCopy, beatLost, beatFile, BEAT_MS, BEAT_LOST_MS } from './copies.mjs';
import { parseArgs } from './args.mjs';
import { eventsMark, watchedDirs, dropKeptBoard } from './store.mjs';
import { reconcileRuns, CODE_MARK } from './runs.mjs';
import { reconcileAgents, startAgent, runnerOf, removedRunnerLine, resumeTold, AGENT_TOKEN } from './runners.mjs';
import { waitsNews, toldNews, newsSince, turnStart, waitsUnreproduced } from './news.mjs';
import { proposals, liveAgent, debtStill, handHeld, handHolder, isStale, workGone } from './moves.mjs';
import { dispatch, targetOf, startOf, deliversPr, freshTarget, squashFound, bringTip, findingsNote, land, landLock, landTogether, recoverLanding, runnerPrompt, bringPrompt, placedPrompt, remadeCopy, rootArg, agentTitle, newCode, hashCode, reportInFlight } from './batches.mjs';
import { commonDir, isAncestor, revParse } from './git.mjs';
import { notToWorker } from './cmd-board.mjs';
import { openReview, openDebtReview } from './reviews.mjs';
import { withdrawalFor } from './withdrawals.mjs';
import { sweepOwed } from './owed.mjs';
import { openCards } from './opens.mjs';
import { creditOut } from './credit.mjs';
import { remoteDown, remoteTryDue, budgetReached } from './holds.mjs';
import { landsAfter, byTurn, conflicted, turnText } from './turns.mjs';
import { pushBranch, pushTarget, followCi, followCiThrough, unpushed, pushesHere, pushesWait, recallTries, keepTries } from './pushes.mjs';
import { dueGates, runGate, checkingProbesDue, checkingProbesRun, ciChecksOwed, runCiCheck } from './gates.mjs';
import { beginRound, endRound } from './rounds.mjs';
import { Lander } from './lander.mjs';
import { isAttempt } from './state.mjs';
import { lookDue, lookPr, visitWhy } from './care.mjs';
import { chooseAgent, choiceText, unplaced } from './agents.mjs';
import { machineName, userDir } from './machine.mjs';
import { inStep, dropDeadSteps } from './steps.mjs';
import { markDoorStart } from './door.mjs';
import { engineSweep } from './leftovers.mjs';
import { takeSeat, fillSeat, freeSeat, leaveLine } from './seats.mjs';
import { giveNumbers, handNumbers, handedText } from './cmd-board.mjs';
import { dirLock, lockHolder, OWNERLESS_MS, sleepSync, randomBase36, pidAlive, readJson, writeJson, nowIso, cut, plural, Refusal, LockHeld, processCache } from './util.mjs';
import { clockMs, clockNow, realMs } from './clock.mjs';

const TICK_SECS = 15;
// how the hub's pass over a board whose engine is off ends while a later pass may find more to do
export const CARRY_WAITS = 3;

export { budgetReached };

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
  ctx.isEngine = true;
  ctx.beforeFold = () => globalThis.gc?.();
  return ctx;
}

// what is told once in an engine's life, not at every round
const told = processCache();

function agentsOn(b, ref, role, sinceN = 0) {
  return [...b.agents.values()].filter((a) => a.ref === ref && (!role || a.role === role) && isAttempt(a) && a.n > sinceN);
}

export function liveWorkers(b) {
  return [...b.agents.values()].filter((a) => a.role === 'worker' && a.state === 'running' && pidAlive(a.pid)).length;
}

export function roundsUsed(b, batch) {
  if (b.roundsSpent(batch) < b.config.get('rounds')) return false;
  if (batch.state === 'reported') return b.needsReview(batch) && !b.openReview(batch) && !b.afterPass(batch);
  if (batch.lastBack?.kind !== 'changes') return false;
  return b.describedFindings(batch).length > 0;
}

export function workerTries(b, batch) {
  return b.workerAttempts(batch);
}

// a batch no worker is started on again until the lead decides about it; one handed out by hand that went stale is the lead's to give to the engine
export function escalates(b, batch) {
  if (!batch || !b.openBatches().some((x) => x.id === batch.id)) return false;
  return roundsUsed(b, batch) || b.disputes(batch).length > 0 || (batch.state !== 'reported' && (workerTries(b, batch) >= b.config.get('attempts') || staleByHand(b, batch)));
}

export function staleByHand(b, batch) {
  return !!handHolder(b, batch) && isStale(b, batch);
}

// the engine raises the reviewer of its own reviews, and of a debt review opened by hand that no code was given out for; a code somebody else made was handed to a reviewer, so that review is theirs, as is one a lead took over (taken)
export function engineStarts(b, review) {
  if (review.taken) return false;
  return review.opener === 'engine' || (review.kind === 'debt' && b.engine.on && (!review.code || review.codeBy === 'engine'));
}

export function reviewerDue(b, review) {
  return engineStarts(b, review) && !liveAgent(b, review.id) && agentsOn(b, review.id, 'reviewer').length < b.config.get('attempts');
}

function reviewerRuns(b, review) {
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

  step(text, fn) {
    return inStep(this.ctx.root, text, fn);
  }

  push(repo) {
    return this.step(`the push of ${this.b.branchOf(repo)}`, () => pushTarget(this.ctx, repo, { pause: this.b.config.get('remote.pause') }));
  }

  away(repo) {
    return this.ctx.noCheckout(repo) || !!remoteDown(this.b, repo);
  }

  // a stop the engine cannot move by itself is a wait named in next and by the watch: nobody is asked
  canStart() {
    if (this.full || this.stopped) return false;
    const c = creditOut(this.b);
    if (c && (c.trying || clockMs() < c.next)) {
      this.stopped = 'credit';
      return false;
    }
    const x = budgetReached(this.b);
    if (x) {
      this.stopped = x;
      return false;
    }
    return true;
  }

  // the owner's open questions the engine asked before it asked none: what they were about is a named wait now, and nothing waits on them
  withdrawOwnAsked() {
    for (const q of this.b.questionsOpen()) {
      const first = this.b.originOf(q);
      if (first.by !== 'engine' || q.to !== 'owner' || q.lead || q.blocks.length) continue;
      this.ctx.append([{ do: 'withdraw', question: q.id, why: 'the engine asks the owner nothing: what it waited for is named as a wait' }]);
      this.say(`Q${q.no} withdrawn: the engine asks the owner nothing`);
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

  seat(ref) {
    const id = takeSeat(this.ctx.env, this.ctx.root, ref);
    if (!id) this.full = true;
    return id;
  }

  start(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, root, bring, here, prompt, key, seat, note }) {
    if (!seat && !this.canStart()) return null;
    const taken = seat ?? this.seat(ref);
    if (!taken) return null;
    let a;
    try {
      a = this.launch(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, root, bring, here, prompt, key, note });
    } finally {
      if (a) fillSeat(this.ctx.env, taken, a);
      else freeSeat(this.ctx.env, taken);
    }
    return a;
  }

  launch(role, ref, { name, cwd, cards, attempt, code, before, repo, gitRef, root, bring, here, prompt, key, note }) {
    const b = this.b;
    const lbl = b.label(ref);
    const repoDir = repo ?? this.ctx.repoDir(null, { quiet: true }) ?? this.ctx.root;
    const remote = runnerOf(b, role)?.session === 'remote';
    const choice = chooseAgent(b, role === 'visit' ? 'worker' : role, cards);
    let a;
    try {
      const text = typeof prompt === 'function' ? prompt(repoDir, AGENT_TOKEN) : prompt ?? runnerPrompt(role, lbl, `${remote ? ' --raised' : ''}${bring || remote || here ? rootArg(this.ctx, repoDir, { runner: true }) : ''}`, null, AGENT_TOKEN);
      a = this.step(`the start of a ${role} on ${lbl}`, () => startAgent(this.ctx, {
        role, ref, name, cwd: bring ? repoDir : cwd, prompt: text,
        choice, attempt, code, before, note, repo: repoDir, gitRef: gitRef ?? (b.target ? targetOf(b, repoOfRef(b, ref)).name : ''), root, title: agentTitle(lbl, role, name), key,
      }));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      const said = cut(e.message, 400);
      const was = b.runnerFails.get(role);
      if (was?.said !== said || was?.ref !== ref) {
        this.ctx.append([{ do: 'runner.fail', role, ref, said }]);
        this.say(`the ${role} runner could not start on ${lbl}: ${said}`);
      }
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
    // a refusal to make the copy again would stop the round, so a batch with nothing left to start on is passed over: only cancel moves it
    if (workGone(this.ctx, batch) || (!seat && !this.canStart())) return null;
    const made = remadeCopy(this.ctx, batch, { not: 'cannot start', again: this.ctx.cmd('next') });
    const placed = !!made || (!!batch.bring && !!batch.worktree && fs.existsSync(batch.worktree));
    return this.start('worker', batch.id, {
      seat, note: findingsNote(this.ctx, batch),
      name: batch.worker, cwd: batch.worktree, cards: b.cardsOf(batch.active), attempt: workerTries(b, batch) + 1,
      repo: this.ctx.repoDir(batch.repo ?? null, { quiet: true }) ?? undefined, gitRef: batch.own ? '' : b.target ? startOf(b, batch) : undefined, bring: !!batch.bring && !placed, here: batch.here, root: matterBatch(batch),
      prompt: placed ? (repoDir, agent) => placedPrompt(this.ctx, batch, { agent, made: !!made }) : batch.bring ? (repoDir, agent) => bringPrompt(this.ctx, batch, { runner: true, agent }) : batch.own ? (repoDir, agent) => runnerPrompt('worker', b.label(batch.id), rootArg(this.ctx, repoDir, { runner: true, always: true }), null, agent) : undefined,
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
      repo: this.ctx.repoDir(review.repo ?? null, { quiet: true }) ?? undefined, gitRef: batch?.own ? '' : batch ? batch.branch : review.to, root: !!batch && matterBatch(batch),
    });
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
    const repos = repoKeys(b);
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
        for (const l of recoverLanding(ctx, dir, repo)) this.say(l);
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
        const r = this.step(`the landing of B${batch.no}, whose pull request is merged`, () => land(this.ctx, this.b.batches.get(batch.id), { auto: true, named, lockWait: 0 }));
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
      const repo = this.b.repoKey(batch.repo);
      if (!repos.has(repo)) repos.set(repo, []);
      repos.get(repo).push(batch);
    }
    for (const { id } of own) {
      yield;
      const batch = this.b.batches.get(id);
      if (batch?.state !== 'reported') continue;
      try {
        this.step(`the landing of B${batch.no} and its check`, () => land(this.ctx, batch, { auto: true })).lines.forEach((l) => this.say(l));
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
          const g = this.step(`the landing of ${rest.map((x) => `B${x.no}`).join(' ')} and its check`, () => landTogether(this.ctx, rest, { turn: (x) => this.turnOf(x) }));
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
      const r = this.step(`the landing of B${batch.no} and its check`, () => land(this.ctx, batch, { auto: true, lockWait: 0, turn: (x) => this.turnOf(x) }));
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
      const r = this.push(repo);
      // a refused push is a named wait: it is pushed again once the remote branch holds nothing the target lacks
      if (r?.line) this.say(r.line);
    }
  }

  // a landing check holds the thread that lands, so the CI of what was pushed is read here, beside it
  *follows() {
    const b = this.b;
    for (const repo of repoKeys(b)) {
      if (!pushBranch(b, repo) || this.ctx.noCheckout(repo)) continue;
      yield;
      const ci = this.step('a look at the CI of what was pushed', () => followCi(this.ctx, repo));
      if (ci) this.say(ci);
    }
  }

  carriedRepos() {
    return [...repoKeys(this.b)].filter((repo) => pushBranch(this.b, repo) && !this.ctx.noCheckout(repo) && pushesHere(this.ctx, repo));
  }

  // All that goes on by itself while the engine is off: what landed goes to the push branch, and its CI run is read, also into the checks that read it.
  // The run is read before the push: the push that waited for it goes in the same pass. It opens, lands and starts nothing.
  *carries() {
    for (const repo of this.carriedRepos()) {
      yield;
      this.step('a look at the CI of what was pushed', () => followCiThrough(this.ctx, repo)).forEach((l) => this.say(l));
      yield;
      this.step('a look at the CI of what was pushed', () => runCiCheck(this.ctx, repo)).forEach((l) => this.say(l));
      yield;
      if (this.b.engine.on) return;
      const r = this.push(repo);
      if (r?.line) this.say(r.line);
    }
  }

  *looks() {
    const b = this.b;
    if (!b.config.get('pr.status')) return;
    for (const batch of b.openBatches()) {
      if (batch.here || this.away(batch.repo) || !lookDue(this.b, this.b.batches.get(batch.id))) continue;
      yield;
      try {
        this.step(`a look at the pull request of B${batch.no}`, () => lookPr(this.ctx, this.b.batches.get(batch.id)));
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
        // a batch that used its rounds waits for the lead, sent it by the watch
        if (roundsUsed(b, batch)) continue;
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
    // a stalled review waits for the lead, sent it by the watch
    if (reviewStalled(b, review)) return;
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
      if (liveAgent(b, batch.id) || handHeld(b, batch) || b.answerWait(batch) || b.cardWait(batch)) continue;
      if (batch.state === 'back' && (b.markersWaiting(batch) || b.disputes(batch).length)) continue;
      // the engine starts no worker of its own on a batch handed out by hand, nor on one that used its rounds or its tries: the lead decides, sent it by the watch
      if (handHolder(b, batch) || (batch.state === 'back' && roundsUsed(b, batch)) || workerTries(b, batch) >= attempts) continue;
      yield;
      // a batch whose last worker met it as it stands gets no worker until something new comes; what that worker can still be told it hears in its own thread
      const told = toldNews(this.ctx, batch);
      if (!told && waitsNews(b, batch, this.ctx)) continue;
      if (b.shut(b.cardsOf(batch.active))) continue;
      if (told) {
        const went = this.goOn(batch, told);
        if (went === true || went === false) continue;
        // its thread is gone: a fresh worker only for something new, not for the return its last worker did not hear
        if (!newsSince(this.b, [batch.id], turnStart(told.agent), { ctx: this.ctx, seen: told.agent.seen })) continue;
      }
      this.startWorker(batch);
    }
  }

  // the last worker of a returned batch goes on in its own thread with what it is told: true when it does, 'gone' when its thread is gone,
  // false when it waits for a free slot, and null when this machine cannot tell it
  goOn(batch, told) {
    const b = this.b;
    if (liveWorkers(b) >= b.config.get('wip') || !this.canStart()) return false;
    const seat = this.seat(batch.id);
    if (!seat) return false;
    let resumed = null;
    try {
      resumed = resumeTold(this.ctx, told.agent, told, batch);
    } finally {
      if (resumed && resumed !== 'gone') fillSeat(this.ctx.env, seat, this.b.agents.get(told.agent.id));
      else freeSeat(this.ctx.env, seat);
    }
    if (resumed === 'gone') {
      this.say(`${b.label(told.agent)} worker ${batch.worker}: T3 no longer has its thread`);
      return 'gone';
    }
    if (!resumed) return null;
    this.started++;
    const what = [told.answers.length ? `${told.answers.map((q) => `Q${q.no}`).join(' ')} answered` : null, told.back ? `came back (${told.back.kind})` : null, told.news && told.news.kind !== 'answer' ? told.news.text : null].filter(Boolean).join('; ');
    this.say(`${b.label(told.agent)} worker ${batch.worker} goes on with B${batch.no} in its own thread: ${what}`);
    return true;
  }

  *debt() {
    const b = this.b;
    for (const repo of b.debtRepos()) {
      if (this.away(repo)) continue;
      yield;
      const open = [...b.reviews.values()].find((r) => r.kind === 'debt' && !r.verdict && b.sameRepo(r.repo, repo));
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

  // a card the door holds at the hand-out waits in Ready this round
  *dispatches() {
    // a card whose file does not read is left out of what is taken, so the others are started
    const held = new Set();
    for (const { file, of } of this.b.unread ?? []) {
      for (const { kind, no, label } of of) {
        const card = kind === 'card' ? [...this.b.cards.values()].find((c) => c.no === no) : null;
        if (!card) continue;
        held.add(card.id);
        this.sayOnce(`${label} is left out: the file ${file} of the record does not read (${this.ctx.cmd('doctor')})`);
      }
    }
    for (;;) {
      yield;
      const b = this.b;
      if (!b.dispatchSlots()) return;
      const p = proposals(b, { every: true, lacks: (cs) => this.ctx.lacks(cs) })
        .map((x) => ({ ...x, cards: x.cards.filter((c) => !held.has(c.id) && !waitsUnreproduced(b, c)) }))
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
        if (e.held) {
          e.held.forEach((id) => held.add(id));
          if (e.unread) silent = true;
          this.say(`held in Ready: ${e.message}`);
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
      endRound(this.ctx, this.lander?.busy);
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
        this.step(`the check ${g.name} on ${this.b.branchOf(repo)}`, () => runGate(this.ctx, repo, g)).forEach((l) => this.say(l));
      }
      yield;
      this.step('a look at the CI of what was pushed', () => runCiCheck(this.ctx, repo)).forEach((l) => this.say(l));
    }
    yield;
    this.step('the tests by command of the cards in Checking', () => checkingProbesRun(this.ctx, ran)).forEach((l) => this.say(l));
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

  opens() {
    const { opened, refused } = this.step('the cards for criteria the target does not meet', () => openCards(this.ctx));
    if (opened) this.say(opened);
    for (const line of refused) this.sayOnce(line);
  }

  sayOnce(line) {
    const key = `${this.ctx.root}\0${line}`;
    if (!told.has(key)) this.say(line);
    told.set(key, true);
  }

  *round() {
    const handed = handNumbers(this.ctx);
    if (handed) this.say(handedText(handed));
    const given = giveNumbers(this.ctx);
    if (given.length) this.say(`numbered: ${given.join(', ')}`);
    this.reconcile();
    this.leftovers();
    this.withdrawOwnAsked();
    this.withdrawStanding();
    if (!this.b.engine.on) {
      if (!this.b.paused) yield* this.carries();
      return this.result('off');
    }
    if (this.b.paused) return this.result('paused');
    const day = markDoorStart(this.ctx);
    if (day) this.say(day);
    if (this.lander) {
      yield* this.landsBeside();
      yield* this.sweepsBeside();
    } else yield* this.lands();
    yield* this.follows();
    yield;
    this.opens();
    if (!runnerOf(this.b, 'worker')) return this.result('no worker runner');
    const removed = removedRunnerLine(this.ctx);
    if (removed) {
      this.sayOnce(removed);
      return this.result('removed runner');
    }
    if (!this.canStart()) return this.result(this.stopped === 'credit' ? 'credit' : 'budget');
    yield* this.visits();
    yield* this.reviews();
    yield* this.backs();
    yield* this.debt();
    yield;
    yield* this.dispatches();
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

// The hub's pass over a board whose engine is off and that no engine process holds: one process, which ends once what it found is carried.
// True while a later pass may find more to do with nothing new in the record.
function carryPass(root, { parent = null, log = () => {} } = {}) {
  if (engineDriver(root)) return false;
  let release;
  try {
    release = dirLock(path.join(root, '.minions', 'local', 'carry.lock'), { waitMs: 0, staleMs: null, pidCheck: true });
  } catch (e) {
    if (e instanceof LockHeld) return true;
    throw e;
  }
  try {
    const ctx = engineCtx(root);
    const t = new Tick(ctx);
    if (t.b.engine.on || t.b.paused) return false;
    recallTries(ctx);
    try {
      for (const _ of t.carries()) {
        t.done.splice(0).forEach((l) => log(l));
        if (parent && !pidAlive(parent)) break;
      }
    } finally {
      t.done.splice(0).forEach((l) => log(l));
      keepTries(ctx);
    }
    sweepOwed(ctx);
    return t.carriedRepos().some((repo) => pushesWait(ctx, repo) || ciChecksOwed(t.b, repo).length > 0);
  } finally {
    release();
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
function beatInto(file) {
  const w = new Worker(new URL('./beat.mjs', import.meta.url), { workerData: { file, ms: BEAT_MS } });
  w.on('error', () => {});
  w.unref();
  return () => w.terminate();
}

// What the hub starts on a board, an engine or a pass that pushes landed work, has a file beside the hub's settings with its number and its board,
// and beats into it for as long as it lives. The lock in the board does not say the same: the folder may be moved, or its pattern taken off the hub,
// while the engine is still in a step.
const startedDir = (env) => path.join(userDir(env), 'hub-started');
export const startedFile = (env, id) => path.join(startedDir(env), `${id}.json`);

export const noteStarted = (file, pid, root) => writeJson(file, { pid, root });

const beats = (file) => {
  try {
    return realMs() - fs.statSync(file).mtimeMs <= BEAT_LOST_MS;
  } catch {
    return false;
  }
};

export const startedLives = (x) => pidAlive(x.pid) && beats(x.file);

// the file of one that ended while no hub was there to see it goes here
export function startedList(env) {
  let names = [];
  try {
    names = fs.readdirSync(startedDir(env)).filter((n) => n.endsWith('.json'));
  } catch {}
  const out = [];
  for (const n of names) {
    const file = path.join(startedDir(env), n);
    const x = readJson(file, null);
    if (x && !pidAlive(x.pid)) fs.rmSync(file, { force: true });
    else if (x && beats(file)) out.push({ file, ...x });
  }
  return out;
}

export function engineStartsText(ctx, b, what) {
  if (engineDriver(ctx.root) || drivenElsewhere(b, ctx.env)) return `the engine starts its ${what} on its next round`;
  return `the engine is on, but no hub drives it now: its ${what} starts only once one does (${ctx.m} hub)`;
}

export function engineDriver(root) {
  const dir = engineLockDir(root);
  const pid = lockHolder(dir);
  if (!pid || !pidAlive(pid)) return null;
  const h = readJson(path.join(dir, 'holder.json'), null);
  if (beatLost(dir, pid, h)) return null;
  return h && h.pid === pid ? h : { pid, via: null, url: null, parent: null };
}

export function orphaned(d) {
  return !!d.parent && !pidAlive(d.parent);
}

export function driverText(d) {
  if (orphaned(d)) return `the engine of a stopped hub (pid ${d.pid})`;
  const who = d.via === 'hub' ? 'the hub' : 'an engine';
  return `${who}${d.url ? ` at ${d.url}` : ''} (pid ${d.parent ?? d.pid})`;
}

// a lock with no live engine in it is one being taken or left by a process killed while taking it: wait until it can be taken
// an engine whose hub is gone stops after its current step: wait for it too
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
        log(`waiting for the engine of a stopped hub (pid ${d.pid}) to end`);
      }
      if (!d && realMs() > end) return null;
    }
    sleepSync(200);
  }
}

// One pass over the board, which ends by itself. It leaves the line for a seat: no engine stays behind to take one, and the process
// that made the pass can live on, as a test's does.
function enginePass(root, { log = () => {} } = {}) {
  const ctx = engineCtx(root);
  const r = engineTick(ctx);
  leaveLine(ctx.env, root);
  r.done.forEach((l) => log(l));
  if (r.stop === 'elsewhere') log(elsewhereText(r.machine));
  return r;
}

export async function engineLoop(root, { log = () => {}, signal, parent, parentPipe = null, via = null, url = null } = {}) {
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
  fs.writeFileSync(beatFile(engineLockDir(root)), '');
  dropDeadSteps(root);
  const stopBeat = beatInto(beatFile(engineLockDir(root)));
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
      endRound(engineCtx(root, process.env, { keep: true }), lander.busy);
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
  for (const d of [...watchedDirs(root), path.join(root, '.minions', 'local', 'agents')]) {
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

// A single pass answers at once, not with a promise, so a test can make one inside its own process.
export function cmdEngineLoop(ctx) {
  // glibc read it when this process started; the checks and agents the engine starts do not get it
  delete process.env[ARENAS];
  if (ctx.args.has('started')) beatInto(ctx.args.get('started'));
  const root = ctx.root;
  ctx.quiet = true;
  const parent = ctx.args.has('parent') ? Number(ctx.args.get('parent')) : null;
  if (ctx.args.bool('carry')) {
    if (carryPass(root, { parent, log: (l) => process.stdout.write(`${l}\n`) })) ctx.exitCode = CARRY_WAITS;
    return null;
  }
  const log = (l) => process.stdout.write(`${clockNow().toISOString().slice(11, 19)} ${l}\n`);
  if (ctx.args.bool('once')) return enginePass(root, { log });
  return engineLoop(root, { parent, parentPipe: ctx.args.bool('parent-pipe') ? process.stdin : null, via: ctx.args.get('via') ?? null, url: ctx.args.get('url') ?? null, log });
}

function elsewhereText(machine) {
  return `the engine of this shared board runs on ${machine}: this machine does not drive it; the session that leads the board moves it here (engine on)`;
}

function repoKeys(b) {
  return b.reposOf([...b.batches.values()].map((x) => x.repo ?? null));
}

function repoOfRef(b, ref) {
  const x = b.batches.get(ref) ?? b.reviews.get(ref);
  return x?.repo ?? null;
}
