import fs from 'node:fs';
import path from 'node:path';
import { byRank, twinText, twinToCancel, staleDocumentText } from './state.mjs';
import { askCommand } from './asked.mjs';
import { actDoing, actText } from './optacts.mjs';
import { actInPlace } from './inplace.mjs';
import { numberingWriter, splitId } from './ids.mjs';
import { writerId } from './store.mjs';
import { pidAlive, cut, plural } from './util.mjs';
import { CUT_OFF } from './runs.mjs';
import { pickKey } from './agents.mjs';
import { runnerOf } from './runners.mjs';
import { commitInfo, uncommittedPaths } from './git.mjs';
import { reviewStalled, stallText, leadStarts, engineStarts } from './engine.mjs';
import { landsAfter, turnText } from './turns.mjs';
import { cardWaits, unshownWaits } from './waits.mjs';
import { driftEntries } from './drift.mjs';
import { lookWho, blindSince, blindText } from './care.mjs';
import { consoleThings, missingMove, thingMove } from './settle.mjs';
import { clockMs } from './clock.mjs';
import { unanswered } from './account.mjs';
import { keepable } from './changes.mjs';
import { shutText, windowsText } from './windows.mjs';

export function proposals(b, { every = false, lacks = () => [] } = {}) {
  const max = b.config.get('batch.max');
  const slots = b.dispatchSlots();
  const cards = b.cardsIn('ready').filter((c) => !c.carried && b.inEngineTags(c) && !b.dispatchBlockers(c).length && !b.unshaped(c) && !b.needsRepro(c));
  const groups = new Map();
  for (const c of cards.sort(byRank)) {
    const area = c.area ?? null;
    const st = b.stackFor([c]);
    if (st.held || st.deep || st.two) continue;
    const key = `${c.repo ?? ''}\0${area ?? ''}\0${c.class === 'critical' ? 'c' : ''}\0${[...(c.needs ?? [])].sort().join(',')}\0${c.result ?? 'merge'}\0${c.on ?? ''}\0${pickKey(c)}\0${b.windowKey(c)}${b.deliversPr(c.repo ?? null) ? `\0${b.requestOf(c).key}\0${st.on?.id ?? ''}` : ''}`;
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
    const k = `${g.repo ?? ''}\0${g.area ?? ''}`;
    // a group that waits for its window or for a machine that reaches what it needs is passed over: it takes no area from the groups behind it
    const away = lacks(g.cards).length > 0 || !!g.shut;
    if (g.area && taken.has(k) && !away) continue;
    if (!away) taken.add(k);
    out.push(g);
  }
  return every ? out : out.filter((g) => !g.shut).slice(0, slots);
}

export function offeredProposals(ctx, waiting = new Set(unshownWaits(ctx).flatMap((w) => w.cards))) {
  return proposals(ctx.board(), { every: true, lacks: (cs) => ctx.lacks(cs) })
    .map((p) => ({ ...p, cards: p.cards.filter((c) => !waiting.has(c.id)) }))
    .filter((p) => p.cards.length);
}

// nothing else can move: no Ready card in the engine's tags can start
function readyStill(b) {
  return !b.cardsIn('ready').some((c) => b.inEngineTags(c) && !b.blocked(c) && !b.unshaped(c) && !b.needsRepro(c));
}

// a batch that waits on the owner's answer, or only on cards the debt review itself moves, does not hold that review back
function boardStill(b) {
  if (b.openBatches().some((x) => !b.waitsOnOwner(x) && !b.waitsOnDebt(x))) return false;
  return readyStill(b);
}

