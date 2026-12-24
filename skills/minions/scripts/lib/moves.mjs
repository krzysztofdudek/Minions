import fs from 'node:fs';
import path from 'node:path';
import { earlierText, renameMove } from './rewording.mjs';
import { byRank, isProposal, secondText, staleDocumentText } from './state.mjs';
import { changesProduct, isMatter, filedMatter, matterRule, ideaStep } from './door.mjs';
import { actDoing, actText } from './optacts.mjs';
import { splitId } from './ids.mjs';
import { writerId } from './store.mjs';
import { pidAlive, cut, plural, personAt, quote } from './util.mjs';
import { notRunOf, notRunReason } from './runs.mjs';
import { pickKey } from './agents.mjs';
import { commitInfo, uncommittedPaths, revParse } from './git.mjs';
import { isUnmade } from './unmade.mjs';
import { reviewStalled, engineStarts } from './engine.mjs';
import { landsAfter, turnText } from './turns.mjs';
import { isCardWait } from './waits.mjs';
import { lookWho, blindSince, blindText, clockSilent } from './care.mjs';
import { consoleThings, missingMove, thingMove, askedAbout, THINGS } from './settle.mjs';
import { leadMatters, escalationWhy } from './matters.mjs';
import { unnamedChecks, nameCheckCmd } from './backing.mjs';
import { leadThread } from './watch.mjs';
import { leftToDo, unreadThings, unreadWords } from './about.mjs';
import { readingCmd, saidLine } from './spoken.mjs';
import { clockMs } from './clock.mjs';
import { unanswered } from './account.mjs';
import { shutText, windowsText } from './windows.mjs';

export function debtReviewCall(b, repo, area = null) {
  return `review --debt${area ? ` --area ${quote(area)}` : ''}${b.otherRepo(repo) ? ` --repo ${quote(repo)}` : ''}`;
}

// the call that brings a reviewer to a review again: every place that suggests one reads it here
export function reviewCall(b, r) {
  if (r.kind !== 'batch') return debtReviewCall(b, r.repo, r.area);
  return `review ${b.label(r.batch)}${r.finding ? ` --finding ${b.findingLabel(r.finding)}` : ''}`;
}

export function proposals(b, { every = false, lacks = () => [] } = {}) {
  const max = b.config.get('batch.max');
  const slots = b.dispatchSlots();
  const cards = b.cardsIn('ready').filter((c) => !c.carried && b.inEngineTags(c) && !b.dispatchBlockers(c).length && !b.unshaped(c));
  const groups = new Map();
  for (const c of cards.sort(byRank)) {
    const area = c.area ?? null;
    const st = b.stackFor([c]);
    if (st.held || st.deep || st.two) continue;
    const key = `${b.repoKey(c.repo)}\0${area ?? ''}\0${c.class === 'critical' ? 'c' : ''}\0${[...(c.needs ?? [])].sort().join(',')}\0${c.result ?? 'merge'}\0${c.on ?? ''}\0${pickKey(c)}\0${b.windowKey(c)}${b.deliversPr(c.repo ?? null) ? `\0${b.requestOf(c).key}\0${st.on?.id ?? ''}` : ''}`;
    if (area && b.debtOver(b.debt(c.repo ?? null, area), 2)) continue;
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(c);
  }
  const all = [...groups.values()].map((list) => ({ cards: list.slice(0, max), area: list[0].area ?? null, repo: list[0].repo ?? null, critical: list[0].class === 'critical', needs: list[0].needs ?? [], shut: b.shut(list) }));
  all.sort((x, y) => byRank(x.cards[0], y.cards[0]));
  const out = [];
  const taken = new Set();
  for (const g of all) {
    const k = `${b.repoKey(g.repo)}\0${g.area ?? ''}`;
    // a group that waits for its window or for a machine that reaches what it needs is passed over: it takes no area from the groups behind it
    const away = lacks(g.cards).length > 0 || !!g.shut;
    if (g.area && taken.has(k) && !away) continue;
    if (!away) taken.add(k);
    out.push(g);
  }
  return every ? out : out.filter((g) => !g.shut).slice(0, slots);
}

export function offeredProposals(ctx) {
  return proposals(ctx.board(), { every: true, lacks: (cs) => ctx.lacks(cs) });
}

// nothing else can move: no Ready card in the engine's tags can start
function readyStill(b) {
  return !b.cardsIn('ready').some((c) => b.inEngineTags(c) && !b.blocked(c) && !b.unshaped(c));
}

// a batch that waits on the owner's answer, or only on cards the debt review itself moves, does not hold that review back; with no batch open the board is drained, and its debt waits for the release
function boardStill(b) {
  const open = b.openBatches();
  if (!open.length || open.some((x) => !b.waitsOnOwner(x) && !b.waitsOnDebt(x))) return false;
  return readyStill(b);
}

// when no Ready card can start and one of them waits behind a card this repository's debt holds, the debt is due whatever the batches and thresholds say
export function debtStill(b, repo) {
  if (boardStill(b)) return true;
  return readyStill(b) && b.cardsIn('ready').some((c) => b.inEngineTags(c) && b.blockers(c).some((x) => x.kind === 'after' && b.sameRepo(x.card.repo, repo) && b.debtCard(x.card)));
}

// an agent that ended after this board was read may have handed in work the board does not hold yet: for the engine, whose round records
// the ends of its own agents and then reads the board again, such an agent is at work until its end is on the record, not until its process is gone
export function liveAgent(b, ref) {
  for (const a of b.agents.values()) if (a.ref === ref && a.state === 'running' && (splitId(a.id)[0] === b.ender || pidAlive(a.pid))) return a;
  return null;
}

