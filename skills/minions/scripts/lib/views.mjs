
import { aboutOf, answerArgs, cardsAbout, cardsHeld, meanwhileOf, namesNothing, pickOwed } from './about.mjs';
import { runLogFile } from './carried.mjs';
import { readText, quote } from './util.mjs';
import { agentLogPath, goneText, logOf, reportLog, siftLog } from './logs.mjs';
import { outsideTree, hasTree, countsText as outsideCounts, totals as outsideTotals, entryOpenedText, codeUnreadLine } from './outside.mjs';
import { rulelessLines } from './news.mjs';
import { partlyLanded, releasedOver, partlyLine, landedUnbackedWork, splitOutside, olderTrend, commitsReleasedOver, releaseRequirements, requirementStanding, unprovenWork, unprovenLines } from './shipping.mjs';
import { compareNos, parseLabel } from './ids.mjs';
import { syncState, unsyncedLine } from './sync.mjs';
import { treeIndex, homeOf, homeText, homeJson, branchesJson, backed, NOT_BEHIND } from './tree.mjs';
import { wallJson } from './wall.mjs';
import { consoleThings } from './settle.mjs';
import { computeMoves, groupMoves, consoleMoves, proposals, backReason, heldText, prText, liveAgent, checkoutWait, markersHeld, leftoverMove, byHand, handHeld, holderName, sessionName, noOneRefText } from './moves.mjs';
import { holderLine, proofLine } from './waits.mjs';
import { folderHolds, holdText } from './use.mjs';
import { liveState, engineStatus, stopState, budgetUse, handedList, boardLead, proofOf } from './live.mjs';
import { engineDriver, drivenElsewhere } from './engine.mjs';
import { followCiByHand } from './pushes.mjs';
import { health, healthDetail, stats, targetTip, notIntegrated } from './health.mjs';
import { worksInOwnFolder } from './ownfolder.mjs';
import { criterionText } from './input.mjs';
import { farText } from './boards.mjs';
import { runLine, runCommand, verdictWord, notRunOf, notRunReason } from './runs.mjs';
import { testLines, testsJson, namedText as namedTestsText, itemsText, outcomesFor, namedVerdict, speaksFor } from './outcomes.mjs';
import { knownRedLines } from './gates.mjs';
import { whenText } from './config.mjs';
import { runWaitingProbes, cannotLook } from './probes.mjs';
import { cut, cutTail, short, secs, pidAlive, nowIso, Refusal, UsageError, plural, lineDiff, localDay } from './util.mjs';
import { byRank, blockerText, agreedText, isProposal, carriedText, twoCarriers, twoCarriersText, cardsPhrase, guardText, ownTested, changeParts, changeAgreed, changeCards, nobodyBuilds, meetsOf } from './state.mjs';

const DIFF_LINES = 40;
import { reachText, classText, askedTo, requirementText, notToWorker, deliveryJson, acceptCmd } from './cmd-board.mjs';
import { PICK_ROLES, pickText } from './agents.mjs';
import { exhibitAt, partsJson, partsLines, lookLine, scopeLine } from './asked.mjs';
import { lastLine, readMessages, printMessage } from './agentlog.mjs';
import { reviewStalled, stallText } from './engine.mjs';
import { leftCodeLines } from './lines.mjs';
import { showRef, refRows } from './refs.mjs';
import { tagArg, byFamily, familiesOf, familyOf, canonTag, actName, tagEventText, tickedTag, sortTags, tagProgressText } from './tags.mjs';
import { owedLines, openDuties, dutyJson, momentText, itemLine, itemLines, itemJson, onOneLine } from './owed.mjs';
import { creditOut, creditLine, clock } from './credit.mjs';
import { driftOf } from './drift.mjs';
import { waitingByBranch, waitingJson, waitingCount } from './requirements.mjs';
import { placesOf } from './places.mjs';
import { unreadText } from './history.mjs';
import { holds, holdLines, holdJson } from './holds.mjs';
import { deliversPr, freshTarget } from './batches.mjs';
import { isAncestor } from './git.mjs';
import { lookText, lookParts, ageText, mergeByText, mergeByKey, blindSince, blindText, waitsOnPerson, visitPeriod, clockSilent } from './care.mjs';
import { clockMs } from './clock.mjs';
import { waitFor, leadThread, leadSilence } from './watch.mjs';
import { leadMatters } from './matters.mjs';
import { entryLabel } from './flags.mjs';
import { planChanges } from './planchanges.mjs';
import { paceJson } from './pace.mjs';
import { untilText } from './later.mjs';
import { pruningLines, pruningJson, pruningRow, stageText, hangsText, proposalWait, proposalTitle } from './requirements.mjs';
import { changeLines, changeJson, changeRow, touchOf, touchLines, countsText, partText, lackText } from './changes.mjs';
import { unanswered } from './account.mjs';
import { showSource, originLines, originJson, sourceRows } from './sources.mjs';
import { orderedOf, orderedJson } from './ordered.mjs';
import { questionSay, tickSay, ideaSay, taskSay, mergeSay, changeSay, laterSay, lookSay, sayLine, traceSay } from './foryou.mjs';
import { traceAsked, traceLine, traceJson, doorOn, unbacked, firstDayText, isMatter } from './door.mjs';
import { MATTER_PLACE } from './homes.mjs';
import { renameText, earlierOf, earlierText, isNamed } from './rewording.mjs';
import { saidToday } from './filed.mjs';
import { planText, changesText, LEVELS } from './planview.mjs';
import { treeJson } from './worktree.mjs';
import { breaksText, breaksJson } from './breaks.mjs';
import { endText, endedLine } from './reviews.mjs';
import { shownText } from './faultshown.mjs';
import { bringsText, bringsJson } from './bring.mjs';
import { siftedLines, siftedJson, waitingReadings, siftedMark, questionStatsText, unclearMark, strangerStatsText, decidedWithout, decidedWithoutLines, PERIODS, offerLines, offersOf } from './sift.mjs';
import { withinLines, readAtGate, gateLines } from './within.mjs';
import { ideaTold, unbackedIdeaTold, changeTold, changeReach, pruneTold, mergeTold, lookTold, traceTold } from './told.mjs';

export function refCards(b, ref) {
  const batch = b.batches.get(ref);
  if (batch) return b.cardsOf(batch.active.length ? batch.active : batch.cards);
  const review = b.reviews.get(ref);
  if (review) return review.batch ? refCards(b, review.batch) : [...review.covered.flatMap((id) => refCards(b, id)), ...b.cardsOf(review.looks)];
  const lead = b.leads.get(ref);
  if (lead) return lead.ref ? refCards(b, lead.ref) : [];
  const q = b.questions.get(ref);
  if (q) return cardsAbout(b, q);
  return b.cards.has(ref) ? [b.cards.get(ref)] : [];
}

export function cardNos(b, ref) {
  return refCards(b, ref).map((c) => c.no);
}

function roleNames(b) {
  const out = {};
  for (const x of b.batches.values()) if (x.worker) out[x.worker] = 'worker';
  for (const r of b.reviews.values()) if (r.reviewer) out[r.reviewer] = 'reviewer';
  return out;
}

export function groundText(b, d) {
  const reach = b.decisionReach(d);
  if (reach.once) return '';
  const one = (f) => {
    const i = f.indexOf(':');
    const k = f.slice(0, i);
    const v = f.slice(i + 1);
    if (k === 'tag') return `tag ${[...b.tagAncestors(v)].reverse().concat(v).join(' › ')}`;
    if (k === 'card') return `card ${b.cardsOf(v.split(',')).map((c) => c.no).join(' ')}`;
    return `${k} ${v}`;
  };
  const parts = b.clauses(d).map((cl) => cl.map(one).join(' or '));
  return parts.length ? `[${parts.join(' · ')}]` : '';
}

// what closing a tag says of the rules that end with it
export function endedRuleLines(ctx, b, ended) {
  if (!ended.length) return [];
  const out = [`${plural(ended.length, 'rule')} ${ended.length === 1 ? 'ends' : 'end'} with it and no longer ${ended.length === 1 ? 'reaches' : 'reach'} any brief; one that should last moves to an area:`];
  for (const d of ended) {
    out.push(`  ${cut(decisionLine(b, d).replace(/\s+/g, ' '), 200)}`);
    const keep = (d.scope ?? []).filter((f) => !f.startsWith('tag:')).map((f) => ` --scope ${quote(f)}`).join('');
    out.push(`    ${ctx.cmd(`decide ${quote(d.text)} --scope area:<area>${keep} --replaces D${d.no}${d.boundary ? ' --boundary' : ''} --words "<the owner's exact words>"`)}`);
  }
  return out;
}

export function decisionLine(b, d, among = null, { ground: named = true } = {}) {
  const who = d.by === 'owner' ? `owner: "${cut(d.words ?? '', 80)}"` : d.by;
  const ground = named ? groundText(b, d) : '';
  const over = (d.over ?? []).filter((id) => !among || among.has(id)).map((id) => b.label(id));
  const gives = among
    ? [...among].filter((id) => (b.decisions.get(id)?.over ?? []).includes(d.id)).map((id) => b.label(id))
    : (b.decisionInForce(d) ? b.givesWayTo(d) : []).map((x) => b.label(x.id));
  return `D${d.no} (${who})${ground ? ` ${ground}` : ''}${over.length ? ` holds over ${over.join(' ')}` : ''}${gives.length ? ` gives way to ${gives.join(' ')}` : ''}: ${d.text}`;
}

export function requirementRows(b) {
  return [...b.cardsIn('agreed'), ...b.cardsIn('delivered')].map((c) => rowOf(b, c));
}

function rowOf(b, c) {
  const r = b.requirementState(c);
  return { card: c, cut: r.cut, done: r.done.length, seen: r.seen.length, delivered: r.delivered, state: r };
}

export function requirementCounts(b) {
  const rows = requirementRows(b);
  return { nothingCut: rows.filter((x) => !x.cut.length).length, inWork: rows.filter((x) => x.cut.length && !x.delivered).length, delivered: rows.filter((x) => x.delivered).length, total: rows.length };
}

function aboutText(b, d, card) {
  const named = (d.scope ?? []).filter((s) => s.startsWith('card:')).flatMap((s) => s.slice(5).split(','));
  if (named.includes(card.id)) return '';
  const from = b.cardsOf(named.filter((id) => b.lineage(card).has(id))).map((c) => c.no);
  return from.length ? ` (about card ${from.join(' ')}, which it came from)` : '';
}

function onceRulingsAbout(b, card) {
  return [...b.decisions.values()].filter((d) => {
    const subject = d.about ?? d.answers;
    return subject && b.decisionReach(d).once && refCards(b, subject).some((c) => c.id === card.id);
  });
}

function aboutRulings(b, card) {
  const own = b.decisionsAbout(card);
  const seen = new Set(own.map((d) => d.id));
  return [...own, ...onceRulingsAbout(b, card).filter((d) => !seen.has(d.id))];
}

export function decisionsAboutJson(b, card) {
  return aboutRulings(b, card).map((d) => ({ label: `D${d.no}`, text: d.text, by: d.by, words: d.words ?? null, inForce: b.decisionInForce(d), endedBy: d.ended ? b.label(d.ended.by) : null }));
}

export function decisionsAboutLines(b, card) {
  const list = aboutRulings(b, card);
  if (!list.length) return [];
  const inForce = list.filter((d) => b.decisionInForce(d));
  const ended = list.filter((d) => !b.decisionInForce(d));
  return ['decisions about it:', ...[...inForce, ...ended].map((d) => `  ${cut(decisionLine(b, d).replace(/\s+/g, ' '), 200)}${aboutText(b, d, card)}${b.decisionReach(d).once ? ' · reaches nobody (recorded once)' : ''}${b.decisionInForce(d) ? '' : d.ended ? ` · ended by ${b.label(d.ended.by)}` : ' · ended'}`)];
}

export function decidedJson(b) {
  return b.agentDecisionsSince(b.since.n).map((d) => ({ label: `D${d.no}`, text: d.text, by: d.by, at: d.at, scope: b.scopeCardNumbers(d.scope), reach: reachText(b, d), answers: d.answers ? b.label(d.answers) : null, holds: b.heldIfEnded(d.id).length }));
}

export function consoleRules(b) {
  const d = b.decisionsFor('lead', []);
  const lines = (list) => list.sort((x, y) => y.n - x.n).map((x) => `- ${cut(decisionLine(b, x).replace(/\s+/g, ' '), 200)}`);
  return { boundaries: lines(d.boundaries), rules: lines(d.rules) };
}

export function openTagRules(b) {
  const live = b.decisionsInForce().filter((d) => !b.decisionReach(d).once).map((d) => b.decisionReach(d).filters);
  const tags = new Set([...b.seriesTags(), ...live.flat().filter((f) => f.startsWith('tag:')).map((f) => f.slice(4))]);
  return sortTags([...tags]).filter((t) => !b.tagInClosedBranch(t)).map((tag) => ({ tag, count: live.filter((fs) => fs.includes(`tag:${tag}`)).length })).filter((x) => x.count);
}

// a card whose only place in the tree is one the decision model gave, or a hand set before home linked cards
export function placeOnly(b, card) {
  if (card.kind === 'requirement') return false;
  const h = homeOf(b, card);
  return !!h && !backed(h);
}

export function columnCounts(b) {
  const c = { ideas: 0, ready: 0, owner: 0, doing: 0, checking: 0, done: 0, agreed: 0, delivered: 0, parked: 0, dropped: 0 };
  let blocked = 0;
  let unshaped = 0;
  let outside = 0;
  let unbacked = 0;
  for (const card of b.cards.values()) {
    const col = b.column(card);
    c[col]++;
    if (col === 'ready') {
      if (b.blocked(card)) blocked++;
      if (b.unshaped(card)) unshaped++;
      if (b.outsideEngine(card)) outside++;
      if (placeOnly(b, card)) unbacked++;
    }
  }
  return { ...c, blocked, unshaped, outside, unbacked, batches: b.openBatches().length };
}

export function ownTasks(b) {
  return b.cardsIn('owner').filter((c) => !b.laterOf(`task:${c.id}`)).map((c) => ({
    card: c, proposed: !c.accepted, holds: [...b.cards.values()].filter((x) => x.after.includes(c.id) && !b.isDone(x) && x.mark !== 'dropped').sort(compareNos),
  }));
}

export function ownTaskLine(ctx, t) {
  const c = t.card;
  const holds = t.holds.length ? ` · holds ${t.holds.map((x) => x.no).join(' ')}` : '';
  if (t.proposed) return `${c.no} ${c.title} (proposed by ${c.by})${holds}   → take it: ${ctx.m} accept ${c.no} --words "…" · not yours: ${ctx.m} drop ${c.no} --why "…" --words "…"`;
  return `${c.no} ${c.title}${holds}   → when it is done: ${ctx.m} tick ${c.no} --words "…"`;
}

function ownJson(b) {
  return ownTasks(b).map((t) => ({ no: t.card.no, name: String(t.card.no), say: taskSay(String(t.card.no), t.proposed), title: t.card.title, plain: t.card.plain ?? null, why: t.card.why ?? null, proposed: t.proposed, by: t.card.by, since: t.card.at, holds: t.holds.map((x) => x.no), refs: t.card.refs, from: b.cameFrom(t.card).map((x) => x.no), related: b.relatedOf(t.card).map((x) => x.no), place: b.placeOf(t.card) }));
}

export function ownerCounts(b) {
  const qs = b.ownerQuestions();
  const m = merges(b);
  return { own: ownTasks(b).length, questions: qs.length, onDefault: qs.filter((q) => q.default).length, merges: m.count, mergeAreas: m.areas.length, ideas: ownerIdeas(b).length };
}

function laterCandidates(b) {
  const questions = b.questionsOpen().filter((q) => q.to === 'owner').map((q) => ({ kind: 'question', key: `q:${q.id}`, label: `Q${q.no}`, title: q.text, question: q, cards: [], about: [...cardsHeld(b, q).map((c) => c.id), ...(q.card ? [q.card] : [])] }));
  const prs = b.prBatches().filter((x) => b.ownerMerges(x)).map((x) => ({ kind: 'merge', key: `merge:${x.id}`, label: `B${x.no}`, title: `${prTitle(x.pr.url)} ${b.mergeWaitsOnOwner(x) ? 'can be merged' : 'waits to be merged'} (B${x.no})`, cards: x.active }));
  const tasks = b.cardsIn('owner').map((c) => ({ kind: 'task', key: `task:${c.id}`, label: String(c.no), title: c.title, cards: [c.id] }));
  const changes = b.pendingChanges().map((ch) => ({ kind: 'change', key: `change:${ch.id}`, label: `C${ch.no}`, title: ch.summary, cards: [] }));
  const prunings = b.pendingPrunings().map((p) => ({ kind: 'pruning', key: `pruning:${p.id}`, label: `X${p.no}`, title: proposalTitle(b, p), cards: [] }));
  return [...questions, ...prs, ...tasks, ...changes, ...prunings];
}

export function laterTarget(ctx, target, lacking = 'to put off') {
  const b = ctx.board();
  const word = String(target).trim();
  const p = parseLabel(word);
  const kind = p?.kind === 'question' ? 'question' : p?.kind === 'batch' ? 'merge' : p?.kind === 'change' ? 'change' : p?.kind === 'pruning' ? 'pruning' : 'task';
  const ent = ctx.resolve(word, [kind === 'task' ? 'card' : p.kind]);
  const label = kind === 'change' ? `C${ent.no}` : b.label(ent);
  const candidates = laterCandidates(b);
  const asked = kind === 'task' ? candidates.find((x) => x.kind === 'question' && x.question?.card === ent.id) : null;
  const found = candidates.find((x) => x.kind === kind && x.label === label) ?? asked;
  const name = kind === 'task' ? `card ${label}` : label;
  if (!found) throw new Refusal(`${name} waits on you with nothing ${lacking}; nothing is recorded`, ctx.cmd('owner'));
  return { name, keys: [found.key], cards: asked ? [ent.id] : found.cards, question: found.question ?? null };
}

// The owner names a question asked about one card by that card's number, as he names its tick, in what waits on him and on the put-off list alike. A tick keeps that name; any other question about a card that has another open question keeps its own number, so no two items share a name.
function questionName(b, q) {
  const card = q.card ? b.cards.get(q.card) : null;
  if (!card) return `Q${q.no}`;
  const acts = (q.acts ?? []).filter((a) => a?.cards?.includes(q.card)).map((a) => a.do);
  const tick = !q.series && acts.includes('tick') && acts.includes('return');
  const others = b.questionsOpen().some((x) => x.id !== q.id && x.to === 'owner' && x.card === q.card);
  return tick || !others ? String(card.no) : `Q${q.no}`;
}

function putOffLabel(b, x) {
  return x.question ? questionName(b, x.question) : x.label;
}

function laterItems(b) {
  return laterCandidates(b).flatMap((x) => {
    const l = b.laterOf(x.key);
    if (!l) return [];
    const until = l.until.card ? { card: b.cards.get(l.until.card)?.no ?? null } : l.until;
    const label = putOffLabel(b, x);
    return [{ kind: x.kind, label, name: label, title: x.title, until, text: untilText(b, l.until), words: l.words, since: l.at }];
  });
}

function putOffItems(b) {
  const mine = new Map(laterCandidates(b).filter((x) => b.laterOf(x.key)?.put).map((x) => [`${x.kind}:${putOffLabel(b, x)}`, x]));
  return laterItems(b).filter((x) => mine.has(`${x.kind}:${x.label}`)).map((x) => {
    const c = mine.get(`${x.kind}:${x.label}`);
    return { ...x, cards: [...new Set(c.about ?? c.cards)].map((id) => b.cards.get(id)?.no).filter((no) => no != null) };
  });
}

function prTitle(url) {
  const n = /\/(?:pull|pulls|pull-requests|pullrequest|merge_requests)\/(\d+)/i.exec(url)?.[1];
  return n ? `Pull request #${n}` : 'The pull request';
}

export function merges(b) {
  const list = b.prBatches().filter((x) => b.ownerMerges(x) && !b.laterOf(`merge:${x.id}`));
  const areas = [...new Set(list.map((x) => `${b.otherRepo(x.repo) ? `${x.repo}:` : ''}${x.area ?? ''}`).filter((a) => !a.endsWith(':') && a))];
  return {
    count: list.length, areas,
    batches: list.map((x) => {
      const look = b.lastLook(x);
      return {
        batch: `B${x.no}`, url: x.pr.url, base: x.pr.base ?? b.branchOf(x.repo ?? null), area: x.area, repo: x.repo, on: b.standsOn(x) ? `B${b.standsOn(x).no}` : null, cards: b.cardsOf(x.active).map((c) => c.no),
        can: b.mergeWaitsOnOwner(x), look: look ? { gates: look.gates, remarks: look.remarks.length, mergeable: look.mergeable, tool: look.tool, by: look.by, at: look.at, line: lookText(b, look), parts: lookParts(look) } : null,
        joined: b.cardsOf(b.joinedUnreported(x)).map((c) => c.no),
        blind: blindSince(b, x) ? blindText(blindSince(b, x)) : null,
      };
    }),
  };
}

export function mergesText(m) {
  return `${plural(m.count, 'pull request')} to merge${m.areas.length ? `, holding ${plural(m.areas.length, 'area')}` : ''}`;
}

export function holdsText(refs, nos) {
  return [...refs, nos.length ? `${nos.length > 1 ? 'cards' : 'card'} ${nos.join(' ')}` : ''].filter(Boolean).join(' ');
}

export function outsideItems(ctx) {
  const b = ctx.board();
  return b.questionsOpen().filter((q) => q.to === 'outside').map((q) => {
    const cards = cardsHeld(b, q).map((c) => c.no);
    return {
      kind: 'outside', label: `Q${q.no}`, title: q.text, who: q.who, default: q.default, options: q.options, since: q.at, holds: cards.length, ref: q.id, cards, by: q.by,
      card: q.card ? b.cards.get(q.card)?.no ?? null : null,
      line: `Q${q.no} to ${q.who}: ${q.text} (${q.default ? `default since ${q.at}: ${q.default}` : `since ${q.at}`})${cards.length ? ` · holds ${holdsText([], cards)}` : ''}`,
      cmd: ctx.cmd(answerArgs(b, q)),
    };
  });
}

function outsideText(items) {
  const onDefault = items.every((x) => x.default && !x.holds);
  return `waiting outside: ${plural(items.length, 'question')}${onDefault ? `, meanwhile the work runs on ${items.length === 1 ? 'its default' : 'their defaults'}` : ''}`;
}

export function openReviewList(b) {
  return b.openReviews().map((r) => {
    return {
      label: b.label(r), kind: r.kind, repo: r.repo, area: r.area ?? null, reviewer: r.reviewer, since: r.at,
      batches: b.reviewBatches(r).map((x) => b.label(x)), cards: b.reviewCards(r).map((c) => c.no),
      stalled: reviewStalled(b, r) ? stallText(b, r) : null,
    };
  });
}

function first(list, n) {
  return list.length > n ? `${list.slice(0, n).join(' ')} and ${list.length - n} more` : list.join(' ');
}

export function openReviewText(b, r) {
  const what = r.kind === 'batch' ? `of ${r.batches[0]}` : `of the debt${b.otherRepo(r.repo) ? ` in ${r.repo}` : ''}${r.batches.length ? ` · covers ${first(r.batches, 8)}` : ''}`;
  return `${r.label} ${what} · cards ${first(r.cards, 12)} · reviewer ${r.reviewer}${r.stalled ? ` · stalled: ${r.stalled}` : ''}`;
}

// a Ready card with no tag is outside the engine's tags as well: this names it and who can tag it
export function untaggedNote(ctx, card, agent = !!ctx.agentHere()) {
  const list = ctx.board().engineTags() ?? [];
  const takes = list.length ? `the engine takes only cards with a tag on its list (${list.join(' ')})` : 'the engine takes nothing until a tag is listed';
  const head = `the engine will not take card ${card.no}: it has no tag, and ${takes}.`;
  if (agent) return `${head} An accepted card's tags need the owner's words, and nothing of yours waits for them`;
  return `${head} To tag it: ${ctx.cmd(`edit ${card.no} --tag ${list[0] ?? '<tag>'} --words "<the owner's exact words>"`)}`;
}

