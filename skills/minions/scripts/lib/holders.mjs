import { isAbout, unreadWords } from './about.mjs';
import { isProposal } from './state.mjs';
import { isMatter } from './door.mjs';
import { cutForm } from './bring.mjs';
import { liveAgent, handHeld, handHolder, sessionName, debtReviewCall, reviewCall } from './moves.mjs';
import { reportInFlight } from './batches.mjs';
import { endedText } from './freeing.mjs';
import { landsAfter } from './turns.mjs';
import { budgetReached, engineStarts, escalates, liveWorkers, reviewStalled, roundsUsed } from './engine.mjs';
import { remoteDown } from './holds.mjs';
import { NEWS_WAIT, waitsNews } from './news.mjs';
import { clockMs } from './clock.mjs';
import { ciHoldOf } from './pushes.mjs';
import { ciCheckOwed } from './gates.mjs';
import { short } from './util.mjs';
import { shutText } from './windows.mjs';
import { renameMove } from './rewording.mjs';

export const HELD_COLUMNS = ['ideas', 'ready', 'doing', 'checking'];

// the engine makes its next step within a round or two, whatever wait.limit says
const STEP_MS = 5 * 60000;

const held = (text) => ({ held: true, text });
const none = (text, more = {}) => ({ held: false, text, ...more });
const latest = (times) => times.filter(Boolean).map((t) => Date.parse(t)).filter(Number.isFinite).reduce((x, y) => Math.max(x, y), 0);

// Who or what brings each open card on. Only what is named here holds a card: anything else, also a state this code never heard of, is a wait with nobody holding it
export class Holders {
  constructor(ctx, { nowMs = clockMs() } = {}) {
    this.ctx = ctx;
    this.b = ctx.board();
    this.nowMs = nowMs;
    this.seen = new Map();
  }

  // when the card last moved: what anyone wrote about it since is no move
  since(card) {
    const b = this.b;
    const batches = [card.batch, card.landed?.batch].map((id) => b.batches.get(id)).filter(Boolean);
    return latest([
      card.at, card.accepted?.at, card.landed?.at, card.done?.at, card.markAt, card.unshownWork?.at,
      ...batches.map((x) => this.batchAt(x)),
      ...[...b.questions.values()].filter((q) => q.answer && !q.answer.rewritten && isAbout(b, q, card)).map((q) => q.answer.at),
      ...b.cardsOf(card.after).flatMap((c) => [c.landed?.at, c.done?.at, c.markAt]),
      ...b.reviewsCovering(card).map((x) => x.review.verdict.at),
    ]) || Date.parse(card.at);
  }

  batchAt(batch) {
    const ms = latest([batch.lastEventAt, batch.at, ...[...this.b.agents.values()].filter((a) => a.ref === batch.id).map((a) => a.endAt ?? a.at)]);
    return new Date(ms).toISOString();
  }

  // a step whoever drives the board makes next holds a card only for as long as that step may take
  due(text, times, more) {
    if (!this.b.engine.on) return held(`whoever leads the board: ${text}`);
    const limit = Math.max(STEP_MS, this.b.config.get('wait.limit') * 60000);
    return this.nowMs - latest([...times, this.b.engine.at]) < limit ? held(`the engine: ${text}`) : none(text, more);
  }

  agent(ref) {
    const a = liveAgent(this.b, ref);
    return a ? held(`${this.b.label(a)}, a ${a.role} at work`) : null;
  }

  // what only the lead decides is held by it: the watch sends it to the lead's thread, and no agent is raised for it
  lead(text) {
    return held(`the session that leads the board: ${text}`);
  }

  question(q) {
    const b = this.b;
    if (unreadWords(b, q)) return this.lead(`its reading of his words on Q${q.no}`);
    if (q.to === 'owner') return held(`the owner, asked in Q${q.no}`);
    if (q.to !== 'lead') return held(`someone outside, asked in Q${q.no}`);
    return this.lead(`its answer to Q${q.no}`);
  }

  // the card or batch another one waits for holds it only when something holds that one too
  behind(h, text, root) {
    return h.held ? held(`${text}, held by ${h.text}`) : none(`${text}, which nobody brings on`, { root: h.root ?? root, move: h.move });
  }

  behindCard(card) {
    const col = this.b.column(card);
    if (col === 'parked') return none(`card ${card.no}, which is put away`);
    return this.behind(this.of(card), `card ${card.no}`, card.id);
  }

