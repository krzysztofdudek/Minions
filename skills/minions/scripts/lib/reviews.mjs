import { writeLog } from './logs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { NEXT } from './store.mjs';
import { revParse, git, keepRef, writeRootPointer, topLevel, head, gitDir, commonDir, scopeFrom } from './git.mjs';
import { folderChanges } from './ownfolder.mjs';
import { runCommand } from './runs.mjs';
import { showsFault, unrunText, PROBE_TIMEOUT, recordingOnBoard, recordingText } from './probes.mjs';
import { commandProblem, resultNow, shownText, SHOWN_FORM } from './faultshown.mjs';
import { fileCards, plainRefusal, KINDS, KINDS_TEXT, NEED_RE, RESULTS } from './cmd-board.mjs';
import { plainProblem } from './plain.mjs';
import { partsProblem, partsEvent, splitOption } from './asked.mjs';
import { spawnLines, workerPrompt, placeRoot, notLandedLines, worktreePath, removeWorktree, land, engineLands, newCode, hashCode, refuseOwnerName, targetOf, freshTarget, noTarget, addsToTarget } from './batches.mjs';
import { Refusal, realpath, cut, short, ensureDir, plural, insidePath, samePath, hasWords } from './util.mjs';
import { leavesNamed, failingTest, brokenAt, notAgreed } from './bring.mjs';
import { liveAgent } from './moves.mjs';
import { runnerOf } from './runners.mjs';
import { boardFolder } from './health.mjs';
import { reviewersClear, debtFlags, flagAuthors, flagBatches, flagSettled, unjudgedItems, entryLabel } from './flags.mjs';
import { protection, protectRules, ownChecks } from './batches.mjs';
import { DIFFICULTIES } from './agents.mjs';
import { breaksOf, criterionOf, LEAF_HOW } from './breaks.mjs';
import { engineStartsText } from './engine.mjs';
import { heldAt } from './served.mjs';
import { proposes, branchOf, sameProposal, proposalLines, prunedOf, pruningOf, knockEvent, knockLine } from './proposals.mjs';
import { isProposal, guardCards, readsReleaseNotes, agreedRequirement } from './state.mjs';
import { CHANGELOG, noCardLine } from './changelog.mjs';
import { isMatter, matterNames, requirementsNamed, holdsMatters, namesRequirements } from './door.mjs';
import { devContainersOf, removeDevContainers, removeDevImages } from './containers.mjs';
import { siftFindings } from './sift.mjs';
import { checkMissing, emptyCriterion } from './input.mjs';
import { verdictProblem } from './verdictform.mjs';