export function movesText(ctx, moves) {
  if (!moves.length) return ['moves: none: nothing needs a move'];
  return movesEntryLines(groupMoves(ctx, moves).slice(0, 9), moves.length);
}

// the lines of grouped moves already cut to the entries shown; the rest counts the moves none of them holds
export function movesEntryLines(shown, total) {
  const width = Math.min(56, Math.max(...shown.map((x, i) => `${i + 1}. ${x.text}`.length)));
  const rest = total - shown.reduce((n, x) => n + x.count, 0);
  return ['moves:', ...shown.map((x, i) => `${`${i + 1}. ${x.text}`.padEnd(width)} → ${x.cmd}`), ...(rest > 0 ? [`… ${rest} more`] : [])];
}

export function digest(ctx, { withRules = true } = {}) {
  const b = ctx.board();
  const cfg = b.config;
  const lc = cfg.landCheck();
  const head = [`Minions · ${cut(b.goal ?? '', 90)}`];
  // A record an earlier version started reads as it did: its target stays, and no line says a repository is missing.
  const current = b.init?.standing === true;
  const own = current && worksInOwnFolder(ctx);
  const engineLines = [`${cfg.get('mode')} · intake ${cfg.get('intake')}${own ? '' : ` · target ${b.target ?? 'none'}`} · ${own ? 'check' : 'landing check'} ${lc ?? 'none'} · engine ${b.engine.on ? 'on' : 'off'}`];
  if (own) engineLines.push(`this board names no code repository: its cards are worked in place, in ${ctx.repoDir(null, { quiet: true }) ?? ctx.root}, and finished by their reports`);
  else if (current && b.mode === 'shared' && !cfg.get('product')) engineLines.push(`this board's record is shared and names no product repository, so a card that names no repository is worked in the record's own folder · ${ctx.cmd('set product <repository name>')}`);
  const k = columnCounts(b);
  const ready = `${k.ready} ready${k.blocked || k.unshaped || k.outside || k.unbacked ? ` (${[k.blocked ? `${k.blocked} blocked` : '', k.unshaped ? `${k.unshaped} unshaped` : '', k.outside ? `${k.outside} outside the engine's tags` : '', k.unbacked ? `${k.unbacked} with ${NOT_BEHIND}` : ''].filter(Boolean).join(', ')})` : ''}`;
  const cards = [`cards: ${k.ideas} ideas · ${ready} · ${k.doing} doing in ${k.batches} batch${k.batches === 1 ? '' : 'es'}${carriedCards(b).length ? ` (${carriedCards(b).length} carried outside one)` : ''} · ${k.checking} checking · ${k.done} done · ${k.parked} parked`];
  for (const c of carriedCards(b)) cards.push(`in work outside a batch: card ${c.no} (${cut(c.title, 60)}), ${carriedText(c).replace(/^carried outside a batch /, 'carried ')}     → ${ctx.m} done ${c.no} --note "…"`);
  const traced = traceLine(ctx);
  const trace = traced ? [traced] : [];
  const engineTags = [];
  const engineTagLine = b.engineTagsLine();
  if (engineTagLine) engineTags.push(engineTagLine);
  else if (b.engine.on) engineTags.push(`engine tags: none · the engine and the lead take nothing until a tag is listed: ${ctx.cmd('set engine.tags "<tag>" --words "<the owner\'s exact words>"')}`);
  for (const t of b.engineTags() ?? []) {
    const closed = b.closedAbove(t);
    const via = closed ?? b.parkedAbove(t);
    if (!via) continue;
    const state = closed ? 'closed' : 'put away';
    engineTags.push(via === t ? `engine tags: ${t} is ${state}, so the engine takes none of its cards` : `engine tags: ${t} is under ${via}, which is ${state}, so the engine takes none of its cards`);
  }
  const tagsLine = [];
  const series = [...b.series.values()].filter((s) => s.declared && !b.tagInClosedBranch(s.tag));
  if (series.length) tagsLine.push(`tags: ${series.map((s) => tagProgressText(b, s)).join(' · ')}`);
  const workLines = [];
  const reviews = openReviewList(b);
  for (const r of reviews) workLines.push(`review open: ${openReviewText(b, r)}`);
  const known = b.allKnownRed();
  if (known.length) workLines.push(`known red, being fixed, holding no landing: ${known.map((k) => `${b.knownText(k)} on ${b.branchOf(k.repo)}`).join(' · ')}     → ${ctx.m} show ${known[0].card.no}`);
  const handed = handedList(ctx);
  for (const x of handed) workLines.push(`running: ${x.batch} · cards ${first(x.cards, 12)} · worker ${x.worker}${x.waits ? ` · ${x.waits}` : ''} · led by the session ${x.session}, which handed it out`);
  const held = withheldWaits(ctx);
  const c0 = ownerCounts(b);
  const o = { ...c0, ideas: c0.ideas - held.filter((x) => x.kind === 'idea').length };
  const op = [];
  const unwritten = writeUpItems(ctx).length;
  if (o.questions || unwritten) op.push(`${plural(o.questions, 'question')} written${o.onDefault ? ` (${o.onDefault} running on ${o.onDefault > 1 ? 'their defaults' : 'its default'})` : ''}`, `${plural(unwritten, 'thing')} to write up`);
  if (o.ideas) op.push(`${plural(o.ideas, 'idea')} to accept or put away`);
  if (o.own) op.push(plural(o.own, 'task of your own', 'tasks of your own'));
  if (o.merges) op.push(mergesText(merges(b)));
  const ownerLines = [];
  if (op.length) ownerLines.push(`on the owner: ${op.join(' · ')}     → ${ctx.m} owner`);
  const waiting = waitingByBranch(b);
  if (waiting.length) {
    ownerLines.push(`requirements waiting for the owner's yes: ${plural(waitingCount(waiting), 'proposed requirement')} in ${plural(waiting.length, 'branch', 'branches')}; one answer agrees a branch's requirements     → ${ctx.m} requirements`);
    for (const g of waiting.slice(0, 12)) ownerLines.push(`- branch ${g.branch.no} (${cut(g.branch.title, 50)}): ${cut(g.requirements.map((r) => r.no).join(' '), 160)}     → ${ctx.m} requirements ${g.branch.no}`);
    if (waiting.length > 12) ownerLines.push(`- and ${plural(waiting.length - 12, 'branch', 'branches')} more     → ${ctx.m} requirements`);
  }
  const named = ownerNames(ctx);
  if (named.length) ownerLines.push(`what waits on the owner, by the name he answers with (<name>: <answer>): ${named.slice(0, 12).map(namedText).join(' · ')}${named.length > 12 ? ` · and ${named.length - 12} more: ${ctx.m} owner` : ''}`);
  const outside = outsideItems(ctx);
  if (outside.length) {
    ownerLines.push(outsideText(outside));
    for (const x of outside) ownerLines.push(`- ${x.line}   → ${x.cmd}`);
  }
  ownerLines.push(...owedLines(ctx));
  const h = health(ctx);
  const holds = holdLines(b);
  const stop = stopState(ctx);
  const stopLines = stop ? [stop.text] : [];
  const unsynced = b.mode === 'shared' ? unsyncedLine(ctx) : null;
  if (unsynced) stopLines.push(`${unsynced}     → ${ctx.cmd('sync')}`);
  if (h.record?.move) stopLines.push(`record: ${h.record.text}     → ${h.record.cmd}`);
  const healthLine = [`health: side work ${h.side_work.text} · debt ${h.debt.text} · red landings ${h.landings.value} · stale ${h.stalled.value} · protection changes ${h.protection.value} · probes ${h.probes.text}${h.damaged ? ` · damaged lines ${h.damaged.value}` : ''}${h.push && h.push.level !== 'ok' ? ` · push: ${h.push.text}` : ''}${h.probes.lag ? ` · ${h.probes.lag}: side work and probes are of ${b.branchOf(null)} as it is here` : ''}`];
  const driven = b.engine.on && (engineDriver(ctx.root) || drivenElsewhere(b, ctx.env));
  const moves = computeMoves(ctx, { engineOn: Boolean(driven) });
  const engineOnLines = [];
  if (b.engine.on) {
    engineOnLines.push(driven ? 'the engine is on: it makes the other moves itself' : `the engine is on, but no hub drives it now: it makes the other moves only once one does (${ctx.m} hub)`);
  }
  const movesLines = movesText(ctx, moves);
  const lines = [
    ...head, ...engineLines, ...cards, ...trace, ...engineTags, ...tagsLine, ...workLines, ...ownerLines, ...holds, ...stopLines, ...healthLine, '', ...engineOnLines, ...movesLines,
  ];
  if (withRules) {
    const { boundaries, rules } = consoleRules(b);
    if (boundaries.length || rules.length) lines.push('boundaries and rules for you:', ...boundaries, ...rules);
  }
  const parts = {
    loop: [...engineLines, ...engineTags, ...stopLines, ...engineOnLines],
    owner: [...trace, ...ownerLines, ...holds],
    work: [...cards, ...workLines],
    moves: movesLines,
  };
  return { lines, moves, counts: k, owner: o, health: h, reviews, outside, owed: openDuties(b).length, handed, waiting: waitingJson(waiting), parts };
}

function requirementEvidence(ctx, card) {
  const b = ctx.board();
  const changing = b.changingCriteria(card);
  const met = b.criteriaMet(card);
  return b.requirementState(card).own.items.map((it) => {
    const ev = { ...criterionEvidence(ctx, card, it), met: !!met[it.index]?.met, ...(met[it.index]?.items ? { items: met[it.index].items } : {}) };
    const w = changing.get(it.index);
    if (!w || ev.level !== 'failed') return ev;
    return { ...ev, level: 'pending', text: `${ev.text} · being changed by C${w.ch.no}, ${w.landed.length} of ${w.live.length} cards landed: not read as not met until it comes into force` };
  });
}

function metLine(b, card) {
  const all = b.criteriaMet(card);
  return `met on the target: ${all.filter((x) => x.met).length} of ${all.length} · ${all.map((x) => `${x.index + 1} ${x.met ? 'met' : 'not met'}${x.items ? `, ${itemsText(x.items)}` : ''}`).join(' · ')}`;
}

function criterionEvidence(ctx, card, it) {
  const b = ctx.board();
  {
    const t = criterionText(it.c);
    if (it.held) return { level: 'pending', text: `${t}: not met until card ${it.held.no}, which the owner returned, lands again` };
    if (it.c.by === 'run' && it.named) {
      const n = it.named;
      const at = n.run ? ` on the target at ${short(n.run.commit)}` : '';
      const probes = it.tests?.length ? ` · its test ${it.tests.map((p) => `P${p.no}`).join(' and ')} ${it.runs.every((y) => y.run) ? 'green' : 'not green yet'} on the target` : '';
      const still = n.why ? ` · named again on the changed text: ${cut(n.why, 80)}` : '';
      return { level: it.ok ? 'seen' : n.verdict === 'red' ? 'failed' : 'pending', text: `${t}: ${namedTestsText(n)}${at}${probes}${still}` };
    }
    if (it.c.by === 'run' && it.tests?.length) {
      const named = it.tests.map((p) => `P${p.no}`).join(' and ');
      const why = it.tests.map((p) => p.covers).filter(Boolean).join('; ');
      return it.ok ? { level: 'seen', text: `${t}: its test ${named} green on the target at ${short(it.run.commit)} (R${it.run.no})${why ? ` · named again on the changed text: ${cut(why, 80)}` : ''}` } : { level: 'pending', text: `${t}: its test ${named} green on the target` };
    }
    if (it.earlier) return { level: 'pending', text: `${t}: ${renameText(ctx.m, card, it.index, it.earlier)}` };
    if (it.c.by === 'run' && it.untested && !it.suite) return { level: 'pending', text: `${t}: no test of its own: ${ctx.m} probe ${card.no} --test "<test name>" --criterion ${it.index + 1}` };
    if (it.c.by === 'run' && it.ok) return { level: 'seen', text: `${t}: R${it.run.no} ${it.check} green on the target at ${short(it.run.commit)}, proven by the whole suite only: no test of its own (${ctx.m} probe ${card.no} --test "<test name>" --criterion ${it.index + 1})` };
    if (it.c.by === 'run') return { level: 'pending', text: `${t}: a green run of ${it.check ?? 'a check'} on the target; no test of its own` };
    if (it.c.by === 'see') return it.ok ? { level: 'said', text: `${t}: ${it.see.review ? `${b.label(b.reviews.get(it.see.review))} by` : 'seen by'} ${it.see.by}${it.see.card ? ` on card ${b.cards.get(it.see.card).no}` : ''}${it.see.note ? `: ${cut(it.see.note, 80)}` : ''}` } : { level: 'pending', text: `${t}: someone looks at the target` };
    return { level: it.ok ? 'said' : 'pending', text: `${t}${it.ok ? ': ticked by the owner' : ''}` };
  }
}

function changesOfCardIn(b, card) {
  return card.kind === 'requirement' ? [] : [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && ch.cards.includes(card.id));
}

function proposalText(b, c) {
  const asks = b.proposalAsks(c);
  const times = 1 + (c.findings ?? []).length;
  if (c.finding) return `proposal: a finding proposed it${times > 1 ? `, and it came back ${times} times` : ''}; it waits on the list of findings the owner reads at the release (minions list findings)`;
  return `proposal: a finding proposed it${times > 1 ? `, and it came back ${times} times` : ''}; ${asks.length ? `it waits on the owner, since ${asks.map((x) => x.text).join(', and ')}` : 'no work and no question by itself: it reaches the owner only when work he ordered cannot be finished without deciding it, when it came back three times, or when it goes against his words'}`;
}

export function requirementLines(ctx, c) {
  const b = ctx.board();
  const out = [];
  const above = b.staleAbove(c);
  if (above.length && b.suspended(c)) out.push(`stale: agreed under the earlier text of ${above.map((r) => `requirement ${r.no}`).join(', ')}; suspended: no card is built toward it and no reviewer enforces it until it is agreed again (${ctx.m} accept ${c.no} --words "…"), rewritten or pruned`);
  for (const ch of b.pendingChanges(c.id)) out.push(ch.travels ? `a change waits for the owner's yes: C${ch.no}, ${ch.summary}; the agreed text holds, and it comes into force once he agrees it and its cards land (${ctx.m} show C${ch.no})` : `a change waits: C${ch.no}, ${ch.summary}; the agreed text holds until it is applied (${ctx.m} show C${ch.no})`);
  if (c.retired) out.push(`retired by C${b.changes.get(c.retired.change)?.no} on ${localDay(c.retired.at)}${c.retired.into.length ? `, replaced by requirement ${c.retired.into.map((id) => b.cards.get(id)?.no).join(' ')}` : ''}: it promises nothing, nobody judges work against it, and it stays in the record with that change (${ctx.m} show C${b.changes.get(c.retired.change)?.no})`);
  if (c.retired && !c.retired.into.length) out.push(...leftCodeLines(ctx, c));
  for (const w of b.onItsWay(c).filter((x) => x.agreed && x.part.what === 'retire')) out.push(`to be retired by C${w.ch.no}${w.part.into?.length ? `, replaced by requirement ${w.part.into.map((id) => b.cards.get(id)?.no).join(' ')}` : ''}: its text holds, and reviewers, proofs and findings read it, until the last of cards ${w.live.map((x) => x.no).join(' ')} that name what C${w.ch.no} adds or rewords lands (${w.landed.length} landed${lackText(b, w.ch) && `; ${lackText(b, w.ch)}`}; ${ctx.m} show C${w.ch.no})`);
  for (const w of b.onItsWay(c).filter((x) => x.agreed && x.part.what !== 'retire')) out.push(`${w.part.what === 'new' ? `on its way with C${w.ch.no}: it holds no text in force` : `${w.landed.length ? `being changed, ${w.landed.length} of ${w.live.length}` : 'a change on its way'}: C${w.ch.no}, ${w.part.primary ? w.ch.summary : partText(b, w.part)}; the earlier text holds, and reviewers, proofs and findings read it`} until the last of cards ${w.live.map((x) => x.no).join(' ')} that name what C${w.ch.no} adds or rewords lands (${w.landed.length} landed${lackText(b, w.ch) && `; ${lackText(b, w.ch)}`}; ${ctx.m} show C${w.ch.no})`);
  for (const ch of changesOfCardIn(b, c)) out.push(`builds C${ch.no}, on its way: ${ch.summary}; it comes into force when the last of its cards that name what it adds or rewords lands (${ctx.m} show C${ch.no})`);
  const offered = b.proposalsUnder(c);
  if (offered.length) out.push(`proposed under it: ${plural(offered.length, 'proposal')} that findings left, no work until agreed: ${offered.map((x) => x.no).join(' ')}`);
  if (c.kind === 'requirement') {
    const r = b.requirementState(c);
    if (r.changed) {
      const diff = lineDiff(c.agreed.text, agreedText(c));
      out.push(`changed since agreed: its cards not started wait until the owner agrees it again (${ctx.m} accept ${c.no} --words "…")`);
      out.push(...diff.slice(0, DIFF_LINES).map((l) => `  ${l}`));
      if (diff.length > DIFF_LINES) out.push(`  … ${plural(diff.length - DIFF_LINES, 'more changed line')}: ${ctx.m} show ${c.no} --doc`);
    }
  }
  const answered = rulelessLines(b, [c]);
  if (answered.length) out.push('answered questions, no rules:', ...answered.map((l) => `  ${l.slice(2)}`));
  return out;
}

// where a confirmed finding stands, as findingState reads it
function findingLines(b, key, f) {
  if (!f.confirmed || f.card) return [];
  const label = b.findingLabel(key);
  const x = b.findingState(key, f);
  if (x.state === 'ended') return [`  ${label} ${endText(b, x.end)}`];
  const on = (x.on ?? []).map(({ batch, mend: y }) => (y.off ? `  ${label} is not ${b.label(batch)}'s: ${y.off.why}` : `  ${label} stands on ${b.label(batch)}${y.upheld ? `; ${b.label(y.upheld.review)} judged it and it stands: ${y.upheld.why}` : ''}`));
  if (x.state === 'list') return [...on, `  ${label} stands on the list of findings as card ${x.card.no}`];
  return x.state === 'card' ? [...on, `  ${label} stands with card ${x.card.no}`] : on;
}

function findingJson(b, key, f) {
  const x = b.findingState(key, f);
  return { finding: b.findingLabel(key), title: f.title, state: x.state, card: x.card?.no ?? undefined, by: x.end?.by ?? undefined, why: x.end?.why ?? undefined, batches: x.state === 'batch' ? x.on.map((y) => b.label(y.batch)) : undefined };
}

const showsText = (b, f) => (f.shown ? `${shownText(f.shown)} fails (${b.label(f.shown.run ?? f.shown.cmdRun)})` : f.probe ? `${b.label(f.probe)} shows it` : `only described${f.why ? `: ${cut(f.why, 300)}` : ''}`);

// the confirmed findings that stand on a card: those its batch still has to mend, or, once it went back, those the batch that takes it next starts with
function sentBackLines(b, card) {
  if (b.inOpenBatch(card)) return b.standingFindings(b.batchOf(card)).filter((x) => x.finding.about === card.id).map((x) => `sent back by V${x.no}: ${x.finding.title}: ${showsText(b, x.finding)}`);
  if (b.isDone(card) || card.landed) return [];
  return b.findingsOn(card.id).map((x) => `stands from V${x.no}, and the batch that takes the card next starts with it: ${x.finding.title}: ${showsText(b, x.finding)}`);
}

// a finding about no card, or about one that went back while its work stays on the branch, is the batch's own to mend
function batchFindings(b, batch) {
  if (!b.isOpenBatch(batch)) return [];
  return b.standingFindings(batch).filter((x) => !batch.active.includes(x.finding.about))
    .map((x) => `stands from V${x.no}${x.finding.about ? `, about card ${b.cards.get(x.finding.about)?.no}, which is not in the batch any more` : ''}: ${x.finding.title}: ${showsText(b, x.finding)}`);
}

function evidence(ctx, card) {
  const b = ctx.board();
  if (card.kind === 'requirement') return requirementEvidence(ctx, card);
  const st = b.cardStatus(card);
  const ev = [];
  for (const it of st.items) {
    if (it.type === 'look') {
      const where = card.landed?.batch ? ctx.board().batches.get(card.landed.batch)?.landed?.kept : null;
      ev.push(it.ok ? { level: 'said', text: `looked at by ${it.detail.how === 'review' ? `${ctx.board().label(it.detail.review)} (${it.detail.by})` : it.detail.by}` } : { level: 'pending', text: `someone who is not its author looks at what it shows${where ? ` (branch ${where})` : ''}` });
      continue;
    }
    if (it.type === 'close') {
      ev.push(it.ok ? { level: 'said', text: `closed by ${it.detail.by}${it.detail.note ? `: ${cut(it.detail.note, 80)}` : ''}` } : { level: 'pending', text: `it names no criterion, so the lead reads its report and closes it: ${ctx.cmd(`done ${card.no} --note "…"`)}` });
      continue;
    }
    if (it.type === 'probe') {
      const p = it.probe;
      if (it.ok) ev.push({ level: 'seen', text: `probe P${p.no} green at ${short(it.detail.run.commit)} (R${it.detail.run.no})` });
      else {
        const last = b.lastRun((r) => r.probe === p.id && r.state === 'done', b.runsOfProbe(p.id));
        if (last && (notRunOf(last) || (last.expect === 'pass' && cannotLook(last))) && !last.tampered && (card.landed || card.done || b.inOpenBatch(card))) ev.push({ level: 'pending', text: `probe P${p.no} not run (R${last.no})${last.expect === 'fail' ? ' before the work' : ''}` });
        else if (last && (last.exit !== 0 || last.tampered) && (card.landed || card.done || b.inOpenBatch(card))) ev.push({ level: last.expect === 'fail' ? 'pending' : 'failed', text: `probe P${p.no} red (R${last.no})${last.expect === 'fail' ? ' before the work' : ''}` });
        else ev.push({ level: 'pending', text: `probe P${p.no}: \`${cut(p.cmd, 80)}\`` });
      }
      continue;
    }
    const c = it.c;
    const t = criterionText(c);
    if (c.by === 'run' && it.detail?.named) {
      const n = it.detail.named;
      const at = n.run?.commit ? ` at ${short(n.run.commit)}` : '';
      const open = it.detail.probes?.length ? ` · its test ${it.detail.probes.map((p) => `P${p.no}`).join(' and ')} not green yet on the target` : '';
      ev.push({ level: it.ok ? 'seen' : n.verdict === 'red' ? 'failed' : 'pending', text: `${t}: ${namedTestsText(n)}${at}${open}` });
    } else if (c.by === 'run' && it.detail?.tests) {
      const { tests, run } = it.detail;
      ev.push({ level: it.ok ? 'seen' : 'pending', text: `${t}: its test ${tests.map((p) => `P${p.no}`).join(' and ')} green on the target${it.ok ? `${run.commit ? ` at ${short(run.commit)}` : ''} (R${run.no})` : ''}` });
    } else if (c.by === 'run' && it.detail?.untested) {
      const { req, index } = it.detail.untested;
      const earlier = earlierOf(b, card, it.index);
      ev.push({ level: 'pending', text: `${t}: ${isNamed(earlier) ? `its text changed, and ${earlierText(earlier)} stood on the earlier text only: ` : ''}no test stands on it: ${index == null ? 'the report of this card names it' : `${ctx.m} probe ${req.no} --test "<test name>" --criterion ${index + 1}`}` });
    } else if (c.by === 'run' && it.detail?.report) {
      const { by, note } = it.detail.report;
      ev.push({ level: 'said', text: `${t}: met by the report of ${by}${note ? `: ${cut(note, 80)}` : ''}` });
    } else if (c.by === 'run') {
      if (it.ok) ev.push({ level: 'seen', text: `${t}: R${it.detail.run.no} ${it.detail.run.check} green at ${short(it.detail.run.commit)}` });
      else {
        const check = it.detail?.check;
        const red = card.landed && check ? b.lastRun((r) => r.check === check && r.commit === card.landed.commit && r.state === 'done' && r.exit !== 0, b.runsOfCheck(check)) : null;
        ev.push(red ? { level: notRunOf(red) ? 'pending' : 'failed', text: `${t}: R${red.no} ${check} ${verdictWord(red)}` } : { level: 'pending', text: `${t}${check ? '' : ' (no landing check)'}` });
      }
    } else if (c.by === 'see') {
      if (it.ok) ev.push({ level: 'said', text: `${t}: ${it.detail.how === 'review' ? `${ctx.board().label(it.detail.review)} by ${it.detail.by}` : it.detail.how === 'report' ? `finished by the report of ${it.detail.by}${it.detail.note ? `: ${cut(it.detail.note, 80)}` : ''}` : `seen by ${it.detail.by}${it.detail.note ? `: ${cut(it.detail.note, 80)}` : ''}`}` });
      else ev.push({ level: card.proof ? 'said' : 'pending', text: card.proof ? `${t}: said "${cut(card.proof, 100)}"` : t });
    } else {
      ev.push({ level: it.ok ? 'said' : 'pending', text: `${t}${it.ok ? ': ticked by the owner' : ''}` });
    }
  }
  if (!st.reviewOk) ev.push({ level: 'pending', text: 'a review the policy requires' });
  return ev;
}