  behindBatch(batch) {
    return this.behind(this.batch(batch), `B${batch.no}`, batch.id);
  }

  once(id, find) {
    if (!this.seen.has(id)) {
      this.seen.set(id, none('something that waits for it in turn'));
      this.seen.set(id, find());
    }
    return this.seen.get(id);
  }

  of(card) {
    return this.once(card.id, () => {
      const col = this.b.column(card);
      return this[`in_${col}`]?.(card) ?? none(`a move out of ${col}`);
    });
  }

  batch(batch) {
    return this.once(batch.id, () => this.batchHolder(batch));
  }

  all(list) {
    return list.find((h) => !h.held) ?? list[0] ?? null;
  }

  holding(card) {
    return this.all(this.b.holdsOn(card).map((q) => this.question(q)));
  }

  in_owner(card) {
    if (unreadWords(this.b, card)) return this.lead(`its reading of his words on card ${card.no}`);
    return held('the owner, whose own task it is');
  }

  // the cards that hold a requirement: for one that holds others the agreed requirements under it, else the open work that brings its criteria, never a requirement under it
  holdingRequirement(card, st) {
    if (st.holds) return st.openUnder;
    const work = st.cut.filter((c) => c.kind !== 'requirement' && !this.b.isDone(c));
    return work.length ? work : this.b.bringingChanges(card).flatMap((w) => w.live.filter((c) => !w.landed.includes(c)));
  }

  in_agreed(card) {
    const st = this.b.requirementState(card);
    if (st.changed) return held('the owner, whose agreement it waits for');
    const waits = this.holdingRequirement(card, st);
    if (waits.length) return this.all(waits.map((c) => this.behindCard(c)));
    if (card.criteria.length) return this.proofWait(card, st);
    return none('a card that brings the code to it', { move: this.ctx.cmd(`${cutForm(this.b, card.no, '…')}`) });
  }

  // no card waits on it: what waits is the requirement's own criteria, proven on the target; the owner only when his tick is all it lacks
  proofWait(card, st) {
    const open = st.own.items.filter((i) => st.lacks.includes(i.index));
    const lacking = open.length ? open : st.own.items.filter((i) => !i.ok);
    const x = lacking.find((i) => i.c.by !== 'owner') ?? lacking[0];
    if (!x || x.c.by === 'owner') return held('the owner, whose tick it waits for');
    if (x.c.by === 'see') return this.look(card);
    if (x.held) return this.behindCard(x.held);
    const n = x.index + 1;
    const run = (h) => ({ ...h, move: h.move ?? this.ctx.cmd(`run ${x.check}`) });
    if (x.named) return run(this.runWait(card, x.named.check, x.named.every ? null : x.named.tests));
    if (x.suite) return run(this.runWait(card, x.check));
    if (x.earlier) return none(`a result named on the text of criterion ${n} as it reads now`, { move: renameMove(this.ctx.m, card, x.index) });
    return none(`a test named on criterion ${n}`, { move: this.ctx.cmd(`probe ${card.no} --test "<test name>" --criterion ${n}`) });
  }

  in_ideas(card) {
    if (unreadWords(this.b, card)) return this.lead(`its reading of his words on card ${card.no}`);
    const asked = this.holding(card);
    if (asked) return asked;
    if (card.plain && isMatter(card) && (!card.finding || card.remark)) return held('the owner: a matter an agent filed waits for his yes, or for a rule of his own words that lets it in');
    if (card.finding && card.remark) return held('the owner, or a rule of his with from:remark, which lets in what a person asked on a pull request');
    if (card.finding) return held('the owner, who reads the findings agents filed at the release');
    if (isProposal(card) && !this.b.proposalAsks(card).length) return held('its branch, where it stays a proposal until work he ordered needs it, it comes back a third time or it goes against his words');
    if (card.plain && !this.b.aboutCommissioned(card)) return held('the owner, whose word lets it in');
    if ((card.kind === 'idea' && !this.b.namesAgreed(card)) || isProposal(card) || isMatter(card)) return held('the session that leads the board, which writes its plain line so that the owner can take it in');
    return held('the session that leads the board, whose word or the owner\'s lets it in');
  }