function refuseWorker(ctx, batches) {
  const by = ctx.who.by;
  const top = topLevel(ctx.cwd);
  for (const x of batches) {
    const own = x.workers.includes(by);
    const here = !x.here && x.worktree && (insidePath(ctx.cwd, x.worktree) || (top && insidePath(top, x.worktree)));
    if (own || here) throw new Refusal(`B${x.no} is ${own ? `${by}'s` : 'the work of this worktree'}: a worker does not open the review of its own work`, 'do: nothing more: your part is done; the console opens the review');
  }
}

function ownCheckoutAt(ctx, repoDir, commit) {
  const top = topLevel(ctx.cwd);
  if (!top || !repoDir || !commit) return null;
  if (!samePath(commonDir(top), commonDir(repoDir)) || samePath(gitDir(top), commonDir(top))) return null;
  if (ctx.board().openBatches().some((x) => x.worktree && samePath(x.worktree, top))) return null;
  return head(top) === commit ? top : null;
}

export const DRIFT_HOW = 'Each drift entry goes to the lead as a question the owner could be asked, with five parts written for him: {"question": "<one question>?", "context": "<what he needs to know>", "options": ["<choice> => <what it leads to>", …two to four], "recommend": <n>, "because": "<why>"}. It says nothing about what waits: no "meanwhile" and no "nothing_waits"';

function driftParts(d) {
  const str = (v) => (v == null ? undefined : String(v).trim());
  return {
    text: str(d.question) ?? '', context: str(d.context), options: (Array.isArray(d.options) ? d.options : []).map(splitOption), recommend: d.recommend, because: str(d.because),
    meanwhile: d.meanwhile ?? null, held: Array.isArray(d.blocks) ? d.blocks.length > 0 : !!d.blocks, nothing: d.nothing_waits != null, look: [],
  };
}

export function reviewCheckout(ctx, review) {
  const repoDir = ctx.repoDir(review.repo ?? null, { quiet: true });
  const own = ownCheckoutAt(ctx, repoDir, review.to);
  return own && !samePath(own, review.worktree) ? own : review.worktree;
}

function driftEntry(p) {
  const { text, context, options, recommend, because } = partsEvent(p);
  return { question: text, context, options, recommend, because };
}

function codeEvent(code) {
  return (written) => ({ do: 'review.code', review: written[0].id, code: hashCode(code, written[0].id) });
}

function handTakes(b, r) {
  return !r.code || (r.opener === 'engine' && !liveAgent(b, r.id));
}

function takenText(r) {
  return r.code && r.opener === 'engine' ? ' · taken over from the engine, which starts it no more' : '';
}

function againCmd(ctx, review) {
  if (review.finding) return `review ${ctx.board().label(review.batch)} --finding ${ctx.board().findingLabel(review.finding)}`;
  return review.kind === 'debt' ? `review --debt${review.area ? ` --area ${review.area}` : ''}${ctx.board().otherRepo(review.repo) ? ` --repo ${review.repo}` : ''}` : `review ${ctx.board().label(review.batch)}`;
}

function reviewerPrompt(ctx, r, code, batches) {
  return workerPrompt(ctx, 'reviewer', `V${r.no}`, r.worktree, code, placeRoot(ctx, batches, r.worktree));
}

function reissue(ctx, r, head, model, cards, batches) {
  const code = newCode();
  ctx.append([{ do: 'review.code', review: r.id, code: hashCode(code, r.id), taken: true }]);
  ensureDir(ctx.local('inbox'));
  const lines = spawnLines(ctx, { head, model, cards, role: 'reviewer', lbl: `V${r.no}`, prompt: reviewerPrompt(ctx, r, code, batches) });
  return Object.assign(lines, { review: ctx.board().reviews.get(r.id), code });
}

export function openReview(ctx, batch, { reviewer, model, engine = false } = {}) {
  const b = ctx.board();
  if (!engine) refuseWorker(ctx, [batch]);
  if (reviewer != null) refuseOwnerName(ctx, reviewer, 'reviewer', ctx.retry('--reviewer r<n>', { drop: ['reviewer'] }));
  if (batch.state !== 'reported') throw new Refusal(`B${batch.no} is ${batch.state}: a review before landing needs a reported batch`, ctx.cmd(`show B${batch.no}`));
  if (ctx.noCheckout(batch.repo)) throw new Refusal(`no checkout of ${batch.repo} here: B${batch.no} cannot be reviewed on this machine`, `do: tell the record where ${batch.repo} is checked out: ${ctx.cmd(`repo add ${batch.repo} <its folder>`)}`);
  const rounds = b.config.get('rounds');
  const open = b.openReview(batch);
  if (open && !engine && handTakes(b, open)) {
    return reissue(ctx, open, `V${open.no} open: batch B${batch.no} · reviewer ${open.reviewer} · ${open.worktree} · a new code${takenText(open)}`, model, b.cardsOf(batch.active), [batch]);
  }
  const live = open ? liveAgent(b, open.id) : null;
  if (live) throw new Refusal(`V${open.no} is open on B${batch.no} and its reviewer A${live.no} is at work`, ctx.cmd(`log A${live.no}`));
  if (open) throw new Refusal(`V${open.no} is open on B${batch.no} already`, ctx.cmd(`brief V${open.no}`));
  const spent = b.roundsSpent(batch);
  const passed = b.afterPass(batch) ? b.passedAt(batch) : null;
  // the probes a batch passed on may be the ones it replaced, so what came after that review is judged with the swap
  const pass = passed && !b.swapsApproved(batch) ? { ...passed, tip: passed.review.to ?? passed.tip, swaps: true } : passed;
  if (spent >= rounds && !pass) throw new Refusal(`B${batch.no} has had ${plural(spent, 'round')}: hand it to another worker (${ctx.m} takeover B${batch.no} …) or ask the owner`, ctx.cmd(`takeover B${batch.no} --why "…"`));
  const dir = ctx.repoDir(batch.repo ?? null, { quiet: true }) ?? batch.worktree;
  const scope = b.broughtNothing(batch) ? { from: batch.tip } : scopeFrom(dir, pass?.tip ?? batch.tally.lastTo ?? batch.base, batch.tip, b.target ? targetOf(b, batch.repo ?? null) : null);
  const flags = reviewersClear(b) ? batchFlags(ctx, batch, dir) : [];
  const folder = batch.own ? folderChanges(ctx, batch) : undefined;
  const code = engine ? null : newCode();
  const [ev] = ctx.append([(written, nextNo) => {
    const no = nextNo('review');
    const name = reviewer ?? `r${no}`;
    if (batch.workers.includes(name)) throw new Refusal(`${name} worked B${batch.no}: a reviewer judges work it did not write`, ctx.retry(`--reviewer r${no}`, { drop: ['reviewer'] }));
    if (scope.made) git(dir, ['update-ref', keepRef(b.loop, `V${no}-from`), scope.from]);
    return {
      do: 'review.open', no: NEXT, kind: 'batch', batch: batch.id, repo: batch.repo ?? undefined, from: scope.from, to: batch.tip, area: batch.area ?? undefined, reviewer: name, model: model ?? undefined, worktree: batch.worktree, round: spent + 1,
      passed: pass ? { review: pass.review.id, tip: pass.tip, probes: pass.probes || undefined, swaps: pass.swaps || undefined } : undefined, merged: scope.merged ?? undefined, flags: flags.length ? flags : undefined, folder: folder ?? undefined,
    };
  }, ...(code ? [codeEvent(code)] : [])]);
  ensureDir(ctx.local('inbox'));
  const r = ctx.board().reviews.get(ev.id);
  const lines = spawnLines(ctx, {
    head: `V${r.no} open: batch B${batch.no}${r.round > 1 && r.round <= rounds ? ` (round ${r.round} of ${rounds})` : ''} · reviewer ${r.reviewer} · ${r.worktree}`,
    model, cards: b.cardsOf(batch.active), role: 'reviewer', lbl: `V${r.no}`, prompt: reviewerPrompt(ctx, r, code, [batch]),
  });
  return Object.assign(lines, { review: r, code });
}

// A review of one finding, of its own accord and in any state of the batch: it judges whether the finding itself holds, so it can start while what shows it still fails.
// It spends no round, and it says nothing of the rest of the work.
export function openFindingReview(ctx, batch, label, { why, reviewer, model } = {}) {
  const b = ctx.board();
  refuseWorker(ctx, [batch]);
  if (reviewer != null) refuseOwnerName(ctx, reviewer, 'reviewer', ctx.retry('--reviewer r<n>', { drop: ['reviewer'] }));
  if (!b.isOpenBatch(batch)) throw new Refusal(`B${batch.no} is ${batch.state}: no finding stands on it`, ctx.cmd(`show B${batch.no}`));
  const { key, mend } = findingArg(ctx, label, batch);
  if (ctx.noCheckout(batch.repo)) throw new Refusal(`no checkout of ${batch.repo} here: B${batch.no} cannot be reviewed on this machine`, `do: tell the record where ${batch.repo} is checked out: ${ctx.cmd(`repo add ${batch.repo} <its folder>`)}`);
  const said = batch.reports.at(-1)?.disputes.find((d) => d.key === key)?.why ?? null;
  const reason = typeof why === 'string' && hasWords(why) ? why.trim() : said;
  if (!reason) throw new Refusal(`a review of ${b.findingLabel(key)} needs to know what may be wrong with it: its worker said nothing under "disputes"; nothing is recorded`, ctx.retry('--why "<what may be wrong with the finding>"', { drop: ['why'] }));
  const cards = b.cardsOf(mend.finding.about ? [mend.finding.about] : batch.active);
  const open = b.findingReview(batch, key);
  if (open) {
    const live = liveAgent(b, open.id);
    if (live) throw new Refusal(`V${open.no} judges ${b.findingLabel(key)} already and its reviewer A${live.no} is at work`, ctx.cmd(`log A${live.no}`));
    return reissue(ctx, open, `V${open.no} open: finding ${b.findingLabel(key)} of B${batch.no} · reviewer ${open.reviewer} · ${open.worktree} · a new code`, model, cards, [batch]);
  }
  const code = newCode();
  const [ev] = ctx.append([(written, nextNo) => {
    const no = nextNo('review');
    const name = reviewer ?? `r${no}`;
    if (batch.workers.includes(name)) throw new Refusal(`${name} worked B${batch.no}: a reviewer judges work it did not write`, ctx.retry(`--reviewer r${no}`, { drop: ['reviewer'] }));
    return { do: 'review.open', no: NEXT, kind: 'batch', batch: batch.id, repo: batch.repo ?? undefined, from: batch.base ?? undefined, to: batch.tip ?? undefined, area: batch.area ?? undefined, reviewer: name, model: model ?? undefined, worktree: batch.worktree, round: Math.max(1, b.roundsSpent(batch)), finding: key, why: reason };
  }, codeEvent(code)]);
  ensureDir(ctx.local('inbox'));
  const r = ctx.board().reviews.get(ev.id);
  return Object.assign(spawnLines(ctx, { head: `V${r.no} open: finding ${b.findingLabel(key)} of B${batch.no} · reviewer ${r.reviewer} · ${r.worktree}`, model, cards, role: 'reviewer', lbl: `V${r.no}`, prompt: reviewerPrompt(ctx, r, code, [batch]) }), { review: r, code });
}

// the finding a command names, V<n>.<n>, while nothing has ended it; with a batch, one that is still that batch's to mend
export function findingArg(ctx, label, batch = null) {
  const b = ctx.board();
  const key = b.findingKey(label);
  if (!key) throw new Refusal(`${label ? `${label} names` : 'the command names'} no confirmed finding; nothing is recorded`, batch ? ctx.cmd(`show B${batch.no}`) : ctx.cmd('list reviews'));
  const ended = b.endedFindings.get(key);
  if (ended) throw new Refusal(`${b.findingLabel(key)} has ended: ${endText(b, ended)}; nothing is recorded`, ctx.cmd(`show V${b.reviews.get(key.slice(0, key.lastIndexOf(':'))).no}`));
  const mend = batch && (b.standingFindings(batch).find((x) => x.key === key) ?? null);
  if (batch && !mend) throw new Refusal(`${b.findingLabel(key)} is no finding of B${batch.no}; nothing is recorded`, ctx.cmd(`show B${batch.no}`));
  return { key, mend };
}

// who ended a finding and why, as show gives it
export function endText(b, x) {
  const said = {
    landed: () => `mended by ${x.by} in ${b.label(x.batch)}`,
    lead: () => `ended by ${x.by}${x.words ? `, on his words "${cut(x.words, 200)}"` : ''}`,
    dropped: () => `ended with card ${b.cards.get(x.card)?.no}, dropped by ${x.by}`,
    list: () => `is card ${b.cards.get(x.card)?.no} on the list of findings`,
    review: () => (['wrong', 'mended'].includes(x.says) ? `${x.says}: ${x.by} judged it in ${b.label(x.review)}` : `mended by the word of ${x.by} in ${b.label(x.review)}`),
  };
  return `${said[x.how]()}: ${x.why} (${x.at})`;
}

export const endedLine = (b, { key, end, finding }) => `${b.findingLabel(key)} "${cut(finding.title, 80)}" ${endText(b, end)}`;

const findingOf = (b, key) => b.reviews.get(key.slice(0, key.lastIndexOf(':'))).verdict.findings[Number(key.slice(key.lastIndexOf(':') + 1))];

// Ends a finding on every batch it stands on. The command that showed it goes with it: it is retired when it was filed for this finding, else it only leaves the card, and the proof of the card itself stays.
export function endFindingEvents(ctx, key, how) {
  const b = ctx.board();
  const f = findingOf(b, key);
  const p = b.standingProbe(f.probe);
  const why = cut(`the finding ${b.findingLabel(key)} it showed has ended: ${how.why}`, 600);
  const filed = p && p.card === f.about && b.probes.get(f.probe).review === key.slice(0, key.lastIndexOf(':')) && !p.attached.length;
  return [{ do: 'finding.end', finding: key, ...how }, ...(filed ? [{ do: 'probe.retire', probe: p.id, why }] : p && p.card !== f.about ? [{ do: 'probe.detach', probe: p.id, cards: [f.about], why }] : [])];
}

// A finding goes to the list the owner reads, with what shows it, and holds the release there. It goes once: listed, it is ended everywhere, so nothing files it again.
export function listFinding(ctx, key, why, run = null) {
  const b = ctx.board();
  const f = findingOf(b, key);
  const review = b.reviews.get(key.slice(0, key.lastIndexOf(':')));
  const who = { by: review.reviewer };
  const p = b.standingProbe(f.probe);
  const cmd = f.shown?.cmd ?? p?.cmd ?? null;
  const own = f.about ? b.cards.get(f.about) : null;
  const [{ card }] = fileCards(ctx, [{
    title: f.title, why: [f.why, f.where ? `where: ${f.where}` : null, f.shown?.test != null ? `${shownText(f.shown)} shows it` : null, why].filter(Boolean).join(' · '), plain: f.plain, criteria: [], fallback: cmd == null, probe: null, class: null, difficulty: f.difficulty ?? null, kind: 'defect',
    area: own?.area ?? null, tags: b.findingTagsOf(['blocker']), after: [], caused_by: own ? [String(own.no)] : [], from: `V${review.no}`, related: [], repo: review.repo ?? null, top: true, done: false, by: review.reviewer, breaks: f.breaks, finding: true,
  }], { silent: true });
  ctx.append(endFindingEvents(ctx, key, { how: 'list', card: card.id, why }), who);
  if (cmd != null) guardProbe(ctx, review, { cmd, run: run?.id ?? f.shown?.cmdRun ?? p.run }, card.id, who);
  return `"${cut(f.title, 60)}" (${b.findingLabel(key)}) is card ${card.no} on the list of findings: ${why}`;
}

// Of these findings, those that no open batch has and no card still to be done hands on go to the list: asked when a batch is cancelled, when a verdict comes after that, and when a card is finished with no batch.
export function listStranded(ctx, findings, why) {
  const b = ctx.board();
  const waits = (c) => !!c && !c.done && !c.landed && ['ideas', 'ready', 'parked'].includes(b.column(c));
  return findings.filter(({ key, finding }) => !b.endedFindings.has(key) && b.findingState(key, finding).state !== 'batch' && !waits(b.cards.get(finding.about))).map((x) => listFinding(ctx, x.key, why));
}

const SAYS = ['wrong', 'mended', 'stands'];

// the verdict of a review of one finding: {"says", "because"}, and nothing of the rest of the work
function judgeFinding(ctx, review, data, code) {
  const b = ctx.board();
  if (review.verdict) throw new Refusal(`V${review.no} has its verdict already: ${review.verdict.says}`, ctx.cmd(`show V${review.no}`));
  checkCode(ctx, review, code);
  const fix = `do: write it as the brief of V${review.no} gives it (${ctx.cmd(`brief V${review.no}`)}), then ${ctx.retry()}`;
  const extra = data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data).filter((k) => !['says', 'because', 'covered', 'not_covered'].includes(k)) : null;
  if (!extra) throw new Refusal('the verdict on a finding is one object, {"says": "wrong"|"mended"|"stands", "because": "…"}; nothing is recorded', fix);
  if (extra.length) throw new Refusal(`the verdict on a finding has a field the tool does not know, "${extra[0]}"; it takes says, because, covered, not_covered; nothing is recorded`, fix);
  if (!SAYS.includes(data.says)) throw new Refusal(`"says" is wrong, mended or stands, got ${JSON.stringify(data.says ?? null)}; nothing is recorded`, fix);
  if (typeof data.because !== 'string' || !hasWords(data.because)) throw new Refusal('"because" says in words why; nothing is recorded', fix);
  const because = data.because.trim();
  const label = b.findingLabel(review.finding);
  const over = b.endedFindings.has(review.finding);
  ctx.append([
    { do: 'review.verdict', review: review.id, verdict: 'judged', findings: [], says: data.says, because, covered: data.covered ?? undefined, not_covered: data.not_covered ?? undefined },
    ...(data.says === 'stands' || over ? [] : endFindingEvents(ctx, review.finding, { how: 'review', says: data.says, review: review.id, why: because })),
  ], { by: review.reviewer });
  writeLog(ctx.root, `V${review.first}.log`, JSON.stringify(data, null, 2));
  const batch = ctx.board().batches.get(review.batch);
  const next = data.says === 'stands' ? `B${batch.no} has it to mend` : `it holds B${batch.no} no more${batch.state === 'back' ? ', and its worker reports again' : ''}`;
  return { lines: [`V${review.no} judged ${label} ${data.says}: ${over ? 'it had ended already' : next}`], verdict: 'judged' };
}