export function checkoutWait(batch) {
  return batch.bring && !batch.worktree ? "waits for its worker's checkout" : null;
}

export function backReason(b, batch) {
  const f = batch.lastBack;
  if (!f) return 'came back';
  if (f.kind === 'red') return `landing check red (${f.ran?.label})`;
  if (f.kind === 'tests') return `${f.detail}${f.run ? ` (${f.ran?.label})` : ''}`;
  if (f.kind === 'guard') return `a standing probe turned red (${f.ran?.label})`;
  if (f.kind === 'conflict') return `conflict with ${b.landsAtRemote(batch.repo ?? null) ? `${b.config.get('deliver.remote')}/${b.branchOf(batch.repo ?? null)}` : b.branchOf(batch.repo ?? null)}${f.detail ? ` in ${f.detail}` : ''}`;
  if (f.kind === 'probe') return `${f.detail ?? 'a probe'} still fails${f.run ? ` (${f.ran?.label})` : ''}`;
  if (f.kind === 'changes') return `${f.v?.label} asked for changes`;
  if (f.kind === 'closed') return `its pull request was closed: ${f.detail}`;
  if (f.kind === 'ruling') return f.detail;
  if (f.kind === 'criteria' || f.kind === 'wording' || f.kind === 'readagain') return f.detail;
  if (f.kind === 'below' || f.kind === 'foreign') return f.detail;
  if (f.kind === 'left') return f.detail;
  if (f.kind === 'question') {
    const w = b.answerWait(batch);
    if (w) return `card ${w.card.no} waits on the answer to Q${w.question.no}`;
    const c = b.cardWait(batch);
    if (c) return `card ${c.card.no} waits for card ${c.on.no} to be done`;
    return `${f.detail}, and it is answered`;
  }
  if (f.kind === 'changelog') return `it edits ${f.detail ?? 'the changelog'}: the release writes the file from the requirements`;
  if (f.kind === 'description') return `it edits ${f.detail ?? 'the description'}: the release writes the product's description from the requirement tree`;
  if (f.kind === 'markers') return `conflict markers in ${f.detail}${batch.markersFine?.n > f.n ? ' (the owner let them land as they are: report again)' : ''}`;
  return f.kind;
}

export function markersHeld(b) {
  return b.openBatches().filter((x) => x.state === 'back' && b.markersWaiting(x));
}

export function leftoverMove(b, batch) {
  return batch.takeovers.length < b.config.get('takeovers')
    ? { kind: 'takeover', args: `takeover B${batch.no} --worker <name>${handHeld(b, batch) ? ' --hand' : ''} --why "…"` }
    : { kind: 'cancel', args: `cancel B${batch.no} --why "…"` };
}

export function noOneRefText(cards) {
  return `${plural(cards.length, 'card')} would go out under no reference or under two`;
}

export function prText(b, batch) {
  if (batch.state !== 'reported' || !b.deliversPr(batch.repo ?? null)) return null;
  const joined = b.joinedUnreported(batch);
  if (batch.pr && joined.length) return `in a pull request: ${batch.pr.url}, and card${joined.length > 1 ? 's' : ''} ${b.cardsOf(joined).map((c) => c.no).join(' ')} joined it from a remark: its worker commits the fix and reports again`;
  if (batch.pr) return `in a pull request: ${batch.pr.url}${batch.pr.base && batch.pr.base !== b.branchOf(batch.repo ?? null) ? ` into ${batch.pr.base}` : ''}`;
  if (batch.green && batch.green.tip === batch.tip) return `green on ${b.config.get('deliver.remote')}/${b.branchOf(batch.repo ?? null)}, waits for its pull request`;
  return null;
}

export function heldText(ctx, batch) {
  const b = ctx.board();
  const hold = batch.state === 'reported' ? b.batchHold(batch) : null;
  if (hold) return `waits: card ${hold.card.no} is held by Q${hold.question.no}, so it is not merged`;
  const turn = landsAfter(ctx, batch);
  return turn ? `waits: ${turnText(turn)}` : null;
}

function changedAt(root, file) {
  for (let p = path.join(root, file); ; p = path.dirname(p)) {
    try {
      return fs.lstatSync(p).mtimeMs;
    } catch {
      if (p === path.dirname(p)) return 0;
    }
  }
}

export function isStale(b, x, nowMs = clockMs()) {
  const limit = b.config.get('stale') * 60 * 1000;
  if (!b.isOpenBatch(x) || x.state === 'reported') return false;
  if (liveAgent(b, x.id) || b.answerWait(x) || b.cardWait(x)) return false;
  if (nowMs - Date.parse(x.lastEventAt) < limit) return false;
  if (!x.worktree || x.here) return true;
  const seen = checkoutSeen(b, x.worktree);
  const lastCommit = seen.lastCommit();
  if (lastCommit && nowMs - lastCommit < limit && lastCommit > Date.parse(x.at)) return false;
  return !(nowMs - seen.lastChange() < limit);
}

// the last sign of life of a stale batch: a stale batch that moved and stopped again is stale since then
export function staleSince(b, x) {
  const seen = !x.worktree || x.here ? null : checkoutSeen(b, x.worktree);
  return new Date(Math.max(Date.parse(x.lastEventAt), seen?.lastCommit() ?? 0, seen?.lastChange() ?? 0)).toISOString();
}

// a board is folded for one command, one page state or one engine round, so what a checkout showed holds for all of its callers
function checkoutSeen(b, dir) {
  let all = b.memo.get('checkoutSeen');
  if (!all) b.memo.set('checkoutSeen', (all = new Map()));
  let seen = all.get(dir);
  if (!seen) {
    let commit;
    let change;
    seen = {
      lastCommit: () => {
        if (commit === undefined) commit = (commitInfo(dir, 'HEAD')?.time ?? 0) * 1000 || null;
        return commit;
      },
      lastChange: () => {
        if (change === undefined) change = uncommittedPaths(dir).reduce((at, f) => Math.max(at, changedAt(dir, f)), 0);
        return change;
      },
    };
    all.set(dir, seen);
  }
  return seen;
}