  in_ready(card) {
    const { b, ctx } = this;
    if (b.outsideEngine(card)) return held(`the engine's tags (${b.engineTagsText() ?? 'none'}), which leave it out`);
    const blocking = b.dispatchBlockers(card).map((x) => {
      if (x.kind === 'question') return this.question(x.question);
      if (x.kind === 'after') return this.behindCard(x.card);
      if (x.kind === 'requirement') return held(`the owner, who agrees requirement ${x.card.no} again`);
      if (x.kind === 'pruned') return held(`the owner, who lifts X${x.pruning.no}, unless it ends first`);
      if (x.kind === 'release') return held('the release');
      if (x.kind === 'lands') return held(`B${x.batch.no}, which lands its work with the card back in Ready`);
      if (x.kind === 'reached') return none(`the record of the landing of B${x.batch.no}, whose work is on the target`, { move: ctx.cmd(`land B${x.batch.no}`) });
      if (x.kind === 'unbacked') return held(x.why.kind === 'unagreed' ? `the owner, whose yes agrees ${x.why.changes.map((ch) => `C${ch.no}`).join(' ')} with it` : 'the session that leads the board, which puts it under the agreed requirement it builds or keeps, or files the requirement it needs for the owner\'s yes');
      return none('what blocks it');
    });
    if (blocking.length) return this.all(blocking);
    if (b.unshaped(card)) return held('the session that leads the board, which writes what done means for it');
    if (ctx.keepsHere(card)) return held('the owner, who says how its work reaches the other machines: straight onto the branch of the remote or through a pull request');
    if (ctx.noCheckout(card.repo)) return this.lead(`a checkout of ${card.repo} here`);
    const lack = ctx.lacks(card);
    if (lack.length) return none(`a machine that reaches ${lack.join(' and ')}`, { move: ctx.cmd(`reach ${lack.join(' ')}`) });
    const shut = b.shut(card);
    if (shut) return held(shutText(shut));
    const down = remoteDown(b, card.repo);
    if (down) return held(`the next try of ${down.remote}`);
    const st = b.stackFor([card]);
    const ahead = st.two ?? [st.held ?? st.deep].filter(Boolean);
    if (ahead.length) return this.all(ahead.map((x) => this.behindBatch(x)));
    if (card.area && b.debtOver(b.debt(card.repo ?? null, card.area), 2)) return this.debt(card.repo ?? null, [this.iso(this.since(card))], card.area);
    if (b.config.get('wip') === 0) return held('the owner, who set wip to 0');
    if (!b.dispatchSlots()) return held(`its place in the queue, ${b.placeOf(card)} of ${b.wholeOrder().length}`);
    if (b.engine.on && budgetReached(b)) return held('the daily budget, which is used up');
    return this.due('a worker to start on it', [this.iso(this.since(card)), ...[...b.batches.values()].map((x) => x.lastEventAt)], { move: ctx.cmd(`dispatch ${card.no}`) });
  }

  in_doing(card) {
    if (card.carried && !this.b.inOpenBatch(card)) return held(`${card.carried.carrier}, which carries it outside a batch${card.carried.progress ? ` and writes its progress in ${card.carried.progress}` : ''}`);
    const x = this.b.openBatches().find((y) => y.active.includes(card.id)) ?? this.b.batchOf(card);
    // its batch is known to the machine that has it
    if (!x) return held(`${[card.holder.person, card.holder.machine ?? 'another machine'].filter(Boolean).join(' on ')}, which works on it since ${card.holder.since}`);
    const h = this.batch(x);
    return h.held ? h : { ...h, root: h.root ?? x.id };
  }

  in_checking(card) {
    const { b, ctx } = this;
    const st = b.cardStatus(card);
    const asked = b.questionsOpen().find((q) => q.to === 'owner' && isAbout(b, q, card));
    if (asked) return this.question(asked);
    const waits = st.items.filter((x) => !x.ok).map((x) => {
      if (x.type === 'probe') return none(`probe P${x.probe.no} to pass on ${b.branchOf(card.repo ?? null)}`, { move: ctx.cmd(`show P${x.probe.no}`) });
      if (x.type === 'criterion' && x.c.by === 'owner') return held('the owner, whose tick it waits for');
      if (x.type === 'criterion' && x.detail?.untested) {
        const { req, index } = x.detail.untested;
        return none(`a test named on ${index == null ? 'the criterion' : `criterion ${index + 1}`} of requirement ${req.no}`, { move: ctx.cmd(index == null ? `show ${req.no}` : `probe ${req.no} --test "<test name>" --criterion ${index + 1}`) });
      }
      if (x.type === 'criterion' && x.detail?.probes?.length) return none(`probe ${x.detail.probes.map((p) => `P${p.no}`).join(' and ')} to pass on ${b.branchOf(card.repo ?? null)}`, { move: ctx.cmd(`show P${x.detail.probes[0].no}`) });
      if (x.type === 'criterion' && x.c.by === 'run') return this.runWait(card, x.detail?.check);
      if (x.type === 'close' || (x.type === 'look' && b.closedByLead(card))) return held('the session that leads the board, which reads its report and closes it');
      if (x.type === 'look' || x.c?.by === 'see') return this.look(card);
      return none('a criterion nobody checks');
    });
    if (!st.reviewOk) waits.push(this.look(card));
    // with items the last one out closes the matter, whatever else waits
    const items = b.itemsToGo(card);
    const said = items.find((d) => unreadWords(b, d));
    if (said) return this.lead(`its reading of his words on ${b.label(said)}`);
    if (items.length) return held(items.some((d) => !d.agreed) ? `the owner, whose yes ${items.filter((d) => !d.agreed).map((d) => b.label(d)).join(' ')} waits for before it goes out` : `a caller with access to the place, or the owner, who sends ${items.map((d) => b.label(d)).join(' ')}`);
    return this.all(waits);
  }