function carriedJson(card) {
  return { carrier: card.carried.carrier, progress: card.carried.progress, since: card.carried.at };
}

// cards in work that no batch holds, each with who carries it
function carriedCards(b) {
  return [...b.cards.values()].filter((c) => c.carried && b.column(c) === 'doing' && !b.inOpenBatch(c)).sort((x, y) => x.no - y.no);
}

function cardJson(ctx, card) {
  const b = ctx.board();
  return {
    no: card.no, title: card.title, class: card.class, kind: card.kind, area: card.area, repo: card.repo ?? null, tags: card.tags, refs: card.refs, by: card.by,
    blocked: b.blocked(card), unshaped: b.unshaped(card), outside: b.outsideEngine(card), evidence: evidence(ctx, card),
    links: { from: b.cameFrom(card).map((c) => c.no), to: b.ledTo(card).map((c) => c.no), related: b.relatedOf(card).map((c) => c.no) },
    ...(b.placeOf(card) ? { place: b.placeOf(card) } : {}),
    ...(card.priority != null ? { priority: card.priority } : {}),
    ...(card.window ? { window: card.window } : {}),
    ...(b.windowsOf(card).length ? { windows: b.windowsOf(card).map((w) => ({ window: w.window, tag: w.tag })), shut: b.shut(card) ? { opens: b.shut(card).opens } : null } : {}),
    ...(treeIndex(b).tops.length ? { home: homeJson(b, homeOf(b, card)) } : {}),
    ...(b.inOpenBatch(card) && b.batchOf(card).pr ? { pr: b.batchOf(card).pr.url, checks: b.lastLook(b.batchOf(card))?.gates ?? null } : {}),
    ...(card.remark ? { remark: card.remark.url } : {}),
    ...(card.carried ? { carried: carriedJson(card) } : {}),
    ...(twoCarriers(b, card) ? { carriers: [`B${twoCarriers(b, card).batch.no}`, card.carried.carrier] } : {}),
    ...((card.findings ?? []).length ? { findings: card.findings.map((f) => ({ title: f.title, plain: f.plain, why: f.why, from: f.from ? b.label(f.from) : null, by: f.by, ...breaksJson(b, f) })) } : {}),
    ...breaksJson(b, card),
    ...(card.brings ? { brings: bringsJson(b, card) } : {}),
    ...(card.about.length ? { about: card.about } : {}),
    ...(isProposal(card) ? { proposal: { times: 1 + (card.findings ?? []).length, asks: b.proposalAsks(card).map((x) => x.text) } } : {}),
    ...(b.proposalsUnder(card).length ? { proposed: b.proposalsUnder(card).map((x) => x.no) } : {}),
    ...(b.siftsOn(card.id).length ? { sifted: siftedJson(b, card.id) } : {}),
    ...(b.itemsOf(card).length ? { items: b.itemsOf(card).map((d) => itemJson(b, d)) } : {}),
  };
}

function linkItem(b, c) {
  return `${c.no} ${cut(c.title, 60)} (${b.column(c)})`;
}

function linkTree(b, card, next, depth, seen) {
  const out = [];
  for (const c of next(card)) {
    const again = seen.has(c.id);
    out.push({ depth, card: c, again });
    if (!again) {
      seen.add(c.id);
      out.push(...linkTree(b, c, next, depth + 1, seen));
    }
  }
  return out;
}

export function linkLines(b, card, { tree = false } = {}) {
  const out = [];
  const dirs = [['came from', (c) => b.cameFrom(c)], ['came from it', (c) => b.ledTo(c)]];
  for (const [head, next] of dirs) {
    if (!next(card).length) continue;
    if (!tree) {
      out.push(`${head}: ${next(card).map((c) => linkItem(b, c)).join(' · ')}`);
      continue;
    }
    out.push(`${head}:`);
    for (const x of linkTree(b, card, next, 1, new Set([card.id]))) out.push(`${'  '.repeat(x.depth)}${linkItem(b, x.card)}${x.again ? ' (shown above)' : ''}`);
  }
  const rel = b.relatedOf(card);
  if (rel.length) out.push(`related: ${rel.map((c) => linkItem(b, c)).join(' · ')}`);
  for (const [head, links] of [['came from another board', card.far_from], ['related on another board', card.far_related]]) {
    if (links.length) out.push(`${head}: ${links.map(farText).join(' · ')}`);
  }
  return out;
}

export function cardShort(b, c, { everyClass = false } = {}) {
  const bits = [c.priority != null ? `priority ${c.priority}` : null, everyClass ? classText(c) : c.class !== 'standard' ? c.class : null, c.difficulty !== 'ordinary' ? c.difficulty : null, c.kind !== 'task' ? c.kind : null, c.area ? `area ${c.area}` : null, c.tags.length ? c.tags.join(' ') : null].filter(Boolean);
  return `${c.no} · ${c.title}${bits.length ? `   [${bits.join(' · ')}]` : ''}`;
}

export function cmdNext(ctx) {
  if (!ctx.args.bool('check')) ctx.shortName();
  const ci = ctx.args.bool('check') ? [] : followCiByHand(ctx);
  const d = digest(ctx);
  if (ctx.args.bool('check')) {
    // setting the lead thread is a move of the session, not work of the board that a loop driven by next --check would wait on
    const free = d.moves.some((x) => !x.owner && !x.thread);
    ctx.exitCode = free ? 0 : 3;
    ctx.quiet = true;
    return;
  }
  if (ctx.json) return { ci, lines: d.lines, moves: d.moves, counts: d.counts, owner: d.owner, reviews: d.reviews, outside: d.outside, handed: d.handed, waiting: d.waiting };
  [...ci, ...d.lines].forEach((l) => ctx.out(l));
}

export function batchLine(ctx, x) {
  const b = ctx.board();
  const cards = x.cards.map((id) => b.cards.get(id)?.no).join(' ');
  let state = x.state;
  if (x.state === 'back') state = `back: ${backReason(b, x)}`;
  if (x.state === 'reported') state = b.needsReview(x) ? 'reported, waits for a review' : `reported, ${heldText(ctx, x) ?? prText(b, x) ?? 'ready to land'}`;
  if (x.state === 'landed') state = x.landed.result === 'show' ? `shown${x.landed.kept ? ` on the branch ${x.landed.kept}${x.sweep ? ' (removed)' : x.kept ? ` (kept by the ${x.kept.by === 'owner' ? 'owner' : 'lead'})` : ''}` : ''}` : x.landed.result === 'record' ? 'recorded' : x.landed.result === 'report' ? 'finished by its report' : `landed at ${short(x.landed.commit)}${x.reverting ? `, its revert waits for its pull request on ${x.reverting.branch}` : ''}`;
  if (x.state === 'open' && checkoutWait(x)) state = `open, ${checkoutWait(x)}`;
  return `B${x.no} ${state} · cards ${cards} · worker ${x.worker}${x.area ? ` · area ${x.area}` : ''}`;
}

function placesLines(p) {
  const of = (cards) => `${cards.length === 1 ? 'card' : 'cards'} ${cards.join(' ')}`;
  const unread = p.unread ? [`places: ${unreadText(p.unread, ` of ${of(p.unreadCards)}`)}`] : [];
  if (!p.files.length) return p.unread ? unread : [p.doubt ? `places: ${unreadText(p.doubt)}` : 'places: none yet'];
  const doubt = p.doubt ? [`places may be incomplete: ${p.doubt}`] : [];
  return [...unread, ...doubt, `${p.unread ? 'places git could read' : 'places'}: ${plural(p.files.length, 'file')}, changed by the commits of ${of(p.cards)}`, ...p.files.map((f) => `  ${f}`)];
}

function logLine(log) {
  return log.gone ? goneText(log.days) : log.there ? `its log is on ${log.there} until ${log.goes}` : 'no log here';
}

// what the log holds about the batches and the cards named: a line for each place and day
function logLines(ctx, batches, cards = []) {
  const b = ctx.board();
  const ids = new Set(batches.map((x) => x.id));
  const reviews = batches.flatMap((x) => b.batchReviews(x));
  const refs = new Set([...ids, ...reviews.map((r) => r.id)]);
  const entries = [
    ...[...b.runs.values()].filter((r) => ids.has(r.batch) || refs.has(r.review) || r.group?.some((id) => ids.has(id))).map((r) => [r, `R${r.first}.log`, `R${r.no}`]),
    ...[...b.agents.values()].filter((a) => refs.has(a.ref)).map((a) => [a, `A${a.first}.log`, `A${a.no}`]),
    ...reviews.filter((r) => r.verdict).map((r) => [r, `V${r.first}.log`, `V${r.no}`]),
    ...batches.flatMap((x) => x.reports.map((r) => [r, reportLog(x, r), `report of B${x.no}`])),
    ...[...refs, ...cards.map((c) => c.id)].flatMap((id) => b.siftsOn(id)).map((s) => [s, siftLog(s), 'decision model']),
  ];
  const places = new Map();
  for (const [x, name, label] of entries) {
    const log = logOf(ctx, x, name);
    if (!log.gone && !log.there && !log.file) continue;
    const head = log.gone ? `log gone after ${log.days} days` : log.there ? `log on ${log.there}, goes ${log.goes}` : `log here, goes ${log.goes}`;
    places.set(head, [...(places.get(head) ?? []), label]);
  }
  return [...places].map(([head, labels]) => `${head}: ${labels.join(' ')}`);
}