// a batch whose checkout and branch were both removed under it, as a tidy-up of merged worktrees does: nothing is left to report, finish or take over, and only cancel moves it
export function workGone(ctx, batch) {
  if (batch.here || !batch.worktree || fs.existsSync(batch.worktree) || ctx.awayBatch(batch) || isUnmade(ctx, batch)) return false;
  if (!batch.branch) return true;
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  return !!repoDir && !revParse(repoDir, `refs/heads/${batch.branch}`);
}

export function workGoneText(batch) {
  return `its working copy ${batch.worktree}${batch.branch ? ` and its branch ${batch.branch} are` : ' is'} gone, and its work with ${batch.branch ? 'them' : 'it'}`;
}

export function workGoneMove(ctx, batch) {
  return ctx.cmd(`cancel B${batch.no} --why "its working copy and branch are gone"`);
}

export function staleBatches(b, repoDirOf, nowMs = clockMs()) {
  return b.openBatches().filter((x) => isStale(b, x, nowMs));
}

// who holds a batch handed out by hand: an agent the engine starts on it later takes the hold, and one that stood down for the carrier gives it back
export function handHolder(b, x) {
  const steps = [
    ...x.takeovers.map((t) => ({ n: t.n, hand: t.hand ? { by: t.by, via: t.via ?? null } : null })),
    ...[...b.agents.values()].filter((a) => a.ref === x.id && a.by === 'engine').map((a) => ({ n: a.n, hand: null })),
    ...(x.stands ?? []).map((s) => ({ n: s.n, back: true })),
  ].sort((p, q) => p.n - q.n);
  let holder = x.by !== 'engine' ? { by: x.by, via: x.via ?? null } : null;
  let carried = holder;
  for (const step of steps) {
    if (step.n < x.n) continue;
    if (step.back) holder = carried;
    else {
      holder = step.hand;
      if (step.hand) carried = step.hand;
    }
  }
  return holder;
}

export function handHeld(b, x, nowMs = clockMs()) {
  if ((x.state !== 'open' && x.state !== 'back') || !handHolder(b, x)) return false;
  return !isStale(b, x, nowMs);
}

export function holderName(b, x) {
  const h = handHolder(b, x);
  return h ? sessionName(h.by, h.via) : null;
}

export function sessionName(by, via) {
  return by === 'owner' ? via ?? 'lead' : by;
}

export function handedOut(b) {
  return b.openBatches().filter((x) => handHeld(b, x));
}

export function handHeldText(b, x) {
  return `the worker ${handHolder(b, x)?.by ?? x.by} handed it to by hand, until it reports or goes stale (${b.config.get('stale')} min with no commit or event)${x.carrier ? `; ${x.carrier.name} carries it` : ''}`;
}

export function consoleMoves(ctx, t) {
  const b = ctx.board();
  const { m } = ctx;
  const moves = [missingMove(ctx, t), thingMove(ctx, t)].filter(Boolean);
  if (t.kind === 'markers') {
    const out = leftoverMove(b, t.batch);
    moves.push({ text: `B${t.batch.no}: when they are leftovers, ${out.kind === 'takeover' ? 'a fresh worker takes it over' : 'no takeover is left: cancel it'}`, cmd: `${m} ${out.args}` });
  }
  return moves;
}

const DOCUMENT_COLUMNS = ['ideas', 'ready', 'owner'];

// the act of an answer that is still to be done
function actMove(ctx, q) {
  const b = ctx.board();
  const a = q.answer;
  const words = `--words ${JSON.stringify(cut(String(a.words ?? a.text), 120))}`;
  if (!a.pick) {
    const doing = q.acts.map((x, i) => (x ? `option ${i + 1} ${actText(b, x)}` : null)).filter(Boolean).join(', ');
    return { text: `Q${q.no} was answered in his own words, and its options carry acts: an answer to act on ("${cut(a.text, 60)}"; ${doing})`, cmd: `${ctx.m} answer Q${q.no} --pick <n>|none ${words}` };
  }
  const act = q.acts[a.pick - 1];
  const how = a.act === 'refused' ? `${actDoing(b, act)} was not done: ${cut(a.refused ?? '', 100)}` : `nothing says that it was carried out: ${actDoing(b, act)}`;
  return { text: `Q${q.no} was answered with option ${a.pick}, and ${how}`, cmd: `${ctx.m} answer Q${q.no} --pick ${a.pick}|none ${words}` };
}