  look(card) {
    const { b, ctx } = this;
    const repo = card.repo ?? null;
    const fixes = b.reviewsCovering(card).filter((x) => x.blocked).flatMap((x) => x.review.verdict.findings).filter((f) => f.confirmed && f.about === card.id && f.card).map((f) => b.cards.get(f.card)).filter((c) => c && c.mark !== 'dropped' && !b.isDone(c));
    if (fixes.length) return this.all(fixes.map((c) => this.behindCard(c)));
    const review = b.openReviews().find((r) => b.reviewCards(r).some((c) => c.id === card.id));
    if (review) return this.review(review);
    const d = b.debt(repo);
    if (d.looks.includes(card) || d.batches.some((x) => x.active.includes(card.id))) {
      const look = b.config.get('checkpoint.look');
      if (look == null && !b.openReviews().some((r) => r.kind === 'debt' && b.sameRepo(r.repo, repo))) return held('the review of the debt, which comes at the release');
      return this.debt(repo, look == null ? [] : [this.iso(Date.parse((card.landed ?? card.done).at) + look * 60000)]);
    }
    return none('a look that no review brings', { move: ctx.cmd(`see ${card.no} --note "<what you looked at>"`) });
  }

  // a check that reads the CI result of the push branch is run by the engine after each CI result, so a card waits for the CI of the push that carries its landing, and nobody once that CI has ended
  runWait(card, check, names = null) {
    const target = this.b.branchOf(card.repo ?? null);
    const listed = names ? `a run of ${check} that lists ${names.map((t) => `"${t}"`).join(', ')} as passed on ${target}` : null;
    const reads = !!this.b.config.check(check)?.ci;
    if (reads) {
      const ci = ciHoldOf(this.ctx, card.repo ?? null, card.landed?.commit);
      if (ci) return held(ci);
      const owed = this.b.engine.on ? ciCheckOwed(this.b, card.repo ?? null, check) : null;
      if (owed && (!card.landed?.commit || this.b.contains(card.repo ?? null, card.landed.commit, owed.commit))) return held(`the run of ${check} that reads the CI result of ${short(owed.commit)}, which the engine makes next`);
    }
    if (reads || check === 'full') {
      const open = this.b.openWaits(card);
      return open.length ? this.all(open.map((c) => this.behindCard(c))) : none(listed ?? `a green run of ${check} on ${target}`);
    }
    return none(listed ?? `a green run of ${check ?? 'its check'} on ${target}`, { move: this.ctx.cmd(`run ${check ?? '<check>'}`) });
  }

  debt(repo, times, area = null) {
    const open = this.b.openReviews().find((r) => r.kind === 'debt' && this.b.sameRepo(r.repo, repo));
    return open ? this.review(open) : this.due('the next review of the debt', times, { move: this.ctx.cmd(debtReviewCall(this.b, repo, area)) });
  }

  review(r) {
    const { b, ctx } = this;
    const on = this.agent(r.id);
    if (on) return on;
    const again = { move: ctx.cmd(reviewCall(b, r)) };
    const text = `the verdict of ${b.label(r)}`;
    const shut = r.batch ? b.shut(b.cardsOf(b.batches.get(r.batch)?.active ?? [])) : null;
    if (shut && engineStarts(b, r) && !reviewStalled(b, r)) return held(shutText(shut, { whose: "its cards'" }));
    if (!engineStarts(b, r)) return this.nowMs - Date.parse(r.at) < b.config.get('stale') * 60000 ? held(`${r.reviewer}, who reviews it in ${b.label(r)}`) : none(text, again);
    if (reviewStalled(b, r)) return this.lead(`a decision on ${b.label(r)}, whose reviewer ended without a verdict`);
    return this.due(text, [r.at, ...[...b.agents.values()].filter((a) => a.ref === r.id).map((a) => a.endAt)], again);
  }