export function cmdShow(ctx) {
  const t = ctx.args.pos[0];
  if (!t) {
    return cmdNext(ctx);
  }
  if (t === 'ref') return showRef(ctx, ctx.args.pos.slice(1).join(' '));
  if (t === 'source') return showSource(ctx, ctx.args.pos.slice(1).join(' '));
  const tag = shownTag(ctx, t);
  if (tag) return showTag(ctx, tag);
  const ent = ctx.resolve(t);
  const b = ctx.board();
  const out = [];
  let json = { label: b.label(ent) };
  switch (ent.kind_) {
    case 'card': {
      const c = ent;
      if (ctx.args.bool('doc')) {
        if (!c.doc) throw new Refusal(`card ${c.no} has no document`, ctx.cmd(`edit ${c.no} --doc <file>`));
        if (ctx.json) return { ...json, no: c.no, doc: c.doc };
        ctx.out(c.doc);
        return;
      }
      out.push(`${c.no} · ${c.title}`);
      out.push(`${b.column(c)}${c.priority != null ? ` · priority ${c.priority}` : ''} · ${c.class}${c.difficulty !== 'ordinary' ? ` · difficulty ${c.difficulty}` : ''} · ${c.kind}${c.area ? ` · area ${c.area}` : ''}${c.tags.length ? ` · tags ${c.tags.join(' ')}` : ''}${c.repo && (b.otherRepo(c.repo) || !ctx.repoAround()) ? ` · repo ${c.repo}` : ''} · by ${c.by}`);
      if (c.refs.length) out.push(`refs: ${c.refs.join(' ')}`);
      for (const w of b.windowsOf(c)) out.push(`window ${w.window} (${w.tag ? `tag ${w.tag}` : 'its own'})`);
      if (b.outRef(c)) out.push(`goes out under: ${b.outRef(c)}`);
      else if (c.refs.length) out.push(`goes out under: not chosen (${ctx.m} edit ${c.no} --out <one of its references>)`);
      if (c.plain) out.push(`for the owner: ${c.plain}`);
      if (c.why) out.push(`${c.plain ? 'why, for agents' : 'why'}: ${c.why}`);
      if (c.brings) out.push(bringsText(b, c));
      if (breaksText(b, c)) out.push(breaksText(b, c));
      if (isProposal(c)) out.push(proposalText(b, c));
      if (c.firstVersion) out.push(`first worked in: ${c.firstVersion}, on the board it moved from`);
      if (c.accepted) out.push(`accepted: ${c.accepted.rule}${c.accepted.by && c.accepted.rule !== 'owner' ? ` (${c.accepted.by})` : ''}`);
      else if (c.demoted && c.kind === 'requirement') out.push(`proposed again on ${localDay(c.demoted.at)}: it was agreed by ${c.demoted.was.by} without the owner's words, and waits for his yes`);
      const places = c.kind === 'requirement' ? placesOf(ctx, c) : null;
      if (c.kind === 'requirement') {
        out.push(`requirement: ${stageText(b, c)} · ${requirementText(b, c)}`);
        if (c.form) out.push('about the form of the code: a release gives it no line');
        const owed = proofLine(ctx, c);
        if (owed) out.push(owed);
        out.push(`hangs under: ${hangsText(b, c)}`);
        out.push(...placesLines(places));
      } else if (b.prunedBy(c).length) out.push(`pruned by ${b.prunedBy(c).map((p) => `X${p.no}`).join(' ')}`);
      if (treeIndex(b).tops.length) {
        const home = homeOf(b, c);
        const none = c.kind === 'requirement' ? `none, it is outside the tree (${ctx.m} edit ${c.no} --from <requirement> hangs it under one)` : isMatter(c) ? MATTER_PLACE : `none yet (${ctx.m} home ${c.no} <requirement>)`;
        out.push(`place in the tree: ${home ? homeText(b, home) : none}`);
      }
      const situations = b.pruningsReaching(c).filter((p) => !p.branch);
      if (situations.length) out.push(`a situation is pruned in its branch: ${situations.map((p) => `X${p.no} (${cut(p.what, 60)})`).join(' · ')}`);
      out.push(...originLines(b, c, ctx.m));
      const day = firstDayText(b, c);
      if (day) out.push(`first day: ${day}`);
      out.push(...requirementLines(ctx, c));
      const ev = evidence(ctx, c);
      if (ev.length) {
        out.push('done when:');
        ev.forEach((e, i) => out.push(`  ${i + 1}. ${e.level}: ${e.text}`));
      }
      if (c.kind === 'requirement' && ev.length) out.push(metLine(b, c));
      for (const d of b.itemsOf(c)) out.push(`goes out: ${itemLine(b, d)}`);
      out.push(...siftedLines(b, c.id));
      out.push(...withinLines(b, c));
      out.push(...offerLines(ctx, c));
      const bl = b.holdingBack(c);
      if (bl.length) out.push(`blocked by: ${bl.map((x) => blockerText(x)).join(', ')}`);
      const holder = holderLine(ctx, c);
      if (b.outsideEngine(c)) out.push(!c.tags.length ? `waits outside the engine's tags: ${untaggedNote(ctx, c)}` : b.engineTagsText() ? `waits outside the engine's tags (${b.engineTagsText()}): the engine takes Ready cards with one of them or a tag under one` : "waits outside the engine's tags (none): the engine takes nothing until a tag is listed");
      else if (holder) out.push(`held by: ${holder.text}`, ...(holder.held ? [] : [`waiting for ${holder.long} → ${holder.move}`]));
      if (b.column(c) === 'ready' && ctx.noCheckout(c.repo)) out.push(`no checkout of ${c.repo} here: it stays in Ready (${ctx.m} repo add ${c.repo} <its folder>)`);
      if (c.result) out.push(`result: ${c.result}${c.on ? ` from ${c.on}` : ''}${c.result === 'show' ? (() => { const x = c.landed ? b.batches.get(c.landed.batch) : null; return x?.landed?.kept ? ` · kept on the branch ${x.landed.kept}${x.sweep ? ', removed when its cards were done or dropped' : ''}` : ''; })() : ''}`);
      if (!notToWorker(c)) for (const r of PICK_ROLES) if (c.pick?.[r]) out.push(`${r} pick: ${pickText(c.pick[r])}`);
      if (c.needs.length) out.push(`needs: ${c.needs.map((n) => `${n}${ctx.lacks(c).includes(n) ? ' (this machine cannot reach it)' : ''}`).join(', ')}`);
      if (c.for === 'owner') out.push(`the owner's own task${c.accepted ? '' : `, proposed by ${c.by}`}: nobody is sent to it; ${c.done ? 'closed' : 'his tick or his words close it'}`);
      if (c.batch) out.push(`batch: ${batchLine(ctx, b.batches.get(c.batch))}`);
      if (c.carried) out.push(`in work: ${carriedText(c)}, since ${c.carried.at}`);
      if (twoCarriers(b, c)) out.push(`${twoCarriersText(b, c)}: no further batch is given it; one of them lets it go: ${ctx.cmd(`carry ${c.no} --off --why "…"`)} or ${ctx.cmd(`cancel B${twoCarriers(b, c).batch.no} --why "…"`)}`);
      if (c.stuck && !b.inOpenBatch(c)) out.push(`came back from B${b.batches.get(c.stuck.batch)?.no}: ${c.stuck.state}${c.stuck.note ? `: ${c.stuck.note}` : ''}`);
      out.push(...sentBackLines(b, c), ...b.endedOf(({ finding }) => finding.about === c.id).map((y) => `finding ${endedLine(b, y)}`));
      if (c.proof) out.push(`proof: ${c.proof}`);
      if (c.from) out.push(`from: ${b.label(c.from)}`);
      if (c.remark) out.push(`from the remark ${c.remark.url} on the pull request of ${b.label(c.remark.batch)}`);
      if (c.caused_by.length) out.push(`caused by: ${b.cardsOf(c.caused_by).map((x) => x.no).join(' ')}`);
      if (c.after.length) out.push(`after: ${b.cardsOf(c.after).map((x) => x.no).join(' ')}`);
      out.push(...linkLines(b, c, { tree: ctx.args.bool('tree') }));
      out.push(...decisionsAboutLines(b, c));
      for (const e of c.exhibits) out.push(`exhibit: ${e.file}${e.caption ? ` (${e.caption})` : ''} · ${exhibitAt(ctx, e)}`);
      for (const f of c.findings ?? []) out.push(`added by a finding of ${f.from ? b.label(f.from) : f.by} (${f.by}): ${f.title}${f.why ? `: ${f.why}` : ''}${f.requirement ? ` · about requirement ${b.label(f.requirement)}` : ''}${breaksText(b, f) ? ` · ${breaksText(b, f)}` : ''}`);
      for (const r of c.returns) out.push(r.by === 'owner' ? `returned by the owner: "${r.words ?? r.why}"` : `sent back: ${r.why}`);
      if (c.mark) out.push(`${c.mark}${c.markWhy ? `: ${c.markWhy}` : ''}${c.markBy === 'owner' ? ` · by owner${c.markWords ? ` ("${cut(c.markWords, 200)}")` : ''} on ${localDay(c.markAt)}` : ''}`);
      out.push(...logLines(ctx, [...new Set([c.batch, c.landed?.batch])].map((id) => b.batches.get(id)).filter(Boolean), [c]));
      if (c.doc) out.push(`document (${plural(c.doc.length, 'character')}):`, ...c.doc.split('\n').map((l) => `  ${l}`.trimEnd()));
      json = { ...json, ...cardJson(ctx, c), holder, decisions: decisionsAboutJson(b, c), difficulty: c.difficulty, pick: c.pick ?? null, column: b.column(c), plain: c.plain ?? null, why: c.why, batch: c.batch ? b.label(c.batch) : null, doc: c.doc ?? null, stage: b.requirementStage(c), ownRequirement: b.boundaryOf(c).own, origin: originJson(b, c), offers: offersOf(b, c), pruned: b.prunedBy(c).map((p) => `X${p.no}`), mark: c.mark ? { state: c.mark, why: c.markWhy, by: c.markBy ?? null, words: c.markBy === 'owner' ? c.markWords ?? null : null } : null, places, delivery: c.kind === 'requirement' ? deliveryJson(b.requirementState(c)) : null, first_day: firstDayText(b, c) };
      break;
    }
    case 'batch': {
      const x = ent;
      out.push(batchLine(ctx, x));
      out.push(`branch ${x.branch ?? '-'} · base ${short(x.base)}${x.tip ? ` · tip ${short(x.tip)}` : ''} · ${x.here ? 'in place' : checkoutWait(x) ?? `worktree ${x.worktree}${x.bring ? " (its worker's checkout)" : ''}`}`);
      for (const h of folderHolds(ctx.env, x.worktree)) out.push(holdText(h));
      if (x.model) out.push(`model ${x.model}`);
      if (x.built) out.push(`built under: ${[...x.built.decisions, ...x.built.defaults].map((id) => b.label(id)).join(' ') || 'no rule and no default'}`);
      for (const id of x.cards) {
        const c = b.cards.get(id);
        out.push(`  ${cardShort(b, c)} (${b.column(c)})`);
      }
      for (const l of x.left) out.push(`left: card ${b.cards.get(l.card)?.no} went to ${b.label(l.to)} at ${l.at}`);
      for (const f of x.fails) out.push(`${f.at} ${f.kind}${f.detail ? `: ${cut(f.detail, 200)}` : ''}${f.run ? ` (${b.label(f.run)})` : ''}`);
      if (x.lastBack?.run) {
        const r = b.runs.get(x.lastBack.run);
        if (r?.tail) {
          out.push('tail:');
          out.push(cutTail(r.tail, 1200));
        }
      }
      out.push(...batchFindings(b, x), ...b.endedOf(({ key }) => x.tally.mends.some((y) => y.key === key)).map((y) => `finding ${endedLine(b, y)}`));
      for (const r of b.batchReviews(x)) out.push(`V${r.no} round ${r.round} by ${r.reviewer}: ${r.verdict ? r.verdict.verdict : 'open'}`);
      if (x.green && x.green.tip === x.tip && x.state === 'reported') out.push(`green ${x.green.at} at ${short(x.green.commit)}: ${short(x.tip)} merged into ${b.config.get('deliver.remote')}/${b.branchOf(x.repo ?? null)} at ${short(x.green.target)}`);
      if (x.pr) out.push(`pull request ${x.pr.url} · recorded ${x.pr.at} by ${x.pr.by}`);
      const lower = x.on ? b.batches.get(x.on) : null;
      if (lower && b.isOpenBatch(x)) out.push(`stands on B${lower.no}${x.onTip ? ` at ${short(x.onTip)}` : ''}${b.belowMoved(x) ? `, an older state: B${lower.no} was reported again at ${short(lower.tip)}` : lower.state === 'landed' ? `, which landed at ${short(lower.landed.commit)}` : ''}`);
      if (b.prWaits(x)) {
        out.push(`merge: ${mergeByText(b, x.repo)} (${mergeByKey(b, x.repo)})${x.pr ? ` · last look: ${lookText(b, b.lastLook(x))}` : ''}`);
        if (blindSince(b, x)) out.push(blindText(blindSince(b, x)));
        const waits = waitsOnPerson(b, x);
        if (x.pr && b.config.get('pr.status') && !blindSince(b, x)) out.push('visits come from what pr.status answers: one starts when it answers with something to do, and a card joining it or a wake brings one too');
        else if (clockSilent(b, x)) out.push(`no visit comes on the clock: only a card joining it or \`${ctx.cmd(`pr B${x.no} --wake`)}\` brings the next one`);
        else if (waits?.same) out.push(`visits every ${plural(visitPeriod(b, x), 'minute')}: it waits on someone and ${plural(waits.same + 1, 'look')} in a row found it unchanged; the period doubles from pr.visit with each such look up to pr.visit.max, and a wake brings a visit at once`);
        const open = b.unfiledRemarks(x);
        if (open.length) out.push(`remarks not filed yet: ${open.join(' ')}`);
        const joined = b.cardsOf(b.joinedUnreported(x));
        if (joined.length) out.push(`joined from a remark since the last report: ${joined.map((c) => `${c.no} (${c.remark?.url})`).join(', ')}: its worker commits the fix and reports again`);
      }
      if (x.result !== 'merge') out.push(`result: ${x.result}${x.copyOf ? ` from ${x.copyOf}` : ''}${x.links?.length ? ` · to look at: ${x.links.join(' ')}` : ''}`);
      if (x.landed && !x.landed.result) out.push(`landed ${x.landed.at} at ${short(x.landed.commit)} · ${plural(x.landed.lines, 'line')}${x.landed.protect.length ? ` · protection: ${x.landed.protect.join('; ')}` : ''}`);
      if (x.landed?.served) out.push(...servedLines(b, x.landed.served));
      out.push(...logLines(ctx, [x]));
      json = { ...json, state: x.state, mergeBy: b.config.mergeBy(x.repo ?? null), looks: x.looks, blind: blindSince(b, x), joined: x.joined.map((j) => ({ card: b.cards.get(j.card)?.no, at: j.at })), cards: x.cards.map((id) => b.cards.get(id)?.no), left: x.left.map((l) => ({ card: b.cards.get(l.card)?.no, to: b.label(l.to), why: l.why, at: l.at })), built: x.built ? { decisions: x.built.decisions.map((id) => b.label(id)), defaults: x.built.defaults.map((id) => b.label(id)) } : null, worker: x.worker, branch: x.branch, worktree: x.worktree, bring: x.bring, base: x.base, on: x.on ? b.label(x.on) : null, onTip: x.onTip ?? null, tip: x.tip, fails: x.fails, green: x.green, pr: x.pr, landed: x.landed ? { ...x.landed, served: x.landed.served ? servedJson(b, x.landed.served) : null } : x.landed };
      break;
    }
    case 'run': {
      out.push(runLine(b, ent));
      out.push(`${ent.cmd ?? ''}`);
      out.push(`where ${ent.where}${ent.batch ? ` (${b.label(ent.batch)})` : ''} · expect ${ent.expect} · by ${ent.by} · ${ent.at}`);
      if (ent.not_covered) out.push(`not covered: ${ent.not_covered}`);
      if (ent.asked) out.push(`asked for: ${ent.asked.join('; ')}`);
      out.push(...testLines(ent));
      const log = logOf(ctx, ent, `R${ent.first}.log`);
      const file = log.file ? runLogFile(ctx.root, ent) : null;
      if (file) out.push('log:', readText(file).replace(/\n$/, ''));
      else {
        out.push(logLine(log));
        if (ent.tail && ent.exit !== 0) out.push(ent.tail);
      }
      json = { ...json, check: ent.check, cmd: ent.cmd, exit: ent.exit, commit: ent.commit, state: ent.state, secs: ent.secs, tail: ent.tail, ...(ent.not_covered ? { not_covered: ent.not_covered } : {}), ...testsJson(ent) };
      break;
    }
    case 'probe': {
      const cards = b.guardedCards(ent);
      out.push(`P${ent.no} guards ${guardText(cards)}${ent.retired ? ' · retired' : ''}`);
      out.push(`\`${ent.cmd}\``);
      for (const r of b.runs.values()) if (r.probe === ent.id || r.id === ent.run) out.push(`  ${runLine(b, r)}`);
      json = { ...json, card: cards[0]?.no ?? null, cards: cards.map((c) => c.no), cmd: ent.cmd, retired: !!ent.retired };
      break;
    }
    case 'review': {
      out.push(`V${ent.no} ${ent.kind === 'batch' ? `of ${b.label(ent.batch)}` : 'of the debt'} · round ${ent.round} · reviewer ${ent.reviewer} · ${short(ent.from)}..${short(ent.to)} · ${ent.verdict ? ent.verdict.verdict : 'open'}`);
      if (ent.finding) out.push(`of finding ${b.findingLabel(ent.finding)}, because: ${ent.why}`, ...(ent.verdict ? [`${ent.verdict.says}: ${ent.verdict.because}`] : []));
      (ent.verdict?.findings ?? []).forEach((f, i) => out.push(`- ${f.confirmed ? 'CONFIRMED ' : ''}${f.title}${f.probe ? ` (${b.label(f.probe)})` : ''}${f.shown ? ` (${shownText(f.shown)}, ${b.label(f.shown.run ?? f.shown.cmdRun)})` : ''}${f.card ? ` → card ${b.label(f.card)}` : ''}${f.adds_to ? ` → added to card ${b.label(f.adds_to)}` : ''}`, ...findingLines(b, `${ent.id}:${i}`, f)));
      const drift = driftOf(b, ent);
      for (const d of drift) out.push(`drift: ${d.question} → ${d.became}`);
      const judged = (ent.verdict?.flags ?? []).map((j, i) => {
        const x = b.reviewEntry(ent.id, 'doubt', i + 1);
        const q = x ? b.doubtQuestion(x) : null;
        const became = j.clear ? `cleared, said: ${j.clear}` : `doubted: ${j.doubt} → ${q ? `asked the ${q.to === 'owner' ? 'owner' : 'lead'} as ${b.label(q)}${q.answer ? `, answered: ${cut(q.answer.text, 80)}` : ', not answered yet'}` : x?.state === 'closed' ? `${x.outcome?.kept ? 'kept' : x.outcome?.card ? `card ${b.label(x.outcome.card)} restores it` : 'closed'}: ${x.note ?? ''}` : `waits for the lead${x ? ` (${entryLabel(b, x)})` : ''}`}`;
        return { flag: b.label(j.ref), became };
      });
      for (const j of judged) out.push(`protection ${j.flag}: ${j.became}`);
      if (ent.verdict) {
        const log = logOf(ctx, ent, `V${ent.first}.log`);
        if (log.file) out.push('log:', readText(log.file).replace(/\n$/, ''));
        else out.push(logLine(log));
      }
      json = { ...json, kind: ent.kind, verdict: ent.verdict, confirmed: (ent.verdict?.findings ?? []).map((f, i) => [f, i]).filter(([f]) => f.confirmed && !f.card).map(([f, i]) => findingJson(b, `${ent.id}:${i}`, f)), drift: drift.map(({ question, became }) => ({ question, became })), flags: judged };
      break;
    }
    case 'decision':
      out.push(decisionLine(b, ent));
      out.push(`${b.decisionInForce(ent) ? 'in force' : 'ended'} · ${reachText(b, ent)}${ent.accepts ? ` · accepts ${ent.accepts}` : ''}`);
      if (ent.ended) out.push(`ended by the later decision "${cut(b.decisions.get(ent.ended.by)?.text ?? '', 200)}"`);
      const ender = ent.ended ? b.decisions.get(ent.ended.by) : null;
      if (ender?.by === 'owner' && ender.words) out.push(`ended with the owner's words "${cut(ender.words, 200)}"`);
      if (ent.overturns) out.push(`overturns the earlier decision "${cut(b.decisions.get(ent.overturns)?.text ?? '', 200)}"`);
      if (ent.over?.length) out.push(`holds over ${ent.over.map((id) => b.label(id)).join(' ')} where they contradict each other`);
      if (b.givesWayTo(ent).length) out.push(`gives way to ${b.givesWayTo(ent).map((x) => `D${x.no}`).join(' ')} where they contradict each other`);
      if (b.builtUnder(ent.id).length) out.push(`built under it: ${b.builtUnder(ent.id).map((x) => `B${x.no} (${x.state})`).join(' ')}`);
      const letIn = [...b.cards.values()].filter((c) => c.accepted?.rule === 'decision' && c.accepted.decision === ent.id).sort(compareNos);
      if (letIn.length) out.push(`let in ${plural(letIn.length, 'card')}:`, ...letIn.map((c) => `  ${cardShort(b, c)} (${b.column(c)})`));
      json = { ...json, letIn: letIn.map((c) => ({ no: c.no, title: c.title, column: b.column(c) })), text: ent.text, scope: b.scopeCardNumbers(ent.scope), by: ent.by, words: ent.words ?? null, inForce: b.decisionInForce(ent), overturns: ent.overturns ? b.label(ent.overturns) : null, over: (ent.over ?? []).map((id) => b.label(id)), givesWayTo: b.givesWayTo(ent).map((x) => `D${x.no}`), ground: groundText(b, ent) || null, builtUnder: b.builtUnder(ent.id).map((x) => `B${x.no}`) };
      break;
    case 'question':
      out.push(`Q${ent.no} to ${askedTo(ent)}: ${ent.text}`);
      if (ent.unclear) out.push(unclearMark(ent.unclear));
      if (ent.rewrites) out.push(`rewrites Q${b.questions.get(ent.rewrites)?.no}`);
      if (ent.default && ent.waits !== 'option') out.push(`default: ${ent.default} (since ${ent.at})`);
      if (ent.waits) partsLines(ctx, ent).forEach((l) => out.push(l));
      else {
        if (ent.context) out.push(`context: ${ent.context}`);
        ent.options.forEach((o, i) => out.push(`option ${i + 1}: ${o}${ent.leads[i] ? ` => ${ent.leads[i]}` : ''}`));
        if (ent.look.length) out.push(lookLine(ctx, ent));
        if (ent.scope) out.push(scopeLine(b, ent));
      }
      if (ent.waits === 'option') out.push(`in force since ${ent.at}`);
      if (ent.review) out.push(`drift seen by ${b.label(ent.review)}`);
      if (ent.detail) out.push(`for agents: ${ent.detail}`);
      if (meanwhileOf(b, ent) === 'held') out.push(`holds: ${holdsText([...aboutOf(b, ent).refs], cardsHeld(b, ent).map((c) => c.no))}`);
      if (b.builtUnder(ent.id).length) out.push(`built under its default: ${b.builtUnder(ent.id).map((x) => `B${x.no} (${x.state})`).join(' ')}`);
      if (ent.answer) out.push(`answered by ${ent.answer.by}${ent.answer.who ? `, given by ${ent.answer.who}` : ''}${ent.answer.words ? ` ("${ent.answer.words}")` : ''}: ${ent.answer.text}`);
      const withdrawn = b.withdrawnOf(ent);
      if (withdrawn) out.push(`withdrawn: ${withdrawn.why}${!withdrawn.final && !namesNothing(b, ent) ? '; it comes back when a card it holds is reopened' : ''}`);
      out.push(...siftedLines(b, ent.id));
      json = { ...json, ...(b.siftsOn(ent.id).length ? { sifted: siftedJson(b, ent.id) } : {}), text: ent.text, default: ent.default, options: ent.options, parts: partsJson(b, ent), rewrites: ent.rewrites ? `Q${b.questions.get(ent.rewrites)?.no}` : null, answer: ent.answer, to: ent.to, who: ent.who, withdrawn: withdrawn?.why ?? null, unclear: ent.unclear };
      break;
    case 'agent':
      out.push(`A${ent.no} ${ent.role} on ${b.label(ent.ref)} · ${ent.state} · model ${ent.model ?? '?'} · pid ${ent.pid}${ent.secs != null ? ` · ${secs(ent.secs)}` : ''}`);
      const log = logOf(ctx, ent, `A${ent.first}.log`);
      if (log.file) {
        const reader = b.config.get(`runner.${ent.role}.output`) ?? 'text';
        out.push('log:', ...readMessages(reader, readText(log.file)).items.filter((m) => !m.service).flatMap(printMessage));
      } else out.push(logLine(log));
      json = { ...json, role: ent.role, state: ent.state };
      break;
    case 'pruning':
      out.push(...pruningLines(ctx, ent));
      json = { ...json, ...pruningJson(b, ent) };
      break;
    case 'change':
      out.push(...changeLines(ctx, ent));
      json = { ...json, ...changeJson(b, ent) };
      break;
    case 'duty': {
      const d = dutyJson(b, ent);
      if (ent.card) {
        out.push(...itemLines(ctx, ent));
        json = { ...json, ...d };
        break;
      }
      out.push(`O${ent.no} · ${ent.ref} · ${ent.state} · ${d.when} · since ${ent.at}`);
      out.push(`owed outside: ${ent.text}`);
      if (d.cards.length) out.push(`cards: ${d.cards.join(' ')}`);
      if (ent.closed) out.push(`${ent.state} by ${ent.closed.by} at ${ent.closed.at}${ent.closed.note ? `: ${ent.closed.note}` : ''}`);
      else out.push(`next: ${ctx.m} duty done O${ent.no} --note "…"`);
      json = { ...json, ...d };
      break;
    }
    case 'lead':
      out.push(`L${ent.no} ${ent.situation}${ent.ref ? ` on ${b.label(ent.ref)}` : ''} · ${ent.state}${ent.note ? `: ${ent.note}` : ''}`);
      if (ent.situation === 'drift') for (const d of driftOf(b, b.reviews.get(ent.ref)).filter((x) => x.call === ent.id)) out.push(`drift: ${d.question} → ${d.became}`);
      if (ent.outcome?.made) out.push(`made: ${b.entity(ent.outcome.made)?.kind_ === 'card' ? `a change to card ${b.entity(ent.outcome.made).no}` : b.label(ent.outcome.made)}`);
      if (ent.outcome?.holds) out.push(`holds the outcome: card ${b.entity(ent.outcome.holds)?.no}`);
      if (ent.outcome?.failed) out.push('made: nothing named, a failed call');
      json = { ...json, situation: ent.situation, state: ent.state, note: ent.note, made: ent.outcome?.made ? b.label(ent.outcome.made) : null, holds: ent.outcome?.holds ? b.label(ent.outcome.holds) : null, failed: !!ent.outcome?.failed };
      break;
  }
  if (ctx.json) return json;
  out.forEach((l) => ctx.out(l));
}

const COLUMNS = ['ideas', 'ready', 'owner', 'doing', 'checking', 'done', 'agreed', 'delivered', 'parked', 'dropped'];

const LATER_COLUMNS = ['agreed', 'delivered', 'owner'];

function perColumn(b, cards) {
  const columns = Object.fromEntries(COLUMNS.filter((k) => !LATER_COLUMNS.includes(k)).map((k) => [k, 0]));
  for (const c of cards) columns[b.column(c)] = (columns[b.column(c)] ?? 0) + 1;
  return columns;
}

function columnsText(columns) {
  return COLUMNS.filter((k) => columns[k]).map((k) => `${columns[k]} ${k}`).join(' · ') || 'no cards';
}

function tagCriteria(s) {
  return (s?.criteria ?? []).map((c, i) => ({ text: criterionText(c), by: c.by, ticked: s.ticks.has(i) || s.ticks.has('all') }));
}

function tagFacts(b, tag, inForce) {
  const s = b.series.get(tag);
  return {
    tag, family: familyOf(tag), title: s?.title ?? null, state: b.tagState(tag),
    columns: perColumn(b, b.tagCards(tag)),
    criteria: tagCriteria(s),
    rules: inForce.filter((d) => d.scope.includes(`tag:${tag}`)).map((d) => ({ label: `D${d.no}`, text: d.text, boundary: !!d.boundary, by: d.by, words: d.words ?? null })),
  };
}

const rulesInForce = (b) => b.decisionsInForce().filter((d) => !b.decisionReach(d).once);

function ruleLines(b, tag, inForce) {
  return inForce.filter((d) => d.scope.includes(`tag:${tag}`)).map((d) => `${d.boundary ? 'boundary ' : ''}${cut(decisionLine(b, d, null, { ground: false }).replace(/\s+/g, ' '), 200)}`);
}

const stateText = (state) => (state === 'parked' ? 'put away' : state);

function tagRows(b, only) {
  const inForce = rulesInForce(b);
  const want = only?.replace(/:$/, '').toLowerCase();
  const all = b.seriesTags();
  const row = (tag, depth, note = '') => {
    const listed = (b.engineTags() ?? []).includes(tag);
    const json = { ...tagFacts(b, tag, inForce), parent: b.tagParent(tag), children: b.tagChildren(tag), engineTag: listed };
    const pad = '  '.repeat(depth + 1);
    const head = `${pad}${depth ? '└ ' : ''}${tag}${json.title ? ` (${json.title})` : ''} · ${stateText(json.state)} · ${columnsText(json.columns)}${note}${listed ? " · in the engine's tags" : ''}`;
    const rules = ruleLines(b, tag, inForce).map((l) => `${pad}${depth ? '    ' : '  '}${l}`);
    return { line: [head, ...rules].join('\n'), json };
  };
  const headed = (family, rows) => rows.map((r, i) => (i ? r : { ...r, line: `${family ? `${family}:` : 'no family:'}\n${r.line}` }));
  if (want !== undefined) {
    return byFamily(all).filter((g) => g.family === want).flatMap(({ family, tags }) => headed(family, tags.map((tag) => row(tag, 0, b.tagParent(tag) ? ` · under ${b.tagParent(tag)}` : ''))));
  }
  const roots = all.filter((tag) => !b.tagParent(tag) || !all.includes(b.tagParent(tag)));
  const seen = new Set();
  const tree = (tag, depth) => {
    if (seen.has(tag)) return [];
    seen.add(tag);
    return [row(tag, depth), ...b.tagChildren(tag).flatMap((child) => tree(child, depth + 1))];
  };
  return byFamily(roots).flatMap(({ family, tags }) => headed(family, tags.flatMap((tag) => tree(tag, 0))));
}

function tagTree(b, tag, seen = new Set([tag])) {
  return b.tagChildren(tag).filter((t) => !seen.has(t) && seen.add(t)).map((t) => {
    const s = b.series.get(t);
    return { tag: t, title: s?.title ?? null, state: b.tagState(t), ...b.seriesProgress(t), children: tagTree(b, t, seen) };
  });
}

function treeLines(nodes, depth = 1) {
  return nodes.flatMap((n) => [`${'  '.repeat(depth)}${n.tag}${n.title ? ` (${n.title})` : ''} ${n.done}/${n.total} · ${n.state}`, ...treeLines(n.children, depth + 1)]);
}

export function showTag(ctx, tag) {
  const b = ctx.board();
  const s = b.series.get(tag);
  const inForce = rulesInForce(b);
  const facts = tagFacts(b, tag, inForce);
  const p = b.seriesProgress(tag);
  const cards = b.tagCards(tag).sort(compareNos);
  const history = b.events.filter((e) => (actName(e.do) === 'tag' && e.tag === tag) || (e.do === 'tick' && !e.card && tickedTag(e) === tag)).map((e) => ({
    at: e.at, by: e.by, words: e.words ?? null,
    what: e.do === 'tick' ? (e.index == null ? 'ticked' : `ticked criterion ${e.index + 1}`) : tagEventText(e, b.loopedParents.has(e.id)),
  }));
  const ancestors = b.tagAncestors(tag);
  const children = tagTree(b, tag);
  const listed = (b.engineTags() ?? []).includes(tag);
  const offered = b.proposalsInTag(tag);
  if (ctx.json) return { ...facts, declared: !!s?.declared, done: p.done, total: p.total, ...(offered.length ? { proposed: offered.map((c) => c.no) } : {}), by: s?.by ?? null, words: s?.words ?? null, parent: ancestors[0] ?? null, ancestors, children, cards: cards.map((c) => c.no), history, engineTag: listed };
  ctx.out(`${tag}${facts.title ? ` (${facts.title})` : ''} ${p.done}/${p.total} · ${facts.state}${listed ? " · in the engine's tags" : ''}`);
  if (ancestors.length) ctx.out(`under: ${[...ancestors].reverse().join(' › ')} › ${tag}`);
  if (s?.window) ctx.out(`window ${s.window}`);
  if (children.length) ctx.out('tags under it:');
  for (const l of treeLines(children)) ctx.out(l);
  if (facts.criteria.length) ctx.out('criteria of its own:');
  facts.criteria.forEach((c, i) => ctx.out(`  ${i + 1}. ${c.ticked ? 'ticked: ' : c.by === 'owner' ? "waits for the owner's tick: " : ''}${c.text}`));
  if (s?.words) ctx.out(`the owner's words: "${s.words}"`);
  if (cards.length) ctx.out('cards:');
  for (const c of cards) ctx.out(`  ${cardShort(b, c)} (${isProposal(c) ? 'proposed' : b.column(c)})`);
  if (offered.length) ctx.out(`proposed under it: ${plural(offered.length, 'proposal')} that findings left, no work until agreed: ${offered.map((c) => c.no).join(' ')}`);
  for (const l of ruleLines(b, tag, inForce)) ctx.out(l);
  if (history.length) ctx.out('history:');
  for (const h of history) ctx.out(`  ${h.at} ${h.by}: ${h.what}${h.words ? ` ("${cut(h.words, 100)}")` : ''}`);
}