function batchFlags(ctx, batch, dir) {
  const b = ctx.board();
  const whole = batch.base && batch.tip && !b.broughtNothing(batch) ? scopeFrom(dir, batch.base, batch.tip, b.target ? targetOf(b, batch.repo ?? null) : null) : null;
  const items = whole ? protection(dir, whole.from, batch.tip, b.config.get('land.size'), protectRules(b.config)).items : [];
  items.push(...ownChecks(b, batch));
  if (b.markersWaiting(batch)) items.push(`conflict markers in ${batch.lastBack.detail}, which sent it back`);
  if (flagSettled(b, batch.id, items)) return [];
  const rest = unjudgedItems(b, batch.id, items);
  return rest.length ? [{ ref: batch.id, items: rest }] : [];
}

function debtPaths(ctx, repoDir, batches) {
  const folder = boardFolder(ctx);
  if (!folder) return null;
  const files = new Set();
  for (const x of batches) {
    const end = x.tip ?? x.landed?.commit;
    if (!x.base || !end) continue;
    const r = git(repoDir, ['diff', '--name-only', `${x.base}...${end}`], { allowFail: true });
    if (r.ok) r.out.split('\n').filter(Boolean).forEach((f) => files.add(f));
  }
  return [folder, `:(exclude)${folder}/.minions`, ...[...files].filter((f) => !f.startsWith(folder + '/')).sort()];
}