// one move for each thing that is left to do about a question (leftToDo in about.mjs), by its name; null: another place of `next` tells it, which the comment names
const LEFT = {
  read: (ctx, q) => readMove(ctx, q),
  // where `next` gives the answers whole, it names there those that did not fit; with no lead thread that is how they are heard (heardBy in watch.mjs)
  hear: (ctx, q, { hears }) => (leadThread(ctx) && !hears ? { text: `Q${q.no} was answered${personAt(q.answer) ? ` by ${personAt(q.answer).name}` : ''}, and the lead has not taken the answer: "${cut(q.answer.text, 80)}"`, cmd: `${ctx.m} show Q${q.no}`, thread: true } : null),
  act: (ctx, q) => ({ ...actMove(ctx, q), owner: true }),
  // the tick that waits has this move among its own (consoleMoves)
  tick: (ctx, q, { told }) => (told.has(q) ? null : missingMove(ctx, { kind: 'tick', tag: q.series, cards: ctx.board().cardsOf(q.card ? [q.card] : []), about: q.series ? ctx.board().tagCards(q.series) : [], answer: q })),
  undo: (ctx, q) => ({ text: `Q${q.no} was answered against the default the work went on with ("${cut(q.answer.text, 60)}"): file what must be undone, or say that nothing is (${ctx.m} answer Q${q.no} --pick none)`, cmd: `${ctx.m} ${changesProduct(ctx.board()) ? 'add --under <requirement>.<n>' : 'add … --kind defect'} --from Q${q.no}` }),
  // only the machine that has the batch sees its pull request
  remark(ctx, q) {
    const batch = ctx.board().batches.get(q.remark.batch);
    if (!batch) return null;
    const how = q.answer ? `was answered in Q${q.no} ("${cut(q.answer.text, 60)}")` : `was asked about in Q${q.no}, which is withdrawn`;
    return { text: `the pull request of B${batch.no} is open and holds a remark that ${how}: see that it is answered there, ${q.remark.url}`, cmd: `${ctx.m} show B${batch.no}`, thread: true };
  },
};

function readMove(ctx, x) {
  const words = unreadWords(ctx.board(), x);
  return { text: `${saidLine(ctx.board(), x, words)}: record how they read, and until then nothing it decides goes on`, cmd: readingCmd(ctx, x, words) };
}

function leftMoves(ctx, add, hears) {
  const b = ctx.board();
  const told = new Set(consoleThings(ctx).filter((t) => t.kind === 'tick').map((t) => t.answer));
  for (const q of b.questions.values()) {
    if (!q.answer && !unreadWords(b, q) && !b.withdrawnOf(q)) continue;
    for (const name of leftToDo(b, q)) {
      const move = LEFT[name](ctx, q, { told, hears });
      if (move) add(move.text, move.cmd, { engine: false, ...(move.owner ? { owner: true } : {}), ...(move.thread ? { thread: true } : {}) });
    }
  }
  for (const x of unreadThings(b)) {
    const { text, cmd } = readMove(ctx, x);
    add(text, cmd, { engine: false });
  }
}