// when no Ready card can start and one of them waits behind a card this repository's debt holds, the debt is due whatever the batches and thresholds say
export function debtStill(b, repo) {
  if (boardStill(b)) return true;
  return readyStill(b) && b.cardsIn('ready').some((c) => b.inEngineTags(c) && b.blockers(c).some((x) => x.kind === 'after' && (x.card.repo ?? null) === (repo ?? null) && b.debtCard(x.card)));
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
  if (f.kind === 'red') return `landing check red (${b.label(f.run)})`;
  if (f.kind === 'guard') return `a standing probe turned red (${b.label(f.run)})`;
  if (f.kind === 'conflict') return `conflict with ${b.deliversPr(batch.repo ?? null) ? `${b.config.get('deliver.remote')}/${b.branchOf(batch.repo ?? null)}` : b.branchOf(batch.repo ?? null)}${f.detail ? ` in ${f.detail}` : ''}`;
  if (f.kind === 'probe') return `${f.detail ?? 'a probe'} still fails${f.run ? ` (${b.label(f.run)})` : ''}`;
  if (f.kind === 'changes') return `${b.label(f.review)} asked for changes`;
  if (f.kind === 'closed') return `its pull request was closed: ${f.detail}`;
  if (f.kind === 'ruling') return f.detail;
  if (f.kind === 'criteria' || f.kind === 'wording' || f.kind === 'readagain') return f.detail;
  if (f.kind === 'below') return f.detail;
  if (f.kind === 'left') return f.detail;
  if (f.kind === 'question') {
    const w = b.answerWait(batch);
    if (w) return `card ${w.card.no} waits on the answer to Q${w.question.no}`;
    const c = b.cardWait(batch);
    if (c) return `card ${c.card.no} waits for card ${c.on.no} to be done`;
    const s = b.stopWait(batch);
    return s ? `the owner's answer: card ${s.card.no} stopped on the same question again (${s.questions.map((q) => `Q${q.no}`).join(' ')})` : `${f.detail}, and it is answered`;
  }
  if (f.kind === 'changelog') return `it edits ${f.detail ?? 'the changelog'}: the line goes on the card, and the release writes the file`;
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

const seenOn = new WeakMap();

// a board is folded for one command, one page state or one engine round, so what a checkout showed holds for all of its callers
function checkoutSeen(b, dir) {
  let all = seenOn.get(b);
  if (!all) seenOn.set(b, (all = new Map()));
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

export function staleBatches(b, repoDirOf, nowMs = clockMs()) {
  return b.openBatches().filter((x) => isStale(b, x, nowMs));
}

export function byHand(b, x) {
  return x.by !== 'engine' && ![...b.agents.values()].some((a) => a.ref === x.id && a.by === 'engine');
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

export function rewriteMoves(ctx) {
  const b = ctx.board();
  return b.questionsOpen().filter((x) => b.rewriteWhy(x)).map((q) => {
    const held = q.refs.length || q.blocks.length ? [...q.refs, ...b.heldCards(q).map((c) => String(c.no))].join(',') : null;
    const extra = [...(q.card ? ['--card', String(b.cards.get(q.card)?.no)] : []), '--rewrites', `Q${q.no}`];
    if (b.rewriteWhy(q) === 'language') return { shown: !b.toRewrite(q), cards: b.heldCards(q).map((c) => c.no), text: `Q${q.no} is the tool's own question, in English, and the owner's words on this board are in another language: ${b.toRewrite(q) ? 'he does not see it until it is written in his' : 'nobody wrote it in his, so he sees it in English until it is'}`, cmd: askCommand(ctx, rewriteParts(b, q), extra) };
    return { cards: b.heldCards(q).map((c) => c.no), text: `Q${q.no} was asked without its five parts: the owner does not see it until it is rewritten`, cmd: askCommand(ctx, { text: q.text, options: [...(q.default && !q.options.includes(q.default) ? [{ choice: q.default, leads: null }] : []), ...q.options.map((choice, i) => ({ choice, leads: q.leads[i] }))], held }, extra) };
  });
}

export function rewriteParts(b, q) {
  const held = q.refs.length || q.blocks.length ? [...q.refs, ...b.heldCards(q).map((c) => String(c.no))].join(',') : null;
  return {
    text: q.text, context: q.context, options: q.options.map((choice, i) => ({ choice, leads: q.leads[i] })), recommend: q.recommend, because: q.because,
    meanwhile: q.waits === 'option' ? q.meanwhile : null, held: q.waits === 'held' ? held : null, nothing: q.waits === 'nothing' || (q.waits === 'held' && !held),
    look: q.look.map((l) => l.exhibit ?? l.url ?? (l.plan ? `plan:${l.plan}` : l.changes ? 'plan-changes' : null)).filter(Boolean),
  };
}

export function consoleMoves(ctx, t) {
  const b = ctx.board();
  const { m } = ctx;
  if (t.kind === 'stalled') {
    const r = t.review;
    const l = t.open[t.open.length - 1];
    const again = r.kind === 'batch' ? `review ${b.label(r.batch)}` : `review --debt${r.area ? ` --area ${r.area}` : ''}${r.repo ? ` --repo ${r.repo}` : ''}`;
    return [{ text: `${b.label(r)} ${r.kind === 'batch' ? `of ${b.label(r.batch)}` : 'of the debt'} is stalled: ${stallText(b, r)}`, cmd: l ? `${m} show L${l.no}` : `${m} ${again}` }];
  }
  const moves = [missingMove(ctx, t), thingMove(ctx, t)].filter(Boolean);
  if (t.kind === 'markers') {
    const out = leftoverMove(b, t.batch);
    moves.push({ text: `B${t.batch.no}: when they are leftovers, ${out.kind === 'takeover' ? 'a fresh worker takes it over' : 'no takeover is left: cancel it'}`, cmd: `${m} ${out.args}` });
  }
  return moves;
}

const DOCUMENT_COLUMNS = ['ideas', 'considering', 'ready', 'owner'];

export function computeMoves(ctx, { engineOn } = {}) {
  const b = ctx.board();
  const m = ctx.m;
  const moves = [];
  const add = (text, cmd, opts = {}) => moves.push({ text, cmd, ...opts });

  for (const q of b.questions.values()) {
    const read = b.defaultRead(q);
    if (read === 'unread') add(`Q${q.no} was answered in words the tool does not read against its default ("${cut(q.answer.text, 40)}" to "${cut(q.default, 40)}"): read whether they keep it; until then it stays in force`, `${m} answer Q${q.no} --read keeps|against --note "…"`, { engine: false });
    if (read !== 'against' || q.answer.by !== 'owner') continue;
    const filed = [...b.cards.values()].some((c) => c.from === q.id);
    if (!filed) add(`Q${q.no} answered against its default: "${cut(q.answer.text, 40)}"`, `${m} show Q${q.no}`, { owner: true, engine: false });
  }
  for (const q of b.questions.values()) {
    const ans = q.answer;
    if (!ans || !['open', 'refused'].includes(ans.act)) continue;
    const words = `--words ${JSON.stringify(cut(String(ans.words ?? ans.text), 120))}`;
    if (ans.act === 'refused') {
      const act = q.acts[ans.pick - 1];
      if (actInPlace(b, act)) continue;
      add(`Q${q.no} was answered with option ${ans.pick}, and ${actDoing(b, act)} was not done: ${cut(ans.refused ?? '', 100)}`, `${m} answer Q${q.no} --pick ${ans.pick}|none ${words}`, { owner: true, engine: false });
      continue;
    }
    if (!ans.heldThen && q.acts.every((x) => !x || actInPlace(b, x))) continue;
    add(`Q${q.no} was answered in his own words, and its options carry acts: an answer to act on ("${cut(ans.text, 60)}"; ${q.acts.map((x, i) => (x ? `option ${i + 1} ${actText(b, x)}` : null)).filter(Boolean).join(', ')})`, `${m} answer Q${q.no} --pick <n>|none ${words}`, { owner: true, engine: false });
  }
  for (const x of rewriteMoves(ctx)) add(x.text, x.cmd, { engine: false, rewrite: true });
  for (const c of b.cards.values()) {
    if (!DOCUMENT_COLUMNS.includes(b.column(c))) continue;
    const stale = b.staleDecisions(c);
    if (stale.length) add(staleDocumentText(c, stale), `${m} show ${c.no}`, { engine: false });
  }
  for (const r of [...b.cardsIn('agreed'), ...b.cardsIn('delivered')]) {
    const st = b.requirementState(r);
    if (st.changed) add(`requirement ${r.no} changed since agreed: its cards not started wait until the owner agrees it again`, `${m} show ${r.no}`, { owner: true, engine: false });
    for (const c of st.earlier) add(`card ${c.no} was built to the earlier text of requirement ${r.no}: someone confirms it holds to the text as it reads now`, `${m} confirm ${c.no} --note "…"`, { engine: false });
  }
  for (const r of b.cards.values()) {
    const above = b.staleAbove(r);
    if (above.length && b.suspended(r)) add(`requirement ${r.no} is stale, agreed under the earlier text of ${above.map((x) => `requirement ${x.no}`).join(', ')}: suspended until it is agreed again, rewritten or pruned`, `${m} show ${r.no}`, { owner: true, engine: false });
  }
  for (const ch of b.pendingChanges().filter((x) => !b.laterOf(`change:${x.id}`))) {
    const left = unanswered(b, ch).length;
    if (ch.held) add(`C${ch.no} waits for its account: ${cut(ch.summary, 100)}; ${plural(left, 'candidate')} unanswered, and the owner's words it was filed with agree it once each is answered`, `${m} show C${ch.no}`, { engine: false });
    else add(`C${ch.no} waits: ${cut(ch.summary, 100)}; ${left ? `its account leaves ${plural(left, 'candidate')} unanswered, written before he is asked; then ` : ''}${keepable(ch) ? 'the session applies it if it alters nothing the owner gets, else asks him one question' : 'it is the owner\'s: one question to him'}`, `${m} show C${ch.no}`, { owner: true, engine: false });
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
    const stopped = b.stopWait(x);
    if (stopped) {
      const asked = b.questionsOpen().find((q) => q.to === 'owner' && (q.blocks.includes(stopped.card.id) || q.card === stopped.card.id));
      add(`B${x.no} waits for ${backReason(b, x)}; its worker continues in the same checkout after he answers${asked ? ` Q${asked.no}` : ', and nobody has asked him yet'}`, asked ? `${m} show Q${asked.no}` : `${m} ask "<one question>?" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" --blocks ${stopped.card.no}`, asked ? { engine: true } : { engine: false });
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
    if (used && x.takeovers.length >= b.config.get('takeovers')) add(`B${x.no} came back ${plural(x.backs, 'time')} after ${plural(x.takeovers.length, 'takeover')}: ${backReason(b, x)}; the owner decides`, `${m} cancel B${x.no} --why "…"`, { owner: true, engine: false });
    else if (used) add(`B${x.no} came back ${plural(x.backs, 'time')}: ${backReason(b, x)}`, `${m} takeover B${x.no} --worker <name>${held ? ' --hand' : ''} --why "…"`, { engine: !held });
    else add(`B${x.no} came back: ${backReason(b, x)}${held ? `; it stays with the session ${holderName(b, x)}: its worker fixes it and reports again` : ''}`, `${m} show B${x.no}`, { engine: !held });
  }
  const reviewer = !!b.config.get('runner.reviewer.cmd');
  for (const x of b.openBatches()) {
    const away = ctx.awayBatch(x);
    if (x.state !== 'reported' || (away && !(b.inPr(x) && !b.needsReview(x)))) continue;
    if (b.needsReview(x)) {
      const open = b.openReview(x);
      if (ctx.noCheckout(x.repo)) add(`B${x.no} ${open ? `is in review ${b.label(open)}` : 'is reported and needs a review'}: no checkout of ${x.repo} here`, `${m} repo add ${x.repo} <its folder>`, { engine: false });
      else if (open && reviewStalled(b, open)) continue;
      else if (reviewShut(b, x, open)) add(`B${x.no} ${open ? `is in review ${b.label(open)}` : 'is reported and needs a review'}; it waits for ${shutText(reviewShut(b, x, open), { whose: "its cards'" })}`, `${m} show B${x.no}`, { engine: false });
      else if (open) add(`B${x.no} is in review ${b.label(open)}`, `${m} brief V${open.no}`, { engine: reviewer && open.opener === 'engine' });
      else add(`B${x.no} is reported and needs a review before it lands`, `${m} review B${x.no}`, { engine: reviewer });
    } else if (b.batchHold(x)) {
      add(`B${x.no} ${heldText(ctx, x)}`, `${m} show Q${b.batchHold(x).question.no}`, { engine: true });
    } else if (prText(b, x)) {
      const visited = !!b.config.get('runner.worker.cmd') && !x.here && !away;
      if (b.mergeWaitsOnOwner(x)) add(`B${x.no} can be merged, ${lookWho(b.lastLook(x))}: ${x.pr.url}; the owner merges it`, `${m} land B${x.no}`, { owner: true, engine: visited });
      else add(`B${x.no} is ${prText(b, x)}`, x.pr ? `${m} land B${x.no}` : `${m} pr B${x.no} <address>`, { engine: visited });
      const blind = blindSince(b, x);
      if (blind) add(`B${x.no}: ${blindText(blind)}; the owner looks at the command in pr.status`, `${m} pr B${x.no} --look`, { owner: true, engine: false });
    } else if (x.busy?.kind === 'hook' && x.busy.n > (x.reports[x.reports.length - 1]?.n ?? 0)) add(`B${x.no} waits: the repository's commit hook refused its landing: ${cut(x.busy.detail ?? '', 200)}`, `${m} land B${x.no}`, { owner: true, engine: false });
    else if (x.busy && x.busy.n > (x.reports[x.reports.length - 1]?.n ?? 0)) add(`B${x.no} waits: uncommitted changes in the checkout of ${b.branchOf(x.repo ?? null)} block its landing`, `${m} land B${x.no}`, { engine: false });
    else if (landsAfter(ctx, x)) add(`B${x.no} ${heldText(ctx, x)}`, `${m} show B${landsAfter(ctx, x).batch.no}`, { engine: true });
    else if (x.own) add(`B${x.no} is reported and finishes by its report`, `${m} land B${x.no}`, { engine: true });
    else add(`B${x.no} is reported and ready to land`, `${m} land B${x.no}`, { engine: b.config.get('land.auto') && !b.deliversPr(x.repo ?? null) });
  }
  for (const x of b.batches.values()) {
    if (x.state === 'landed' && x.reverting) add(`B${x.no}'s revert waits for its pull request on ${x.reverting.branch}; its cards stay landed until the target holds it`, `${m} revert B${x.no}`, { engine: false });
  }
  for (const t of consoleThings(ctx)) {
    for (const x of consoleMoves(ctx, t)) add(x.text, x.cmd, { engine: !t.console, settle: t.kind });
  }
  for (const l of b.leads.values()) {
    if (l.situation !== 'drift' || l.state !== 'open') continue;
    const review = b.reviews.get(l.ref);
    const taken = b.engine.on && !!b.config.get('runner.worker.cmd') && (!!liveAgent(b, l.id) || leadStarts(b, l.id));
    add(`${b.label(review)} saw drift: "${cut(driftEntries(review)[l.entry - 1]?.question ?? '', 60)}"; ${taken ? 'a lead decides' : 'you decide as the lead'} (L${l.no})`, `${m} brief L${l.no}`, { engine: taken });
  }
  for (const l of b.leads.values()) {
    if (l.situation !== 'doubt' || l.state !== 'open') continue;
    const review = b.reviews.get(l.ref);
    const j = review?.verdict?.flags?.[l.entry - 1];
    const taken = b.engine.on && !!b.config.get('runner.worker.cmd') && (!!liveAgent(b, l.id) || leadStarts(b, l.id));
    add(`${b.label(review)} doubts the change to what protects in ${j?.ref ? b.label(j.ref) : '?'}; ${taken ? 'a lead asks the owner' : 'you ask the owner as the lead'} (L${l.no})`, `${m} brief L${l.no}`, { engine: taken });
  }
  for (const r of b.runs.values()) {
    if (!r.detached || r.state === 'running' || r.state === 'gap' || r.state === 'cut') continue;
    const later = [...b.runs.values()].some((o) => o.n > r.n && o.check === r.check && o.commit === r.commit);
    if (later) continue;
    if (r.state === 'lost' || r.exit !== 0) add(`R${r.no} ${r.check} ${r.state === 'lost' ? 'was lost' : r.exit === CUT_OFF ? 'not run, stopped at its time limit' : 'ended RED'} (detached)`, `${m} log R${r.no}`, { engine: false });
  }
  for (const x of b.openBatches().filter((y) => b.orphanOf(y))) {
    const lower = b.orphanOf(x);
    add(`B${x.no} stands on B${lower.no}, which was ${lower.state}, and holds its work: cancel it so its cards start again from the target`, `${m} cancel B${x.no} --why "B${lower.no}, which it stood on, was ${lower.state}"`, { engine: false });
  }
  for (const x of staleBatches(b).filter((y) => !ctx.awayBatch(y))) {
    const hand = handHolder(b, x);
    if (hand) add(`B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min; it was handed out by hand${x.carrier ? ` to ${x.carrier.name}` : ''}, so the engine starts no worker of its own on it until a lead takes it over`, `${m} takeover B${x.no} --worker <name> --why "…"`, { engine: !!runnerOf(b, 'lead') });
    else add(`B${x.no} is stale: no agent, commit or event for ${b.config.get('stale')} min`, `${m} takeover B${x.no} --worker <name> --why "…"`, { engine: true });
  }
  for (const repo of b.debtRepos()) {
    const d = b.debt(repo);
    const open = [...b.reviews.values()].some((r) => r.kind === 'debt' && !r.verdict && (r.repo ?? null) === repo);
    const cmd = ctx.cmd(`review --debt${repo ? ` --repo ${repo}` : ''}`);
    if (open) continue;
    const overdueLooks = b.looksOverdue(d);
    if (ctx.noCheckout(repo) && (b.debtDue(d) || (d.cards && debtStill(b, repo)))) {
      add(`the debt of ${plural(d.cards, 'card')} in ${repo} waits for a review: no checkout of ${repo} here`, `${m} repo add ${repo} <its folder>`, { engine: false });
      continue;
    }
    if (b.debtOver(d)) add(`review debt is over the threshold${repo ? ` in ${repo}` : ''}: ${plural(d.cards, 'card')}, ${plural(d.lines, 'line')}`, cmd, { engine: reviewer });
    else if (overdueLooks.length) add(`${plural(overdueLooks.length, 'card')} ${overdueLooks.length > 1 ? 'have' : 'has'} waited for a look longer than ${b.config.get('checkpoint.look')} min${repo ? ` in ${repo}` : ''}: review the debt`, cmd, { engine: reviewer });
    else if (d.cards && debtStill(b, repo)) add(`nothing else moves and the debt holds ${plural(d.cards, 'card')}${repo ? ` in ${repo}` : ''}: review it so the board can finish`, cmd, { engine: reviewer });
  }
  const unshaped = b.cardsIn('ready').filter((c) => b.unshaped(c));
  if (unshaped.length) add(`${unshaped.length} ready card${unshaped.length > 1 ? 's have' : ' has'} no criterion: ${unshaped.slice(0, 6).map((c) => c.no).join(' ')}`, `${m} edit ${unshaped[0].no} --c "…" --class … --area …`, { engine: true });
  for (const h of b.outsideHolds()) {
    const tags = [...new Set([...h.card.tags, ...h.tags])];
    add(`card ${h.card.no} holds card${h.held.length > 1 ? 's' : ''} ${h.held.map((c) => c.no).join(' ')} under the engine's tags, while it is outside them: the engine takes neither`, `${m} edit ${h.card.no} --tag ${tags.join(' --tag ')}${h.card.accepted ? ' --words "<the owner\'s exact words>"' : ''}`, { owner: !!h.card.accepted, engine: false });
  }
  const bare = b.cardsIn('ready').filter((c) => b.needsRepro(c));
  if (bare.length) add(`${bare.length} ready defect card${bare.length > 1 ? 's have' : ' has'} nothing a command can run to show its fault: ${bare.slice(0, 6).map((c) => c.no).join(' ')}`, `${m} probe ${bare[0].no} "<a command that fails now>"`);
  const faultWaiting = unshownWaits(ctx);
  const faultCards = faultWaiting.map((w) => b.cards.get(w.ref)).filter((c) => c && !b.needsRepro(c));
  if (faultCards.length) add(`${faultCards.length} ready defect card${faultCards.length > 1 ? 's wait' : ' waits'} for ${faultCards.length > 1 ? 'their' : 'its'} fault to be shown, and no worker is given ${faultCards.length > 1 ? 'them' : 'it'} until a probe shows it: ${faultCards.slice(0, 6).map((c) => c.no).join(' ')}`, `${m} probe ${faultCards[0].no} "<a command that fails on ${b.branchOf(faultCards[0].repo ?? null)} now>"`);
  const offered = offeredProposals(ctx, new Set(faultWaiting.flatMap((w) => w.cards)));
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
    add(p.area ? `${what} in area ${p.area}${p.repo ? ` of ${p.repo}` : ''}` : `${what}, no area: collisions are not checked`, `${m} dispatch ${nos}`, { engine: true });
  }
  for (const w of cardWaits(ctx).filter((x) => x.over)) add(w.line, w.move, { engine: false });
  const numberer = numberingWriter(b.events);
  const waiting = b.mode === 'shared' ? [...b.cards.values()].filter((c) => typeof c.no === 'string') : [];
  if (waiting.length && numberer && numberer.writer === writerId(ctx.root)) add(`card${waiting.length > 1 ? 's' : ''} ${waiting.map((c) => c.no).join(' ')} filed in another clone wait${waiting.length > 1 ? '' : 's'} for a number`, `${m} renumber`, { engine: true });
  for (const t of b.twinBatches()) add(twinText(t), `${m} cancel B${twinToCancel(t).no} --why "…"`, { engine: false });
  if (b.dups.length) add(`${b.dups.length} duplicate number${b.dups.length > 1 ? 's' : ''} from two writers`, `${m} renumber`, { engine: false });
  if (engineOn) return moves.filter((x) => !x.engine);
  return moves;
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