export function openDebtReview(ctx, { area, repo, reviewer, model, engine = false } = {}) {
  const b = ctx.board();
  const d = b.debt(repo ?? null, area);
  if (!engine) refuseWorker(ctx, [...d.batches, ...d.looks.map((c) => b.batchOf(c)).filter(Boolean)]);
  if (reviewer != null) refuseOwnerName(ctx, reviewer, 'reviewer', ctx.retry('--reviewer r<n>', { drop: ['reviewer'] }));
  if (ctx.noCheckout(repo)) throw new Refusal(`no checkout of ${repo} here: its debt cannot be reviewed on this machine`, `do: tell the record where ${repo} is checked out: ${ctx.cmd(`repo add ${repo} <its folder>`)}`);
  const open = [...b.reviews.values()].find((r) => r.kind === 'debt' && !r.verdict && b.sameRepo(r.repo, repo) && (r.area ?? null) === (area ?? null));
  if (open && !engine) {
    const live = liveAgent(b, open.id);
    if (live) throw new Refusal(`V${open.no} is open on the debt and its reviewer A${live.no} is at work`, ctx.cmd(`log A${live.no}`));
    return reissue(ctx, open, `V${open.no} open: the debt · reviewer ${open.reviewer} · ${open.worktree} · a new code${takenText(open)}`, model, b.reviewCards(open), d.batches);
  }
  const flags = reviewersClear(b) ? debtFlags(b, repo ?? null, area ?? null) : [];
  if (!engine) refuseWorker(ctx, flags.flatMap((f) => flagBatches(b, f)));
  if (!d.batches.length && !d.looks.length && !flags.length) throw new Refusal(`nothing landed${area ? ` in area ${area}` : ''} is waiting for a debt review`, ctx.cmd('next'));
  const repoDir = ctx.repoDir(repo ?? null, { quiet: true });
  const last = [...b.reviews.values()].filter((r) => r.kind === 'debt' && r.verdict && b.sameRepo(r.repo, repo) && (r.area ?? null) === (area ?? null)).pop();
  const first = [...d.batches].sort((x, y) => x.landed.n - y.landed.n)[0];
  const from = last?.to ?? (b.sameRepo(repo, null) && repoDir && b.init?.commit && revParse(repoDir, b.init.commit) ? b.init.commit : null) ?? first?.base ?? null;
  const t = repoDir && b.target ? freshTarget(ctx, repoDir, { repo: repo ?? null }) : null;
  if (t && !t.tip) throw noTarget(ctx, t, repoDir);
  const to = t?.tip ?? null;
  const paths = b.sameRepo(repo, null) && repoDir ? debtPaths(ctx, repoDir, d.batches) : null;
  const workers = new Set([...d.batches.flatMap((x) => x.workers), ...d.looks.flatMap((c) => b.buildersOf(c)), ...flagAuthors(b, flags)]);
  // with the engine on and a reviewer runner set, the engine starts this review's reviewer and makes its code; a code printed to the opener here would be refused once it does
  const byEngine = engine || (b.engine.on && !!runnerOf(b, 'reviewer'));
  const code = byEngine ? null : newCode();
  const [ev] = ctx.append([(written, nextNo) => {
    const no = nextNo('review');
    const name = reviewer ?? `r${no}`;
    if (workers.has(name)) throw new Refusal(`${name} worked a batch in scope or made a change it would judge, or finished a card in scope: a reviewer judges work it did not write`, ctx.retry(`--reviewer r${no}`, { drop: ['reviewer'] }));
    let wt = ctx.root;
    const own = ownCheckoutAt(ctx, repoDir, to);
    if (own) wt = own;
    else if (repoDir) {
      wt = worktreePath(ctx, repoDir, `${b.loop}-V${no}-debt`);
      if (fs.existsSync(wt)) throw new Refusal(`${wt} exists already`, `do: remove ${wt} (or point MINIONS_WORKTREES elsewhere), then open the review again`);
      fs.mkdirSync(path.dirname(wt), { recursive: true });
      git(repoDir, ['worktree', 'add', '-q', '--detach', wt, to]);
      wt = realpath(wt);
      writeRootPointer(wt, ctx.root);
    }
    return { do: 'review.open', no: NEXT, kind: 'debt', repo: repo ?? undefined, from, to, paths: paths ?? undefined, area: area ?? undefined, reviewer: name, model: model ?? undefined, worktree: wt, borrowed: own ? true : undefined, round: 1, looks: d.looks.length ? d.looks.map((c) => c.id) : undefined, flags: flags.length ? flags : undefined };
  }, ...(code ? [codeEvent(code)] : [])]);
  ensureDir(ctx.local('inbox'));
  const r = ctx.board().reviews.get(ev.id);
  const cards = [...d.batches.flatMap((x) => b.cardsOf(x.active)), ...d.looks];
  const head = `V${r.no} open: the debt of ${plural(d.batches.length, 'batch', 'batches')} (${plural(d.cards - d.looks.length, 'card')}, ${plural(d.lines, 'line')})${d.looks.length ? ` and ${plural(d.looks.length, 'card')} outside them that ${d.looks.length > 1 ? 'wait' : 'waits'} for a look` : ''} · reviewer ${r.reviewer} · ${r.worktree}`;
  const lines = byEngine && !engine ? [head, `${engineStartsText(ctx, b, 'reviewer')}: raise no agent for it yourself`] : spawnLines(ctx, { head, model, cards, role: 'reviewer', lbl: `V${r.no}`, prompt: reviewerPrompt(ctx, r, code, d.batches) });
  if (t?.unfetched) lines.splice(1, 0, `git could not fetch ${t.branch} from ${t.remote} (${t.unfetched}): the review opens on ${t.name} as fetched before, at ${short(to)}`);
  return Object.assign(lines, { review: r, code });
}

function aboutCard(b, f, review) {
  const scope = b.reviewScope(review);
  const first = review.kind === 'batch' ? b.cardsOf(b.batches.get(review.batch).active)[0] ?? b.cardsOf(b.batches.get(review.batch).cards)[0] ?? null : null;
  if (f.about != null && f.about !== '') {
    const c = b.cardOf(f.about);
    if (c && scope.includes(c.id)) return { card: c, first };
    if (c) return { card: null, first, outside: c };
  }
  return { card: first, first };
}

export const FLAGS_HOW = 'give "flags" one entry for each change listed under What the tool saw: {"flag": "<its label>", "clear": "<why the change is right>"} or {"flag": "<its label>", "doubt": "<one plain line for the lead: what was loosened and what may be lost>"}';

function flagJudgments(ctx, review, given) {
  const b = ctx.board();
  const listed = review.flags ?? [];
  const entries = given ?? [];
  if (!listed.length || !b.config.get('review.clears')) {
    if (entries.length) throw new Refusal(`the verdict judges ${plural(entries.length, 'change')} to what protects under "flags", and the brief of V${review.no} lists none to judge; nothing is recorded`, `do: leave "flags" out and give what you doubt as a finding, then ${ctx.retry()}`);
    return [];
  }
  const fix = `do: ${FLAGS_HOW}, then ${ctx.retry()}`;
  const byRef = new Map();
  entries.forEach((j, i) => {
    const label = j && typeof j === 'object' ? String(j.flag ?? '').trim() : '';
    const f = listed.find((x) => b.label(x.ref) === label);
    if (!f) throw new Refusal(`flag entry ${i + 1} names ${label ? `"${cut(label, 30)}"` : 'no change'}, which is not one listed for V${review.no} (${listed.map((x) => b.label(x.ref)).join(' ')}); nothing is recorded`, fix);
    if (byRef.has(f.ref)) throw new Refusal(`${label} is judged twice; nothing is recorded`, fix);
    const clear = typeof j.clear === 'string' ? j.clear.trim() : '';
    const doubt = typeof j.doubt === 'string' ? j.doubt.trim() : '';
    if (!!clear === !!doubt) throw new Refusal(`${label} needs one judgment: "clear" with a reason, or "doubt" with a plain line; nothing is recorded`, fix);
    if (doubt) {
      const problem = plainProblem(doubt);
      if (problem) throw plainRefusal(`the doubt on ${label}, which the lead settles,`, problem, fix);
    }
    if (clear && !/[\p{L}\p{N}]/u.test(clear)) throw new Refusal(`the reason that clears ${label} holds no letter or digit; nothing is recorded`, fix);
    byRef.set(f.ref, clear ? { ref: f.ref, clear } : { ref: f.ref, doubt });
  });
  const missing = listed.filter((f) => !byRef.has(f.ref));
  if (missing.length) throw new Refusal(`V${review.no} leaves ${plural(missing.length, 'change')} to what protects unjudged (${missing.map((f) => b.label(f.ref)).join(' ')}); nothing is recorded`, fix);
  return listed.map((f) => ({ ...byRef.get(f.ref), items: f.items }));
}

function flagsText(b, reviewId, judgments) {
  if (!judgments.length) return '';
  const cleared = judgments.filter((j) => j.clear).map((j) => b.label(j.ref));
  const doubts = b.reviewEntries(reviewId, 'doubt').map((x) => entryLabel(b, x));
  const doubted = judgments.filter((j) => j.doubt).map((j) => b.label(j.ref));
  return `${cleared.length ? ` · cleared ${cleared.join(' ')}` : ''}${doubted.length ? ` · doubts ${doubted.join(' ')} to the lead (${doubts.join(', ')})` : ''}`;
}