export function computeMoves(ctx, { engineOn, hears = false } = {}) {
  const b = ctx.board();
  const m = ctx.m;
  const moves = [];
  const add = (text, cmd, opts = {}) => moves.push({ text, cmd, ...opts });

  // the hub sends the watch's events to the lead's thread: with none set, nothing that waits for the lead reaches it
  if (!leadThread(ctx)) add('this board has no lead thread, so the watch\'s events reach no session: set the T3 thread of the session that leads the board', ctx.cmd('watch thread here'), { engine: false, thread: true });
  leftMoves(ctx, add, hears);
  for (const c of b.cards.values()) {
    if (!DOCUMENT_COLUMNS.includes(b.column(c))) continue;
    const stale = b.staleDecisions(c);
    if (stale.length) add(staleDocumentText(c, stale), `${m} show ${c.no}`, { engine: false });
  }
  for (const r of b.cards.values()) if (r.demoted?.text && !r.accepted && !r.mark) add(`requirement ${r.no} waits for him again: its text changed while he said yes to an earlier one`, `${m} show ${r.no}`, { owner: true, engine: false });
  for (const r of [...b.cardsIn('agreed'), ...b.cardsIn('delivered')]) {
    const st = b.requirementState(r);
    if (st.changed) add(`requirement ${r.no} changed since agreed: its cards not started wait until the owner agrees it again`, `${m} show ${r.no}`, { owner: true, engine: false });
    if (!st.changed) for (const x of st.own.items.filter((y) => y.earlier)) add(`the text of [run] ${x.index + 1} of requirement ${r.no} changed, and ${earlierText(x.earlier)}, named on its earlier text, proves it no longer: name a result on the text as it reads now, the same one with why it still covers it (--why "…") or a new one`, renameMove(m, r, x.index), { engine: false });
  }
  for (const r of b.cards.values()) {
    const above = b.staleAbove(r);
    if (above.length && b.suspended(r)) add(`requirement ${r.no} is stale, agreed under the earlier text of ${above.map((x) => `requirement ${x.no}`).join(', ')}: suspended until it is agreed again, rewritten or pruned`, `${m} show ${r.no}`, { owner: true, engine: false });
  }
  for (const ch of b.pendingChanges().filter((x) => !b.laterOf(`change:${x.id}`))) {
    if (b.overtaken(ch)) {
      add(`C${ch.no} cannot be applied, the rule it would change has ended since: ${cut(ch.summary, 100)}`, `${m} change drop C${ch.no} --why "…"`, { engine: false });
      continue;
    }
    const left = unanswered(b, ch).length;
    if (ch.held) add(`C${ch.no} waits for its account: ${cut(ch.summary, 100)}; ${plural(left, 'candidate')} unanswered, and the owner's words it was filed with agree it once each is answered`, `${m} show C${ch.no}`, { engine: false });
    else add(`C${ch.no} waits: ${cut(ch.summary, 100)}; ${left ? `its account leaves ${plural(left, 'candidate')} unanswered, written before he is asked; then ` : ''}it is the owner's: one question to him`, `${m} show C${ch.no}`, { owner: true, engine: false });
  }
  for (const p of b.pendingPrunings().filter((x) => !b.laterOf(`pruning:${x.id}`))) add(`X${p.no} waits: proposed prune of ${cut(p.what, 100)}; it is the owner's: one question to him`, `${m} show X${p.no}`, { owner: true, engine: false });
  for (const x of b.openBatches()) {
    if (x.state !== 'back' || ctx.awayBatch(x)) continue;
    if (b.markersWaiting(x)) continue;
    const wait = b.answerWait(x);
    if (wait) {
      add(`B${x.no} waits: ${backReason(b, x)}; its worker continues in the same checkout after the answer`, `${m} show Q${wait.question.no}`, { engine: true });
      continue;
    }
    const after = b.cardWait(x);
    if (after) {
      add(`B${x.no} waits: ${backReason(b, x)}; its worker continues in the same checkout once it is`, `${m} show ${after.on.no}`, { engine: true });
      continue;
    }
    const lack = ctx.lacks(b.cardsOf(x.active));
    if (lack.length) {
      add(`B${x.no} came back: ${backReason(b, x)}; it waits for a machine that reaches ${lack.join(' and ')}`, `${m} show B${x.no}`, { engine: false });
      continue;
    }
    const used = b.attemptsUsed(x) >= b.config.get('attempts');
    const held = handHeld(b, x);
    const shut = !used && !held ? b.shut(b.cardsOf(x.active)) : null;
    if (shut) {
      add(`B${x.no} came back: ${backReason(b, x)}; it waits for ${shutText(shut, { whose: "its cards'" })}`, `${m} show B${x.no}`, { engine: false });
      continue;
    }
    // one the engine starts no worker on is the lead's to decide, among the matters below
    if (used && escalationWhy(ctx, b, x)) continue;
    if (used && x.takeovers.length >= b.config.get('takeovers')) add(`B${x.no} came back ${plural(x.backs, 'time')} after ${plural(x.takeovers.length, 'takeover')}: ${backReason(b, x)}; the lead decides`, `${m} cancel B${x.no} --why "…"`, { engine: false });
    else if (used) add(`B${x.no} came back ${plural(x.backs, 'time')}: ${backReason(b, x)}`, `${m} takeover B${x.no} --worker <name>${held ? ' --hand' : ''} --why "…"`, { engine: !held });
    else add(`B${x.no} came back: ${backReason(b, x)}${held ? `; it stays with the session ${holderName(b, x)}: its worker fixes it and reports again` : ''}`, `${m} show B${x.no}`, { engine: !held });
  }
  const reviewer = !!b.config.get('runner.reviewer.cmd');
  for (const x of b.openBatches()) {
    const away = ctx.awayBatch(x);
    if (x.state !== 'reported' || (away && !(b.inPr(x) && !b.needsReview(x)))) continue;
    if (b.needsReview(x)) {
      const open = b.openReview(x);
      if (ctx.noCheckout(x.repo) && askedAbout(b, b.cardsOf(x.active))) continue;
      if (ctx.noCheckout(x.repo)) add(`B${x.no} ${open ? `is in review ${b.label(open)}` : 'is reported and needs a review'}: no checkout of ${x.repo} here`, `${m} repo add ${x.repo} <its folder>`, { engine: false });
      else if (open && reviewStalled(b, open)) continue;
      else if (reviewShut(b, x, open)) add(`B${x.no} ${open ? `is in review ${b.label(open)}` : 'is reported and needs a review'}; it waits for ${shutText(reviewShut(b, x, open), { whose: "its cards'" })}`, `${m} show B${x.no}`, { engine: false });
      else if (open) add(`B${x.no} is in review ${b.label(open)}`, `${m} brief V${open.no}`, { engine: reviewer && open.opener === 'engine' });
      else add(`B${x.no} is reported and needs a review before it lands`, `${m} review B${x.no}`, { engine: reviewer });
    } else if (b.batchHold(x)) {
      add(`B${x.no} ${heldText(ctx, x)}`, `${m} show Q${b.batchHold(x).question.no}`, { engine: true });
    } else if (prText(b, x)) {
      const visited = !!b.config.get('runner.worker.cmd') && !x.here && !away;
      const silent = clockSilent(b, x);
      if (b.mergeWaitsOnOwner(x)) add(`B${x.no} can be merged, ${lookWho(b.lastLook(x))}: ${x.pr.url}; the owner merges it`, `${m} land B${x.no}`, { owner: true, engine: visited && !silent });
      else if (silent) add(`B${x.no} is ${prText(b, x)}; no visit comes on the clock: only a card joining it or a platform wake brings the next one`, `${m} show B${x.no}`, { engine: false });
      else add(`B${x.no} is ${prText(b, x)}`, x.pr ? `${m} land B${x.no}` : `${m} pr B${x.no} <address>`, { engine: visited });
      const blind = blindSince(b, x);
      if (blind) add(`B${x.no}: ${blindText(blind)}; the owner looks at the command in pr.status`, `${m} pr B${x.no} --look`, { owner: true, engine: false });
    } else if (x.busy?.kind === 'hook' && x.busy.n > (x.reports[x.reports.length - 1]?.n ?? 0)) add(`B${x.no} waits: the repository's commit hook refused its landing: ${cut(x.busy.detail ?? '', 200)}`, `${m} land B${x.no}`, { owner: true, engine: false });
    else if (x.busy?.kind === 'refused' && x.busy.n > (x.reports[x.reports.length - 1]?.n ?? 0)) add(`B${x.no} waits: git refused its landing merge with no file in conflict: ${cut(x.busy.detail ?? '', 200)}`, `${m} land B${x.no}`, { engine: false });
    else if (x.busy && x.busy.n > (x.reports[x.reports.length - 1]?.n ?? 0)) add(`B${x.no} waits: uncommitted changes in the checkout of ${b.branchOf(x.repo ?? null)} block its landing`, `${m} land B${x.no}`, { engine: false });
    else if (landsAfter(ctx, x)) add(`B${x.no} ${heldText(ctx, x)}`, `${m} show B${landsAfter(ctx, x).batch.no}`, { engine: true });
    else if (x.own) add(`B${x.no} is reported and finishes by its report`, `${m} land B${x.no}`, { engine: true });
    else add(`B${x.no} is reported and ready to land`, `${m} land B${x.no}`, { engine: b.config.get('land.auto') && !b.deliversPr(x.repo ?? null) });
  }
  for (const x of b.batches.values()) {
    if (x.state === 'landed' && x.reverting && !x.reverting.branch) add(`the push of B${x.no}'s revert got no answer, so nobody knows yet whether it went in`, `${m} revert B${x.no}`, { engine: false });
    else if (x.state === 'landed' && x.reverting) add(`B${x.no}'s revert waits for its pull request on ${x.reverting.branch}; its cards stay landed until the target holds it`, `${m} revert B${x.no}`, { engine: false });
  }
  // what only the lead decides, the same matters the watch sends to its thread: a thing of 7.3 with its own moves, the rest as the watch says it; a wait other than a card's is told by its own move above
  for (const t of consoleThings(ctx)) {
    for (const x of consoleMoves(ctx, t)) add(x.text, x.cmd, { engine: false, settle: t.kind });
  }
  for (const x of leadMatters(ctx)) if (!THINGS.includes(x.kind) && (x.kind !== 'wait' || isCardWait(x.wait))) add(x.line, x.cmd, { engine: false, settle: x.kind });
  for (const r of b.runs.values()) {
    if (!r.detached || r.state === 'running' || r.state === 'gap' || r.state === 'cut') continue;
    const later = [...b.runs.values()].some((o) => o.n > r.n && o.check === r.check && o.commit === r.commit);
    if (later) continue;
    if (r.state === 'lost' || r.exit !== 0) add(`R${r.no} ${r.check} ${r.state === 'lost' ? 'was lost' : notRunOf(r) ? `not run, ${notRunReason(r)}` : 'ended RED'} (detached)`, `${m} log R${r.no}`, { engine: false });
  }
  for (const x of b.openBatches().filter((y) => b.orphanOf(y))) {
    const lower = b.orphanOf(x);
    add(`B${x.no} stands on B${lower.no}, which was ${lower.state}, and holds its work: cancel it so its cards start again from the target`, `${m} cancel B${x.no} --why "B${lower.no}, which it stood on, was ${lower.state}"`, { engine: false });
  }
  for (const x of staleBatches(b).filter((y) => !ctx.awayBatch(y))) {
    const hand = handHolder(b, x);
    // one handed out by hand is the lead's to decide, among the matters above
    if (hand && escalationWhy(ctx, b, x)) continue;
    if (workGone(ctx, x)) add(`B${x.no} is stale, and ${workGoneText(x)}: no worker can take it over; cancel it, and its cards go back to Ready`, workGoneMove(ctx, x), { engine: false });
    else if (hand) add(`B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min; it was handed out by hand${x.carrier ? ` to ${x.carrier.name}` : ''}, so the engine starts no worker of its own on it until the lead takes it over`, `${m} takeover B${x.no} --worker <name> --why "…"`, { engine: false });
    else add(`B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min`, `${m} takeover B${x.no} --worker <name> --why "…"`, { engine: true });
  }
  for (const repo of b.debtRepos()) {
    const d = b.debt(repo);
    const open = [...b.reviews.values()].some((r) => r.kind === 'debt' && !r.verdict && b.sameRepo(r.repo, repo));
    const other = b.otherRepo(repo);
    const cmd = ctx.cmd(debtReviewCall(b, repo));
    if (open) continue;
    const overdueLooks = b.looksOverdue(d);
    if (ctx.noCheckout(repo) && (b.debtDue(d) || (d.cards && debtStill(b, repo)))) {
      if (!askedAbout(b, [...d.looks, ...d.batches.flatMap((x) => b.cardsOf(x.active))])) add(`the debt of ${plural(d.cards, 'card')} in ${repo} waits for a review: no checkout of ${repo} here`, `${m} repo add ${repo} <its folder>`, { engine: false });
      continue;
    }
    if (b.debtOver(d)) add(`review debt is over the threshold${other ? ` in ${other}` : ''}: ${plural(d.cards, 'card')}, ${plural(d.lines, 'line')}`, cmd, { engine: reviewer });
    else if (overdueLooks.length) add(`${plural(overdueLooks.length, 'card')} ${overdueLooks.length > 1 ? 'have' : 'has'} waited for a look longer than ${b.config.get('checkpoint.look')} min${other ? ` in ${other}` : ''}: review the debt`, cmd, { engine: reviewer });
    else if (d.cards && debtStill(b, repo)) add(`nothing else moves and the debt holds ${plural(d.cards, 'card')}${other ? ` in ${other}` : ''}: review it so the board can finish`, cmd, { engine: reviewer });
  }
  for (const check of unnamedChecks(b)) add(`no criterion of an agreed requirement names the result of check ${check} itself`, nameCheckCmd(ctx, check), { engine: false });
  const unshaped = b.cardsIn('ready').filter((c) => b.unshaped(c));
  for (const c of b.cardsIn('checking').filter((x) => b.closedByLead(x) && !b.itemsToGo(x).length)) add(`card ${c.no} is reported and names no criterion: read its report and close it`, `${m} done ${c.no} --note "…"`, { engine: false });
  // no call takes a card in: what waits in Ideas for a word that is not the owner's waits for the session that leads the board
  // an idea is taken in only by his words, so one without a plain line waits for the line that lets him read it; a finding is his alone
  // a rule made after a matter was filed takes it off the owner's list and lets nothing in by itself
  const ruled = b.cardsIn('ideas').filter((c) => filedMatter(b, c) && matterRule(b, c)).sort(byRank);
  if (ruled.length) add(`a rule of the owner's selects ${plural(ruled.length, 'matter')} filed before it, and ${ruled.length > 1 ? 'they wait' : 'it waits'} to be taken in: ${ruled.slice(0, 6).map((c) => c.no).join(' ')}${ruled.length > 6 ? ' …' : ''}`, `${m} accept ${ruled.map((c) => c.no).join(' ')}`, { engine: false });
  const unsaid = b.cardsIn('ideas').filter((c) => !ruled.includes(c)).filter((c) => !c.finding && (!c.plain || b.aboutCommissioned(c)) && !b.holdsOn(c).length).sort(byRank);
  const his = unsaid.filter((c) => (c.kind === 'idea' && !b.namesAgreed(c)) || isProposal(c) || isMatter(c));
  const rest = unsaid.filter((c) => !his.includes(c));
  const ideas = rest.filter((c) => !ideaStep(b, c).held);
  for (const c of rest.filter((x) => !ideas.includes(x))) add(`card ${c.no} in Ideas waits for the session that leads the board: no agreed requirement stands behind it`, `${m} ${ideaStep(b, c).args}`, { engine: false });
  if (ideas.length) add(`${plural(ideas.length, 'card')} in Ideas wait${ideas.length > 1 ? '' : 's'} for the word of the session that leads the board or the owner's: ${ideas.slice(0, 6).map((c) => c.no).join(' ')}${ideas.length > 6 ? ' …' : ''}`, `${m} accept ${ideas[0].no} --note "…"`, { engine: false });
  if (his.length) add(`${plural(his.length, 'idea')} in Ideas ${his.length > 1 ? 'have' : 'has'} no plain line, and only the owner's words take ${his.length > 1 ? 'them' : 'it'} in: give ${his.length > 1 ? 'each' : 'it'} one so that he can read ${his.length > 1 ? 'them' : 'it'}: ${his.slice(0, 6).map((c) => c.no).join(' ')}${his.length > 6 ? ' …' : ''}`, `${m} edit ${his[0].no} --plain "…"`, { engine: false });
  // no agent writes what done means: a card with no criterion waits for the lead, whether the engine runs or not
  if (unshaped.length) add(`${unshaped.length} ready card${unshaped.length > 1 ? 's have' : ' has'} no criterion and wait${unshaped.length > 1 ? '' : 's'} for the lead, who writes what done means: ${unshaped.slice(0, 6).map((c) => c.no).join(' ')}`, `${m} edit ${unshaped[0].no} ${unshaped[0].brings ? '--under <requirement>.<n>' : '--c "…"'} --class … --area …`, { engine: false });
  for (const h of b.outsideHolds()) {
    const tags = [...new Set([...h.card.tags, ...h.tags])];
    add(`card ${h.card.no} holds card${h.held.length > 1 ? 's' : ''} ${h.held.map((c) => c.no).join(' ')} under the engine's tags, while it is outside them: the engine takes neither`, `${m} edit ${h.card.no} --tag ${tags.join(' --tag ')}${h.card.accepted ? ' --words "<the owner\'s exact words>"' : ''}`, { owner: !!h.card.accepted, engine: false });
  }
  const all = offeredProposals(ctx);
  const kept = all.filter((x) => ctx.keepsHere(x.cards));
  for (const repo of new Set(kept.map((x) => b.repoKey(x.repo)))) {
    const nos = kept.filter((x) => b.repoKey(x.repo) === repo).flatMap((x) => x.cards.map((c) => c.no));
    const name = repo || b.product;
    add(`card${nos.length > 1 ? 's' : ''} ${nos.slice(0, 6).join(' ')}${nos.length > 6 ? ' …' : ''} stay${nos.length > 1 ? '' : 's'} in Ready: ${name} keeps its landings on one machine (deliver local), and the machines of this board share their code; the owner says whether work goes straight onto the branch of the remote (push) or through pull requests (pr)`, `${m} set deliver.${name} <push or pr> --words "…"`, { owner: true, engine: false });
  }
  const offered = all.filter((x) => !kept.includes(x));
  for (const p of offered.filter((x) => !ctx.noCheckout(x.repo) && ctx.lacks(x.cards).length)) {
    const nos = p.cards.map((c) => c.no).join(' ');
    const lack = ctx.lacks(p.cards);
    add(`card${p.cards.length > 1 ? 's' : ''} ${nos} stay${p.cards.length > 1 ? '' : 's'} in Ready: ${p.cards.length > 1 ? 'they need' : 'it needs'} ${lack.join(' and ')}, which this machine cannot reach`, `${m} reach ${lack.join(' ')}   (only where this machine reaches ${lack.length > 1 ? 'them' : 'it'})`, { engine: false });
  }
  for (const p of offered.filter((x) => x.shut && !ctx.noCheckout(x.repo) && !ctx.lacks(x.cards).length)) {
    const many = p.cards.length > 1;
    const ws = p.shut.windows;
    add(`card${many ? 's' : ''} ${p.cards.map((c) => c.no).join(' ')} stay${many ? '' : 's'} in Ready${p.shut.opens ? ` until ${p.shut.opens}` : ''}: ${many ? 'their' : 'its'} window${ws.length > 1 ? 's are' : ' is'} ${windowsText(ws)}`, `${m} show ${p.cards[0].no}`, { engine: false });
  }
  const slots = b.dispatchSlots();
  const startable = offered.filter((x) => !x.shut && !ctx.noCheckout(x.repo) && !ctx.lacks(x.cards).length);
  const held = startable.slice(slots).flatMap((p) => p.cards.map((c) => c.no));
  const inPrs = b.openBatches().filter((x) => b.prWaits(x));
  if (held.length && b.deliversAnyPr() && inPrs.length >= b.config.get('pr.open')) {
    add(`card${held.length > 1 ? 's' : ''} ${held.slice(0, 6).join(' ')}${held.length > 6 ? ' …' : ''} stay${held.length > 1 ? '' : 's'} in Ready: ${plural(inPrs.length, 'pull request')} ${inPrs.length > 1 ? 'wait' : 'waits'} to be merged (${inPrs.map((x) => `B${x.no}`).join(' ')}) and pr.open is ${b.config.get('pr.open')}: nothing new starts until one lands`, `${m} owner`, { owner: true, engine: false });
  } else if (held.length && b.config.get('wip') === 0) {
    add(`card${held.length > 1 ? 's' : ''} ${held.slice(0, 6).join(' ')}${held.length > 6 ? ' …' : ''} stay${held.length > 1 ? '' : 's'} in Ready: wip is 0: nothing starts until the owner raises it`, `${m} set wip <n> --words "…"`, { owner: true, engine: false });
  } else if (held.length && !slots && b.slotBatches().length >= b.config.get('wip')) {
    const busy = b.slotBatches();
    add(`card${held.length > 1 ? 's' : ''} ${held.slice(0, 6).join(' ')}${held.length > 6 ? ' …' : ''} stay${held.length > 1 ? '' : 's'} in Ready: ${plural(busy.length, 'batch', 'batches')} ${busy.length === 1 ? 'is' : 'are'} open (${busy.map((x) => `B${x.no}`).join(' ')}) and wip is ${b.config.get('wip')}: nothing new starts until ${busy.length === 1 ? 'it' : 'one of them'} ${busy.some((x) => b.deliversPr(x.repo ?? null)) ? 'waits in its pull request' : 'lands'}`, `${m} list batches`, { engine: false });
  }
  for (const p of startable.slice(0, slots)) {
    const nos = p.cards.map((c) => c.no).join(' ');
    const what = `${p.cards.length} ready card${p.cards.length > 1 ? 's' : ''}${p.critical ? ' (critical)' : ''}`;
    add(p.area ? `${what} in area ${p.area}${b.otherRepo(p.repo) ? ` of ${p.repo}` : ''}` : `${what}, no area: collisions are not checked`, `${m} dispatch ${nos}`, { engine: true });
  }
  const numberer = b.numbering;
  const waiting = b.mode === 'shared' ? [...b.cards.values()].filter((c) => typeof c.no === 'string') : [];
  if (waiting.length && numberer && numberer.writer === writerId(ctx.root)) add(`card${waiting.length > 1 ? 's' : ''} ${waiting.map((c) => c.no).join(' ')} filed in another clone wait${waiting.length > 1 ? '' : 's'} for a number`, `${m} renumber`, { engine: true });
  for (const t of b.secondBatches()) add(secondText(t), `${m} cancel B${t.open.at(-1).no} --why "…"`, { engine: false });
  if (b.dups.length) add(`${b.dups.length} duplicate number${b.dups.length > 1 ? 's' : ''} from two writers`, `${m} renumber`, { engine: false });
  if (engineOn) return moves.filter((x) => !x.engine);
  return moves;
}