// A text that reads as a label is looked up as one; tag: in front names the tag.
function shownTag(ctx, text) {
  if (/^\s*tag:/i.test(text)) {
    const tag = tagArg(ctx, text);
    if (!ctx.board().seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag}`, ctx.cmd('list tags'));
    return tag;
  }
  const have = ctx.board().seriesTags();
  const tag = have.includes(text) ? text : have.find((t) => t === canonTag(text));
  return tag && !parseLabel(text) ? tag : null;
}

function areaRows(b) {
  const areas = new Map();
  for (const c of b.cards.values()) {
    if (!c.area) continue;
    const key = `${b.repoKey(c.repo)}\0${c.area}`;
    if (!areas.has(key)) areas.set(key, { area: c.area, repo: b.otherRepo(c.repo), cards: [] });
    areas.get(key).cards.push(c);
  }
  const open = b.openBatches();
  return [...areas.keys()].sort().map((key) => {
    const { area, repo, cards } = areas.get(key);
    const columns = perColumn(b, cards);
    const batches = open.filter((x) => b.sameRepo(x.repo, repo) && x.area === area).map((x) => b.label(x));
    return {
      line: `${area}${repo ? ` in ${repo}` : ''} · ${columnsText(columns)} · ${batches.length ? `batch ${batches.join(' ')} open` : 'no batch open'}`,
      json: { area, repo, columns, batches },
    };
  });
}

// `list cards 3 4` prints only those cards; batches and questions take their numbers the same way, with or without their letter
function listedNumbers(ctx, what, words) {
  if (!words.length) return null;
  if (!['cards', 'batches', 'questions'].includes(what)) throw new Refusal(`list ${what} takes no numbers`, ctx.cmd(`list ${what}`));
  const nos = words.map((w) => String(w).replace(/^[BQ]/, ''));
  if (nos.some((n) => !/^\d+$/.test(n))) throw new Refusal(`list ${what} takes numbers, such as ${ctx.cmd(`list ${what} 3 4`)}`, ctx.cmd(`list ${what}`));
  return new Set(nos.map(Number));
}

export function cmdList(ctx) {
  const a = ctx.args;
  const what = a.pos[0] ?? 'cards';
  const b = ctx.board();
  const rows = [];
  const picked = listedNumbers(ctx, what, a.pos.slice(1));
  if (what === 'cards') {
    let cards = [...b.cards.values()].sort(byRank);
    if (picked) cards = cards.filter((c) => picked.has(Number(c.no)));
    if (a.has('column')) cards = cards.filter((c) => b.column(c) === a.get('column'));
    if (a.has('area')) cards = cards.filter((c) => c.area === a.get('area'));
    if (a.has('tag')) {
      const tree = b.tagSubtree(tagArg(ctx, a.get('tag')));
      cards = cards.filter((c) => c.tags.some((t) => tree.has(t)));
    }
    if (a.has('from')) {
      const src = ctx.resolve(String(a.get('from')), ['card']);
      cards = cards.filter((c) => c.from_cards.includes(src.id));
    }
    for (const c of cards) rows.push({ line: `${cardShort(b, c, { everyClass: true })} · ${b.column(c)}${b.blocked(c) ? ' (blocked)' : ''}${['agreed', 'delivered'].includes(b.column(c)) ? `: ${requirementText(b, c)}` : ''}${placeOnly(b, c) ? ` · ${NOT_BEHIND}` : ''}`, json: { ...cardJson(ctx, c), column: b.column(c) } });
  } else if (what === 'findings') {
    for (const c of b.findingsWaiting()) rows.push({ line: `${cardShort(b, c, { everyClass: true })}${c.plain ? ` · ${c.plain}` : ''}`, json: { ...cardJson(ctx, c), column: b.column(c) } });
  } else if (what === 'batches') {
    for (const x of b.batches.values()) if (!picked || picked.has(x.no)) rows.push({ line: batchLine(ctx, x), json: { label: `B${x.no}`, state: x.state, cards: x.cards.map((id) => b.cards.get(id)?.no), worker: x.worker } });
  } else if (what === 'runs') {
    for (const r of b.runs.values()) rows.push({ line: runLine(b, r), json: { label: `R${r.no}`, check: r.check, exit: r.exit, state: r.state, commit: r.commit } });
  } else if (what === 'probes') {
    return cmdProbes(ctx);
  } else if (what === 'reviews') {
    for (const r of b.reviews.values()) rows.push({ line: `V${r.no} ${r.kind === 'batch' ? b.label(r.batch) : 'debt'} round ${r.round} · ${r.reviewer} · ${r.verdict?.verdict ?? 'open'}`, json: { label: `V${r.no}`, kind: r.kind, verdict: r.verdict?.verdict ?? null } });
  } else if (what === 'decisions') {
    for (const d of [...b.decisions.values()].filter((x) => a.bool('all') || (b.decisionInForce(x) && !b.decisionReach(x).once))) rows.push({ line: `${decisionLine(b, d)}${b.decisionInForce(d) ? '' : ' (ended)'}${d.by !== 'owner' && b.decisionInForce(d) ? `   → ${ctx.m} overturn D${d.no} --words "…" ["<what holds instead>"]` : ''}`, json: { label: `D${d.no}`, text: d.text, scope: b.scopeCardNumbers(d.scope), inForce: b.decisionInForce(d) } });
  } else if (what === 'prunings') {
    for (const p of [...b.prunings.values()].filter((x) => a.bool('all') || b.pruningInForce(x) || x.proposed)) rows.push(pruningRow(b, p));
  } else if (what === 'changes') {
    for (const ch of a.bool('all') ? [...b.changes.values()].sort((x, y) => x.no - y.no) : [...new Set([...b.pendingChanges(), ...[...b.travelling].map((id) => b.changes.get(id)).filter((x) => x && !x.dropped && !x.inForce)])].sort((x, y) => x.no - y.no)) rows.push(changeRow(b, ch));
  } else if (what === 'questions') {
    for (const q of b.questions.values()) if (!picked || picked.has(q.no)) rows.push({ line: `Q${q.no} to ${askedTo(q)}: ${cut(q.text, 100)}${q.answer ? (q.answer.rewritten ? ` · ${q.answer.text}` : ' · answered') : b.withdrawnOf(q) ? ' · withdrawn' : q.default ? ` · default: ${cut(q.default, 40)}` : ''}${q.review ? ` · drift seen by ${b.label(q.review)}` : ''}`, json: { label: `Q${q.no}`, text: q.text, answered: !!q.answer, withdrawn: b.withdrawnOf(q)?.why ?? null, to: q.to, parts: partsJson(b, q) } });
  } else if (what === 'agents') {
    for (const x of b.agents.values()) rows.push({ line: `A${x.no} ${x.role} ${b.label(x.ref)} · ${x.state}`, json: { label: `A${x.no}`, role: x.role, state: x.state } });
    for (const l of b.leads.values()) rows.push({ line: `L${l.no} lead ${l.situation} · ${l.state}`, json: { label: `L${l.no}`, situation: l.situation, state: l.state } });
  } else if (what === 'series') {
    throw new Refusal('that list is gone: every line of work is in the list of tags', `do: ${ctx.cmd('list tags')}`);
  } else if (what === 'tags') {
    rows.push(...tagRows(b, a.get('family')));
  } else if (what === 'areas') {
    rows.push(...areaRows(b));
  } else if (what === 'refs') {
    rows.push(...refRows(b));
  } else if (what === 'sources') {
    rows.push(...sourceRows(b));
  } else {
    throw new Refusal(`list takes cards, findings, batches, runs, probes, reviews, decisions, prunings, changes, questions, agents, tags, areas, refs or sources, got ${what}`, `${ctx.m} list cards`);
  }
  // what the lead ended without his words since the last release: he reads it beside what waits for him
  const ended = what === 'findings' ? b.endedByLead() : [];
  if (ctx.json) return { [what]: rows.map((r) => r.json), ...(what === 'findings' ? { ended: ended.map((x) => ({ finding: b.findingLabel(x.key), title: x.finding.title, plain: x.finding.plain, by: x.end.by, why: x.end.why, at: x.end.at })) } : {}) };
  if (!rows.length) ctx.out(`no ${what}`);
  rows.forEach((r) => ctx.out(r.line));
  for (const x of ended) ctx.out(`ended without his words, not waiting: ${endedLine(b, x)}${x.finding.plain ? ` · ${x.finding.plain}` : ''}`);
}

export function cmdProbes(ctx) {
  const b = ctx.board();
  const rows = [];
  for (const p of b.probes.values()) {
    const cards = b.guardedCards(p);
    const last = b.lastRun((r) => r.probe === p.id && r.state === 'done', b.runsOfProbe(p.id)) ?? b.runs.get(p.run);
    rows.push({
      line: `P${p.no} ${cardsPhrase(cards)}${p.retired ? ' · retired' : ''}${p.exclusive ? ' · runs alone' : ''} · last ${last ? (last.exit === 0 && !last.tampered ? 'green' : last.tampered ? 'tampered' : notRunOf(last) ? 'not run' : 'red') + ` (R${last.no})` : 'never run'} · ${cut(p.cmd, 70)}`,
      json: { label: `P${p.no}`, card: cards[0]?.no ?? null, cards: cards.map((c) => c.no), cmd: p.cmd, retired: !!p.retired, exclusive: !!p.exclusive, last: last ? { run: `R${last.no}`, exit: last.exit } : null },
    });
  }
  if (ctx.json) return { probes: rows.map((r) => r.json) };
  if (!rows.length) ctx.out('no probes');
  rows.forEach((r) => ctx.out(r.line));
}

function heldBlockers(b) {
  return b.cardsIn('ideas').filter((c) => c.tags.includes('blocker') && b.entity(c.from)?.kind_ === 'review').sort(byRank);
}

function blockerScope(b, c) {
  const named = [...b.cardsOf(c.caused_by), ...(c.breaks?.ref && b.cards.has(c.breaks.ref) ? [b.cards.get(c.breaks.ref)] : [])];
  return named.length ? named : b.cardsOf(b.reviewScope(b.entity(c.from)));
}

// a requirement a change brings is told in that change's one item, never as an idea of its own
function broughtByChange(b) {
  const out = new Set();
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.inForce) continue;
    for (const p of changeParts(ch)) if (p.what === 'new') out.add(p.on);
  }
  return out;
}

function ownerIdeas(b) {
  const brought = broughtByChange(b);
  // a card from a remark on a pull request is a finding that waits on him or the session that leads the board, not on the list read at the release
  return b.cardsIn('ideas').filter((c) => c.plain && !brought.has(c.id) && (c.finding ? !!c.remark : !b.aboutCommissioned(c) && (!isProposal(c) || b.proposalAsks(c).length)));
}

const DAY_LABEL = "the lead's intake of the last day";
const DAY_WORDS = { taken: 'taken into Ready', put: 'put away', dropped: 'dropped', handed: 'given back to the agents' };

function intakeOf(ctx, b, now = clockMs()) {
  const since = now - 24 * 60 * 60 * 1000;
  const last = new Map();
  const lines = [];
  for (const e of b.events) {
    if (e.do === 'card.edit') {
      const c = b.cards.get(e.card);
      if (c?.handedBack?.n === e.n && Date.parse(e.at) >= since) last.set(c.id, { card: c, did: 'handed' });
      continue;
    }
    const did = e.do === 'card.accept' ? 'taken' : e.do === 'card.mark' ? { deferred: 'put', dropped: 'dropped' }[e.state] : null;
    if (!did || e.by !== 'lead' || !(Date.parse(e.at) >= since) || !Array.isArray(e.cards)) continue;
    const cards = e.cards.map((id) => b.cards.get(id)).filter(Boolean);
    for (const c of cards) last.set(c.id, { card: c, did, n: e.n });
    if (e.line) lines.push({ text: e.line, cards: cards.map((c) => c.no) });
  }
  if (!last.size) return null;
  const cards = [...last.values()].map(({ card, did, n }) => ({ no: card.no, title: card.title, did, undo: undoOfDay(b, card, did, n) }));
  return { label: DAY_LABEL, cards, lines };
}

// the undo is offered only while the card stands as the lead's own act left it: a mark someone set after it is theirs to undo, not the lead's
function undoOfDay(b, c, did, n) {
  if (did === 'taken') return b.column(c) === 'ready' ? 'drop' : null;
  return c.markN === n && (c.mark === 'deferred' || c.mark === 'dropped') ? 'bring back' : null;
}

export function intakeOut(ctx, b, { sentences = Infinity } = {}) {
  const i = intakeOf(ctx, b);
  if (!i) return [];
  const parts = Object.keys(DAY_WORDS).map((did) => [i.cards.filter((c) => c.did === did).map((c) => c.no), DAY_WORDS[did]]).filter(([nos]) => nos.length).map(([nos, what]) => `${plural(nos.length, 'card')} ${what} (${nos.join(' ')})`);
  const undo = i.cards.length ? ` · undo with ${ctx.m} reopen <card> --why "…", or for one taken in ${ctx.m} drop <card> --why "…" --words "…"` : '';
  const shown = i.lines.slice(Math.max(0, i.lines.length - sentences));
  const more = i.lines.length - shown.length;
  return [`${i.label}: ${parts.join(' · ')}${undo}`, ...shown.map((l) => `  ${l.text}`), ...(more ? [`  …and ${more} more: ${ctx.m} owner`] : [])];
}

// two changes that meet are one line on the later one's item; the order is never a question to him, and only two that cannot both hold ask him which gives way
function meetText(m) {
  const other = `C${m.change.no}`;
  return m.cannot ? `cannot both hold with ${other} on requirement ${m.req.no} as written: one of them gives way, and the owner chooses which` : `stands on ${other} at requirement ${m.req.no}: if ${other} is dropped or changed, this one is read again`;
}

// the requirements stale under a text that changed above them, as one line with how many and how many cards wait behind them
export function staleOwner(b) {
  const stale = [...b.cards.values()].filter((r) => r.kind === 'requirement' && b.suspended(r)).sort((x, y) => x.no - y.no);
  if (!stale.length) return null;
  const behind = [...new Set(stale.flatMap((r) => b.ledTo(r).filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !b.isDone(c)).map((c) => c.id)))].map((id) => b.cards.get(id));
  const nos = stale.map((r) => r.no);
  return { requirements: nos, cards: behind.map((c) => c.no).sort((x, y) => x - y), line: `${plural(stale.length, 'requirement')} stale, agreed under an earlier text above ${stale.length === 1 ? 'it' : 'them'}, and ${plural(behind.length, 'card')} behind ${stale.length === 1 ? 'it' : 'them'} wait${behind.length === 1 ? 's' : ''} until ${stale.length === 1 ? 'it' : 'each'} is agreed again, rewritten or pruned (${nos.slice(0, 10).join(' ')}${nos.length > 10 ? ` and ${nos.length - 10} more` : ''})` };
}

// the changes he agreed that nobody builds, as one line with how many and since when the oldest waits
export function unbuiltOwner(b) {
  const list = [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && !ch.applied && changeAgreed(b, ch) && nobodyBuilds(b, ch)).sort((x, y) => x.no - y.no);
  if (!list.length) return null;
  const since = list.map((ch) => changeAgreed(b, ch).at ?? ch.at).filter(Boolean).sort()[0] ?? null;
  const labels = list.map((ch) => `C${ch.no}`);
  return { changes: labels, since, line: `${plural(list.length, 'change')} you agreed ${list.length === 1 ? 'has' : 'have'} no work: nobody builds ${list.length === 1 ? 'it' : 'them'}${since ? `, ${list.length === 1 ? '' : 'the oldest '}agreed on ${localDay(since)}` : ''} (${labels.slice(0, 10).join(' ')}${labels.length > 10 ? ` and ${labels.length - 10} more` : ''})` };
}

const OWNER_KIND_ORDER = { question: 0, merge: 1, look: 2, idea: 4, change: 5 };

export const SAYS = 'he answers an agent with: ';

// a change above waits on him: only his words apply it
// one item per change: a change above, a change of a text on its way, and a change that brings a new requirement; one held for its account, or whose account still leaves a candidate unanswered, waits on whoever drafted it
function ownerChanges(b) {
  const brings = [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch?.what === 'new' && !ch.dropped && !ch.inForce && !changeAgreed(b, ch));
  return [...b.pendingChanges(), ...brings].filter((ch) => !ch.held && !b.overtaken(ch) && !b.laterOf(`change:${ch.id}`) && !unanswered(b, ch).length).sort((x, y) => x.no - y.no);
}

function changeItemParts(b, ch) {
  const card = b.cards.get(ch.on);
  const x = changeReach(b, ch);
  const today = ch.what === 'new' ? null : card?.plain ?? null;
  const set = ch.set ?? {};
  const will = ch.what === 'new' ? card?.plain ?? null : set.plain && set.plain !== card?.plain ? set.plain : null;
  const alters = ch.travels ? changeParts(ch).filter((p) => !p.primary).map((p) => partText(b, p)) : [];
  return { today, will, alters, builds: x.cards.map((c) => c.no), branches: x.holders.map((c) => c.no) };
}

// the owner looks at what was shown himself, so a look that a review gave the card still waits for him
function shownLooks(b) {
  return [...b.cards.values()].filter((c) => c.landed?.result === 'show' && b.column(c) === 'done' && !b.ownerLooked(c)).flatMap((c) => {
    const x = b.batches.get(c.landed.batch);
    return x?.landed && !x.kept && !x.sweep ? [{ card: c, batch: x }] : [];
  });
}

function shownItem(ctx, { card: c, batch: x }) {
  const name = String(c.no);
  const say = lookSay(name);
  const branch = x.landed.kept;
  const links = x.links ?? [];
  const told = lookTold(ctx.board(), c, links, say, branch);
  return { told, kind: 'look', item: name, label: name, name, say, title: c.title, default: null, options: [], since: c.landed.at, holds: 0, exhibits: [], ref: c.id, cards: [c.no], by: null, card: c.no, branch, links, line: `${name} · shown result · ${c.title}${branch ? ` · on the branch ${branch}` : ''}${links.length ? ` · to look at: ${links.join(' ')}` : ''}`, cmd: `${ctx.m} see ${c.no} --note "…" --words "…"` };
}

const waitsMemo = new WeakMap();

// a thing whose sentences cannot be told yet is held back from the owner and listed for whoever leads the board to write up
function tell(b, { items, withheld }, it) {
  const { told: t, ...rest } = it;
  if (!t || t.told) items.push(t ? { ...rest, told: t.told, about: t.about, gist: t.gist } : rest);
  else withheld.push({ ...rest, unwritten: t.unwritten, unclear: t.unclear });
}

export function ownerItems(ctx) {
  return ownerWaits(ctx).items;
}

// The first question of a board with no requirement tree, once it holds work: whether its work is traced to what the product promises. It holds nothing,
// since nothing is refused until he answers, so it stands apart from what waits on him.
export function traceItem(ctx) {
  const b = ctx.board();
  if (!traceAsked(b)) return null;
  const say = traceSay('trace');
  const t = traceTold(b, say);
  const told = t.told ?? t.english?.told ?? null;
  return { name: 'trace', say, told, line: 'the work on this board cannot be traced: it has no requirement tree; start one from the goal, or take the board out', cmd: `${ctx.m} trace start --words "…"`, out: `${ctx.m} trace out --words "…"` };
}

export function withheldWaits(ctx) {
  return ownerWaits(ctx).withheld;
}

function ownerWaits(ctx) {
  const b = ctx.board();
  const memo = waitsMemo.get(b);
  if (memo && memo.m === ctx.m) return memo;
  const items = [];
  const withheld = [];
  const acc = { items, withheld };
  const ticks = new Map(b.ownerTicksWaiting().filter((t) => t.card).map((t) => [t.card.id, t.card]));
  const reads = waitingReadings(b, b.ownerQuestions());
  for (const q of b.ownerQuestions()) {
    const held = cardsHeld(b, q).map((c) => c.no);
    const sifted = reads.get(q.id) ?? null;
    const parts = partsJson(b, q);
    const on = (what) => (q.acts ?? []).some((a) => a?.do === what && a.cards?.includes(q.card));
    const tick = q.card && !q.series && on('tick') && on('return') ? ticks.get(q.card) ?? null : null;
    const name = questionName(b, q);
    items.push({ kind: 'question', item: `Q${q.no}`, label: `Q${q.no}`, name, say: tick ? tickSay(name) : questionSay(name, q.options), tick: tick ? tick.no : null, title: q.text, default: q.default, options: q.options, parts, partLines: parts.complete ? partsLines(ctx, q) : q.scope ? [scopeLine(b, q)] : [], since: q.at, holds: held.length, exhibits: [], ref: q.id, cards: held, by: q.by, card: q.card ? b.cards.get(q.card)?.no ?? null : null, line: `${tick ? `${tick.no} · your tick, asked as Q${q.no}: ` : name === `Q${q.no}` ? `Q${q.no}: ` : `${name} · asked as Q${q.no}: `}${q.text}${q.options.length && !parts.complete ? ` · options: ${q.options.map((o, i) => `${i + 1}) ${o}`).join(' ')}` : ''}${q.default && !parts.complete ? ` (default since ${q.at}: ${q.default})` : ''}${held.length || (parts.waits?.refs ?? []).length ? ` · holds ${holdsText(parts.waits?.refs ?? [], held)}` : ''}${q.remark ? ` · the remark ${q.remark.url} on the pull request of ${b.label(q.remark.batch)}: you answer it there` : ''}`, cmd: ctx.cmd(`${answerArgs(b, q, pickOwed(b, q) || !q.options.length ? {} : { pick: '<n>' })} --words "…"`), remark: q.remark?.url ?? null, ...(sifted ? { sifted, hard: sifted.reading === 'hard' } : {}), ...(q.unclear ? { unclear: q.unclear } : {}) });
  }
  for (const x of b.prBatches().filter((y) => b.mergeWaitsOnOwner(y) && !b.laterOf(`merge:${y.id}`))) {
    const cards = b.cardsOf(x.active).map((c) => c.no);
    const look = b.lastLook(x);
    const say = mergeSay(`B${x.no}`);
    tell(b, acc, { told: mergeTold(b, b.cardsOf(x.active), x.pr.url, say), kind: 'merge', item: `B${x.no}`, label: `B${x.no}`, name: `B${x.no}`, say, title: `${prTitle(x.pr.url)} can be merged (B${x.no})`, url: x.pr.url, base: x.pr.base ?? b.branchOf(x.repo ?? null), default: null, options: [], since: look.at, holds: cards.length, exhibits: [], ref: x.id, cards, by: look.tool ? 'the tool' : look.by, card: null, look: lookText(b, look), lookParts: lookParts(look), line: `B${x.no} (card${cards.length > 1 ? 's' : ''} ${cards.join(' ')}) can be merged: ${x.pr.url}${(x.pr.base ?? b.branchOf(x.repo ?? null)) !== b.branchOf(x.repo ?? null) ? ` into ${x.pr.base}` : ''} · ${lookText(b, look)}`, cmd: `merge it on the forge; the tool lands it when it finds the work${b.engine.on ? '' : `: ${ctx.m} land B${x.no}`}` });
  }
  for (const x of shownLooks(b)) tell(b, acc, shownItem(ctx, x));
  for (const ch of ownerChanges(b)) {
    const t = touchOf(b, ch);
    const name = `C${ch.no}`;
    const edited = b.cards.get(ch.on);
    const say = changeSay(name);
    const parts = changeItemParts(b, ch);
    const meets = meetsOf(b, ch);
    const tail = [parts.alters.length ? `also: ${parts.alters.join('; ')}` : null, parts.builds.length ? `built by cards ${parts.builds.join(' ')}` : null, ...meets.map(meetText)].filter(Boolean).join(' · ');
    const cmd = ch.what === 'new' ? `${ctx.m} accept ${edited?.no} --words "…"` : `${ctx.m} change ${ch.travels ? 'agree' : 'apply'} ${name} --words "…"`;
    tell(b, acc, { told: changeTold(b, ch, t, say), kind: 'change', item: name, label: name, name, say, title: ch.summary, why: null, default: null, options: [], since: ch.at, holds: 0, exhibits: [], ref: ch.id, cards: parts.builds, by: ch.by, card: null, ...parts, meets: meets.map((x) => ({ change: `C${x.change.no}`, requirement: x.req.no, cannot: x.cannot })), reaches: [...(edited ? [edited.no] : []), ...t.requirements.map((c) => c.no)], touches: touchLines(b, t), line: `${name} · ${ch.travels ? 'change that travels with cards' : 'change above'}: ${ch.summary} · touches ${countsText(t)}${tail ? ` · ${tail}` : ''}`, cmd, partLines: [`or drop it: ${ctx.m} change drop ${name} --words "…"`] });
  }
  for (const p of b.pendingPrunings().filter((x) => !b.laterOf(`pruning:${x.id}`))) {
    const it = proposalWait(ctx, p);
    tell(b, acc, { ...it, told: pruneTold(b, p, touchOf(b, { what: 'prune', on: p.on }), it.say) });
  }
  for (const c of ownerIdeas(b)) {
    const refused = doorOn(b) && !!unbacked(b, c, { words: true });
    const say = ideaSay(`${c.no}`, isProposal(c), !refused);
    tell(b, acc, { told: refused ? unbackedIdeaTold(b, c, say) : ideaTold(b, c, isProposal(c) ? b.proposalAsks(c) : null, say), kind: 'idea', item: `${c.no}`, label: `${c.no}`, name: `${c.no}`, say, title: c.title, why: c.why ?? null, default: null, options: [], since: c.at, holds: 0, exhibits: [], ref: c.id, cards: [c.no], by: null, card: c.no, plains: { [c.no]: c.plain }, line: `${c.no} · ${isProposal(c) ? `proposal, since ${b.proposalAsks(c).map((x) => x.text).join(', and ')}` : c.remark ? 'asked on a pull request' : 'idea'} · ${c.title}: ${c.plain.replace(/[.!?]+$/, '')}`, asks: isProposal(c) ? b.proposalAsks(c).map((x) => x.text) : undefined, cmd: refused ? `${ctx.m} drop ${c.no} --why "…" --words "…"` : `${ctx.m} accept ${c.no} --words "…"`, partLines: refused ? [] : [`or put it away: ${ctx.m} drop ${c.no} --why "…" --words "…"`] });
  }
  items.sort((x, y) => !!y.hard - !!x.hard || y.holds - x.holds || OWNER_KIND_ORDER[x.kind] - OWNER_KIND_ORDER[y.kind] || Date.parse(x.since) - Date.parse(y.since));
  const out = { m: ctx.m, items, withheld };
  waitsMemo.set(b, out);
  return out;
}

const COUNTED = {
  config: ['setting'], 'card.add': ['card'], 'card.accept': ['acceptance'], 'card.consider': ['consideration'], 'card.mark': ['card mark'], 'card.rank': ['card move'], 'card.priority': ['priority set', 'priorities set'], 'card.edit': ['card edit'], 'card.form': ['form mark', 'form marks'], 'card.home': ['place in the tree', 'places in the tree'], phrase: ['phrase in the owner\'s language', 'phrases in the owner\'s language'],
  'card.return': ['card sent back', 'cards sent back'], 'card.done': ['done declaration'], 'card.see': ['look'], decision: ['rule'], answer: ['answer'], later: ['item put off', 'items put off'], 'later.back': ['item brought back', 'items brought back'], 'answer.act': ['act on an answer', 'acts on answers'], tick: ['tick'],
  tag: ['tag change'], engine: ['engine switch', 'engine switches'], fine: ['cleared flag'], 'owed.line': ['line of what is owed outside', 'lines of what is owed outside'], 'duty.agree': ['item agreed to go out', 'items agreed to go out'], 'probe.add': ['probe'], 'criterion.tests': ['naming of tests', 'namings of tests'], 'probe.retire': ['retired probe'], 'probe.repair': ['probe changed in place', 'probes changed in place'], 'probe.move': ['probe moved to a new file', 'probes moved to new files'], 'probe.unretire':['probe back on guard', 'probes back on guard'], 'probe.attach': ['card joined a probe', 'cards joined a probe'], 'probe.detach': ['card left a probe', 'cards left a probe'], 'probe.exclusive': ['change to how a probe runs', 'changes to how probes run'], exhibit: ['exhibit'], 'card.said': ['result from another board', 'results from another board'], 'card.origin': ['card sent back by another board', 'cards sent back by another board'], 'card.sent': ['hand-over to another board', 'hand-overs to another board'], 'card.handed': ['hand-over from another board', 'hand-overs from another board'], 'card.source': ['source reading', 'source readings'],
  init: ['board set up', 'boards set up'], 'batch.cancel': ['batch cancelled', 'batches cancelled'], 'batch.fail': ['batch failed', 'batches failed'], 'change.apply': ['change applied', 'changes applied'], run: ['check run', 'check runs'], prune: ['pruning', 'prunings'], 'prune.accept': ['pruning put in force', 'prunings put in force'], 'source.override': ['override of one source by another', 'overrides of one source by another'], 'source.under': ['source put under another', 'sources put under another'], release: ['release', 'releases'],
};

export function actsText(what) {
  const counts = new Map();
  for (const x of what.map(actName)) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].map(([x, n]) => (n === 1 ? (COUNTED[x]?.[0] ?? x) : plural(n, ...(COUNTED[x] ?? [`${x} act`])))).join(', ');
}

export function awayCards(ctx) {
  const by = new Map();
  for (const c of ctx.board().cardsIn('ready')) {
    if (!ctx.noCheckout(c.repo)) continue;
    if (!by.has(c.repo)) by.set(c.repo, []);
    by.get(c.repo).push(c);
  }
  return [...by].map(([repo, cards]) => ({ repo, cards }));
}

function ownWaiting(ctx, t) {
  const c = t.card;
  const cmd = t.proposed ? `${ctx.m} accept ${c.no} --words "…"` : `${ctx.m} tick ${c.no} --words "…"`;
  return { kind: 'task', item: String(c.no), label: String(c.no), name: String(c.no), say: taskSay(String(c.no), t.proposed), title: c.title, plain: c.plain ?? null, proposed: t.proposed, default: null, options: [], since: c.at, holds: t.holds.length, exhibits: [], ref: c.id, cards: [c.no], by: c.by, card: c.no, line: ownTaskLine(ctx, t), cmd };
}

const NAME_KIND = { question: 'question', tick: 'tick', merge: 'pull request to merge', look: 'shown result', idea: 'idea', change: 'change above', task: 'own task' };

function namedText(x) {
  return `${x.name} ${x.kind} "${cut(x.title, 50)}"${x.said ? ` (${x.said})` : ''}`;
}

export function ownerNames(ctx) {
  const b = ctx.board();
  return [...ownerItems(ctx), ...ownTasks(b).map((t) => ownWaiting(ctx, t))].map((it) => ({ name: it.name, kind: NAME_KIND[it.tick ? 'tick' : it.kind], title: it.gist ?? it.title, said: it.kind === 'merge' && it.lookParts ? `${it.lookParts.who} ${ageText(it.since)}` : null }));
}

const WITHHELD_KIND = { merge: 'a pull request to merge', look: 'a shown result', idea: 'an idea', change: 'a change above' };

function withheldItem(ctx, it) {
  const what = `${it.name}, ${it.kind === 'idea' && it.asks ? 'a proposed requirement' : it.item?.startsWith('X') ? 'a proposed pruning' : WITHHELD_KIND[it.kind]},`;
  const moves = it.unwritten.map((c) => ({ text: `${what} waits on the owner and is told to him from the line for him of card ${c.no} ${cut(c.title, 60)}, which has none: he does not see it until it has one`, cmd: `${ctx.m} edit ${c.no} --plain "<${c.kind === 'requirement' ? 'what it gives him, in his words' : 'what it changes for him, in his words'}>"` }));
  if (it.unclear.length) moves.push({ text: `${what} waits on the owner, but its own words name what he cannot know ("${cut(it.unclear[0], 60)}"): he does not see it until it is proposed again in plain words`, cmd: it.item?.startsWith('X') ? `${ctx.m} prune drop ${it.name} --why "…"` : `${ctx.m} change drop ${it.name} --why "…"` });
  return { kind: 'plain', line: moves[0].text, cards: it.unwritten.map((c) => c.no), lead: null, moves };
}

export function writeUpItems(ctx) {
  return [
    ...withheldWaits(ctx).map((it) => withheldItem(ctx, it)),
    ...consoleThings(ctx).map((t) => ({ kind: t.kind, line: t.line, cards: t.cards.map((c) => c.no), moves: consoleMoves(ctx, t) })),
  ];
}

function periodArg(ctx) {
  const raw = ctx.args.get('period');
  if (raw == null) return 'day';
  if (!Object.hasOwn(PERIODS, String(raw))) throw new UsageError(`--period is day, week or all, got ${raw}`, `${ctx.m} owner --period day|week|all`);
  return String(raw);
}

export function cmdOwner(ctx) {
  if (ctx.args.bool('wait')) return cmdOwnerWait(ctx);
  ctx.shortName();
  const period = periodArg(ctx);
  const b = ctx.board();
  const without = decidedWithout(b, period, clockMs());
  const items = ownerItems(ctx);
  const own = ownTasks(b);
  const m = merges(b);
  const writeUp = writeUpItems(ctx);
  const since = b.since.n;
  const words = b.ownerSentences(since);
  const landed = [...b.batches.values()].filter((x) => x.landed && x.landed.n > since);
  const reviews = openReviewList(b);
  const outside = outsideItems(ctx);
  const c = creditOut(b);
  const credit = c ? creditLine(b, c) : null;
  const held = holdLines(b);
  const owed = owedLines(ctx, { max: 20 });
  const unsynced = b.mode === 'shared' ? syncState(ctx) : null;
  const carried = carriedCards(b);
  const trace = traceItem(ctx);
  const stale = staleOwner(b);
  const unbuilt = unbuiltOwner(b);
  if (ctx.json) return { trace, stale, unbuilt, credit, unsynced, intake: intakeOf(ctx, b), holds: held, carried: carried.map((x) => ({ no: x.no, title: x.title, ...carriedJson(x) })), waiting: [...items, ...own.map((t) => ownWaiting(ctx, t))], own: ownJson(b), merges: m, to_write_up: writeUp, later: laterItems(b), outside, owed: openDuties(b).map((d) => dutyJson(b, d)), reviews, decided: decidedJson(b), decided_without: without, words: words.map((g) => ({ words: g.words, what: actsText(g.what), covered: [...g.covered], via: g.via, at: g.at })), landed: landed.map((x) => `B${x.no}`), health: health(ctx) };
  held.forEach((l) => ctx.out(l));
  if (stale) ctx.out(`${stale.line}   → ${ctx.m} show <requirement>`);
  if (unbuilt) ctx.out(`${unbuilt.line}   → ${ctx.m} show C<n>`);
  intakeOut(ctx, b).forEach((l) => ctx.out(l));
  if (unsynced) ctx.out(`the record stands unsynced since ${unsynced.since}: ${unsynced.why}   → ${ctx.cmd('sync')}`);
  if (words.length) {
    ctx.out("the owner's words since the start of today:");
    for (const g of words) ctx.out(`- "${g.words}" · ${actsText(g.what)}${g.covered.size ? ` on ${[...g.covered].join(' ')}` : ''} · via ${g.via ?? '?'} · ${g.at}`);
  }
  decidedWithoutLines(without).forEach((l) => ctx.out(l));
  ctx.out(`waiting on you${items.length || own.length || m.count ? '' : ': nothing'}`);
  items.forEach((it, i) => {
    ctx.out(`${i + 1}. ${it.told ? it.name : it.line}   → ${it.cmd}`);
    for (const l of it.told ?? []) ctx.out(`   ${l}`);
    for (const l of it.partLines ?? []) ctx.out(`   ${l}`);
    if (it.unclear) ctx.out(`   ${unclearMark(it.unclear)}`);
    if (it.sifted) ctx.out(`   ${siftedMark(it.sifted)}`);
    if (it.say.length) ctx.out(`   ${SAYS}${sayLine(it.say)}`);
  });
  if (trace) {
    ctx.out(`the board's first question, which holds nothing until you answer: ${trace.line}   → ${trace.cmd}, or take it out: ${trace.out}`);
    for (const l of trace.told ?? []) ctx.out(`   ${l}`);
    ctx.out(`   ${SAYS}${sayLine(trace.say)}`);
  }
  if (m.count) {
    ctx.out(`${mergesText(m)}:`);
    for (const x of m.batches) {
      ctx.out(`- ${x.batch} (card${x.cards.length > 1 ? 's' : ''} ${x.cards.join(' ')})${x.area ? ` · area ${x.area}` : ''} · ${x.url}${x.base !== b.branchOf(x.repo ?? null) ? ` into ${x.base}` : ''}${x.on ? ` · stands on ${x.on}` : ''}   → ${ctx.m} land ${x.batch} once it is merged`);
      ctx.out(`  ${x.can ? 'can be merged now' : 'in care'}: ${x.look ? x.look.line : 'not looked at yet'}${x.joined.length ? ` · card${x.joined.length > 1 ? 's' : ''} ${x.joined.join(' ')} joined it from a remark` : ''}`);
      if (x.blind) ctx.out(`  ${x.blind}`);
    }
  }
  if (own.length) {
    ctx.out('what you do yourself:');
    for (const t of own) {
      ctx.out(`- ${ownTaskLine(ctx, t)}`);
      if (t.card.plain) ctx.out(`  ${t.card.plain}`);
      ctx.out(`  ${SAYS}${sayLine(taskSay(String(t.card.no), t.proposed))}`);
    }
  }
  if (carried.length) {
    ctx.out('in work outside a batch:');
    for (const x of carried) ctx.out(`- ${x.no} ${cut(x.title, 80)} · ${carriedText(x).replace(/^carried outside a batch /, 'carried ')}`);
  }
  const put = putOffItems(b);
  if (put.length) {
    ctx.out('put off by you:');
    for (const x of put) ctx.out(`- ${x.label} ${cut(x.title.replace(/\s+/g, ' '), 100)} · ${x.text}   → bring it back: ${ctx.m} later ${x.label} --back --words "…" (he says ${laterSay(x.label).said})`);
  }
  if (writeUp.length) {
    ctx.out('to be written up for you, by whoever leads the board:');
    for (const x of writeUp) for (const move of x.moves) ctx.out(`- ${move.text}   → ${move.cmd}`);
  }
  if (outside.length) {
    ctx.out(outsideText(outside));
    for (const x of outside) ctx.out(`- ${x.line}   → ${x.cmd}`);
  }
  owed.forEach((l) => ctx.out(l));
  if (reviews.length) {
    ctx.out('reviews open:');
    for (const r of reviews) ctx.out(`- ${openReviewText(b, r)}`);
  }
}