export function reviewCode(ctx) {
  return ctx.args.get('code') ?? (ctx.env.MINIONS_REVIEW_CODE || null);
}

export function checkCode(ctx, review, code, what = 'the verdict') {
  const again = againCmd(ctx, review);
  if (!review.code) throw new Refusal(`V${review.no} has no code, so nobody can hand in its verdict`, `do: open the review again (${ctx.cmd(again)}); it gives V${review.no} a code`);
  const orphan = review.opener === 'engine' && !liveAgent(ctx.board(), review.id);
  const retry = orphan ? `do: use the code from your prompt; if you have none, the engine's reviewer is gone: ${ctx.cmd(again)} takes V${review.no} over with a new code` : ctx.retry('--code "<the code from your prompt>"', { drop: ['code'] });
  if (code == null || code === '') throw new Refusal(`${what} of V${review.no} needs the review's code: the reviewer's prompt has it`, retry);
  if (hashCode(code, review.id) !== review.code && hashCode(code) !== review.code) throw new Refusal(`that is not the code of V${review.no}`, retry);
}

function joinableProbe(b, repo, cmd) {
  const open = (p) => guardCards(p).some((id) => {
    const c = b.cards.get(id);
    return !!c && !['dropped', 'parked'].includes(b.column(c));
  });
  const same = [...b.probes.values()].filter((p) => !p.retired && p.criterion == null && p.cmd === cmd && b.sameRepo(b.cards.get(p.card)?.repo, repo) && open(p));
  return same.sort((x, y) => x.no - y.no)[0] ?? null;
}

// the command stands on the card whole, as text: it names no file of the board
function guardProbe(ctx, review, f, card, who) {
  const b = ctx.board();
  const keep = joinableProbe(b, b.cards.get(card)?.repo ?? review.repo ?? null, f.cmd);
  if (keep) {
    ctx.append([{ do: 'probe.attach', probe: keep.id, cards: [card], review: review.id }], who);
    return keep.id;
  }
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card, cmd: f.cmd, files: [], run: f.run, review: review.id }], who);
  return p.id;
}

const changelogHow = () => `a remark on ${CHANGELOG} is no finding: each line of a version's section is the title of a requirement the version's work changed, and the release writes it`;

function remarksOnLines(raw) {
  return (!!raw.probe && readsReleaseNotes({ cmd: raw.probe })) || /^(?:\.\/)?CHANGELOG\.md(?![\w.])/.test(String(raw.where ?? '').trim());
}

const OWED = 'a change is asked only for an unmet criterion of a card in the batch or of an agreed requirement it touches, a test the change broke, or a boundary of the owner; any other remark waits in Ideas as the reviewer\'s, and the batch goes on';

// the requirements a batch's cards stand under, on every line up the tree, and those its defects break
function touchedBy(b, batch) {
  const out = new Set();
  const seen = new Set();
  for (let level = b.cardsOf(batch.cards); level.length;) {
    const next = [];
    for (const c of level) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (c.kind === 'requirement') out.add(c.id);
      if (c.breaks?.ref && b.cards.has(c.breaks.ref)) next.push(b.cards.get(c.breaks.ref));
      next.push(...b.cameFrom(c));
    }
    level = next;
  }
  return out;
}

// what a batch owes: the criteria of its own cards, the criteria of an agreed requirement it touches, and every test it breaks
function owedBy(b, batch, x) {
  if (x.test != null) return true;
  const c = b.cards.get(x.ref);
  // a boundary of the owner's holds over every rule, so breaking one always sends the work back
  if (!c) return !!b.decisions.get(x.ref)?.boundary && b.decisionInForce(b.decisions.get(x.ref));
  if (batch.cards.includes(c.id)) return true;
  return c.kind === 'requirement' && agreedRequirement(c) && criterionOf(c, x) != null && touchedBy(b, batch).has(c.id);
}

// a change asked for a broken test names one the repository held where the batch started; its result, or the command that runs it, fails at the tip
function brokenTest(ctx, review, dir, name, at) {
  const fix = `do: name a test of the repository that the change broke, or give it "blocks": false, then ${ctx.retry()}`;
  if (!heldAt(dir, review.from, name)) throw new Refusal(`${at} sends the batch back for the test "${cut(name, 80)}", which no file held at ${short(review.from)}, where the batch started: only a test the change broke sends it back; nothing is recorded`, fix);
}

// the named result a finding is shown by: the one it gives, or, with no command, the test it says the change broke
function resultGiven(raw, named) {
  if (typeof raw.test === 'string' && raw.test.trim()) return raw.test.trim();
  return !raw.probe && named.breaks?.test != null ? String(named.breaks.test).trim() : null;
}

function sentBackFor(b, named) {
  const c = named.breaks.test == null ? b.cards.get(named.breaks.ref) : null;
  if (named.breaks.test != null) return `the test "${cut(named.breaks.test, 80)}"`;
  if (!c) return `the owner's words in ${b.label(named.breaks.ref)}`;
  return c.kind === 'requirement' ? `requirement ${c.no}` : `card ${c.no}`;
}

// on a board with a requirement tree, a finding that blocks nothing and proposes nothing names the criterion of an agreed requirement it breaks and the failing test that shows it
function leafOf(ctx, review, raw, named, at, fix) {
  const b = ctx.board();
  const x = named.breaks;
  const req = x && x.ref != null && x.test == null ? b.cards.get(x.ref) : null;
  if (!req || req.kind !== 'requirement') throw new Refusal(`${at} names what it breaks, and that is no criterion of a requirement: ${LEAF_HOW}; nothing is recorded`, fix);
  const k = criterionOf(req, x);
  if (k == null) throw new Refusal(`${at} quotes the title or the line of requirement ${req.no}, not one of its criteria: quote the criterion it breaks; ${LEAF_HOW}; nothing is recorded`, fix);
  const brings = leavesNamed(ctx, `${req.no}.${k}`, { where: `${at}: `, fix: () => fix });
  const why = notAgreed(b, req);
  if (why) throw new Refusal(`${at}: requirement ${req.no} ${why}, so the code breaks nothing agreed there; nothing is recorded`, fix);
  if (typeof raw.test !== 'string' || !hasWords(raw.test)) throw new Refusal(`${at} names no failing test: give "test": "<the failing test that shows it, by its exact name>", as one string; nothing is recorded`, fix);
  return { brings, redTest: failingTest(ctx, raw.test, brings, { repo: review.repo ?? null, where: `${at}: ` }), breaks: brokenAt(b, brings) };
}

const landedMeanwhile = (ctx, review) => review.kind === 'batch' && ctx.board().batches.get(review.batch)?.state === 'landed';

// A batch that landed or was cancelled while its review went on took its checkout along, so the judged commit is checked out once more for what shows a finding.
export function verdict(ctx, review, data, code, text) {
  if (review.finding) return judgeFinding(ctx, review, data, code);
  const dir = reviewCheckout(ctx, review);
  const repoDir = ctx.repoDir(review.repo ?? null, { quiet: true });
  const closed = review.kind === 'batch' && !ctx.board().isOpenBatch(ctx.board().batches.get(review.batch));
  if (review.verdict || !closed || !review.to || !repoDir || fs.existsSync(dir)) return verdictIn(ctx, review, data, code, text, dir);
  checkCode(ctx, review, code);
  const wt = worktreePath(ctx, repoDir, `${ctx.board().loop}-V${review.no}-late`);
  if (fs.existsSync(wt)) throw new Refusal(`${wt} exists already`, `do: look at what ${wt} holds and move it away, then ${ctx.retry()}`);
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  git(repoDir, ['worktree', 'add', '-q', '--detach', wt, review.to]);
  try {
    return verdictIn(ctx, review, data, code, text, realpath(wt));
  } finally {
    removeWorktree(ctx, repoDir, wt);
  }
}