const NAMED_NOUNS = { B: ['batch', 'batches'], Q: ['question', 'questions'], card: ['card', 'cards'] };

// the numbers that name a card, batch or question are masked, so moves that differ only in them print as one line; a count or an option stays, so moves that differ in it do not
function namedShape(s, named, command) {
  const masked = s.replace(/\b([BQ])(\d+)\b/g, (_, k, no) => {
    named.push({ kind: k, no: Number(no) });
    return `${k}…`;
  });
  const numbers = command ? /\b(show|edit|accept|dispatch)((?: \d+)+)/g : /\b(cards?|requirements?)((?: \d+)+)/g;
  return masked.replace(numbers, (_, word, list) => {
    const nos = list.trim().split(' ');
    for (const no of nos) named.push({ kind: 'card', no: Number(no) });
    return `${word}${' …'.repeat(nos.length)}`;
  });
}

const listedNos = (named) => [...new Set(named.map((x) => x.no))].sort((a, b) => a - b).join(' ');

// moves that differ only in the card, batch or question they name print as one line: what they say, how many, and the command that lists exactly those items
export function groupMoves(ctx, moves) {
  const entries = [];
  const byShape = new Map();
  for (const move of moves) {
    const named = [];
    const text = namedShape(move.text, named, false);
    const cmd = namedShape(move.cmd ?? '', named, true);
    const kinds = new Set(named.map((x) => x.kind));
    const kind = kinds.size === 1 ? [...kinds][0] : null;
    const shape = kind ? JSON.stringify([text, cmd, move.owner ?? null, move.engine ?? null, move.thread ?? null, move.settle ?? null]) : null;
    const entry = shape ? byShape.get(shape) : null;
    if (entry) {
      entry.count += 1;
      entry.named.push(...named);
    } else {
      const made = { move, kind, text, count: 1, named };
      entries.push(made);
      if (shape) byShape.set(shape, made);
    }
  }
  return entries.map(({ move, kind, text, count, named }) => (count === 1
    ? { ...move, count }
    : { ...move, text: `${text} · ${plural(count, ...NAMED_NOUNS[kind])}`, cmd: ctx.cmd(`list ${NAMED_NOUNS[kind][1]} ${listedNos(named)}`), count }));
}

// a review that waits for its cards' window: none is opened and no reviewer started on it until the window opens; an agent at work on it goes on
function reviewShut(b, x, open) {
  if (open && (liveAgent(b, open.id) || !engineStarts(b, open))) return null;
  return b.shut(b.cardsOf(x.active));
}

export function dupWarning(b, m) {
  if (!b.dups.length) return null;
  return `warning: duplicate numbers ${b.dups.map((d) => b.label(d)).join(', ')} from two writers: ${m} renumber`;
}