export function waitingOnOwner(ctx) {
  const b = ctx.board();
  return [...ownerItems(ctx), ...ownTasks(b).map((t) => ownWaiting(ctx, t))];
}

// the lines one thing that waits on the owner prints when it is new
export function ownerItemLines(it) {
  const out = [it.kind === 'task' ? it.line : `${it.told ? it.name : it.line}   → ${it.cmd}`];
  if (it.kind === 'task' && it.plain) out.push(it.plain);
  out.push(...(it.told ?? []), ...(it.partLines ?? []));
  if (it.unclear) out.push(unclearMark(it.unclear));
  if (it.sifted) out.push(siftedMark(it.sifted));
  if (it.say.length) out.push(`${SAYS}${sayLine(it.say)}`);
  return out;
}

export async function cmdOwnerWait(ctx) {
  ctx.shortName();
  const { replaced, items } = await waitFor(ctx, { name: 'owner-wait', gather: (c) => waitingOnOwner(c).map((it) => ({ ...it, key: `${it.kind}:${it.ref}` })) });
  if (ctx.json) return { new: items.map((it) => ({ kind: it.kind, item: it.item, line: it.line, ...(it.told ? { told: it.told } : {}), cmd: it.cmd, says: it.say.map((s) => s.said) })), replaced };
  if (replaced) {
    ctx.out('replaced by a newer wait on this machine: nothing is printed here');
    return;
  }
  ctx.out(`new, waiting on you: ${items.length}`);
  items.forEach((it, i) => {
    const [head, ...rest] = ownerItemLines(it);
    ctx.out(`${i + 1}. ${head}`);
    rest.forEach((l) => ctx.out(`   ${l}`));
  });
}

export function cmdHealth(ctx) {
  ctx.shortName();
  const key = ctx.args.pos[0];
  if (key) {
    const d = healthDetail(ctx, key.replace(/-/g, '_'));
    if (ctx.json) return d;
    ctx.out(`${d.indicator.label}: ${d.indicator.text}`);
    for (const x of d.items) {
      const said = x.fine ? 'the owner said it is fine' : x.cleared?.text ?? x.answered?.text ?? x.doubt?.text ?? null;
      const what = x.files ? x.files.map((f) => f.text).join('; ') : x.why ?? x.text ?? x.detail ?? '';
      ctx.out(`${x.label ?? x.commit ?? ''}${what ? ` · ${what}` : ''}${said ? ` · ${said}` : ''}`);
    }
    return;
  }
  const h = health(ctx);
  if (ctx.json) return h;
  for (const x of Object.values(h)) ctx.out(`${x.label}: ${x.text}${x.lag ? ` · ${x.lag}` : ''}${x.detail ? ` · ${x.detail}` : ''}   → ${x.cmd}`);
}

export function cmdStats(ctx) {
  const s = stats(ctx);
  if (ctx.json) return s;
  printStats(ctx, s);
}

export function cmdPace(ctx) {
  const p = paceJson(ctx.board(), { tag: ctx.args.get('tag') ? tagArg(ctx, ctx.args.get('tag')) : null });
  if (ctx.json) return p;
  ctx.out(p.text);
}

const num = (v) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : v ?? '-');

export function printStats(ctx, s) {
  const kv = (o) => Object.entries(o).map(([k, v]) => `${k} ${num(v)}`).join(' · ');
  ctx.out(`cards: ${kv(s.cards.columns)} | ${kv(s.cards.kinds)}`);
  ctx.out(`batches: ${num(s.batches.count)} · cards per batch ${num(s.batches.cardsPerBatch)} · open→report ${s.batches.openToReport != null ? secs(s.batches.openToReport) : '-'} · report→land ${s.batches.reportToLand != null ? secs(s.batches.reportToLand) : '-'} · came back ${num(s.batches.cameBack)}`);
  for (const [k, v] of Object.entries(s.runs)) ctx.out(`runs ${k}: green ${num(v.green)} · red ${num(v.red)} · flaky ${num(v.flaky)} · median ${v.medianSecs != null ? secs(v.medianSecs) : '-'}`);
  ctx.out(`landings: ${kv(s.landings)}`);
  ctx.out(`probes: registered ${num(s.probes.registered)} · red then green ${num(s.probes.redThenGreen)}`);
  for (const [k, v] of Object.entries(s.reviews)) ctx.out(`reviews ${k}: ${num(v.count)} · findings ${num(v.findings)} · confirmed blockers ${num(v.confirmed)} · most rounds ${num(v.maxRound)}`);
  ctx.out(`defects that escaped (caused_by): ${num(s.escaped)}`);
  ctx.out(`questions: answered ${num(s.questions.answered)} · on a default ${num(s.questions.onDefault)} · open ${num(s.questions.open)}`);
  for (const [k, v] of Object.entries(s.agents)) ctx.out(`agents ${k}: ${num(v.count)} · ${secs(v.secs)} · tokens ${v.tokens != null ? num(v.tokens) : '-'} · cost ${v.cost != null ? num(v.cost) : '-'}`);
  ctx.out(`writes: ${kv(s.writes)} · per done card ${num(s.writesPerDoneCard)}`);
  if (s.sift) ctx.out(`decision model: ${num(s.sift.calls)} calls · tokens ${num(s.sift.tokens)} · no answer ${num(s.sift.failed)} · ${Object.entries(s.sift.tasks).map(([k, v]) => `${k} ${num(v.calls)} (${num(v.tokens)} tokens)`).join(' · ')}`);
  if (s.sift?.questions) ctx.out(questionStatsText(s.sift.questions));
  if (s.sift?.strangers) ctx.out(strangerStatsText(s.sift.strangers));
}

export function gate(ctx, tag) {
  const tree = tag && ctx.board().tagSubtree(tag);
  const inScope = (c) => !tag || c.tags.some((t) => tree.has(t));
  runWaitingProbes(ctx, inScope);
  const read = readAtGate(ctx, inScope);
  const b = ctx.board();
  // what his words released over as not proven waits for nothing more: neither the landed card that lacks the proof nor its tick
  const letGo = new Set(unprovenWork(b, releaseRequirements(b, inScope)).filter((x) => releasedOver(b, x)).flatMap((x) => x.landed.map((c) => c.id)));
  const reasons = [];
  const lines = [];
  const open = [...b.cards.values()].filter((c) => inScope(c) && ['ready', 'doing', 'checking'].includes(b.column(c)) && !(b.column(c) === 'checking' && letGo.has(c.id)));
  open.sort((x, y) => (y.tags.includes('blocker') - x.tags.includes('blocker')) || byRank(x, y));
  const blockers = open.filter((c) => c.tags.includes('blocker'));
  if (open.length) {
    reasons.push(`${open.length} open card${open.length > 1 ? 's' : ''}${blockers.length ? ` (${blockers.length} blocker${blockers.length > 1 ? 's' : ''})` : ''}`);
    lines.push(`open: ${open.slice(0, 12).map((c) => `${c.no}${c.tags.includes('blocker') ? ' (blocker)' : ''} ${b.column(c)}`).join(' · ')}`);
  }
  // a blocker an agent filed carries no release tag: it holds the release of the card it is about or breaks, and with neither named, of every card its review covered
  const held = heldBlockers(b).filter((c) => inScope(c) || (c.finding && blockerScope(b, c).some(inScope)));
  if (held.length) {
    reasons.push(`${plural(held.length, 'blocker')} waiting in ideas`);
    lines.push(`held in ideas: ${held.map((c) => `${c.no} (blocker of ${b.label(c.from)})`).join(' · ')} (${acceptCmd(ctx, held)})`);
  }
  if (hasTree(b)) {
    const o = outsideTree(ctx, { repo: b.product });
    lines.push(`not in the tree${o.rev ? ` at ${short(o.rev)}` : ''}: ${outsideCounts(outsideTotals(o))} (${ctx.m} outside)`);
    for (const r of o.branches.filter((x) => x.branch?.level !== 'sub').slice(0, 12)) lines.push(`  ${r.branch ? `${r.branch.no} · ${cut(r.branch.title, 50)}` : 'outside the tree'} · ${outsideCounts(r.counts)}`);
    if (codeUnreadLine(o)) lines.push(codeUnreadLine(o));
    // which entries a landing opened was known only while landings took the lists; a record with no take has one report, the counts above
    const { fresh, older } = b.outsideTaken ? splitOutside(b, o.code.measured ? o.entries : o.entries.filter((x) => x.kind !== 'code')) : { fresh: [], older: [] };
    if (fresh.length) {
      lines.push(`not in the tree, opened since the rule took hold, holding nothing: ${plural(fresh.length, 'entry', 'entries')}`);
      for (const e of fresh.slice(0, 12)) lines.push(`  ${e.handle} · ${entryOpenedText(b, e.opened)}`);
      if (fresh.length > 12) lines.push(`  and ${fresh.length - 12} more (${ctx.m} outside)`);
    }
    if (older.length) lines.push(`not in the tree from before the rule took hold, holding nothing: ${plural(older.length, 'entry', 'entries')} (${olderTrend(b, older.length)})`);
  }
  const unbackedWork = landedUnbackedWork(b, inScope);
  if (unbackedWork.length) lines.push(`landed with no requirement behind it, holding nothing: ${unbackedWork.map((c) => `${c.no} (${cut(c.title, 50)})`).join(' · ')}`);
  lines.push(...gateLines(b, read));
  const owed = b.debt(null);
  const debt = tag ? { cards: 0, lines: 0 } : owed;
  if (tag) {
    for (const x of owed.batches) {
      const n = b.cardsOf(x.active).filter(inScope).length;
      if (!n) continue;
      debt.cards += n;
      debt.lines += x.landed.lines ?? 0;
    }
    debt.cards += owed.looks.filter(inScope).length;
  }
  if (debt.cards) {
    reasons.push(`debt ${plural(debt.cards, 'card')}`);
    lines.push(`debt: ${plural(debt.cards, 'card')}, ${plural(debt.lines, 'line')} (${ctx.m} review --debt)`);
  }
  const tip = targetTip(ctx);
  const behind = deliversPr(b) ? behindRemote(ctx, tip) : null;
  if (behind) {
    if (behind.note) lines.push(behind.note);
    if (behind.text) {
      reasons.push(`${b.target} behind ${behind.name}`);
      lines.push(behind.text);
    }
  }
  // the release runs every gate, whatever its setting: a check not run at the tip runs now in the target's checkout
  let tc;
  const checkout = () => {
    if (tc === undefined) {
      tc = null;
      try { tc = ctx.targetCheckout(b.product); } catch {}
    }
    return tc;
  };
  const tipRuns = new Map();
  for (const c of tip ? b.config.checks() : []) {
    // a run that read the CI result of the push branch at the tip counts as one made here; a check that reads CI is never started by the gate
    const atTip = () => ctx.board().lastRun((x) => x.check === c.name && !x.probe && x.configured && x.state === 'done' && x.commit === tip && !x.dirty);
    if (!atTip() && !c.ci && checkout()) runCommand(ctx, { check: c.name, cmd: c.cmd, cwd: tc, where: 'target', repo: null, timeout: c.timeout, exclusive: c.exclusive, retries: c.retries });
    const r = atTip();
    if (r) tipRuns.set(c.name, r);
    const when = whenText(b.config.gateWhen(c.name));
    if (!r) {
      reasons.push(`${c.name} not run at the tip`);
      lines.push(`${c.name} (${when}): not run at ${short(tip)} (${ctx.m} run ${c.name} in the target checkout)`);
    } else if (notRunOf(r)) {
      reasons.push(`${c.name} not run at the tip`);
      lines.push(`${c.name} (${when}): not run at ${short(tip)}, ${notRunReason(r)} (R${r.no})`);
    } else if (r.exit !== 0) {
      reasons.push(`${c.name} red at the tip`);
      lines.push(`${c.name} (${when}): RED at ${short(tip)} (R${r.no})`);
    } else lines.push(`${c.name} (${when}): green at ${short(tip)} (R${r.no})`);
  }
  lines.push(...runCriteriaAtTip(ctx, { tip, tipRuns, inScope }));
  const after = ctx.board();
  const kept = heldByWork(ctx, after, inScope);
  const rows = kept.rows;
  if (rows.length) {
    const k = requirementStanding(after, rows);
    lines.push(`requirements: ${k.waiting.length} waiting for work · ${k.inWork.length} in work · ${k.delivered.length} delivered`);
    const named = (list) => list.map((x) => `${x.req.no} (${cut(x.req.title, 50)})`).join(' · ');
    if (k.waiting.length) lines.push(`waiting for work, holding nothing: ${named(k.waiting)}`);
    const bare = k.inWork.filter((x) => !x.landed.length);
    if (bare.length) lines.push(`in work, nothing in the product yet, holding nothing: ${named(bare)}`);
    const holdingIds = new Set(kept.unproven.map((x) => x.req.id));
    const rest = [...k.waiting, ...k.inWork].filter((x) => !holdingIds.has(x.req.id));
    if (rest.length) lines.push(`not delivered, holding nothing: ${plural(rest.length, 'requirement')}`);
  }
  const by = (o) => `released over by the owner's words on ${o.at.slice(0, 10)}${o.words ? ` ("${cut(o.words, 60)}")` : ''}`;
  // a requirement both half landed and not proven is one entry: its criteria stand under the first change that names it
  const told = new Set();
  const entry = (x) => {
    const own = told.has(x.req?.id) ? null : kept.unproven.find((u) => u.req.id === x.req?.id);
    if (own) told.add(own.req.id);
    const [, ...criteria] = own ? unprovenLines(after, own) : [];
    return { head: partlyLine(after, x), criteria };
  };
  if (kept.changes.holding.length) {
    reasons.push(`${plural(kept.changes.holding.length, 'change')} partly landed`);
    lines.push(`partly landed: the release would ship behaviour no text in force describes. The earlier text stays in force with its mark, and what of each is in the product is listed here:`);
    for (const x of kept.changes.holding) {
      const e = entry(x);
      lines.push(`  ${e.head}`, ...e.criteria.map((l) => `  ${l}`));
    }
    lines.push('  ways out: finish it, narrow its text to what landed, revert what landed, or release over it with your words');
  }
  for (const x of kept.changes.over) {
    const e = entry(x);
    lines.push(`partly landed, ${by(releasedOver(after, x))}: ${e.head}`, ...e.criteria);
  }
  const alone = kept.unproven.filter((x) => !told.has(x.req.id));
  const unproven = alone.filter((x) => !releasedOver(after, x));
  if (unproven.length) {
    reasons.push(`${plural(unproven.length, 'requirement')} built and not proven`);
    lines.push('built and not proven: work of these is in the product, and the criteria named under each are not proven:');
    for (const x of unproven) lines.push(...unprovenLines(after, x).map((l) => `  ${l}`));
  }
  for (const x of alone.filter((y) => releasedOver(after, y))) {
    const [head, ...rest] = unprovenLines(after, x);
    lines.push(`not proven, ${by(releasedOver(after, x))}: ${head}`, ...rest);
  }
  const { loose } = kept;
  if (loose.count) {
    const what = `${plural(loose.count, 'commit')} on ${after.branchOf(null)} that no card brought, since the rule that work stands under a requirement took hold (${loose.commits.slice(0, 8).map((h) => h.slice(0, 7)).join(' ')}${loose.count > 8 ? ' …' : ''})`;
    const over = commitsReleasedOver(after, loose.commits);
    if (over) lines.push(`not integrated, ${by(over)}: ${what}`);
    else {
      reasons.push(`${plural(loose.count, 'commit')} not integrated`);
      lines.push(`not integrated: ${what}`);
    }
  }
  if (kept.changes.holding.length || unproven.length || reasons.some((r) => r.endsWith('not integrated'))) lines.push('each of these holds the release until it is settled or your words release over it');
  const known = knownRedLines(ctx.board(), []);
  if (known.length) lines.push(...known.map((l) => `known red: ${l.replace(/ It is not yours.*$/, '')}`));
  const ticks = b.ownerTicksWaiting().filter((t) => (t.card ? inScope(t.card) && !letGo.has(t.card.id) : !tree || tree.has(t.series.tag)));
  if (ticks.length) {
    reasons.push(`${ticks.length} tick${ticks.length > 1 ? 's' : ''} waiting`);
    lines.push(`ticks: ${ticks.map((t) => (t.card ? t.card.no : t.series.tag)).join(' ')}`);
  }
  const qs = b.questionsOpen().filter((q) => !tag || namesNothing(b, q) || cardsAbout(b, q).some(inScope));
  const blocks = (q) => cardsHeld(b, q).some((c) => inScope(c) && !b.isDone(c) && c.mark !== 'dropped');
  // read as given: laterOf ends a put-off once its tag's cards are done, and a question put off until a tag of this release must still wait after it then
  const putOff = (q) => b.laters.get(`q:${q.id}`) ?? null;
  const off = (q) => {
    const l = putOff(q);
    return l ? ` (put off ${untilText(b, l.until)})` : '';
  };
  const waitsAfter = (q) => {
    const l = tag ? putOff(q) : null;
    return !!l?.until.tag && tree.has(l.until.tag);
  };
  // a question put off to a day, a card or a tag holds no release, nor one put off until a tag of this release
  const asked = qs.filter((q) => q.to !== 'outside' && !b.laterOf(`q:${q.id}`) && !waitsAfter(q));
  const blocking = asked.filter(blocks);
  if (blocking.length) {
    reasons.push(`${blocking.length} open question${blocking.length > 1 ? 's' : ''} blocking a card`);
    lines.push(`questions: ${blocking.map((q) => `Q${q.no}`).join(' ')}`);
  }
  const idle = asked.filter((q) => !blocks(q));
  if (idle.length) lines.push(`questions that block no card, holding nothing: ${idle.map((q) => `Q${q.no}`).join(' ')}`);
  const afterTag = qs.filter((q) => q.to !== 'outside' && waitsAfter(q));
  if (afterTag.length) lines.push(`waiting after the release, not holding it: ${afterTag.map((q) => `Q${q.no}${off(q)}`).join(' ')}`);
  const outside = qs.filter((q) => q.to === 'outside');
  if (outside.length) lines.push(`waiting outside, not holding the release: ${outside.map((q) => `Q${q.no}`).join(' ')}`);
  return { ready: !reasons.length, reasons, lines };
}