function blockersWait(b, blockerCards) {
  const many = blockerCards.length > 1;
  if (!blockerCards.some((c) => b.column(c) === 'ideas')) return 'first in Ready';
  if (blockerCards.every((c) => c.finding)) return `${many ? 'wait' : 'waits'} on the list of findings the owner reads at the release`;
  return `${many ? 'wait' : 'waits'} in ideas until ${blockerCards.every((c) => b.aboutCommissioned(c)) ? 'the lead decides' : 'it is decided'} ${many ? 'them' : 'it'}`;
}

function verdictIn(ctx, review, data, code, text, dir) {
  let b = ctx.board();
  const tree = namesRequirements(b);
  if (review.verdict) throw new Refusal(`V${review.no} has its verdict already: ${review.verdict.verdict}`, ctx.cmd(`show V${review.no}`));
  checkCode(ctx, review, code);
  const by = review.reviewer;
  const who = { by };
  const batch = review.kind === 'batch' ? b.batches.get(review.batch) : null;
  const critical = !!batch && b.cardsOf(batch.active).some((c) => c.class === 'critical');
  const swaps = !!batch && b.swaps(batch).length > 0;
  const unread = verdictProblem(data, text);
  if (unread) throw new Refusal(`${unread}; nothing is recorded`, `do: write it as the brief of V${review.no} gives it (${ctx.cmd(`brief V${review.no}`)}), then ${ctx.retry()}`);
  if (data.changelog != null) throw new Refusal(`"changelog" in the verdict: ${noCardLine}; nothing is recorded`, `do: take "changelog" out of the verdict, then ${ctx.retry()}`);
  const lines = [];
  const findings = [];
  const addsTo = new Map();
  const breaks = new Map();
  const leaves = new Map();
  data.findings.forEach((raw, i) => {
    if (raw.difficulty != null && !DIFFICULTIES.includes(raw.difficulty)) throw new Refusal(`finding ${i + 1} ("${cut(String(raw.title), 50)}"): difficulty is mechanical, ordinary, hard or hardest, got ${raw.difficulty}; nothing is recorded`, ctx.retry());
    const at = `finding ${i + 1} ("${cut(String(raw.title), 50)}")`;
    const fix = `do: fix it in the verdict, then ${ctx.retry()}`;
    if (remarksOnLines(raw)) throw new Refusal(`${at} reads ${CHANGELOG}: ${changelogHow()}; nothing is recorded`, `do: take it out of "findings", then ${ctx.retry()}`);
    if (raw.probe != null && (/\{probes\}/.test(raw.probe))) throw new Refusal(`${at}: ${commandProblem(raw.probe, dir, review.to)}; nothing is recorded`, `do: show it with ${SHOWN_FORM}, then ${ctx.retry()}`);
    if (raw.check != null && !b.config.check(raw.check)) throw new Refusal(`${at}: there is no check named ${raw.check}; nothing is recorded`, fix);
    if (raw.about != null && !b.cardOf(raw.about)) throw new Refusal(`${at}: "about" names a card that exists, got ${JSON.stringify(raw.about)}; nothing is recorded`, fix);
    const named = breaksOf(b, raw);
    if (named.problem) throw new Refusal(`${at}: ${named.problem}; nothing is recorded`, fix);
    const said = raw.breaks ?? raw.argues;
    const req = said?.requirement != null && said.criterion != null ? b.cards.get((named.breaks ?? named.argues).ref) : null;
    if (req && criterionOf(req, named.breaks ?? named.argues) !== said.criterion) throw new Refusal(`${at} names criterion ${said.criterion} of requirement ${req.no}, and its quote is not in that criterion; nothing is recorded`, fix);
    const under = prunedOf(b, raw);
    if (under.problem) throw new Refusal(`${at}: ${under.problem}; nothing is recorded`, fix);
    if (under.pruning && raw.blocks) throw new Refusal(`${at}: a finding under X${under.pruning.no} is closed there and blocks nothing: give it "blocks": false, or leave "pruned" out; nothing is recorded`, fix);
    if (under.pruning && raw.adds_to != null) throw new Refusal(`${at}: a finding under X${under.pruning.no} is closed there and adds to no card: leave adds_to out; nothing is recorded`, fix);
    breaks.set(raw, { ...named, pruned: under.pruning?.id ?? null });
    if (tree && proposes(named) && raw.kind != null && raw.kind !== 'requirement') throw new Refusal(`${at} is beyond what is written or argues with it, so it is a proposed requirement: its kind is requirement or left out; nothing is recorded`, fix);
    if (tree && !raw.blocks && !proposes(named) && raw.adds_to == null && !under.pruning) {
      if (raw.kind != null && raw.kind !== 'defect') throw new Refusal(`${at} breaks a criterion of a requirement, so it is a defect: its kind is defect or left out; nothing is recorded`, fix);
      leaves.set(raw, leafOf(ctx, review, raw, named, at, `do: write it in one of the forms that block nothing (${LEAF_HOW}), then ${ctx.retry()}`));
    }
    const problem = leaves.has(raw) ? null : raw.plain != null && typeof raw.plain !== 'string' ? 'it is not one string' : plainProblem(raw.plain);
    if (problem) throw plainRefusal(`${at}, which becomes a card unless it is confirmed,`, problem, `do: give it "plain": "<what goes wrong for the owner, and what he loses>" in the verdict, then ${ctx.retry()}`);
    if (raw.test != null && proposes(named)) throw new Refusal(`${at} proposes and gives "test": no result shows what nothing written promises yet, so leave it out; nothing is recorded`, fix);
    if (raw.blocks && batch && named.breaks?.test != null && !under.pruning) brokenTest(ctx, review, dir, named.breaks.test, at);
    if (raw.blocks && batch && named.breaks && !under.pruning && !owedBy(b, batch, named.breaks)) throw new Refusal(`${at} sends the batch back for ${sentBackFor(b, named)}, which this batch does not owe: ${OWED}; nothing is recorded`, `do: give it "blocks": false, then ${ctx.retry()}`);
    if (raw.kind != null && !KINDS.includes(raw.kind)) throw new Refusal(`${at}: kind is ${KINDS_TEXT}, got ${raw.kind}; nothing is recorded`, fix);
    if (raw.for != null && raw.for !== 'owner') throw new Refusal(`${at}: for is owner, for a task only the owner does; nothing is recorded`, fix);
    const needs = [raw.needs ?? []].flat();
    if (!needs.every((n) => typeof n === 'string' && NEED_RE.test(n))) throw new Refusal(`${at}: needs is a list of names, each one word of letters, digits, . - and _; nothing is recorded`, fix);
    if (raw.result != null && !RESULTS.includes(raw.result)) throw new Refusal(`${at}: result is merge, show or record; nothing is recorded`, fix);
    if (raw.on != null && (raw.result !== 'record' || typeof raw.on !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(raw.on))) throw new Refusal(`${at}: on is a branch name, and goes with result record; nothing is recorded`, fix);
    const reqs = isMatter(raw) ? requirementsNamed(b, [named.breaks?.ref]) : [];
    if (reqs.length) throw new Refusal(`${at}: ${matterNames('it', reqs)}; nothing is recorded`, fix);
    if (raw.adds_to != null) {
      const refuse = (what) => {
        throw new Refusal(`${at}: ${what}; nothing is recorded`, fix);
      };
      const card = addsToTarget(ctx, raw.adds_to, {
        refuse, probe: raw.probe, own: b.reviewScope(review), noun: 'a finding', proposes: proposes(named),
        instead: () => 'leave adds_to out',
        finished: () => 'leave adds_to out',
        ownText: (c) => `card ${c.no} is in the scope of this review: leave adds_to out`,
        requirement: () => 'leave adds_to out',
      });
      if (raw.blocks) refuse(`a finding that adds to card ${card.no} does not block this batch: give it "blocks": false, or leave adds_to out`);
      addsTo.set(raw, card);
    }
    const empty = emptyCriterion([raw.done ?? []].flat());
    if (empty) throw new Refusal(`${at}: ${empty}; nothing is recorded`, fix);
    if (raw.adds_to == null && !under.pruning && !leaves.has(raw)) {
      const missing = checkMissing([raw.done ?? []].flat(), b.config.landCheck(), { probe: raw.probe ?? (raw.blocks ? resultGiven(raw, named) : undefined), probeCounts: !proposes(named), field: 'done' });
      if (missing) throw new Refusal(`${at} ${missing}; nothing is recorded`, fix);
    }
  });
  const drift = (data.drift ?? []).map((d) => (typeof d === 'string' ? { text: d } : driftParts(d)));
  drift.forEach((p, i) => {
    if (p.held || p.nothing || p.meanwhile != null) throw new Refusal(`drift entry ${i + 1} ("${cut(String(p.text ?? ''), 50)}") says what waits: an entry for work beyond the order carries no "meanwhile", no "nothing_waits" and no "blocks"; nothing is recorded`, `do: change that entry in the verdict, then ${ctx.retry()}`);
    const problem = partsProblem(p, { waits: false });
    if (problem) throw new Refusal(`drift entry ${i + 1} ("${cut(String(p.text ?? ''), 50)}") may reach the owner, and ${problem.part} does not stand: ${problem.problem}. ${DRIFT_HOW}; nothing is recorded`, `do: write that entry in the verdict, then ${ctx.retry()}`);
  });
  const judgments = flagJudgments(ctx, review, data.flags);
  for (const raw of data.findings) {
    const about = aboutCard(b, raw, review);
    if (about.outside) lines.push(`"${cut(String(raw.title), 60)}": card ${about.outside.no} is outside this review: charged to no card`);
    const f = { title: String(raw.title), why: [raw.why, raw.test != null && !raw.blocks && !leaves.has(raw) ? `the test "${raw.test.trim()}" shows it` : null].filter(Boolean).join(' · ') || null, plain: leaves.has(raw) ? b.readsAs({ kind: 'defect', redTest: leaves.get(raw).redTest }, leaves.get(raw).brings).plain : raw.plain.trim(), where: raw.where ?? null, blocks: !!raw.blocks, confirmed: false, probe: null, about: about.card?.id ?? null, first: about.first?.id ?? null, kind: raw.kind && raw.kind !== 'requirement' ? raw.kind : proposes(breaks.get(raw)) ? (tree ? 'requirement' : 'task') : 'defect', difficulty: raw.difficulty || null, for: raw.for ?? null, needs: [raw.needs ?? []].flat(), result: raw.result ?? null, on: raw.on ?? null, card: null, cmd: raw.probe ?? null, done: [raw.done ?? []].flat().filter((x) => typeof x === 'string' && x.trim()), failed: false, addsTo: addsTo.get(raw)?.id ?? null, breaks: leaves.get(raw)?.breaks ?? breaks.get(raw).breaks ?? null, brings: leaves.get(raw)?.brings ?? null, redTest: leaves.get(raw)?.redTest ?? null, beyond: !!breaks.get(raw).beyond, argues: breaks.get(raw).argues ?? null, stops: breaks.get(raw).stops ?? null, pruned: breaks.get(raw).pruned };
    const result = f.blocks && !f.pruned ? resultGiven(raw, breaks.get(raw)) : null;
    const where = { where: review.kind === 'batch' ? 'batch' : 'review', batch: batch?.id, review: review.id, cwd: dir, repo: review.repo ?? null };
    // a blocking finding whose proof shows nothing is refused, so none is turned into an approval in silence
    const showsNothing = (why) => {
      if (f.blocks) throw new Refusal(`"${cut(f.title, 60)}" blocks, and ${why}: nothing shows it at ${review.to ? short(review.to) : 'the work as it stands'}; nothing is recorded`, `do: show it with ${SHOWN_FORM}, or give it "blocks": false, then ${ctx.retry()}`);
      lines.push(`"${cut(f.title, 60)}": ${why}: it becomes a card without it`);
    };
    if (raw.probe && !f.pruned) {
      const writes = recordingOnBoard(ctx.root, raw.probe, dir);
      const problem = commandProblem(raw.probe, dir, review.to) ?? (writes ? recordingText(ctx.root, writes) : null);
      if (problem) {
        f.cmd = null;
        showsNothing(problem);
      } else {
        const run = runCommand(ctx, { ...where, check: 'probe', cmd: raw.probe, timeout: PROBE_TIMEOUT, expect: 'fail' });
        f.run = run.id;
        f.failed = showsFault(run);
        if (!f.failed) showsNothing(run.exit === 0 && !run.tampered ? `its command passes (R${run.no})` : `its command shows nothing (R${run.no}): ${unrunText(run)}`);
      }
    }
    if (result) {
      const c = breaks.get(raw).breaks?.ref ? b.cards.get(breaks.get(raw).breaks.ref) : null;
      const k = c ? criterionOf(c, breaks.get(raw).breaks) : null;
      const now = resultNow(ctx, { ...where, name: result, check: raw.check ?? null, criteria: k == null ? [] : [c.criteria[k - 1]], commit: review.to });
      if (!now.failed) showsNothing(now.why);
      f.shown = { test: result, check: now.check, run: now.run.id };
    }
    if (f.blocks && (f.shown || (f.cmd && !f.pruned))) f.confirmed = true;
    else if (f.blocks && !f.pruned) {
      if (review.kind === 'batch' && (critical || swaps)) f.confirmed = true;
      else lines.push(`"${cut(f.title, 60)}": a blocking finding that no result and no command shows ${review.kind === 'batch' ? 'blocks only in a batch with a critical card' : 'cannot hold a debt review'}: it becomes a card`);
    }
    // one that names no card is about the batch's work as a whole, not about its first card
    if (f.confirmed && (raw.about == null || raw.about === '')) f.about = null;
    // a proposal is never work, whatever its probe shows: it blocks nothing (6.2)
    if (proposes(f)) {
      if (f.confirmed) lines.push(`"${cut(f.title, 60)}": ${f.beyond ? 'it breaks nothing written' : 'it argues with what is written'}, so it blocks nothing: it becomes a ${f.kind} that waits for a yes`);
      f.confirmed = false;
    }
    findings.push(f);
  }
  // work that is on the target already goes back to nobody: what is wrong with it is filed as after a review of the debt
  const late = landedMeanwhile(ctx, review);
  const filesBlockers = review.kind === 'debt' || late;
  for (const f of findings) {
    if (f.shown && filesBlockers) f.why = [f.why, `${shownText(f.shown)} fails (${ctx.board().label(f.shown.run)})`].filter(Boolean).join(' · ');
    if (f.confirmed && !filesBlockers) {
      // a finding about no card is the batch's: its command stands on the finding itself, on no card
      if (f.cmd && f.about) f.probe = guardProbe(ctx, review, f, f.about, who);
      else if (f.cmd) f.shown = { ...f.shown, cmd: f.cmd, cmdRun: f.run };
      continue;
    }
    const offered = proposes(f);
    if (offered && !f.addsTo) f.addsTo = sameProposal(ctx.board(), f.title)?.id ?? null;
    if (!f.confirmed) {
      const scope = f.about ? [b.cards.get(f.about)] : b.cardsOf(b.reviewScope(review));
      const p = pruningOf(ctx.board(), f, { cards: b.cardsOf(branchOf(b, f, scope)), tags: b.releaseTagsOf(scope) });
      if (p) {
        ctx.append([knockEvent(ctx.board(), p, { ...f, why: [f.why, f.where ? `where: ${f.where}` : null].filter(Boolean).join(' · ') || null }, review.id)], who);
        f.pruned = p.id;
        f.addsTo = null;
        lines.push(knockLine(ctx.board(), f, p.id));
        continue;
      }
    }
    if (f.addsTo) {
      ctx.append([{ do: 'card.finding', card: f.addsTo, title: f.title, plain: f.plain, why: [f.why, f.where ? `where: ${f.where}` : null].filter(Boolean).join(' · ') || null, kind: f.kind, from: review.id, breaks: f.breaks ?? undefined, beyond: f.beyond || undefined, argues: f.argues ?? undefined, stops: f.stops ?? undefined }], who);
      const to = ctx.board().cards.get(f.addsTo);
      if (offered && isProposal(to)) lines.push(...proposalLines(ctx.board(), to, { again: true }));
      else lines.push(`added to ${to.no}: ${cut(f.title, 60)}`);
      continue;
    }
    const scope = f.about ? [b.cards.get(f.about)] : b.cardsOf(b.reviewScope(review));
    const blocker = f.confirmed && filesBlockers;
    const guarded = !offered && f.failed && !!f.cmd;
    const about = f.about ? [String(b.cards.get(f.about).no)] : [];
    const res = fileCards(ctx, [{
      title: f.title, why: [f.why, f.where ? `where: ${f.where}` : null].filter(Boolean).join(' · ') || null, plain: f.plain, criteria: f.brings ? [] : f.done, fallback: !guarded && !f.brings, probe: null,
      class: null, difficulty: f.difficulty, kind: blocker ? 'defect' : f.kind, for: f.for, needs: f.needs, result: f.result ?? (holdsMatters(b) ? 'record' : null), on: f.on, area: f.about ? b.cards.get(f.about).area ?? null : null, tags: b.findingTagsOf(blocker ? ['blocker'] : []), workTags: b.inheritedTagsOf(scope),
      after: [], caused_by: offered || f.brings ? [] : about, from: offered ? [`V${review.no}`, ...branchOf(b, f, scope).map((id) => String(b.cards.get(id).no))] : `V${review.no}`, related: offered ? about : [], repo: review.repo ?? null, top: blocker, done: false, by,
      breaks: f.breaks, beyond: f.beyond, argues: f.argues ?? undefined, stops: f.stops ?? undefined, finding: true,
      brings: f.brings ?? undefined, redTest: f.redTest ?? undefined,
    }], { silent: true });
    f.card = res[0].card.id;
    if (guarded) f.probe = guardProbe(ctx, review, f, f.card, who);
  }
  const confirmed = findings.filter((f) => f.confirmed);
  const word = review.kind === 'debt' || (late && confirmed.length) ? 'findings' : confirmed.length ? 'changes' : 'approve';
  // only findings marked waits stay ideas: a record written before the mark replays as it was, with such cards accepted; one that names what it breaks and that its probe shows goes in as a shown defect
  const stored = findings.map(({ title, why, plain, where, blocks, confirmed: c, probe, about, kind, difficulty, card, addsTo: added, breaks: named, beyond, argues, stops, failed, cmd, pruned, shown }) => ({ title, why, plain, where, blocks, confirmed: c, probe, about, kind, difficulty, card, ...(shown ? { shown } : {}), ...(added ? { adds_to: added } : {}), ...(named ? { breaks: named } : {}), ...(beyond ? { beyond } : {}), ...(argues ? { argues } : {}), ...(stops ? { stops } : {}), ...(pruned ? { pruned } : {}), ...(card && !c && !(named && failed && cmd) ? { waits: true } : {}) }));
  ctx.append([{ do: 'review.verdict', review: review.id, verdict: word, findings: stored, covered: data.covered ?? undefined, not_covered: data.not_covered ?? undefined, drift: drift.map(driftEntry), flags: judgments.length ? judgments : undefined, entries: true }], who);
  writeLog(ctx.root, `V${review.first}.log`, JSON.stringify(data, null, 2));
  lines.push(...siftFindings(ctx, findings.filter((f) => !f.pruned && !(f.confirmed && !filesBlockers) && (f.card || f.addsTo)).map((f) => ({ card: f.card ?? f.addsTo, finding: f })), who));
  b = ctx.board();
  const entries = b.reviewEntries(review.id, 'drift').map((x) => entryLabel(b, x));
  const driftText = (entries.length ? ` · ${plural(entries.length, 'drift entry', 'drift entries')} to the lead (${entries.join(', ')})` : '') + flagsText(b, review.id, judgments);
  const filed = findings.filter((f) => f.card).map((f) => b.cards.get(f.card).no);
  const filedText = filed.length ? ` · ${filed.length} card${filed.length > 1 ? 's' : ''} filed (${filed.join(' ')})` : '';
  const blockerCards = confirmed.map((f) => b.cards.get(f.card)).filter(Boolean);
  const blockersText = blockerCards.length ? ` · blocker${blockerCards.length > 1 ? 's' : ''} ${blockerCards.map((c) => c.no).join(' ')} ${blockersWait(b, blockerCards)}` : '';
  if (late) {
    lines.unshift(`V${review.no} ${word}: B${batch.no} landed before this verdict and stays landed, looked at now${filedText}${blockersText}${driftText}`);
    return { lines, verdict: word };
  }
  if (review.kind === 'debt') {
    const rr = b.reviews.get(review.id);
    let staysText = null;
    if (rr.worktree && rr.worktree !== ctx.root && !rr.borrowed) {
      const repoDir = ctx.repoDir(review.repo ?? null, { quiet: true });
      if (repoDir) {
        try { if (ctx.inside(rr.worktree)) process.chdir(repoDir); } catch {}
        const containers = devContainersOf(rr.worktree);
        const removed = git(repoDir, ['worktree', 'remove', '--force', rr.worktree], { allowFail: true });
        if (removed.ok) {
          removeDevContainers(containers);
          removeDevImages([rr.worktree]);
        }
        else staysText = `the checkout ${rr.worktree} stays: ${cut((removed.err || removed.out || '').split('\n')[0], 200)}`;
      }
    }
    lines.unshift(`V${review.no} findings: ${plural(rr.covered.length, 'batch', 'batches')} ${rr.covered.length === 1 ? 'leaves' : 'leave'} the debt${rr.looks.length ? ` · looked at ${plural(rr.looks.length, 'card')} outside them (${b.cardsOf(rr.looks).map((c) => c.no).join(' ')})` : ''}${filedText}${blockersText}${driftText}`);
    if (staysText) lines.push(staysText);
    return { lines, verdict: word };
  }
  const nb = b.batches.get(batch.id);
  if (word === 'changes' && !b.isOpenBatch(nb)) {
    lines.unshift(`V${review.no} changes: B${batch.no} is ${nb.state}, so nothing goes back${filedText}${driftText}`, ...listStranded(ctx, stored.map((finding, i) => ({ key: `${review.id}:${i}`, finding })).filter((x) => x.finding.confirmed), `B${batch.no} was closed before the verdict, and no card holds it`));
    return { lines, verdict: word };
  }
  if (word === 'changes') {
    const ps = confirmed.map((f) => (f.probe ? b.label(f.probe) : f.shown ? shownText(f.shown) : 'only described'));
    lines.unshift(`V${review.no} changes: B${batch.no} back to ${nb.worker} · ${confirmed.length} confirmed finding${confirmed.length > 1 ? 's' : ''} (${ps.join(', ')})${filedText}${driftText}`);
    return { lines, verdict: word };
  }
  lines.unshift(`V${review.no} approve: B${batch.no}${filedText}${driftText}`);
  if (nb.state === 'reported' && engineLands(ctx, nb.repo ?? null)) {
    const hold = b.batchHold(nb);
    if (hold) lines.push(`B${batch.no} waits: card ${hold.card.no} is held by Q${hold.question.no}; the engine lands it after the answer`);
    else lines.push(`B${batch.no} approved: the engine lands it with the other batches that are ready`);
  } else if (nb.state === 'reported' && b.config.get('land.auto')) {
    try {
      lines.push(...land(ctx, nb, { auto: true }).lines);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      lines.push(...notLandedLines(`B${batch.no} approved, not landed:`, e.message), /^do: /.test(e.tryLine ?? '') ? e.tryLine : `next: ${e.tryLine}`);
    }
  } else if (nb.state === 'reported') {
    const hold = b.batchHold(nb);
    lines.push(hold ? `B${batch.no} waits: card ${hold.card.no} is held by Q${hold.question.no}` : `B${batch.no} ready to land (${ctx.m} land B${batch.no})`);
  }
  return { lines, verdict: word };
}