  batchHolder(x) {
    const { b, ctx } = this;
    const on = this.agent(x.id);
    if (on) return on;
    if (reportInFlight(ctx.root, x.id)) return held('its report, which is being taken in');
    const at = this.batchAt(x);
    const away = ctx.awayBatch(x);
    if (away) return this.due(`the next step of B${x.no} on ${away}`, [at]);
    const lower = b.orphanOf(x);
    if (lower) return none(`someone to cancel it: B${lower.no}, which it stands on, was ${endedText(b, lower)}`, { move: ctx.cmd(`cancel B${x.no} --why "…"`) });
    return x.state === 'reported' ? this.reported(x, at) : this.working(x, at);
  }

  escalation(x) {
    const { b } = this;
    if (x.takeovers.length >= b.config.get('takeovers')) return this.all(b.cardsOf(x.active).map((c) => this.holding(c)).filter(Boolean)) ?? this.lead(`a decision on B${x.no}, which has used its takeovers`);
    return this.lead(`a decision on B${x.no}`);
  }

  reported(x, at) {
    const { b, ctx } = this;
    const land = { move: ctx.cmd(`land B${x.no}`) };
    if (b.needsReview(x)) {
      const r = b.openReview(x);
      if (r) return this.review(r);
      if (roundsUsed(b, x)) return this.escalation(x);
      const shut = b.shut(b.cardsOf(x.active));
      if (shut) return held(shutText(shut, { whose: "its cards'" }));
      return this.due(`a review of B${x.no}`, [at], { move: ctx.cmd(`review B${x.no}`) });
    }
    const hold = b.batchHold(x);
    if (hold) return this.question(hold.question);
    if (b.inPr(x)) return held(b.mergeWaitsOnOwner(x) ? `the owner, who merges ${x.pr.url}` : `its pull request ${x.pr.url}`);
    if (remoteDown(b, x.repo)) return held(`the next try of ${remoteDown(b, x.repo).remote}`);
    const turn = landsAfter(ctx, x);
    if (turn) return this.behindBatch(turn.batch);
    if (b.engine.on && !b.prWaits(x) && !x.own && !b.config.get('land.auto')) return none(`someone to land B${x.no}, as land.auto is off`, land);
    return this.due(b.prWaits(x) ? `a pull request for B${x.no}` : `the landing of B${x.no}`, [at], land);
  }

  working(x, at) {
    const { b, ctx } = this;
    const cards = b.cardsOf(x.active);
    const wait = b.answerWait(x);
    if (wait) return this.question(wait.question);
    const after = b.cardWait(x);
    if (after) return this.behindCard(after.on);
    if (handHeld(b, x, this.nowMs)) {
      const h = handHolder(b, x);
      return held(`worker ${x.worker}, handed it by the session ${sessionName(h.by, h.via)}`);
    }
    if (x.state === 'back' && b.markersWaiting(x)) return this.lead(`a word on the conflict markers of B${x.no}`);
    if (ctx.noCheckout(x.repo)) return none(`a checkout of ${x.repo} here`, { move: ctx.cmd(`repo add ${x.repo} <its folder>`) });
    const lack = ctx.lacks(cards);
    if (lack.length) return none(`a machine that reaches ${lack.join(' and ')}`, { move: ctx.cmd(`reach ${lack.join(' ')}`) });
    if (escalates(b, x)) return this.escalation(x);
    if (waitsNews(b, x, ctx)) return held(NEWS_WAIT);
    if (remoteDown(b, x.repo)) return held(`the next try of ${remoteDown(b, x.repo).remote}`);
    const shut = b.shut(cards);
    if (shut) return held(shutText(shut, { whose: "its cards'" }));
    if (b.engine.on && liveWorkers(b) >= b.config.get('wip')) return held(`a free slot for worker ${x.worker}`);
    return this.due(`worker ${x.worker} to go on with B${x.no}`, [at], { move: ctx.cmd(`takeover B${x.no} --why "…"`) });
  }

  iso(ms) {
    return new Date(ms).toISOString();
  }
}