// the release proves the [run] criteria of every delivered requirement again with the runs it made or found at the tip, and adds none for them:
// a criterion with a test of its own by that test's run, one agreed before tests of their own by its check's run; a criterion with no test of its own is listed
function runCriteriaAtTip(ctx, { tip, tipRuns, inScope }) {
  if (!tip) return [];
  const b = ctx.board();
  const proven = [];
  const lost = [];
  const missing = [];
  const testAtTip = (p) => b.lastRun((r) => r.probe === p.id && r.state === 'done' && r.commit === tip, b.runsOfProbe(p.id));
  for (const x of requirementRows(b)) {
    if (!inScope(x.card) || !b.sameRepo(x.card.repo, null)) continue;
    const items = x.state.own.items.filter((y) => y.c.by === 'run');
    if (!items.length) continue;
    const bare = items.filter((y) => !ownTested(y));
    if (bare.length && !x.state.changed) missing.push({ card: x.card, bare, suite: bare.filter((y) => y.suite && y.ok) });
    if (!x.delivered && !x.state.notMet?.length) continue;
    const runs = items.map((y) => {
      if (y.named) {
        const r = b.lastRun((z) => z.commit === tip && b.outcomeRun(z, y.named.check) && speaksFor(z, y.named), b.runsOfCheck(y.named.check));
        const outcomes = r ? outcomesFor(r, y.named) : null;
        const verdict = namedVerdict(outcomes);
        const failed = (outcomes ?? []).filter((z) => z.outcome === 'failed').map((z) => `"${z.name}"`);
        const probes = (y.tests ?? []).map((p) => ({ p, r: testAtTip(p) }));
        const red = [...(failed.length ? [`${failed.join(', ')} failed (R${r.no})`] : []), ...probes.filter((z) => z.r && (z.r.exit !== 0 || z.r.tampered) && !notRunOf(z.r)).map((z) => `P${z.p.no} red (R${z.r.no})`)];
        return { y, red, ok: verdict === 'green' && probes.every((z) => z.r && z.r.exit === 0 && !z.r.tampered) };
      }
      if (y.tests?.length) {
        const at = y.tests.map((p) => ({ p, r: testAtTip(p) }));
        const red = at.filter((z) => z.r && (z.r.exit !== 0 || z.r.tampered) && !notRunOf(z.r));
        return { y, red: red.map((z) => `P${z.p.no} red (R${z.r.no})`), ok: at.every((z) => z.r && z.r.exit === 0 && !z.r.tampered) };
      }
      if (!y.suite || !tipRuns.size) return { y, red: [], ok: false };
      const r = tipRuns.get(y.check) ?? null;
      return { y, red: r && r.exit !== 0 && !notRunOf(r) ? [`${y.check} red (R${r.no})`] : [], ok: !!r && r.exit === 0 };
    });
    const changing = b.changingCriteria(x.card);
    const red = runs.filter((z) => z.red.length && !changing.has(z.y.index));
    if (red.length) lost.push({ card: x.card, red });
    else if (runs.every((z) => z.ok)) proven.push(x.card);
  }
  const out = [];
  if (proven.length) out.push(`delivered requirements proven again at ${short(tip)} by the runs of this gate: ${cut(proven.map((c) => c.no).join(' '), 300)}`);
  if (lost.length) {
    out.push(`no longer proven at ${short(tip)}: ${lost.length}, a test or check of their own red there`);
    for (const l of lost.slice(0, 20)) out.push(`  ${l.card.no} · ${cut(l.card.title, 60)} · ${l.red.map((z) => `[run] ${z.y.index + 1}: ${z.red.join(', ')}`).join(', ')}`);
    if (lost.length > 20) out.push(`  and ${lost.length - 20} more: ${cut(lost.slice(20).map((l) => l.card.no).join(' '), 300)}`);
  }
  if (missing.length) {
    out.push(`requirements with a [run] criterion that has no test of its own: ${missing.length} (${ctx.m} probe <requirement> --test "<test name>" --criterion <n>)`);
    for (const m of missing.slice(0, 20)) out.push(`  ${m.card.no} · ${cut(m.card.title, 60)} · ${m.bare.map((y) => `[run] ${y.index + 1}`).join(', ')}${m.suite.length ? ` · proven by the whole suite only: ${m.suite.map((y) => `[run] ${y.index + 1}`).join(', ')}` : ''}`);
    if (missing.length > 20) out.push(`  and ${missing.length - 20} more: ${cut(missing.slice(20).map((m) => m.card.no).join(' '), 300)}`);
  }
  return out;
}

// what holds the release until it is settled or the owner's words release over it
function heldByWork(ctx, b, inScope) {
  const rows = releaseRequirements(b, inScope);
  const unproven = unprovenWork(b, rows);
  // a requirement agreed with its cards whose cards have all landed lacks only its proof, and is told as not proven alone
  const named = new Set(unproven.map((x) => x.req.id));
  const partly = partlyLanded(b, inScope).filter((x) => x.ch || x.landed.length < x.live.length || !named.has(x.req.id));
  return {
    rows,
    unproven,
    changes: { holding: partly.filter((x) => !releasedOver(b, x)), over: partly.filter((x) => releasedOver(b, x)) },
    loose: notIntegrated(ctx),
  };
}

function behindRemote(ctx, tip) {
  const b = ctx.board();
  const dir = ctx.repoDir(b.product, { quiet: true });
  if (!dir || !tip) return null;
  const t = freshTarget(ctx, dir, { repo: b.product });
  const note = t.unfetched ? `git could not fetch ${b.target} from ${t.remote} (${t.unfetched}): ${t.tip ? `judged against ${t.name} as fetched before, at ${short(t.tip)}` : `there is no ${t.name} fetched before`}` : null;
  const then = b.config.checks().length ? `, then ${ctx.m} gate there` : '';
  const text = t.tip && !isAncestor(dir, t.tip, tip) ? `${b.target} at ${short(tip)} does not hold ${t.name} at ${short(t.tip)}, where the work lands: pull it in the checkout of ${b.target}${then}` : null;
  return { name: t.name, note, text };
}

export function cmdGate(ctx) {
  const tag = ctx.args.get('tag') ? tagArg(ctx, ctx.args.get('tag')) : undefined;
  if (ctx.args.bool('over')) releaseOver(ctx, tag);
  const g = gate(ctx, tag);
  ctx.exitCode = g.ready ? 0 : 1;
  if (ctx.json) return g;
  g.lines.forEach((l) => ctx.out(l));
  ctx.out(g.ready ? 'ready' : `not ready: ${g.reasons.join(', ')}`);
}

// his words release over everything of the three kinds the gate holds on as the record stands, as one item; what changes after them holds the release again
function releaseOver(ctx, tag) {
  ctx.requireOwner('release', 'releasing over what the gate holds on');
  const b = ctx.board();
  const tree = tag && b.tagSubtree(tag);
  const inScope = (c) => !tag || c.tags.some((t) => tree.has(t));
  const held = heldByWork(ctx, b, inScope);
  const changes = held.changes.holding;
  const unproven = held.unproven.filter((x) => !releasedOver(b, x));
  const commits = held.loose.count && !commitsReleasedOver(b, held.loose.commits) ? held.loose.commits : [];
  if (!changes.length && !unproven.length && !commits.length) throw new Refusal('nothing that words can release over holds the release; nothing is recorded', ctx.cmd(`gate${tag ? ` --tag ${tag}` : ''}`));
  // a requirement agreed with its cards is both a change and a requirement, under one key
  const items = new Map();
  for (const x of [...changes, ...unproven]) {
    const item = items.get(x.key) ?? { key: x.key, landed: [] };
    item.landed = [...new Set([...item.landed, ...x.landed.map((c) => c.id)])];
    if (x.unproven) item.unproven = x.unproven.map((u) => u.text);
    items.set(x.key, item);
  }
  ctx.append([{ do: 'gate.over', tag: tag ?? undefined, changes: [...items.values()], commits: commits.length ? commits : undefined }]);
  const said = [
    ...changes.map((x) => partlyLine(b, x)),
    ...unproven.map((x) => `requirement ${x.req.no} (${cut(x.req.title, 60)}), ${plural(x.unproven.length, 'criterion', 'criteria')} not proven`),
    ...(commits.length ? [`${plural(commits.length, 'commit')} that no card brought`] : []),
  ];
  ctx.out(`released over by the owner's words: ${said.join('; ')}`);
}

// A visit has no runner of its own: it runs the worker's, so its output is read the worker's way.
const outputKey = (role) => `runner.${role === 'visit' ? 'worker' : role}.output`;

const PLAN_WORD = { ideas: 'idea', agreed: 'agreed', ready: 'ready', owner: 'ready', doing: 'in work', checking: 'checking', done: 'done', delivered: 'delivered', parked: 'put away', dropped: 'dropped' };
const PLAN_LAST = ['done', 'delivered', 'dropped'];

function checkingWaits(b, c) {
  const items = b.itemsToGo(c);
  if (items.length) return items.map((d) => ({ text: d.agreed ? `${b.label(d)} to go out` : `your yes to ${b.label(d)}` }));
  const st = b.cardStatus(c);
  const item = st.items.find((x) => !x.ok);
  if (!item) return !st.reviewOk ? [{ text: 'a review' }] : [];
  if (item.type === 'probe') return [{ text: `probe P${item.probe.no} to pass` }];
  if (item.type === 'look') return [{ text: 'a look by someone else' }];
  if (item.type === 'close') return [{ text: 'the lead to close it' }];
  if (item.c.by === 'owner') return [{ text: 'your tick' }];
  if (item.c.by === 'see') return [{ text: 'a look by someone else' }];
  return [{ text: `a green run of ${item.detail?.check ?? 'the check'}` }];
}

function planWaits(b, c, col) {
  if (PLAN_LAST.includes(col)) return [];
  const out = b.holdingBack(c).map((h) => {
    if (h.kind === 'after') return { card: h.card.no };
    if (h.kind === 'requirement') return { text: `requirement ${h.card.no} to be agreed again`, card: h.card.no };
    if (h.kind === 'question') return { text: `the answer to Q${h.question.no}` };
    return { text: blockerText(h) };
  });
  if (col === 'checking') out.push(...checkingWaits(b, c));
  if (col === 'agreed' && b.requirementState(c).changed) out.push({ text: 'your agreement again' });
  if (col === 'owner') out.push({ text: c.accepted ? 'you to do it' : 'you to take it' });
  if (col === 'ready' && !out.length && b.unshaped(c)) out.push({ text: 'a criterion' });
  return out;
}

// Every card, the ones not finished first in the order work would be taken.
function planCards(b) {
  const started = (c) => ['doing', 'checking'].includes(b.column(c));
  return [...b.cards.values()].sort((x, y) => (PLAN_LAST.includes(b.column(x)) - PLAN_LAST.includes(b.column(y))) || (started(y) - started(x)) || byRank(x, y));
}

// What Work reads for its rows. A row leaves out what is empty, and its title is in `titles`.
function planJson(ctx, { withEvidence = false } = {}) {
  const b = ctx.board();
  const cards = planCards(b);
  return {
    tags: b.seriesTags().map((tag) => {
      const s = b.series.get(tag);
      const crit = tagCriteria(s);
      return { tag, family: familyOf(tag), title: s?.title ?? null, state: b.tagState(tag), criteria: crit.length, hold: crit.filter((x) => x.ticked).length };
    }),
    cards: cards.map((c) => {
      const col = b.column(c);
      const word = col === 'agreed' && b.requirementState(c).changed ? 'changed since agreed' : col === 'owner' && !c.accepted ? 'idea' : PLAN_WORD[col] ?? col;
      const row = {
        no: c.no, plain: c.plain ?? null, kind: c.kind, column: col, word, tags: c.tags, refs: c.refs, area: c.area ?? null,
        after: b.cardsOf(c.after).filter((a) => a.mark !== 'dropped').map((a) => a.no), from: b.cameFrom(c).map((x) => x.no), to: b.ledTo(c).filter((x) => x.mark !== 'dropped').map((x) => x.no),
        waits: planWaits(b, c, col), look: c.exhibits.length,
        ...(withEvidence ? { levels: evidence(ctx, c).map((x) => x.level), landed: landedJson(c), proof: proofOf(b, c) } : {}),
      };
      return Object.fromEntries(Object.entries(row).filter(([k, v]) => k === 'no' || k === 'column' || k === 'word' || !(v == null || v === 0 || (Array.isArray(v) && !v.length) || (k === 'kind' && v === 'task'))));
    }),
    changes: planChangesJson(b, cards),
  };
}

function landedJson(c) {
  return c.landed ? { commit: short(c.landed.commit), at: c.landed.at } : c.done ? { commit: null, at: c.done.at } : null;
}

function planChangesJson(b, cards) {
  const ch = planChanges(b);
  const open = cards.filter((c) => !PLAN_LAST.includes(b.column(c)) && !started(b, c));
  return {
    ...ch,
    cards: ch.cards.map((x) => {
      if (!x.struck || x.kinds.indexOf('dropped') < 0) return x;
      const c = b.find('card', x.no);
      const next = c && open.find((y) => byRank(c, y) < 0);
      return { ...x, before: next ? next.no : null };
    }),
  };
}

const started = (b, c) => ['doing', 'checking'].includes(b.column(c));

function planLevels(ctx, b, plan) {
  const levels = String(ctx.args.get('by') ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const families = plan.tags.map((t) => t.family).filter(Boolean);
  for (const l of levels) {
    if (LEVELS.includes(l) || families.includes(l)) continue;
    const have = [...new Set(families)].sort();
    throw new Refusal(`--by ${l}: no tag has that family, and it is neither request nor area; the families are ${have.length ? have.join(', ') : 'none yet'}`, ctx.cmd('plan --by <family>[,<family>…]'));
  }
  if (new Set(levels).size < levels.length) throw new Refusal('--by names a level twice', ctx.cmd('plan --by <family>[,<family>…]'));
  return levels;
}

// The outline of the work as Work shows it, as text, or what changed in its shape since the start of today: it reads and records nothing.
export function cmdPlan(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const plan = planJson(ctx, { withEvidence: true });
  const titles = Object.fromEntries([...b.cards.values()].map((c) => [c.no, c.title]));
  if (ctx.json) return { plan, titles };
  const tag = a.has('tag') ? tagArg(ctx, a.get('tag')) : null;
  const keep = tag ? (r) => r.tags.includes(tag) : undefined;
  if (a.bool('changes')) {
    if (a.has('by') || a.bool('done')) throw new Refusal('--changes lists the changed rows flat: --by and --done do not apply to it', ctx.cmd('plan --changes'));
    changesText({ plan, titles }, { keep }).forEach((l) => ctx.out(l));
    return;
  }
  planText({ plan, titles }, { by: planLevels(ctx, b, plan), keep, done: a.bool('done'), narrowed: !!tag }).forEach((l) => ctx.out(l));
}

function boardJson(ctx) {
  const b = ctx.board();
  const cfg = b.config;
  const col = (name) => b.cardsIn(name).map((c) => cardJson(ctx, c));
  const doing = b.openBatches().map((x) => {
    const agent = liveAgent(b, x.id) ?? [...b.agents.values()].filter((a) => a.ref === x.id).pop() ?? null;
    const alive = !!(agent && agent.state === 'running' && pidAlive(agent.pid));
    const session = handHeld(b, x) ? holderName(b, x) : null;
    const status = x.state === 'back' ? `back: ${backReason(b, x)}` : x.state === 'reported' ? (b.needsReview(x) ? 'waits for a review' : heldText(ctx, x) ?? prText(b, x) ?? 'ready to land') : checkoutWait(x) ?? 'working';
    return {
      batch: `B${x.no}`, session, worker: x.worker, model: x.model ?? agent?.model ?? null, secs: Math.round((clockMs() - Date.parse(x.at)) / 1000), attempt: Math.max(1, b.attemptsUsed(x)),
      line: (alive && x.state === 'open' && !checkoutWait(x) && lastLine(agentLogPath(ctx.root, agent), cfg.get(outputKey(agent.role)))) || status, state: x.state, agent: agent ? `A${agent.no}` : null,
      alive, worktree: x.worktree, bring: x.bring, pr: x.pr?.url ?? null, checks: x.pr ? b.lastLook(x)?.gates ?? null : null, cards: b.cardsOf(x.active).map((c) => cardJson(ctx, c)),
    };
  });
  const done = b.cardsIn('done').sort((x, y) => (y.landed?.n ?? y.done?.n ?? 0) - (x.landed?.n ?? x.done?.n ?? 0));
  const parked = b.cardsIn('parked');
  const h = health(ctx);
  const words = wordsJson(b);
  const outside = hasTree(b) ? outsideTree(ctx, { repo: b.product }) : null;
  return {
    n: b.n, at: nowIso(),
    board: {
      goal: b.goal, root: ctx.root, loop: b.loop, mode: cfg.get('mode'), intake: cfg.get('intake'), engineTags: b.engineTags(), leadThread: leadThread(ctx), silence: leadSilence(ctx), target: b.target, landCheck: cfg.landCheck(), push: cfg.get('push.branch'),
      engine: engineStatus(ctx), lead: boardLead(ctx), engineAt: b.engine.at ?? null, wip: cfg.get('wip'), attempts: cfg.get('attempts'), since: b.since.at,
      budget: budgetUse(b),
      credit: creditJson(b),
      unsynced: b.mode === 'shared' ? syncState(ctx) : null,
      holds: holds(b).map(holdJson),
    },
    decidedWithout: Object.fromEntries(Object.keys(PERIODS).map((p) => [p, decidedWithout(b, p, clockMs())])),
    tags: b.seriesTags().map((tag) => {
      const s = b.series.get(tag);
      const p = b.seriesProgress(tag);
      const rules = b.decisionsInForce().filter((d) => (d.scope ?? []).includes(`tag:${tag}`)).length;
      const engine = (b.engineTags() ?? []).some((v) => tag === v || b.tagAncestors(tag).includes(v));
      return { tag, family: familyOf(tag), title: s?.title ?? null, declared: !!s?.declared, done: p.done, total: p.total, state: b.tagState(tag), engine, notes: rules ? [`${rules} rule${rules > 1 ? 's' : ''} pinned`] : [] };
    }),
    families: familiesOf(b.seriesTags()),
    plan: planJson(ctx, { withEvidence: true }),
    tree: treeJson(ctx),
    trace: { ...traceJson(b), item: traceItem(ctx) },
    pace: paceJson(b),
    columns: {
      ideas: col('ideas'),
      ready: col('ready'), doing, carried: carriedCards(b).map((c) => cardJson(ctx, c)), checking: col('checking'),
      done: { count: done.length, latest: done.slice(0, 30).map((c) => cardJson(ctx, c)) },
      parked: { count: parked.length, latest: parked.slice(-10).map((c) => cardJson(ctx, c)) },
    },
    requirements: requirementRows(b).map((x) => ({
      ...cardJson(ctx, x.card), plain: x.card.plain ?? null, column: b.column(x.card), line: requirementText(b, x.card), done: x.done, seen: x.seen, delivered: x.delivered,
      origin: orderedOf(b, x.card)?.origin ?? null, ordered: orderedJson(b, x.card),
      delivered_by: x.state.by, delivery: deliveryJson(x.state), changed: x.state.changed, diff: x.state.changed ? lineDiff(x.card.agreed.text, agreedText(x.card)).slice(0, DIFF_LINES) : [],
      cut: x.cut.map((c) => ({ no: c.no, title: c.title, column: b.column(c) })),
    })),
    branches: branchesJson(b, { waiting: waitingOnOwner(ctx).map((it) => ({ cards: [...new Set([...(it.cards ?? []), ...(typeof it.card === 'number' ? [it.card] : [])].map(Number))] })) }),
    wall: wallJson(b, { outside, waiting: waitingOnOwner(ctx).map((it) => ({ name: it.name, kind: it.kind, title: it.gist ?? it.title, cards: [...new Set([...(it.cards ?? []), ...(typeof it.card === 'number' ? [it.card] : [])].map(Number))] })) }),
    order: b.wholeOrder().map((c) => c.no),
    own: ownJson(b),
    outside: outsideItems(ctx),
    stale: staleOwner(b),
    unbuilt: unbuiltOwner(b),
    later: putOffItems(b),
    merges: merges(b),
    handed: handedList(ctx),
    owed: openDuties(b).map((d) => dutyJson(b, d)),
    waiting: ownerItems(ctx).map(({ kind, item, label, name, say, tick, title, default: def, options, parts, sifted, unclear, since, holds, exhibits, ref, cards, by, card, url, base, look, lookParts: seen, why, plains, touches, today, will, alters, builds, branches, meets, branch, links, told, about, gist }) => ({ kind, item, label, name, say, tick, title, default: def, options, ...(told ? { told, about, gist } : {}), ...(kind === 'question' ? { parts, ...(sifted ? { sifted } : {}), ...(unclear ? { unclear } : {}) } : {}), since, holds, exhibits, ref, cards, by, card, ...(kind === 'merge' ? { url, base, look, lookParts: seen } : {}), ...(kind === 'idea' ? { why, plains } : {}), ...(kind === 'change' ? { touches, today, will, alters, builds, branches, meets } : {}), ...(kind === 'look' ? { branch, links } : {}) })),
    agents: [...b.agents.values()].filter((a, i, all) => a.state === 'running' || i >= all.length - 20).map((a) => {
      const alive = a.state === 'running' && pidAlive(a.pid);
      return {
        label: `A${a.no}`, by: a.by === 'engine' ? 'engine' : 'session', role: a.role, on: b.label(a.ref), name: b.batches.get(a.ref)?.worker && a.role === 'worker' ? b.batches.get(a.ref).worker : a.role === 'reviewer' ? b.reviews.get(a.ref)?.reviewer ?? null : null, cards: cardNos(b, a.ref), model: a.model, secs: a.secs ?? Math.round((clockMs() - Date.parse(a.at)) / 1000),
        tokens: a.usage ? (a.usage.input ?? 0) + (a.usage.output ?? 0) : null, line: (alive && lastLine(agentLogPath(ctx.root, a), cfg.get(outputKey(a.role)))) || a.state, alive, state: a.state, at: a.at,
      };
    }),
    reviews: openReviewList(b),
    known: b.allKnownRed().map((k) => ({ check: k.check, probe: k.probe ? b.label(k.probe) : null, repo: k.repo, target: b.branchOf(k.repo), card: k.card.no, run: k.run ? b.label(k.run) : null, since: k.commit })),
    away: awayCards(ctx).map((x) => ({ repo: x.repo, cards: x.cards.map((c) => c.no), since: x.cards.map((c) => c.at).sort()[0] })),
    settle: consoleThings(ctx).map((t) => ({ kind: t.kind, line: t.line, cards: t.cards.map((c) => c.no) })),
    matters: leadMatters(ctx).map((x) => ({ kind: x.kind, line: x.line, cmd: x.cmd, cards: x.cards.map((c) => c.no) })),
    health: Object.fromEntries(Object.entries(h).map(([k, { cmd, ...v }]) => [k, v])),
    intake: intakeOf(ctx, b),
    answered: saidToday(b),
    words,
    decided: decidedJson(b),
    titles: Object.fromEntries([...b.cards.values()].map((c) => [c.no, c.title])),
    roles: roleNames(b),
    feed: b.events.filter((e) => e.do !== 'ref.state' && e.do !== 'ci.seen').slice(-50).reverse().map((e) => feedLine(b, e)),
    ...liveState(ctx),
  };
}

// The owner's latest words, newest first.
function wordsJson(b) {
  return b.ownerWords(b.since.n).slice(-30).reverse().map((g) => ({ words: g.words, what: actsText(g.what), covered: [...g.covered], via: g.via, at: g.at }));
}

function creditJson(b) {
  const c = creditOut(b);
  return c ? { since: c.since, next: new Date(c.next).toISOString(), said: c.said, agent: `A${c.last.no}`, short: `no credit or usage left since ${clock(c.since)}`, line: creditLine(b, c), unzoned: creditLine(b, c, clockMs(), (iso, key) => `{${key}}`) } : null;
}

function siftWhat(b, e) {
  if (e.task === 'home') return `where ${plural(e.asked ?? 0, 'card')} belong${e.asked === 1 ? 's' : ''} in the requirement tree`;
  if (e.task === 'stranger') {
    const card = b.cards.get(e.on);
    return `a question to the owner${card ? ` about card ${card.no}` : ''} before it was filed${e.unclear?.length ? `, and read ${e.unclear.join(', ')} as hard to follow: it was refused` : ''}`;
  }
  const on = b.cards.get(e.on) ?? b.changes.get(e.on);
  const what = on ? (on.kind_ === 'change' ? `C${on.no}` : `${on.kind === 'requirement' ? 'requirement' : 'card'} ${on.no}`) : String(e.on ?? '').replace(/^source:/, '');
  return e.file ? `${what} against ${e.file}` : what;
}

function feedLine(b, e) {
  const roles = roleNames(b);
  const who = (name) => (roles[name] ? `${roles[name]} ${name}` : name);
  let text = `${who(e.by)} ${e.do}`;
  let level = 'plain';
  const L = (id) => b.label(id);
  switch (e.do) {
    case 'card.add': text = `${who(e.by)} filed ${e.no}: ${cut(e.title, 60)}`; break;
    case 'sift': text = `the decision model sifted ${siftWhat(b, e)}${e.failed ? ': no answer' : ''}${e.tokens != null ? ` (${plural(e.tokens, 'token')})` : ''}`; break;
    case 'batch.open': text = `B${e.no} open for worker ${e.worker}`; break;
    case 'batch.report': text = `${L(e.batch)} reported by ${who(e.by)}`; break;
    case 'batch.adopt': text = `${L(e.batch)} took the checkout of ${who(e.by)} on ${e.branch}`; break;
    case 'batch.green': text = `${L(e.batch)} green on the target, waits for its pull request`; level = 'ok'; break;
    case 'batch.pr': text = `${L(e.batch)} in a pull request: ${cut(e.url, 80)}`; break;
    case 'pr.seen': text = `${L(e.batch)}'s pull request ${e.tool ? 'seen by the tool' : `looked at by ${who(e.by)}`}: gates ${e.gates} · ${plural((e.remarks ?? []).length, 'remark')} · ${e.mergeable ? 'can be merged' : 'cannot be merged yet'}`; level = e.gates === 'red' ? 'warn' : 'plain'; break;
    case 'pr.blind': text = `${L(e.batch)}'s pull request: pr.status ${cut(String(e.said ?? ''), 80)}`; level = 'warn'; break;
    case 'pr.wake': text = `${L(e.batch)}'s pull request woken${e.why ? `: ${cut(e.why, 60)}` : ''}`; break;
    case 'batch.join': text = `${(e.cards ?? []).map(L).join(' ')} joined ${L(e.batch)}'s pull request from a remark`; break;
    case 'batch.land': text = e.result === 'show' ? `${L(e.batch)} shown${e.kept ? ` on ${e.kept}` : ''}` : e.result === 'record' ? `${L(e.batch)} recorded` : e.result === 'report' ? `${L(e.batch)} finished by its report` : `${L(e.batch)} landed at ${short(e.commit)}`; level = 'ok'; break;
    case 'batch.reverting': text = `${L(e.batch)} revert made on ${e.branch}, waits for its pull request`; break;
    case 'batch.unreverting': text = `${L(e.batch)} revert forgotten, its pull request was closed: ${e.why}`; break;
    case 'batch.fail':
      if (e.kind === 'known') {
        const fix = e.card ? b.cards?.get?.(e.card)?.no : null;
        text = `${L(e.batch)} landed on a check already red on the target: ${cut(e.detail ?? '', 120)}${fix ? `, fixed by card ${fix}` : ''}`;
        level = 'warn';
        break;
      }
      if (e.kind === 'hook') {
        text = `${L(e.batch)} not landed: the repository's commit hook refused the landing: ${cut(e.detail ?? '', 120)}`;
        level = 'warn';
        break;
      }
      if (e.kind === 'refused') {
        text = `${L(e.batch)} not landed: git refused the landing merge with no file in conflict: ${cut(e.detail ?? '', 120)}`;
        level = 'warn';
        break;
      }
      text = `${L(e.batch)} ${e.kind}`; level = e.kind === 'busy' ? 'warn' : 'bad'; break;
    case 'run': text = `R${e.no} ${e.probe ? 'probe' : e.check} ${e.state === 'running' ? 'started' : verdictWord(e)}`; level = e.state === 'running' ? 'plain' : e.exit === 0 ? 'ok' : notRunOf(e) ? 'warn' : e.expect === 'fail' ? 'plain' : 'bad'; break;
    case 'review.verdict': text = `${L(e.review)} ${e.verdict}`; level = e.verdict === 'changes' ? 'warn' : 'ok'; break;
    case 'question': text = `Q${e.no} to ${askedTo(e)}: ${cut(e.text, 60)}`; level = 'warn'; break;
    case 'decision': text = `D${e.no}: ${cut(e.text, 60)}`; break;
    case 'later': text = e.back ? `${who(e.by)} brought ${plural((e.items ?? []).length, 'item')} back` : `${who(e.by)} put ${plural((e.items ?? []).length, 'item')} off ${untilText(b, e.until)}`; break;
    case 'answer': text = `${L(e.question)} answered by ${who(e.by)}${e.who ? ` (given by ${e.who})` : ''}${e.pick ? ` with option ${e.pick}` : ''}: ${cut(e.text, 60)}${e.refused ? ` · its act was not done: ${cut(e.refused, 60)}` : ''}`; break;
    case 'answer.act': text = `${L(e.question)}: ${e.pick ? `the act of option ${e.pick} ${e.refused ? `was not done: ${cut(e.refused, 60)}` : 'done'}` : 'no act of its options is done'} by ${who(e.by)}`; break;
    case 'card.accept': text = `${who(e.by)} accepted ${(e.cards ?? []).map(L).join(' ')}`; break;
    case 'card.consider': text = e.back ? `${who(e.by)} took ${(e.cards ?? []).map(L).join(' ')} out of consideration` : `${who(e.by)} took ${(e.cards ?? []).map(L).join(' ')} into consideration${e.note ? `: ${cut(e.note, 60)}` : ''}`; break;
    case 'card.changelog': {
      const lines = [].concat(e.entries ?? e.entry ?? []);
      text = lines.length ? `${L(e.card)} changelog ${lines.length > 1 ? 'lines' : 'line'} by ${who(e.by)}: ${cut(lines.map((x) => x.line).join(' · '), 60)}` : `${L(e.card)} carries no changelog line, said ${who(e.by)}`;
      break;
    }
    case 'release': text = `version ${e.version} written into the changelog by ${who(e.by)}: ${e.leaves ? plural(e.leaves.length, 'requirement') : plural((e.cards ?? []).length, 'card')}`; level = 'ok'; break;
    case 'card.done': text = `${(e.cards ?? []).map(L).join(' ')} declared done by ${who(e.by)}`; break;
    case 'card.home': text = `card ${L(e.card)} ${e.home ? `placed under requirement ${L(e.home)}` : 'read as fitting no branch'} ${e.hand ? `by ${who(e.by)}` : `by the decision model${Number.isFinite(e.p) ? ` (${e.p.toFixed(2)})` : ''}`}`; break;
    case 'card.carry': text = e.off ? `${L(e.card)} carried by nobody any more, said ${who(e.by)}` : `${L(e.card)} carried by ${e.carrier} outside a batch`; break;
    case 'card.return': text = e.by === 'owner' ? `${L(e.card)} returned by the owner` : `${L(e.card)} sent back${e.why ? `: ${cut(e.why, 60)}` : ''}`; level = 'warn'; break;
    case 'exhibit': text = `exhibit for ${L(e.card)}: ${e.file}`; break;
    case 'tick': text = `${tickedTag(e) ?? (e.cards ? e.cards.map(L).join(' ') : L(e.card))} ticked by the owner${e.cards ? ' in one act' : ''}`; level = 'ok'; break;
    case 'tag':
    case 'series': text = `${who(e.by)}: tag ${e.tag} ${tagEventText(e, b.loopedParents.has(e.id))}`; break;
    case 'review.open': text = `V${e.no} open for reviewer ${e.reviewer}${e.batch ? ` on ${L(e.batch)}` : ' on the debt'}`; break;
    case 'agent.start': text = `${e.role} A${e.no} started on ${L(e.ref)}`; break;
    case 'agent.end': text = `${b.agents.get(e.agent)?.role ?? 'agent'} ${L(e.agent)} ended: ${e.state}`; level = e.state === 'done' ? 'plain' : 'warn'; break;
    case 'agent.resume': {
      const told = [e.answered ? `the answer to ${e.answered.map(L).join(' ')}` : null, e.back ? `that its batch came back (${e.back})` : null, e.news ? cut(e.news, 120) : null].filter(Boolean);
      text = `${L(e.agent)} resumed in its T3 thread${told.length ? `, told ${told.join('; ')}` : e.again ? ' after the stop' : ''}`;
      break;
    }
    case 'agent.gone': text = `${L(e.agent)}: T3 no longer has its thread, so a fresh worker takes its batch once something new comes`; level = 'warn'; break;
    case 'lead.open': text = `L${e.no} ${e.situation}${e.ref ? ` on ${L(e.ref)}` : ''}`; level = 'warn'; break;
    case 'lead.close': text = `${L(e.lead)} closed: ${cut(e.note ?? '', 60)}`; break;
    case 'remote.down': text = `${e.remote} cannot be reached${b.otherRepo(e.repo) ? ` in ${e.repo}` : ''}: ${cut(e.said ?? '', 60)}`; level = 'warn'; break;
    case 'remote.up': text = `the remote answers again${b.otherRepo(e.repo) ? ` in ${e.repo}` : ''}`; level = 'ok'; break;
    case 'push': text = e.state === 'pushed' ? `${short(e.commit)} pushed to ${e.remote}/${e.branch}` : e.state === 'refused' ? `${short(e.commit)} not pushed: ${e.remote}/${e.branch} holds commits ${e.target ?? 'the target'} lacks` : `${short(e.commit)} not pushed to ${e.remote}/${e.branch}: ${cut(e.said ?? '', 60)}`; level = e.state === 'pushed' ? 'ok' : e.state === 'refused' ? 'bad' : 'warn'; break;
    case 'batch.stand': text = `${L(e.agent)} stood down on ${L(e.batch)}: ${e.carrier ?? 'its carrier'} carries it`; break;
    case 'push.held': text = e.said ? `${short(e.commit)} held back from the branch: ${cut(e.said, 60)}` : `${short(e.commit)} no longer held back`; level = e.said ? 'warn' : 'plain'; break;
    case 'ci': text = e.state === 'blind' ? `CI on ${e.branch} not followed: ${cut(e.said ?? '', 60)}` : e.state === 'ended' && e.none ? `CI of ${short(e.commit)} on ${e.branch}: no CI run came${e.said ? `: ${cut(e.said, 60)}` : ''}` : e.state === 'ended' ? `CI of ${short(e.commit)} on ${e.branch} ended without a result${e.said ? `: ${cut(e.said, 60)}` : ''}` : e.state === 'going' ? `CI of ${short(e.commit)} on ${e.branch} ${e.unseen ? 'not concluded yet' : e.first ? 'runs' : 'runs again'}${e.asks && e.said ? `: ${cut(e.said, 120)}` : ''}` : `CI of ${short(e.commit)} on ${e.branch} ${e.state}`; level = e.state === 'green' || e.state === 'going' || e.none ? 'ok' : e.state === 'red' ? 'bad' : 'warn'; break;
    case 'batch.retry': text = `${L(e.batch)}: the engine tries its landing again`; break;
    case 'engine': text = `engine ${e.on ? 'on' : 'off'}`; break;
    case 'pause': text = e.on === false ? `the board started again by ${who(e.by)}` : `the board ${e.soft ? 'stopping, its agents asked to end,' : 'stopped at once'} by ${who(e.by)}`; level = 'warn'; break;
    case 'batch.revert': text = `${L(e.batch)} reverted`; level = 'bad'; break;
    case 'phrase': text = `${who(e.by)}: a phrase in the owner's language for "${cut(e.key, 60)}"`; break;
    case 'owed.line': text = e.text ? `the owner: ${e.system} owes "${cut(e.text, 50)}" ${momentText(e.moment)}` : `the owner took off the line for ${e.system} ${momentText(e.moment)}`; break;
    case 'duty.edit': text = `${L(e.duty)} changed by ${who(e.by)}: it waits for the owner's yes`; break;
    case 'duty.agree': text = `${L(e.duty)} agreed by the owner: ${cut(onOneLine(e.text), 60)}`; level = 'ok'; break;
    case 'duty': text = e.card ? `O${e.no} is to go out from card ${L(e.card)}: ${cut(onOneLine(e.text), 60)}` : `O${e.no} owed outside for ${e.ref}: ${cut(e.text, 60)}`; level = 'warn'; break;
    case 'duty.done': text = e.where ? `${L(e.duty)} is out, recorded by ${who(e.by)}: ${cut(e.where, 60)}` : `${L(e.duty)} done outside by ${who(e.by)}: ${cut(e.note ?? '', 60)}`; level = 'ok'; break;
    case 'duty.skip': text = `${L(e.duty)} skipped by ${who(e.by)}: ${cut(e.why ?? '', 60)}`; break;
    default: break;
  }
  const about = [e.batch, e.review, e.lead, e.question, e.card, e.ref, e.agent ? b.agents.get(e.agent)?.ref : null, e.duty ? b.duties.get(e.duty)?.card : null, e.id, e.do === 'decision' ? e.about : null];
  const cards = e.cards?.length ? b.cardsOf(e.cards).map((c) => c.no) : about.map((x) => (x ? cardNos(b, x) : [])).find((x) => x.length) ?? [];
  const ruling = e.do === 'decision' ? b.decisions.get(e.id) : null;
  const rule = ruling && b.decisionReach(ruling).once && b.decisionInForce(ruling) ? `D${ruling.no}` : null;
  return { at: e.at, text, level, cards, ...(rule ? { rule } : {}) };
}

export function cmdBoard(ctx) {
  if (ctx.json) return boardJson(ctx);
  const b = ctx.board();
  for (const name of ['ideas', 'ready', 'owner', 'doing', 'checking', 'done', 'parked', 'requirements']) {
    if (name === 'requirements') {
      const rows = requirementRows(b);
      if (!rows.length) continue;
      ctx.out(`REQUIREMENTS (${rows.length})`);
      for (const x of rows) {
        ctx.out(`  ${cardShort(b, x.card)} · ${b.column(x.card)}: ${requirementText(b, x.card)}`);
        for (const c of x.cut) ctx.out(`    ${c.no} · ${c.title} (${b.column(c)})`);
      }
      continue;
    }
    const cards = b.cardsIn(name);
    if (name === 'owner' && !cards.length) continue;
    if (name === 'owner') {
      ctx.out(`THE OWNER'S OWN (${cards.length})`);
      for (const c of cards) ctx.out(`  ${cardShort(b, c)}${c.accepted ? '' : ' (proposed)'}`);
      continue;
    }
    ctx.out(`${name.toUpperCase()} (${cards.length})`);
    if (name === 'doing') {
      for (const x of b.openBatches()) {
        ctx.out(`  ${batchLine(ctx, x)}`);
        for (const c of b.cardsOf(x.active)) ctx.out(`    ${cardShort(b, c)}`);
      }
      for (const c of carriedCards(b)) ctx.out(`  ${cardShort(b, c)} · ${carriedText(c)}`);
      continue;
    }
    const shown = name === 'done' ? cards.slice(-10) : cards;
    for (const c of shown) ctx.out(`  ${cardShort(b, c)}${name === 'ready' && b.waitsForRelease(c) ? ' (waits for the release)' : b.blocked(c) ? ' (blocked)' : ''}${name === 'ready' && b.unshaped(c) ? ' (unshaped)' : ''}${b.outsideEngine(c) ? " (outside the engine's tags)" : ''}${name === 'ready' && ctx.noCheckout(c.repo) ? ` (no checkout of ${c.repo} here)` : ''}${name === 'ready' && ctx.lacks(c).length ? ` (needs ${ctx.lacks(c).join(', ')}: not reached here)` : ''}`);
    if (shown.length < cards.length) ctx.out(`  … ${cards.length - shown.length} more`);
  }
}

export { proposals };

// what a landing served, card by card, as its record keeps it
function servedJson(b, served) {
  const no = (id) => b.cards.get(id)?.no ?? null;
  return Object.fromEntries(Object.entries(served).map(([id, x]) => [no(id), {
    requirements: (x.requirements ?? []).map((r) => ({ requirement: no(r.requirement), text: r.text, tense: r.tense ?? null })),
    changes: (x.changes ?? []).map((c) => ({ change: `C${b.changes.get(c.change)?.no ?? '?'}`, text: c.text })),
    commits: x.commits ?? [],
    tests: (x.tests ?? []).map((t) => ({ criterion: `${no(t.card)}.${t.criterion + 1}`, tests: t.tests })),
  }]));
}

function servedLines(b, served) {
  return Object.entries(servedJson(b, served)).map(([no, x]) => {
    const what = [...x.requirements.map((r) => `requirement ${r.requirement} (text v${r.text}${r.tense ? `, ${r.tense === 'builds' ? 'builds a change on its way' : 'restores a text in force'}` : ''})`), ...x.changes.map((c) => `${c.change} (text v${c.text})`)];
    const tests = x.tests.filter((t) => t.tests.length).map((t) => `${t.criterion} ${t.tests.map((n) => `"${n}"`).join(', ')}`);
    return `served by card ${no}: ${what.join(', ') || 'no requirement'} · ${plural(x.commits.length, 'commit')}${x.commits.length ? ` ${x.commits.map(short).join(' ')}` : ''}${tests.length ? ` · tests ${tests.join('; ')}` : ''}`;
  });
}
