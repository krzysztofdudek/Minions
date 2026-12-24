import { reportLog, writeLog } from './logs.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NEXT, markLanding, readBoard, writerId, localDir } from './store.mjs';
import { machineName } from './machine.mjs';
import { git, remoteGit, head, revParse, topLevel, gitDir, commonDir, mainCheckout, currentBranch, isAncestor, writeRootPointer, keepRef, dropKeptRef, dirtyFiles, commitInfo, numstat, checkoutOf, worktreeList, firstParents, depthOf } from './git.mjs';
import { containersHolding, removeDevContainers, removeDevImages } from './containers.mjs';
import { runCommand, notRunOf, haltRuns } from './runs.mjs';
import { failuresOf } from './failures.mjs';
import { runProbe, runProbes, showsFault, unrunText, saidBy, PROBE_TIMEOUT } from './probes.mjs';
import { findingLooks, looksNow, sortLooks, backKind, keysOf, unmendedText, mendedText, heldProbe, notRunWhy, leaveMended } from './mended.mjs';
import { reachProblem, wayOf, batchFindingTexts, commandProblem } from './faultshown.mjs';
import { listFinding, listStranded, endedLine } from './reviews.mjs';
import { namedGroups, checkGroup, groupVerdicts, redText, waitText as namedWaitText, ofCard, failedNames } from './named.mjs';
import { twinEntries, withdrawnTwins, reportTwinLines, proveTwins, keptTwins, runTwin, settleTwins, twinKey } from './twins.mjs';
import { fileCards, addExhibit, acceptCmd, cardLine, refuseNewTag, refuseClosedTags, plainRefusal, CLASSES, KINDS, KINDS_TEXT, notWorked, notToWorker, NEED_RE, RESULTS, linkRefs, linkTokens, listLinkFix, docProblem, normDoc } from './cmd-board.mjs';
import { parseLabel, splitId } from './ids.mjs';
import { handHolder, workGone, workGoneText, workGoneMove, debtReviewCall } from './moves.mjs';
import { farParts, boardKey } from './boards.mjs';
import { nameRecord } from './root.mjs';
import { plainProblem } from './plain.mjs';
import { breaksOf } from './breaks.mjs';
import { proposes, branchOf, sameProposal, proposalLines, prunedOf, pruningOf, knockEvent, knockLine } from './proposals.mjs';
import { refsOf } from './refs.mjs';
import { tagsOf } from './tags.mjs';
import { windowsText } from './windows.mjs';
import { fileRed, filedLines, unfiledText, nameCheckCmd, sameTest } from './backing.mjs';
import { notIntegratedLine } from './health.mjs';
import { isProposal, carriedText, twoCarriersText, MARKERS_ITEM, MARKERS_REVIEWED, blockerText, secondText, twinsOf, staleDocumentText, changeCards, changeParts } from './state.mjs';
import { forceText, lackText, rewriteLines, tellReadAgain, readingAgainKeys, changesOfCard } from './changes.mjs';
import { DIFFICULTIES, chooseAgent, choiceText, pickKey } from './agents.mjs';
import { engineDriver, engineStartsText } from './engine.mjs';
import { turnText } from './turns.mjs';
import { runnerOf, refuseWorkflowsOff, stopAgentTree, reconcileAgents, lingeringThreadOf, appendStart } from './runners.mjs';
import { gatesAfter } from './gates.mjs';
import { notePushed } from './pushes.mjs';
import { dropBranch, keepCommits, onNoOtherBranch, keptText, refsText, staysText } from './branches.mjs';
import { CHANGELOG, noCardLine, changelogTouched, changelogMerged, changelogRefusal, changelogUndo, releasedIn } from './changelog.mjs';
import { proveRedBefore } from './redbefore.mjs';
import { descriptionFile, guardedDescription, fileTouched, fileMerged, descriptionRefusal, descriptionUndo } from './description.mjs';
import { Refusal, UsageError, LockHeld, dirLock, lockHolder, slug, cut, cutTail, short, secs, realpath, ensureDir, plural, randomBase36, quote, samePath, hasWords, pidAlive, readJson, writeJson, runName } from './util.mjs';
import { checkMissing, emptyCriterion } from './input.mjs';
import { askLanding, askedLandings, endAsked, takeTurn, turnHeld, turnText as landingNow } from './landqueue.mjs';
import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { SCRIPT } from './context.mjs';
import { siftFindings } from './sift.mjs';
import { holdsMatters, changesProduct, unbackedText, mendLines, isMatter, matterNames, requirementsNamed, criteriaNamed } from './door.mjs';
import { branchName, workName, tellsOfBoard, servesOf, servesBatch, landingMessage, remadeCommits, landedAccount } from './traces.mjs';
import { checkReport, servedRecord } from './served.mjs';
import { askGit } from './history.mjs';
import { shapeCmd, cutForm } from './bring.mjs';
import { foundForm } from './found.mjs';
import { isUnmade, noteUnmade, makeCheckout, dropUnmade } from './unmade.mjs';
import { isPresent } from './trial.mjs';
import { elsewhereText, endedText, freedMeanwhile, freedText, reachedTarget, refuseFreed, stillHolds, takerHere } from './freeing.mjs';
import { refuseLacking, carriedBelow, named as commitsNamed } from './landedthere.mjs';
import { clockMs } from './clock.mjs';
import { worksInOwnFolder, folderSnapshot, folderChanges, namesFileIn, matterFolder, matterBatch } from './ownfolder.mjs';

export function workerPrompt(ctx, role, lbl, dir, code, root = '') {
  return `You are a Minions ${role}. Go to ${dir} and run: ${ctx.m} brief ${lbl}${code ? ` --code ${code}` : ''}${root}. Do what it prints. End with the one line the tool gives you.`;
}

// work done in place lies in a checkout that may start above the board's folder, where the record is not found by itself
export function placeRoot(ctx, batches, dir) {
  return batches.some((x) => x.own || x.here) && dir && !samePath(dir, ctx.root) ? ` --root ${quote(ctx.root)}` : '';
}

function placePrompt(ctx, batch) {
  if (waitsForCheckout(batch)) return bringPrompt(ctx, batch);
  const root = placeRoot(ctx, [batch], batch.worktree);
  return root ? workerPrompt(ctx, 'worker', `B${batch.no}`, batch.worktree, null, root) : undefined;
}

// The brief of a worker is held within its budget (spec 8.5), so the notes for a worker go into its prompt.
const WORKER_RULE = 'A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck.';

function workerNotes(agent) {
  return agent ? ` Your agent number is ${agent}. ${WORKER_RULE}` : '';
}

export function runnerPrompt(role, lbl, root = '', key = null, agent = null) {
  const tool = engineTool();
  if (role === 'visit') return `You look after the pull request of a Minions batch. Run: ${tool} visit ${lbl}${key ? ` --key ${key}` : ''}${root}. Do what it prints. End with the one line the tool gives you.`;
  return `You are a Minions ${role}. Run: ${tool} brief ${lbl}${root}. Do what it prints.${role === 'worker' ? workerNotes(agent) : ''} End with the one line the tool gives you.`;
}

const PROMPT_SAFE = /[^A-Za-z0-9 .,:_/-]/g;

function runnerRoot(ctx) {
  return ctx.root.split(path.sep).join('/');
}

const PATH_SAFE = /^[A-Za-z0-9.,:_/-]+$/;

// A remote agent finds `minions` on its own PATH, which can be another installation: the prompt names this one.
// A path with a space or a letter outside ASCII goes in single quotes, which a POSIX shell and PowerShell both read as they stand and cmd.exe passes on.
export function engineTool(script = SCRIPT) {
  const file = script.split(path.sep).join('/');
  if (PATH_SAFE.test(file)) return `node ${file}`;
  if (/['\x00-\x1f\x7f]/.test(file)) throw new Refusal(`the Minions tool sits at ${file}, a path a prompt cannot carry (it holds a single quote or a control character), so no agent can be told to run the tool that raised it`, 'do: put the Minions checkout or installation in a folder whose path has no single quote');
  return `node '${file}'`;
}

export function rootArg(ctx, repoDir, { runner = false, always = false } = {}) {
  const main = !!repoDir && samePath(mainCheckout(repoDir) ?? repoDir, ctx.root);
  if (!runner) return main ? '' : ` --root ${quote(ctx.root)}`;
  const root = runnerRoot(ctx);
  if (PATH_SAFE.test(root)) return main && !always ? '' : ` --root ${root}`;
  if (main) return '';
  const id = boardKey(ctx.root);
  if (nameRecord(repoDir, id, ctx.root)) return ` --record ${id}`;
  throw new Refusal(`the record's path ${root} holds a character that a runner prompt cannot carry (it takes letters, digits and . , : - _ /), and there is no checkout of the batch's repository here to name the record in`, `do: tell the record where the repository is checked out: ${ctx.m} repo add <name> <its folder>`);
}

export function bringPrompt(ctx, batch, { runner = false, agent = null } = {}) {
  const b = ctx.board();
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  const repo = runner ? String(batch.repo ?? path.basename(repoDir ?? ctx.root)).replace(PROMPT_SAFE, '-') : repoDir ?? ctx.root;
  const target = runner ? String(resultFrom(b, batch)).replace(PROMPT_SAFE, '-') : resultFrom(b, batch);
  return `You are a Minions worker. In your own checkout of ${repo}, on a branch of your own from ${target}, run: ${runner ? engineTool() : ctx.m} brief B${batch.no}${rootArg(ctx, repoDir, { runner })}. Do what it prints.${runner ? workerNotes(agent) : ''} End with the one line the tool gives you.`;
}

export function placedPrompt(ctx, batch, { agent = null, made = false } = {}) {
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  const remade = made ? ' Its worktree was gone when this worker started: the tool made it again from its branch.' : '';
  return `You are a Minions worker. Go to ${batch.worktree} and run: ${engineTool()} brief B${batch.no}${rootArg(ctx, repoDir, { runner: true })}. Do what it prints.${remade}${workerNotes(agent)} End with the one line the tool gives you.`;
}

export function agentTitle(lbl, role, name) {
  return `${lbl} - ${role}${name && name !== role ? ` ${name}` : ''}`.replace(PROMPT_SAFE, '-');
}

export function waitsForCheckout(batch) {
  return !!batch.bring && !batch.worktree;
}

export function newCode() {
  return randomBase36(12);
}

export function hashCode(code, salt) {
  return crypto.createHash('sha256').update(salt == null ? String(code) : `${salt}:${code}`).digest('hex');
}

export function refuseOwnerName(ctx, name, role, tryLine) {
  if (name === 'owner') throw new Refusal(`owner is the owner's name: a ${role} needs another`, tryLine);
}

function expandHome(p) {
  if (p === '~') return os.homedir();
  if (/^~[\\/]/.test(p)) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function worktreePattern(ctx) {
  const env = ctx.env.MINIONS_WORKTREES;
  return env ? { pattern: env, fromEnv: true } : { pattern: ctx.board().config.get('worktrees'), fromEnv: false };
}

export function worktreePath(ctx, repoDir, name) {
  const pattern = expandHome(worktreePattern(ctx).pattern);
  const p = pattern.split('{repo}').join(path.basename(repoDir)).split('{name}').join(name);
  return path.resolve(path.dirname(repoDir), p);
}

const landLockDir = (repoDir) => path.join(commonDir(repoDir), 'minions-land.lock');

export function landLock(ctx, repoDir, { waitMs = 4 * 3600 * 1000 } = {}) {
  const dir = landLockDir(repoDir);
  const release = dirLock(dir, { waitMs, staleMs: null, pidCheck: true, onWait: (pid) => process.stderr.write(`waiting for the landing lock of ${repoDir}${pid ? ` (pid ${pid})` : ''}\n`) });
  ctx?.invalidate();
  return release;
}

function cardsNos(cards) {
  return cards.map((c) => c.no).join(' ');
}

// a card that goes out names only requirements in force
function heldRefusal(ctx, card, hold) {
  const b = ctx.board();
  return Object.assign(new Refusal(`${unbackedText(b, card, hold.why)}; the owner's words alone take no card there: it stays in Ready; nothing is recorded`, `do: ${mendLines(ctx, card, hold.why).join('\n')}`), { held: [card.id] });
}

export function refuseBlocked(ctx, c, bl) {
  const door = bl.find((x) => x.kind === 'unbacked');
  if (door) throw heldRefusal(ctx, c, door);
  if (bl.length) throw new Refusal(`card ${c.no} is blocked by ${bl.map((x) => blockerText(x)).join(', ')}`, ctx.cmd(`show ${bl[0].card ? bl[0].card.no : bl[0].question ? 'Q' + bl[0].question.no : c.no}`));
}

// On a board whose machines share their code no work goes out that would stay on the machine that lands it
function refuseKept(ctx, cards, { here }) {
  const b = ctx.board();
  const repo = cards[0].repo ?? null;
  const name = repo ?? b.product;
  const stay = `card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`;
  const set = (gate) => ctx.cmd(`set ${name ? `deliver.${name}` : 'deliver'} ${gate} --words "<the owner's exact words>"`);
  if (ctx.keepsHere(cards)) throw new Refusal(`${name ?? 'this repository'} keeps its landings on one machine (deliver local), and the machines of this board share their code: ${stay}`, `do: take the owner's words for one of the two: ${set('push')} lands work straight onto ${remoteTarget(b, repo).name} after the check on the machine, ${set('pr')} sends it through pull requests`);
  if (here && b.sharesCode() && deliversPr(b, repo)) throw new Refusal(`work done in the target checkout goes through no pull request, so no other machine of this board would get it: ${stay}`, ctx.cmd(`dispatch ${cardsNos(cards)}`));
}

// Work done in the target checkout starts from what the branch at the remote holds: the checkout is taken there first, and one that cannot go starts nothing
function startInPlace(ctx, repoDir, worktree, repo, cards) {
  const t = freshTarget(ctx, repoDir, { repo });
  if (t.unfetched || !t.tip) throw noTarget(ctx, t, repoDir);
  const stay = `card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`;
  refuseLacking(ctx, repoDir, t, stay);
  const alone = carriedBelow(worktree, head(worktree), [head(worktree)], t.tip);
  if (alone.length) throw new Refusal(`${worktree} holds ${plural(alone.length, 'commit')} ${t.name} lacks, and work done there would take ${alone.length > 1 ? 'them' : 'it'} along to ${t.remote}: ${commitsNamed(worktree, alone)}; ${stay}`, `do: work in a checkout of its own: ${ctx.cmd(`dispatch ${cardsNos(cards)}`)}; or first keep ${alone.length > 1 ? 'them' : 'it'} on a branch apart: git -C ${quote(worktree)} branch <name>, then git -C ${quote(worktree)} reset --keep ${t.name}`);
  const said = followTarget(ctx, repoDir, repo);
  if (!isAncestor(worktree, t.tip, head(worktree))) throw new Refusal(said ?? `${worktree} does not hold what ${t.name} holds`, `do: git -C ${quote(worktree)} merge ${t.name}, then run the command again`);
}

export function dispatch(ctx, cards, { worker, model, here, bring, force, carrier, engine = false } = {}) {
  for (const l of recordReached(ctx, cards)) ctx.out(l);
  cards = cards.map((c) => ctx.board().cards.get(c.id) ?? c);
  const b = ctx.board();
  carrier = carrierArg(ctx, carrier);
  if (here && bring) throw new Refusal('--here works in the target checkout and --bring in a checkout the worker brings: pick one', ctx.retry('', { drop: ['bring'] }));
  const matter = cards.every((c) => (c.result ?? 'merge') !== 'merge');
  const own = matter || (worksInOwnFolder(ctx) && cards.every((c) => (c.result ?? 'merge') === 'merge'));
  if (own) {
    here = true;
    bring = false;
  }
  if (!here && bring == null) bring = !!b.config.get('dispatch.bring');
  const retryForce = () => ctx.retry('--force', { drop: ['force'] });
  for (const c of cards) {
    const elsewhere = elsewhereText(ctx, c);
    if (elsewhere) throw new Refusal(`${elsewhere}: no batch here takes it`, ctx.cmd('next'));
    if (c.carried) throw new Refusal(`card ${c.no} is ${carriedText(c)}: no batch takes it while it is carried${twoCarriersText(b, c) ? `, and ${twoCarriersText(b, c)}` : ''}`, ctx.cmd(`carry ${c.no} --off --why "…"`));
    const col = b.column(c);
    if (notWorked(b, c)) throw new Refusal(notWorked(b, c), c.for === 'owner' ? ctx.cmd(`tick ${c.no} --words "…"`) : ctx.cmd(cutForm(b, c.no, '<a task cut from it>')));
    if (col === 'ideas') throw new Refusal(`card ${c.no} waits in ${col}: only accepted cards are worked`, acceptCmd(ctx, [c]));
    if (col !== 'ready') throw new Refusal(`card ${c.no} is ${col}, not ready`, ctx.cmd(`show ${c.no}`));
    if (b.waitsForRelease(c)) throw new Refusal(`card ${c.no} waits for the release: a probe reads ${CHANGELOG}, and a batch may not edit that file`, ctx.cmd(`show ${c.no}`));
    const bl = b.dispatchBlockers(c);
    refuseBlocked(ctx, c, bl);
    if (b.unshaped(c)) throw new Refusal(`card ${c.no} has no criterion and no probe: nobody could tell when it is done`, shapeCmd(ctx, c));
  }
  const picks = [...new Set(cards.map((c) => pickKey(c)))];
  if (picks.length > 1) throw new Refusal(`a batch is worked by one agent, and the cards pick different workers: ${picks.map((k) => `${k || 'no pick'} for ${cardsNos(cards.filter((c) => pickKey(c) === k))}`).join(', ')}`, ctx.cmd(`dispatch ${cardsNos(cards.filter((c) => pickKey(c) === picks[0]))}`));
  const results = [...new Set(cards.map((c) => c.result ?? 'merge'))];
  if (results.length > 1) throw new Refusal(`a batch never mixes where results go: ${results.map((r) => `${r} for ${cardsNos(cards.filter((c) => (c.result ?? 'merge') === r))}`).join(', ')}`, ctx.cmd(`dispatch ${cardsNos(cards.filter((c) => (c.result ?? 'merge') === results[0]))}`));
  const result = results[0];
  const ons = [...new Set(cards.map((c) => c.on ?? null))];
  if (ons.length > 1) throw new Refusal(`a record reads one branch: the cards name different branches (${ons.map((o) => o ?? b.branchOf(cards[0].repo ?? null)).join(', ')})`, ctx.cmd(`dispatch ${cardsNos(cards.filter((c) => (c.on ?? null) === ons[0]))}`));
  const copyOf = ons[0];
  const windows = [...new Set(cards.map((c) => b.windowKey(c)))];
  if (windows.length > 1) throw new Refusal(`a batch never mixes cards of different windows: ${windows.map((w) => `${w ? `window ${w}` : 'no window'} for ${cardsNos(cards.filter((c) => b.windowKey(c) === w))}`).join(', ')}`, ctx.cmd(`dispatch ${cardsNos(cards.filter((c) => b.windowKey(c) === windows[0]))}`));
  const repos = new Set(cards.map((c) => (matter ? null : c.repo ?? null)));
  if (repos.size > 1) throw new Refusal('the cards belong to different repositories: one batch works one repository', ctx.cmd(`dispatch ${cardsNos(cards.filter((c) => b.sameRepo(c.repo, cards[0].repo)))}`));
  const repo = matter ? null : cards[0].repo ?? null;
  if (!here && deliversPr(b, cards[0].repo ?? null)) refuseMix(ctx, cards);
  if (!own) refuseKept(ctx, cards, { here });
  if (ctx.noCheckout(repo)) throw new Refusal(`no checkout of ${repo} here: card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`, `do: tell the record where ${repo} is checked out: ${ctx.cmd(`repo add ${repo} <its folder>`)}`);
  const lack = ctx.lacks(cards);
  if (lack.length) throw new Refusal(`this machine cannot reach ${lack.join(', ')}: card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`, `do: dispatch ${cards.length > 1 ? 'them' : 'it'} on a machine that reaches ${lack.join(' and ')}; when this one does, say so: ${ctx.cmd(`reach ${lack.join(' ')}`)}`);
  const st = here ? { on: null } : b.stackFor(cards);
  if (st.two) throw new Refusal(`cards ${cardsNos(cards)} would stand on ${st.two.length} pull requests at once (${st.two.map((x) => `B${x.no} ${x.pr.url}`).join(', ')}): a batch stands on one`, `do: dispatch the cards that wait on B${st.two[0].no} apart from the others, or wait until one of those pull requests is merged`);
  const on = st.on ?? null;
  if (!force) {
    if (st.held) throw new Refusal(`area ${st.area} is held by B${st.held.no}: two batches never share an area${deliversPr(b, repo) ? ', unless the new one stands on the pull request of the one that holds it' : ''}`, retryForce());
    if (st.deep) throw new Refusal(`${st.via ? `card ${st.via.card.no} waits after card ${st.via.after.no}, in` : `area ${st.area} waits on`} B${st.deep.no}'s pull request ${st.deep.pr.url}, and a batch on it would make a stack of ${b.stackDepth(st.deep) + 1}: pr.depth is ${b.config.get('pr.depth')}`, `do: wait until ${st.deep.pr.url} is merged and B${st.deep.no} lands, or ${retryForce()}`);
    for (const c of cards) {
      if (c.area && b.debtOver(b.debt(repo, c.area), 2)) throw new Refusal(`the review debt of area ${c.area} is over twice the threshold`, ctx.cmd(debtReviewCall(b, repo, c.area)));
    }
    const busy = b.slotBatches();
    if (busy.length >= b.config.get('wip')) throw new Refusal(`${plural(busy.length, 'batch', 'batches')} ${busy.length === 1 ? 'is' : 'are'} open and wip is ${b.config.get('wip')}`, retryForce());
  }
  if (worker != null) refuseOwnerName(ctx, worker, 'worker', ctx.retry('--worker w<n>', { drop: ['worker'] }));
  const repoDir = ctx.repoDir(repo, { quiet: true });
  if (!here && !repoDir) throw new Refusal(`a batch ${bring ? 'in a checkout the platform made' : 'on its own branch'} needs a git repository; this record is in a plain folder`, ctx.retry('--here', { drop: ['bring'] }));
  if (!here) refuseWorkflowsOff(ctx, runnerOf(b, 'worker')?.cmd, `the worker runner starts agents as T3 workflows, and they are off: card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`);
  let base = null;
  let worktree;
  let branch = null;
  if (matter) worktree = matterFolder(ctx, cards[0].no);
  else if (own) worktree = repoDir ?? ctx.root;
  else if (here) {
    worktree = repoDir ? ctx.targetCheckout(repo) : ctx.root;
    if (repoDir) {
      if (b.deliversPush(repo)) startInPlace(ctx, repoDir, worktree, repo, cards);
      base = head(worktree);
      branch = b.branchOf(repo);
    }
  }
  const lines = [];
  const outside = cards.filter((c) => b.outsideEngine(c));
  if (outside.length) lines.push(`this overrides the engine's tags (${b.engineTagsText() ?? 'none'}): card${outside.length > 1 ? 's' : ''} ${cardsNos(outside)} ${outside.length > 1 ? 'are' : 'is'} outside them, and the engine would not take ${outside.length > 1 ? 'them' : 'it'}`);
  const t = here ? null : freshTarget(ctx, repoDir, { repo });
  if (t && !t.tip) throw noTarget(ctx, t, repoDir);
  if (t?.unfetched && b.sharesCode()) throw new Refusal(`git could not fetch ${t.branch} from ${t.remote} (${t.unfetched}), so nobody can tell what other machines landed: card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`, `do: make ${t.remote} reachable from ${repoDir}, then run the command again`);
  if (t) refuseLacking(ctx, repoDir, t, `card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} stay${cards.length > 1 ? '' : 's'} in Ready`);
  const seen = b.n;
  // the engine takes no card on a stopped board or once it is off
  const [ev] = (engine ? appendStart.bind(null, ctx) : (items, check) => ctx.append(items, undefined, { check }))([(prev, nextNo, takeBack) => {
    const no = nextNo('batch');
    const w = worker ?? `w${no}`;
    if (bring) {
      base = on ? on.tip : t.tip;
      worktree = null;
    } else if (!here) {
      const s = slug(cards[0].title, 24);
      branch = branchName(b, repo, workName(cards[0]), repoDir);
      worktree = worktreePath(ctx, repoDir, `${b.loop}-B${no}-${s}`);
      const tip = on ? on.tip : t.tip;
      if (fs.existsSync(worktree)) throw new Refusal(`${worktree} exists already`, `do: remove ${worktree} (or point MINIONS_WORKTREES elsewhere), then run the dispatch again`);
      base = tip;
      if (isPresent(ctx.root)) {
        worktree = realAhead(worktree);
        takeBack(noteUnmade(ctx, { worktree, branch }));
      } else {
        fs.mkdirSync(path.dirname(worktree), { recursive: true });
        git(repoDir, ['worktree', 'add', '-q', '-b', branch, worktree, tip]);
        worktree = realpath(worktree);
        writeRootPointer(worktree, ctx.root);
      }
    }
    const rules = b.decisionsFor('worker', cards);
    const built = { decisions: [...rules.boundaries, ...rules.rules].map((d) => d.id), defaults: b.defaultsFor(cards).map((q) => q.id) };
    return { do: 'batch.open', ...takerHere(ctx), no: NEXT, cards: cards.map((c) => c.id), worker: w, model: model ?? undefined, repo: repo ?? undefined, branch, base, worktree, ...(b.mode === 'shared' && worktree ? { machine: machineName(ctx.env) } : {}), here: !!here, own: own || undefined, snapshot: own ? folderSnapshot(matter ? worktree : ctx.root) : undefined, bring: bring || undefined, on: on?.id, on_tip: on?.tip ?? undefined, built, result: result === 'merge' ? undefined : result, copy_of: copyOf ?? undefined, carrier: carrier ?? undefined };
  }], (now) => refuseTakenSince(ctx, seen, now, cards));
  if (!ev) return { batch: null, lines };
  ensureDir(ctx.local('inbox'));
  const batch = ctx.board().batches.get(ev.id);
  firstCheckout(ctx, batch, repoDir);
  const shut = b.shut(cards);
  if (shut) lines.push(`card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} ${cards.length > 1 ? 'are' : 'is'} shut${shut.opens ? ` until ${shut.opens}` : ''} (window ${windowsText(shut.windows)}): B${batch.no} starts now on your word`);
  for (const c of cards) {
    const stale = b.staleDecisions(c);
    if (stale.length) lines.push(`${staleDocumentText(c, stale)} · ${ctx.cmd(`show ${c.no}`)}`);
  }
  if (on) lines.push(`B${batch.no} stands on B${on.no}, which waits in its pull request ${on.pr.url}: it starts from ${on.branch} at ${short(on.tip)}, and its own pull request goes into ${on.branch}`);
  else if (t?.unfetched) lines.push(`git could not fetch ${b.branchOf(repo)} from ${t.remote} (${t.unfetched}): B${batch.no} starts from ${t.name} as fetched before, at ${short(t.tip)}`);
  if (batch.worktree) lines.push(...probesBefore(ctx, batch));
  return { batch, lines };
}

// the real path of a folder that is not there yet
function realAhead(dir) {
  return fs.existsSync(dir) || path.dirname(dir) === dir ? realpath(dir) : path.join(realAhead(path.dirname(dir)), path.basename(dir));
}

const NO_CHECKOUT = 'its checkout could not be made';
const CHECKOUT_REST = 10 * 60_000;

// The cards of a batch are taken before its checkout is made, so when it cannot be made they are given back with the reason. True when it was made now.
function firstCheckout(ctx, batch, repoDir) {
  if (!isUnmade(ctx, batch)) return false;
  try {
    return makeCheckout(ctx, batch, repoDir);
  } catch (e) {
    const why = `${NO_CHECKOUT}: ${cut(e.message, 300)}`;
    let lines;
    try {
      lines = cancel(ctx, batch, why);
    } catch (no) {
      if (!(no instanceof Refusal)) throw no;
      throw Object.assign(new Refusal(`B${batch.no} still holds cards ${cardsNos(ctx.board().cardsOf(batch.active))}, and ${why}; giving them back did not go through: ${no.message}`, `do: settle what kept the checkout from being made, then ${ctx.cmd(`brief B${batch.no}`)} makes it, or give the cards back: ${ctx.cmd(`cancel B${batch.no} --why "…"`)}`), { unmade: true });
    }
    throw Object.assign(withLines(new Refusal(`B${batch.no} not started: ${why}`, 'do: settle that, then run the dispatch again'), lines), { unmade: true });
  }
}

// The engine rests before it takes cards of a repository again where a checkout could not be made a moment ago: each try takes cards and gives them back, and every
// machine of the board gets both acts.
export function checkoutRests(b, repo) {
  const last = [...b.batches.values()].filter((x) => b.sameRepo(x.repo, repo)).reduce((a, x) => (a && a.n > x.n ? a : x), null);
  return !!last?.cancelled?.why?.startsWith(NO_CHECKOUT) && clockMs() - Date.parse(last.cancelled.at) < CHECKOUT_REST;
}

// the checks above read the board before the fetch of the target; a carry or a batch another process recorded meanwhile refuses the batch here, under the record's lock
function refuseTakenSince(ctx, seen, b, cards) {
  const held = cards.map((c) => b.cards.get(c.id)).map((c) => c && elsewhereText(ctx, c, b)).find(Boolean);
  if (held) throw new Refusal(`${held}: no batch here takes it; nothing is recorded`, ctx.cmd('next'));
  const [x] = b.takenSince(seen, cards.map((c) => c.id));
  if (!x) return;
  const no = b.cards.get(x.card)?.no ?? '?';
  if (x.carrier) throw new Refusal(`card ${no} was carried outside a batch by ${x.carrier} while this batch was being made: no batch takes it while it is carried; nothing is recorded`, ctx.cmd(`carry ${no} --off --why "…"`));
  throw new Refusal(`card ${no} was given to B${x.batch} while this batch was being made; nothing is recorded`, ctx.cmd(`show B${x.batch}`));
}

function keptBranch(b, batch, dir = null) {
  return branchName(b, batch.repo ?? null, workName(b.cards.get(batch.cards[0]), 'show-'), dir);
}

export function resultFrom(b, batch) {
  return batch.copyOf ?? startOf(b, batch);
}

function requestText(r) {
  const tags = r.tags.length ? `tag${r.tags.length > 1 ? 's' : ''} ${r.tags.join(' ')}` : 'no tag';
  return r.refs.length ? `${tags}, reference${r.refs.length > 1 ? 's' : ''} ${r.refs.join(' ')}` : tags;
}

function refuseMix(ctx, cards) {
  const b = ctx.board();
  const groups = new Map();
  for (const c of cards) {
    const r = b.requestOf(c);
    if (!groups.has(r.key)) groups.set(r.key, { r, cards: [] });
    groups.get(r.key).cards.push(c);
  }
  if (groups.size < 2) return;
  const list = [...groups.values()];
  const what = list.map((g) => `${g.cards.length > 1 ? 'cards' : 'card'} ${cardsNos(g.cards)}: ${requestText(g.r)}`).join('; ');
  throw new Refusal(`with deliver pr a batch is one pull request, and a pull request serves one request: these cards are of ${list.length} (${what})`, `do: dispatch them apart: ${list.map((g) => ctx.cmd(`dispatch ${cardsNos(g.cards)}`)).join(', then ')}`);
}

function probesBefore(ctx, batch) {
  const lines = [];
  for (const c of ctx.board().cardsOf(batch.active)) {
    for (const pid of c.probes) {
      const p = ctx.board().probes.get(pid);
      if (!p || p.retired) continue;
      const r = runProbe(ctx, p, batch.worktree, { expect: 'fail', where: 'batch', batch: batch.id });
      if (r.exit === 0) lines.push(`P${p.no} passes before any work: card ${c.no} may be done already`);
      else if (!showsFault(r)) lines.push(`P${p.no} fails before any work for another reason than its fault, so it shows nothing of card ${c.no}: ${unrunText(r)}`);
    }
  }
  return lines;
}

function adoptRefusal(ctx, batch, what, how) {
  const b = ctx.board();
  const brief = ctx.cmd(`brief B${batch.no}`);
  const from = startOf(b, batch);
  return new Refusal(`${what}: B${batch.no} waits for a worktree of its own on a branch other than ${b.branchOf(batch.repo ?? null)}`, how ?? `do: make a worktree on a new branch from ${from} (git worktree add -b <branch> <folder> ${from}), then run ${brief} there`);
}

export function adopt(ctx, batch) {
  const b = ctx.board();
  const repoDir = ctx.repoDir(batch.repo ?? null);
  const top = topLevel(ctx.cwd);
  if (!top || !samePath(commonDir(top), commonDir(repoDir))) throw adoptRefusal(ctx, batch, `this is not a checkout of ${repoDir}`);
  const branch = currentBranch(top);
  if (branch === b.branchOf(batch.repo ?? null)) throw adoptRefusal(ctx, batch, `this checkout is on ${b.branchOf(batch.repo ?? null)} itself`);
  if (samePath(gitDir(top), commonDir(top))) throw adoptRefusal(ctx, batch, `this checkout is the main checkout of ${repoDir}`);
  if (!branch) throw adoptRefusal(ctx, batch, 'this checkout has no branch: its HEAD is detached', `do: make a branch of your own here (git switch -c <branch>), then run ${ctx.cmd(`brief B${batch.no}`)} again`);
  const other = b.openBatches().find((x) => x.id !== batch.id && !x.here && ((x.worktree && samePath(x.worktree, top)) || x.branch === branch));
  if (other) throw adoptRefusal(ctx, batch, `this checkout is the worktree of B${other.no}`);
  if (!isAncestor(top, batch.base, head(top))) {
    throw adoptRefusal(ctx, batch, `this checkout does not contain the batch's base ${short(batch.base)}`, `do: merge ${startOf(b, batch)} into this branch (git merge ${startOf(b, batch)}), then run ${ctx.cmd(`brief B${batch.no}`)} again`);
  }
  const sign = firstSign(ctx, batch);
  let name = branch;
  const written = ctx.append([() => {
    const now = readBoard(ctx.root).batches.get(batch.id);
    if (!now || now.worktree) return null;
    name = boardNamed(ctx, batch, top, branch);
    return { do: 'batch.adopt', batch: batch.id, worktree: top, branch: name, machine: b.mode === 'shared' ? machineName(ctx.env) : undefined, carrier: sign ?? undefined };
  }], { by: batch.worker });
  const nb = ctx.board().batches.get(batch.id);
  if (!written.length) return { batch: nb, lines: [] };
  writeRootPointer(top, ctx.root);
  return { batch: ctx.board().batches.get(batch.id), lines: [`B${nb.no} lives here now: ${top}, on branch ${name}`, ...probesBefore(ctx, nb)] };
}

// Zero trace: a branch the platform named after a prompt that speaks of the board gets the name of its work before the record keeps it. A branch a remote holds keeps its name, since renaming it would part it from that copy.
function boardNamed(ctx, batch, top, branch) {
  const b = ctx.board();
  const cards = b.cardsOf(batch.cards);
  if (!tellsOfBoard(branch, batch, cards)) return branch;
  if (git(top, ['for-each-ref', '--format=%(refname)', `refs/remotes/*/${branch}`], { allowFail: true }).out) return branch;
  const repo = batch.repo ?? null;
  const name = branchName(b, repo, workName(cards[0]), ctx.repoDir(repo));
  const moved = git(top, ['branch', '-m', branch, name], { allowFail: true });
  if (!moved.ok) throw new Refusal(`B${batch.no} not taken: its branch ${branch} speaks of the board, and git could not give it the name of its work, ${name}: ${cut(moved.err || moved.out, 200)}`, `do: give the branch that name by hand (git branch -m ${branch} ${name}), then ${ctx.cmd(`brief B${batch.no}`)}`);
  return name;
}

export function spawnLines(ctx, { head: first, model, cards, role, lbl, dir, code, prompt }) {
  const choice = model ? null : chooseAgent(ctx.board(), role, cards);
  return [
    first,
    `model: ${model ?? (choice.from ? choiceText(choice) : 'your choice; record it with --model')}`,
    'Raise a fresh agent with exactly this prompt:',
    prompt ?? workerPrompt(ctx, role, lbl, dir, code),
  ];
}

// what the message that raises a worker says of the findings it has to mend
export function findingsNote(ctx, batch) {
  // a worker that brings its own checkout has none until its first brief, and a command written now would name another folder
  const commands = !waitsForCheckout(batch);
  const all = batchFindingTexts(ctx, ctx.board(), batch, { commands });
  const open = all.filter((x) => !x.end);
  const lines = all.map((x) => (x.end ? `- ${x.text}` : `- ${x.label} ${x.text}`));
  if (!lines.length) return '';
  return `\n${open.length ? `Mend ${open.length > 1 ? 'these findings' : 'this finding'}` : 'No finding is left to mend'}:\n${lines.join('\n')}${commands || !open.length ? '' : '\nYour brief gives the commands that show them, once it has taken your checkout.'}`;
}

function raisePrompt(ctx, batch) {
  return (placePrompt(ctx, batch) ?? workerPrompt(ctx, 'worker', `B${batch.no}`, batch.worktree)) + findingsNote(ctx, batch);
}

function batchCardsOf(b, batch) {
  return b.cardsOf(batch.cards);
}

export function dispatchLines(ctx, batch) {
  const b = ctx.board();
  const cards = batchCardsOf(b, batch);
  return spawnLines(ctx, {
    head: `B${batch.no} open: cards ${cardsNos(cards)} · worker ${batch.worker} · ${waitsForCheckout(batch) ? "waits for its worker's checkout" : batch.worktree}`,
    model: batch.model, cards, role: 'worker', lbl: `B${batch.no}`, dir: batch.worktree,
    prompt: raisePrompt(ctx, batch),
  });
}

function normReport(ctx, batch, data, docs = {}) {
  const b = ctx.board();
  const out = {};
  const ignored = [];
  const changed = criteriaChanged(batch);
  const reworded = wordingChanged(batch);
  for (const [k, v] of Object.entries(data.cards ?? {})) {
    const card = b.cardOf(k);
    if (!card || !batch.active.includes(card.id)) {
      ignored.push(k);
      continue;
    }
    const val = typeof v === 'string' ? { state: v } : { ...(v ?? {}) };
    val.state = val.state === 'stuck' ? 'stuck' : val.state === 'done' || val.state == null ? 'done' : val.state;
    if (!['done', 'stuck', 'waiting'].includes(val.state)) throw reportRefusal(ctx, `card ${card.no} is reported as ${JSON.stringify(val.state)}, which the tool does not know: a card takes "done", "stuck" or "waiting"`);
    if (val.state === 'waiting' && !b.outsideWaits(batch, card).length) throw reportRefusal(ctx, `card ${card.no} is reported as waiting, but ${card.after.length ? 'every card it waits for is done, or is in this batch, or in a batch it stands on' : 'it waits for no card'}: report it done, or stuck with the question, so that the lead names the card it waits for`);
    if (val.state === 'stuck') {
      if (val.note != null && typeof val.note !== 'string') throw reportRefusal(ctx, `card ${card.no}: note is one string`);
      const words = String(val.note ?? '').split(/\s+/).filter(hasWords).length;
      if (words < STUCK_NOTE_WORDS) throw reportRefusal(ctx, `card ${card.no} is stuck with ${words ? `a note of ${words} ${words === 1 ? 'word' : 'words'}` : 'no note'}: its note is the question that stops the card, in at least ${STUCK_NOTE_WORDS} words that say what is undecided (such as "which price the bundle shows: the list price or the discount?")`);
    }
    if (val.reproduced === false && (val.state !== 'stuck' || card.kind !== 'defect')) throw reportRefusal(ctx, `card ${card.no}: "reproduced": false goes with a defect reported stuck, and its note says what was tried`);
    if (val.criteria != null && typeof val.criteria !== 'string') throw reportRefusal(ctx, `card ${card.no}: criteria is one string`);
    if (val.wording != null && typeof val.wording !== 'string') throw reportRefusal(ctx, `card ${card.no}: wording is one string`);
    if (val.state === 'done' && changed.has(card.id) && !hasWords(val.criteria ?? '')) {
      throw reportRefusal(ctx, `${changed.get(card.id).detail}, and this report answers the criteria it was sent with: read ${ctx.cmd(`brief B${batch.no}`)}, which lists them as they read now, build what they ask and commit; then report card ${card.no} in the JSON report with "criteria": how the work meets each of them now`);
    }
    if (val.state === 'done' && reworded.has(card.id) && !hasWords(val.wording ?? '')) {
      throw reportRefusal(ctx, `${reworded.get(card.id).detail}, and this report answers the title and why as they read now: read ${ctx.cmd(`brief B${batch.no}`)}, build what they ask and commit; then report card ${card.no} in the JSON report with "wording": how the work meets them now`);
    }
    out[card.id] = { state: val.state, note: val.note ?? undefined, proof: val.proof ?? undefined, reproduced: val.reproduced === false ? false : undefined, no_test: hasWords(val.no_test ?? '') ? String(val.no_test).trim() : undefined, criteria: hasWords(val.criteria ?? '') ? val.criteria.trim() : undefined, wording: hasWords(val.wording ?? '') ? val.wording.trim() : undefined };
    if (val.changelog != null) throw reportRefusal(ctx, `card ${card.no}: ${noCardLine}; take "changelog" out of the report`);
    if (val.doc != null) {
      if ((batch.result ?? 'merge') !== 'record') throw reportRefusal(ctx, `card ${card.no}: a document comes in the report only from a batch whose result is record; B${batch.no}'s is ${batch.result ?? 'merge'}`);
      const bad = docProblem(val.doc);
      if (bad) throw reportRefusal(ctx, `card ${card.no}: ${bad}`);
      if (normDoc(val.doc)) docs[card.id] = normDoc(val.doc);
    }
  }
  if (ignored.length) ctx.readAs(`card${ignored.length > 1 ? 's' : ''} ${ignored.join(' ')} not in B${batch.no}: ignored`);
  return out;
}

const STUCK_NOTE_WORDS = 3;

const PRODUCT_KEYS = ['commits', 'landing_message', 'test_rewrites', 'probe_twins'];

// a folder that cannot be compared is not an unchanged one: there the proof says which file holds the result
function wroteInFolder(ctx, batch, cards) {
  const { changed } = folderChanges(ctx, batch);
  return changed ? changed.length > 0 : namesFileIn(batch.worktree ?? ctx.root, Object.values(cards).map((c) => c.proof ?? ''));
}

function refuseProductChange(ctx, batch, data) {
  const given = PRODUCT_KEYS.filter((k) => data[k] != null && Object.keys(data[k]).length);
  if (!given.length) return;
  throw new Refusal(`B${batch.no} works a matter, and a matter changes no product: its report brings a change of the product (${given.map((k) => `"${k}"`).join(', ')}), which is not taken. A change that is needed is a proposal to the tree, which waits for the owner: put it under "found", and take ${given.length > 1 ? 'those keys' : 'that key'} out of the report; nothing is recorded`,
    `do: put under "found" of the report {"title": "<what the product will promise>", "plain": "…", "criteria": ["[run] …"]}, take ${given.map((k) => `"${k}"`).join(', ')} out, then ${ctx.retry()}`);
}

// "commits" of a report: for a card of the board, the commits that serve it
function commitsListed(ctx, batch, raw) {
  if (raw == null) return [];
  if (typeof raw !== 'object' || Array.isArray(raw)) throw reportRefusal(ctx, '"commits" names, for each card, the commits that serve it: {"<card>": ["<commit>", …]}');
  const b = ctx.board();
  return Object.entries(raw).map(([k, v]) => {
    const card = b.cardOf(k);
    if (!card) throw reportRefusal(ctx, `"commits" names card ${k}, which is not on the board`);
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x.trim())) throw reportRefusal(ctx, `"commits" of card ${card.no} is a list of commits: ["<commit>", …]`);
    return { card, list: v.map((x) => x.trim()) };
  });
}

// "landing_message": the message of the commit that lands the batch, written by the repository's own rules
function landingMessageOf(ctx, raw) {
  if (raw == null) return null;
  if (typeof raw !== 'string') throw reportRefusal(ctx, '"landing_message" is one string: the message of the commit that lands this work, by the repository\'s own rules');
  const text = raw.replace(/\r\n/g, '\n').trim();
  return text || null;
}

// Which card each commit of the batch serves, as the record keeps it: what the report names under "commits" first, then what an earlier report named; every other commit of the batch's own serves each card the report gives as done.
function commitsByCard(ctx, batch, wt, tip, cards, listed) {
  const b = ctx.board();
  if (!tip) return null;
  const t = targetOf(b, batch.repo ?? null);
  const from = batch.here ? batch.base : revParse(wt, t.ref) ? t.ref : batch.base;
  if (!from) return null;
  const below = [b.batches.get(batch.on)?.tip, batch.onTip].filter((x) => x && revParse(wt, x)).map((x) => `^${x}`);
  // in place, the range holds the landings of other batches and the record's own commits too: neither is this batch's work
  const touching = changesIn(ctx, wt, from, tip) ?? [];
  const others = batch.here ? broughtByOthers(b, batch, wt, tip, touching) : new Set();
  const mine = new Set(touching.map((c) => c.hash).filter((h) => !others.has(h)));
  const own = [...revList(wt, ['--no-merges', `${from}..${tip}`, ...below]).filter((h) => mine.has(h)), ...mergedByHand(b, batch, wt, from, tip, below)];
  const since = new Set(batch.base ? revList(wt, [`${batch.base}..${tip}`]) : own);
  const out = {};
  const named = new Set();
  const put = (id, sha) => {
    out[id] ??= [];
    if (!out[id].includes(sha)) out[id].push(sha);
    named.add(sha);
  };
  for (const { card, list } of listed) {
    for (const raw of list) {
      const sha = revParse(wt, raw);
      if (!sha || !since.has(sha)) throw reportRefusal(ctx, `"commits" names ${raw} for card ${card.no}, and it is no commit of this branch since it started from ${short(batch.base ?? from)}`);
      put(card.id, sha);
    }
  }
  const earlier = servesOf(batch);
  for (const sha of own) if (!named.has(sha) && earlier.has(sha)) for (const id of earlier.get(sha)) put(id, sha);
  const done = Object.entries(cards).filter(([, v]) => v.state === 'done').map(([id]) => id);
  for (const sha of own) if (!named.has(sha)) for (const id of done) put(id, sha);
  return out;
}

// The commits on a landed branch's own line that no record names for a card: they were on the target before any report. Git shows work that somebody fast-forwarded
// into the target the same way as commits the branch took over from it, so whose they are stays open. With none of them, a card that names no commit brought none.
function unnamedCommits(ctx, batch, dir) {
  if (!dir || batch.here || !batch.base || !batch.tip) return { shas: [] };
  const line = askGit(dir, ['rev-list', '--first-parent', '--no-merges', `${batch.base}..${batch.tip}`], { blank: true });
  if (line.why) return line;
  const named = new Set([...ctx.board().batches.values()].flatMap((x) => [...servesOf(x).keys()]));
  const loose = line.out.split('\n').filter((h) => h && !named.has(h));
  if (!loose.length) return { shas: [] };
  const product = changesIn(ctx, dir, batch.base, batch.tip);
  return { shas: product ? loose.filter((h) => product.some((c) => c.hash === h)) : loose };
}

// The commits of a branch that somebody merged into the target before a report named them. Only a merge commit tells them from what the branch took over from the
// target: they stand on the branch's own line and not on the target's.
function mergedByHand(b, batch, wt, from, tip, below) {
  if (batch.here || !batch.base) return [];
  const held = revList(wt, ['--first-parent', '--no-merges', `${batch.base}..${tip}`, ...below]).filter((h) => isAncestor(wt, h, from));
  if (!held.length) return [];
  const line = new Set(revList(wt, ['--first-parent', `${batch.base}..${from}`]));
  const named = new Set([...b.batches.values()].flatMap((x) => [...servesOf(x).keys()]));
  return held.filter((h) => !line.has(h) && !named.has(h));
}

// the cards whose criteria someone changed since the batch's last report, each with the latest change
export function criteriaChanged(batch) {
  return changedSince(batch, batch.tally.criteria);
}

// the cards whose title or why someone changed since the batch's last report, each with the latest change
export function wordingChanged(batch) {
  return changedSince(batch, batch.tally.wording);
}

function changedSince(batch, kept) {
  return new Map([...kept].filter(([card]) => batch.active.includes(card)));
}

function reportRefusal(ctx, what) {
  return new Refusal(`${what}; nothing is recorded`, `do: fix the report, then ${ctx.retry()}`);
}

function exhibitEntries(ctx, exhibits) {
  const refuse = (what) => {
    throw reportRefusal(ctx, what);
  };
  if (exhibits == null) return [];
  if (!Array.isArray(exhibits)) refuse('exhibits is a list of entries');
  return exhibits.map((x, i) => {
    const at = `exhibit entry ${i + 1}`;
    if (!x || typeof x !== 'object' || Array.isArray(x)) refuse(`${at} is not an object`);
    const raw = typeof x.card === 'number' ? String(x.card) : x.card;
    if (typeof raw !== 'string' || parseLabel(raw)?.kind !== 'card') refuse(`${at}: card is a card number or its label`);
    const file = x.path ?? x.file;
    if (typeof file !== 'string' || !file.trim()) refuse(`${at}: path is one string`);
    if (x.caption != null && typeof x.caption !== 'string') refuse(`${at}: caption is one string`);
    return { card: raw, path: file, caption: x.caption ?? null };
  });
}

function linkEntries(ctx, links) {
  if (links == null) return [];
  const list = [links].flat();
  if (!list.every((x) => typeof x === 'string' && x.trim())) throw reportRefusal(ctx, 'links is a list of addresses to look at, each one string');
  return list.map((x) => x.trim());
}

function testRewriteEntries(ctx, rewrites) {
  const refuse = (what) => {
    throw reportRefusal(ctx, what);
  };
  if (rewrites == null) return [];
  if (!Array.isArray(rewrites)) refuse('test_rewrites is a list of entries');
  return rewrites.map((x, i) => {
    const at = `test rewrite entry ${i + 1}`;
    if (!x || typeof x !== 'object' || Array.isArray(x)) refuse(`${at} is not an object`);
    for (const key of ['test', 'file', 'old', 'new']) {
      if (typeof x[key] !== 'string' || !x[key].trim()) refuse(`${at}: ${key} is one string`);
    }
    return { test: x.test.trim(), file: x.file.trim(), old: x.old.trim(), new: x.new.trim() };
  });
}

function cardOf(ctx, v) {
  const p = ['string', 'number'].includes(typeof v) ? parseLabel(String(v)) : null;
  const b = ctx.board();
  return p?.kind === 'card' ? b.wholeOf(b.find('card', p.no)) : null;
}

export function addsToTarget(ctx, value, { refuse, probe, own, noun, instead, finished, ownText, requirement, proposes = false }) {
  const card = cardOf(ctx, value);
  if (!card) refuse(`adds_to names a card that exists, got ${JSON.stringify(value)}`);
  if (card.mark === 'dropped') refuse(`card ${card.no} is dropped: ${instead()}`);
  if (isProposal(card) && !card.mark) {
    if (!proposes) refuse(`card ${card.no} is a proposed requirement: only ${noun} that is beyond what is written or argues with it comes back to it; ${instead()}`);
    if (probe) refuse(`${noun} that comes back to proposal ${card.no} carries no probe: a proposal is no work`);
    return card;
  }
  if (card.kind === 'requirement') refuse(`card ${card.no} is a requirement: nobody works it, so ${requirement(card)}`);
  if (card.landed || card.done || ctx.board().isDone(card)) refuse(`card ${card.no} is ${ctx.board().column(card)}: its work is finished and nobody works it again, so ${finished(card)}`);
  if (own.includes(card.id)) refuse(ownText(card));
  // what is added to a card prints in its worker's brief, so adding to work already taken in would let an agent widen it with nobody's yes
  if (card.accepted) refuse(`card ${card.no} is accepted work: what is added to it would join that work with nobody taking it in, so adds_to names only a finding or a proposal; ${instead()}`);
  if (probe) refuse(`${noun} that adds to card ${card.no} carries no probe: a defect one command shows is a card of its own; leave adds_to out`);
  return card;
}

function foundEntries(ctx, found, batch, wt) {
  const refuse = (what) => {
    throw reportRefusal(ctx, what);
  };
  if (found == null) return [];
  if (!Array.isArray(found)) refuse('found is a list of entries');
  const forms = changesProduct(ctx.board());
  return found.map((raw, i) => {
    const at = `found entry ${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) refuse(`${at} is not an object`);
    const form = foundForm(ctx, raw, at, { refuse, repo: batch.repo ?? null });
    const f = form ? { ...raw, ...form } : raw;
    const brings = form?.brings ?? null;
    if (typeof f.title !== 'string' || !f.title.trim()) refuse(`${at} has no title`);
    for (const key of ['why', 'plain', 'area', 'probe', 'test']) if (f[key] != null && typeof f[key] !== 'string') refuse(`${at}: ${key} is one string`);
    const reach = f.probe ? reachProblem(ctx.root, f.probe, wt) : null;
    if (reach) refuse(`${at}: ${reach.text}: ${wayOf(reach)}`);
    const problem = brings ? null : plainProblem(f.plain);
    if (problem) throw plainRefusal(`${at} ("${cut(f.title, 50)}")`, problem, `do: give it "plain": "<what goes wrong for the owner, and what he loses>" in the report, then ${ctx.retry()}`);
    if (f.class && !CLASSES.includes(f.class)) refuse(`${at}: class is routine, standard or critical`);
    if (f.kind && !KINDS.includes(f.kind)) refuse(`${at}: kind is ${KINDS_TEXT}`);
    if (f.difficulty && !DIFFICULTIES.includes(f.difficulty)) refuse(`${at}: difficulty is mechanical, ordinary, hard or hardest`);
    const given = [f.tags ?? []].flat();
    if (!given.every((t) => typeof t === 'string')) refuse(`${at}: tags are strings`);
    const tags = tagsOf(ctx.board().seriesTags(), given, (problem) => refuse(`${at}: ${problem}`));
    const criteria = [f.criteria ?? f.c ?? []].flat();
    if (!criteria.every((c) => c == null || typeof c === 'string' || typeof c.text === 'string')) refuse(`${at}: a criterion is a string`);
    const empty = emptyCriterion(criteria);
    if (empty) refuse(`${at}: ${empty}`);
    for (const key of ['from', 'related']) {
      const v = f[key];
      if (v != null && !(['string', 'number'].includes(typeof v) || (Array.isArray(v) && v.every((x) => ['string', 'number'].includes(typeof x))))) refuse(`${at}: ${key} is a list of cards`);
    }
    const notCards = linkTokens(f.from).filter((t) => parseLabel(t)?.kind !== 'card' && !farParts(t));
    if (notCards.length) refuse(`${at}: from names cards, got ${notCards.join(' ')}; the entry comes from this batch already`);
    const docBad = docProblem(f.doc);
    if (docBad) refuse(`${at}: ${docBad}`);
    if (f.for != null && f.for !== 'owner') refuse(`${at}: for is owner, for a task only the owner does`);
    const needs = [f.needs ?? []].flat();
    if (!needs.every((n) => typeof n === 'string' && NEED_RE.test(n))) refuse(`${at}: needs is a list of names, each one word of letters, digits, . - and _`);
    if (f.result != null && !RESULTS.includes(f.result)) refuse(`${at}: result is merge, show or record`);
    if (f.on != null && (f.result !== 'record' || typeof f.on !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(f.on))) refuse(`${at}: on is a branch name, and goes with result record`);
    const linkFix = listLinkFix(ctx, at);
    const links = linkRefs(ctx, f.from, f.related, { fix: linkFix });
    const refs = refsOf(f.refs ?? f.ref, (problem) => refuse(`${at}: ${problem}`));
    let requirement = null;
    if (f.requirement != null) {
      requirement = cardOf(ctx, f.requirement);
      if (!requirement) refuse(`${at}: requirement names a card that exists, got ${JSON.stringify(f.requirement)}`);
      if (requirement.kind !== 'requirement') refuse(`${at}: card ${requirement.no} is no requirement; name the card it is about in "from" or "related"`);
      if (form && requirement.mark === 'dropped') refuse(`${at}: requirement ${requirement.no} is dropped: it promises nothing to propose under`);
    }
    let addsTo = null;
    if (f.adds_to != null) {
      addsTo = addsToTarget(ctx, f.adds_to, {
        refuse: (what) => refuse(`${at}: ${what}`), probe: f.probe, own: batch.cards, noun: 'an entry', proposes: f.beyond === true || f.argues != null,
        instead: () => (forms ? 'file the entry on its own' : 'file the entry as a card of its own'),
        finished: (c) => `file the entry ${forms ? 'on its own' : 'as a card of its own'} (give it "from": ${c.no})`,
        ownText: (c) => `card ${c.no} is a card of this batch: say it in its proof or as stuck`,
        requirement: (c) => (forms ? `name the criterion the code breaks ("under": "${c.no}.<n>", with "test"), or propose a requirement under it ("requirement": ${c.no})` : `file the entry as a card cut from it (give it "requirement": ${c.no})`),
      });
    }
    // a test taken out because it is about nothing the batch's cards serve is filed as an idea, and names nothing it breaks
    const named = brings ? { breaks: form.breaks } : f.test && f.breaks == null && f.argues == null && f.beyond == null ? {} : breaksOf(ctx.board(), f);
    if (named.problem) refuse(`${at} ("${cut(f.title, 50)}"): ${named.problem}`);
    const reqs = isMatter({ ...f, kind: f.kind === 'requirement' ? 'task' : f.kind }) ? requirementsNamed(ctx.board(), [...links.cards, ...links.related, requirement?.id, named.breaks?.ref]) : [];
    if (reqs.length) refuse(`${at} ("${cut(f.title, 50)}"): ${matterNames('it', reqs)}`);
    const under = prunedOf(ctx.board(), f);
    if (under.problem) refuse(`${at} ("${cut(f.title, 50)}"): ${under.problem}`);
    if (under.pruning && addsTo && !isProposal(addsTo)) refuse(`${at}: an entry under X${under.pruning.no} is closed there and adds to no card: leave adds_to out`);
    const proposal = named.beyond || named.argues != null;
    if (!addsTo && !brings && (form || !under.pruning)) {
      const missing = checkMissing(criteria, ctx.board().config.landCheck(), { probe: f.probe, probeCounts: !proposal });
      if (missing) refuse(`${at} ("${cut(f.title, 50)}") ${missing}`);
    }
    // "under" in a report names a criterion; from here on it is the pruning the entry falls under, which the report's handling sets
    return { ...f, under: null, kind: !form && f.kind === 'requirement' ? undefined : f.kind, tags, criteria, linkFix, refs, requirement, addsTo, breaks: named.breaks ?? null, beyond: !!named.beyond, argues: named.argues ?? null, stops: named.stops ?? null, pruned: under.pruning?.id ?? null };
  });
}

export function orphanText(ctx, batch) {
  const b = ctx.board();
  const lower = b.orphanOf(batch);
  if (!lower) return null;
  const there = b.reached(lower);
  if (there) return { lower, text: `it stands on B${lower.no}, whose work is on the target at ${short(there)} since before its cards were freed, and that landing is not in the record yet`, move: ctx.cmd(`land B${lower.no}`), first: true };
  return { lower, text: `it stands on B${lower.no}, which was ${endedText(b, lower)}, so its branch holds B${lower.no}'s work, which nobody will review or count and which would reach ${targetOf(b, batch.repo ?? null).name} with it`, move: ctx.cmd(`cancel B${batch.no} --why "B${lower.no}, which it stood on, was ${b.standOf(lower)}"`) };
}

function refuseOrphan(ctx, batch, what) {
  const o = orphanText(ctx, batch);
  if (o?.first) throw new Refusal(`B${batch.no} ${what}: ${o.text}: B${o.lower.no} lands first`, o.move);
  if (o) throw new Refusal(`B${batch.no} ${what}: ${o.text}; cancel it, and its cards go back to Ready to start again from ${targetOf(ctx.board(), batch.repo ?? null).name}`, o.move);
}

// a report marks its batch while it runs, so the engine lands nothing a report is still making; a report that ends without landing leaves the batch to the engine
export function report(ctx, batch, data) {
  let release = () => {};
  try {
    release = dirLock(localDir(ctx.root, 'reports', batch.id), { waitMs: 0, staleMs: null, pidCheck: true });
  } catch {}
  try {
    return reportBatch(ctx, batch, data);
  } finally {
    release();
  }
}

// a landing in this repository runs now, its merge or its check: a live process holds the landing lock, which it keeps for both
export function landingRuns(repoDir) {
  if (!repoDir) return false;
  const pid = lockHolder(landLockDir(repoDir));
  return !!pid && pidAlive(pid);
}

export function reportInFlight(root, batchId) {
  const pid = lockHolder(localDir(root, 'reports', batchId));
  return !!pid && pidAlive(pid);
}

// the target as it stands without a batch's work: where the work is there already, what the batch started from
function withoutBatch(b, batch, dir, tip) {
  if (batch.here) return batch.base;
  const at = revParse(dir, targetOf(b, batch.repo ?? null).ref);
  return at && tip && isAncestor(dir, tip, at) ? batch.base : at;
}

// runs what shows some findings on a commit of the target, in a folder made for it, which a landing of another process leaves alone while it is held
function looksAt(ctx, repo, commit, looks) {
  const repoDir = ctx.repoDir(repo ?? null, { quiet: true });
  if (!repoDir || !commit || !looks.length) return new Map();
  const wt = landingPlace(ctx, repoDir, `${ctx.board().loop}-without`);
  const hold = dirLock(sweepHold(repoDir, wt), { waitMs: 0, staleMs: null, pidCheck: true });
  try {
    recordCheckout(repoDir, wt, true);
    if (!git(repoDir, ['worktree', 'add', '-q', '--detach', wt, commit], { allowFail: true }).ok) return new Map();
    return new Map(looksNow(ctx, looks, { cwd: wt, where: 'other', repo: repo ?? null }).map((x) => [x.id, x]));
  } finally {
    endLandingFolder(ctx, repoDir, wt);
    hold();
  }
}

// What fails on the target without the batch too holds it no more, and goes to the list of findings at once; what is left is the batch's to mend
function letOff(ctx, repo, went, commit) {
  const target = looksAt(ctx, repo, commit, went.filter((x) => x.state === 'failed' && x.of.some((y) => !y.owed)));
  const there = (x) => target.get(x.id)?.state === 'failed';
  const kept = new Set(went.filter((x) => x.state !== 'passed' && !there(x)).flatMap((x) => x.of.map((y) => y.key)));
  const off = (x, y) => there(x) && !y.owed && !kept.has(y.key);
  const listed = new Map(went.flatMap((x) => x.of.filter((y) => off(x, y)).map((y) => [y.key, target.get(x.id).run])));
  const lines = [...listed].map(([key, run]) => listFinding(ctx, key, `it fails on ${ctx.board().branchOf(repo ?? null)} without the batch too (R${run.no})`, run));
  return { lines, left: went.map((x) => ({ ...x, of: x.of.filter((y) => !listed.has(y.key)) })).filter((x) => x.of.length) };
}

// the way out for a finding that is itself wrong or can be looked at no more, said each time one sends work back or keeps it waiting
function wayOut(ctx, batch, keys, { waits = false } = {}) {
  const b = ctx.board();
  const said = b.batches.get(batch.id).reports.at(-1)?.disputes ?? [];
  const label = b.findingLabel(keys[0]);
  const ways = `a review of it (${ctx.m} review B${batch.no} --finding ${label}${waits ? ' --why "…"' : ''}) or whoever leads the board (${ctx.m} finding ${label} --end --note "…") ends it`;
  if (waits) return `if it cannot run any more, ${ways}`;
  return keys.every((k) => said.some((d) => d.key === k)) ? `its worker says that ${keys.length > 1 ? 'they are' : 'it is'} wrong: ${ways}` : `when a finding is itself wrong, say why under "disputes" in the next report ({"finding": "${label}", "why": "…"}): ${ways}`;
}

// "disputes" of a report: the findings its worker says are wrong, each with why
function disputeEntries(ctx, batch, raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw reportRefusal(ctx, '"disputes" is a list of findings that are themselves wrong: {"finding": "V<n>.<n>", "why": "<what is wrong with it>"}');
  const b = ctx.board();
  return raw.map((d, i) => {
    const key = b.findingKey(d?.finding);
    const open = b.standingFindings(batch);
    if (!key || !open.some((x) => x.key === key)) throw reportRefusal(ctx, `dispute ${i + 1} names ${JSON.stringify(d?.finding ?? null)}, which is no finding that stands on B${batch.no}${open.length ? `: ${open.map((x) => b.findingLabel(x.key)).join(' ')} ${open.length > 1 ? 'do' : 'does'}` : ''}`);
    if (typeof d.why !== 'string' || !hasWords(d.why)) throw reportRefusal(ctx, `dispute ${i + 1} says nothing of what is wrong with ${b.findingLabel(key)}: give it "why"`);
    return { key, why: d.why.trim() };
  });
}

// the findings a review has to speak of, since nothing shows by itself whether they are mended
function describedText(b, batch) {
  const list = b.describedFindings(batch);
  const many = list.length > 1;
  return list.length ? `${list.map((x) => `"${cut(x.finding.title, 60)}" (V${x.no})`).join(' and ')} ${many ? 'are' : 'is'} only described, so a review says whether ${many ? 'they are' : 'it is'} mended` : null;
}

function answeredStuck(b, batch) {
  const out = new Map();
  for (const [id, stuck] of batch.tally.askedStuck) {
    const q = b.questions.get(id);
    if (!q?.answer) continue;
    for (const card of q.blocks) if (stuck.has(card)) out.set(card, q);
  }
  return out;
}

const findingEvent = (f, card, from) => ({ do: 'card.finding', card, title: f.title, plain: f.plain, why: f.why ?? null, kind: f.kind ?? 'defect', from, requirement: f.requirement?.id ?? undefined, breaks: f.breaks ?? undefined, beyond: f.beyond || undefined, argues: f.argues ?? undefined, stops: f.stops ?? undefined });

// an open defect shown the same way on the same criteria is this finding already
function sameDefect(b, f) {
  const named = JSON.stringify(criteriaNamed(f.brings));
  const shown = (c) => (f.redTest ? c.redTest?.test === f.redTest.test : f.seen ? c.seen === f.seen : c.probes.some((id) => !b.probes.get(id)?.retired && b.probes.get(id)?.cmd === f.cmd));
  return [...b.cards.values()].find((c) => c.kind === 'defect' && shown(c) && JSON.stringify(criteriaNamed(c.brings)) === named && !['done', 'dropped'].includes(b.column(c))) ?? null;
}

// the command of a found defect is run once, at the report, and one that does not fail there refuses the report
function faultsShown(ctx, batch, found, wt, commit) {
  const runs = new Map();
  for (const [i, f] of found.entries()) {
    if (!f.brings || !f.cmd) continue;
    const refuse = (why) => {
      throw reportRefusal(ctx, `found entry ${i + 1}: ${why}`);
    };
    const problem = commandProblem(f.cmd, wt, commit);
    if (problem) refuse(problem);
    const run = runCommand(ctx, { check: 'probe', cmd: f.cmd, repo: batch.repo ?? null, where: 'batch', batch: batch.id, cwd: wt, timeout: PROBE_TIMEOUT, expect: 'fail' });
    if (!showsFault(run)) refuse(run.exit === 0 ? `its command passes (R${run.no}): it shows nothing broken` : `its command shows nothing (R${run.no}): ${unrunText(run)}`);
    runs.set(f, run);
  }
  return runs;
}

function reportBatch(ctx, batch, data) {
  let b = ctx.board();
  refuseFreed(ctx, batch);
  if (!b.isOpenBatch(batch)) throw new Refusal(`B${batch.no} is ${batch.state}: there is nothing to report`, ctx.cmd(`show B${batch.no}`));
  refuseOrphan(ctx, batch, 'not taken');
  if (batch.state === 'reported' && !(deliversPr(b, batch.repo ?? null) && batch.green && !batch.here && batch.worktree && head(batch.worktree) !== batch.tip)) {
    if (b.needsReview(batch)) throw new Refusal(`B${batch.no} is reported already and waits for a review`, 'do: nothing more: your part is done');
    if (deliversPr(b, batch.repo ?? null) && batch.green) throw new Refusal(`B${batch.no} is reported already and green on ${remoteTarget(b, batch.repo ?? null).name}: it waits for its pull request`, batch.pr ? `do: ${prNext(ctx, batch)}` : ctx.cmd(`pr B${batch.no} <address>`));
    throw new Refusal(`B${batch.no} is reported already`, ctx.cmd(`land B${batch.no}`));
  }
  if (workGone(ctx, batch)) throw new Refusal(`B${batch.no} cannot be reported: ${workGoneText(batch)}; cancel it, and its cards go back to Ready`, workGoneMove(ctx, batch));
  if (waitsForCheckout(batch)) throw new Refusal(`B${batch.no} has no checkout yet: its worker's first brief takes one`, `do: its worker's first brief takes a checkout of its own: it runs ${ctx.cmd(`brief B${batch.no}`)} in a worktree on a new branch from ${startOf(b, batch)}, then works, commits and reports there`);
  const wt = batch.worktree;
  const tracked = !!topLevel(wt);
  const inGit = !batch.own && tracked;
  const top = topLevel(ctx.cwd);
  const fromThere = inGit ? !!top && samePath(top, wt) : ctx.inside(wt);
  if (!fromThere) {
    const lives = batch.here ? `is worked in place, in ${wt}` : `lives in ${wt}, on branch ${batch.branch}`;
    throw new Refusal(`B${batch.no} ${lives}: its report is taken only from there`, `do: run ${ctx.retry()} in ${wt}`);
  }
  const result = batch.result ?? 'merge';
  if (tracked && result === 'merge') {
    const dirty = dirtyFiles(wt, [ctx.rec]);
    if (dirty.length) {
      throw new Refusal(`B${batch.no} has uncommitted changes: ${dirty.slice(0, 8).join(', ')}${dirty.length > 8 ? ' …' : ''}`, `do: commit them in ${wt}, each message by the repository's own rules, then ${ctx.retry()}`);
    }
  }
  if (inGit && result === 'merge' && !releasedIn(b, batch)) {
    const from = batch.here ? batch.base : targetOf(b, batch.repo ?? null).ref;
    const target = batch.here ? short(batch.base) : targetOf(b, batch.repo ?? null).name;
    if (changelogTouched(wt, from, head(wt))) throw new Refusal(`${changelogRefusal(ctx, batch)}; nothing is recorded`, `do: ${changelogUndo(batch, target)}`);
    const described = descriptionFile(b);
    if (described && fileTouched(wt, from, head(wt), described) && guardedDescription(b)) throw new Refusal(`${descriptionRefusal(batch, described)}; nothing is recorded`, `do: ${descriptionUndo(batch, target, described)}`);
  }
  if (data.notes != null) ctx.out('"notes" in the report is not read: no brief takes a note about an area; what the next worker must know belongs in the code, its tests or a finding');
  if (matterBatch(batch)) refuseProductChange(ctx, batch, data);
  let found = foundEntries(ctx, data.found, batch, wt);
  const exhibits = exhibitEntries(ctx, data.exhibits);
  refuseNewTag(ctx, found.flatMap((f) => f.tags), 'report again');
  refuseClosedTags(ctx, found.flatMap((f) => f.tags), 'report again');
  const docs = {};
  const cards = normReport(ctx, batch, data, docs);
  const listed = commitsListed(ctx, batch, data.commits);
  const message = landingMessageOf(ctx, data.landing_message);
  const links = linkEntries(ctx, data.links);
  const rewrites = testRewriteEntries(ctx, data.test_rewrites);
  const twinsGiven = twinEntries(ctx, batch, data.probe_twins, cards, wt, (what) => {
    throw reportRefusal(ctx, what);
  });
  const disputes = disputeEntries(ctx, batch, data.disputes);
  const withdrawn = withdrawnTwins(ctx, batch, data.withdraw_twins, twinsGiven, (what) => {
    throw reportRefusal(ctx, what);
  });
  if (result === 'show' && !links.length && !exhibits.some((x) => fs.existsSync(path.resolve(wt, x.path)) && fs.statSync(path.resolve(wt, x.path)).isFile())) {
    throw reportRefusal(ctx, `B${batch.no} is shown, not merged, and its report gives nothing to look at: hand in an exhibit (a file in ${wt}) or a link in "links"`);
  }
  if (result === 'record' && !Object.keys(docs).length && !exhibits.length && !found.length && !wroteInFolder(ctx, batch, cards)) {
    throw reportRefusal(ctx, `B${batch.no} is only recorded, and its report records nothing: hand in a document ("doc" of a card), an exhibit or a found card, or write the result in ${batch.worktree} and name the file in "proof"`);
  }
  const tip = inGit ? head(wt) : null;
  const ruled = batch.tally.ruled;
  const ruling = typeof data.ruling === 'string' ? data.ruling.trim() : '';
  if (ruled?.commit && ruled.commit === tip && ruled.n > (batch.reports.at(-1)?.n ?? 0) && !ruling) {
    throw reportRefusal(ctx, `B${batch.no} came back because ${ruled.detail}, and ${short(tip)} is the work it came back with: read ${ctx.cmd(`brief B${batch.no}`)}, change what you built under the old ruling and commit; if nothing you built depends on it, say why under "ruling" in the report`);
  }
  const stack = inGit ? stackOnReport(ctx, batch, wt, tip) : {};
  const said = inGit ? commitsByCard(ctx, batch, wt, tip, cards, listed) : null;
  // a report that takes work out of the batch is recorded as it is, so that work comes out before any catch-up
  const omitted = batch.active.filter((id) => !cards[id]).map((id) => ctx.board().cards.get(id)).filter(Boolean);
  const takingOut = inGit && !batch.here && leftCommits(ctx.board(), batch, wt, tip, omitted, said).length > 0;
  const behind = takingOut ? null : catchUpOf(ctx, batch);
  if (behind) {
    // no report is recorded, since a reported batch cannot report again; the mark keeps where the batch stood, so the merge it makes waits for a review
    if (tip) ctx.append([{ do: 'batch.mark', batch: batch.id, tip }]);
    return { lines: [`B${batch.no} ${catchUpText(ctx, batch, behind, 'report again')}`], batch };
  }
  const twins = keptTwins(proveTwins(ctx, batch, twinsGiven, wt), twinsOf(batch), cards, ctx.board(), withdrawn);
  const tree = inGit && result === 'merge' && tip ? treeCheck(ctx, batch, data, cards, wt, tip) : null;
  const shownLines = inGit && result === 'merge' && tip ? proveRedBefore(ctx, batch, { data, cards, wt, tip, tree, refuse: (what) => {
    throw reportRefusal(ctx, what);
  } }) : [];
  const faults = faultsShown(ctx, batch, found, wt, tracked ? head(wt) : null);
  const who = { by: batch.worker };
  const answered = answeredStuck(b, batch);
  // a defect its worker could not reproduce is asked about never: it goes back to Ready with what was tried on the card
  const ruledOut = batch.active.filter((id) => cards[id]?.state === 'stuck' && cards[id].reproduced === false);
  const stuckEvents = [];
  for (const id of batch.active) {
    const r = cards[id];
    if (r?.state === 'stuck' && !ruledOut.includes(id)) {
      stuckEvents.push({ do: 'question', no: NEXT, text: r.note, blocks: [id], to: 'lead', card: id, by: ctx.who.by === 'owner' ? undefined : ctx.who.by });
    }
  }
  const docEdits = Object.entries(docs).map(([card, doc]) => ({ do: 'card.edit', card, set: { doc } }));
  const empty = inGit && noOwnCommit(ctx, batch, wt, tip, twins.some((t) => t.own), said);
  const stuckIds = stuckEvents.map((q) => q.card);
  const keepsWork = inGit && !!tip && !empty && tip !== batch.base && !onlyCaughtUp(ctx, batch, wt, tip);
  // a card that waits for another card goes back to Ready with no question; its committed work stays with the batch, as the work of a card ruled to land does
  const parked = batch.active.filter((id) => cards[id]?.state === 'waiting');
  // with a card done or asked about, an unreproduced card takes the work named for it along; alone, it goes back and the batch's work lands without it, so nothing is dropped
  const alone = !batch.active.some((id) => cards[id]?.state === 'done' || (cards[id]?.state === 'stuck' && !ruledOut.includes(id)));
  const carried = keepsWork ? [...ruledOut.filter((id) => answered.has(id) || alone), ...parked] : [];
  const waiting = stuckIds;
  const standing = standsDown(ctx, batch, cards, keepsWork);
  if (standing) {
    ctx.append([{ do: 'batch.stand', batch: batch.id, agent: standing.agent.id, carrier: batch.carrier.name, note: standing.note ?? undefined }]);
    return { lines: [`B${batch.no} stays open with ${batch.carrier.name}, who carries it: a report from ${b.label(standing.agent)} that hands in no work ends nothing, and its cards stay in the batch. Your part is done.`], batch: ctx.board().batches.get(batch.id) };
  }
  const sign = firstSign(ctx, batch);
  const wait = waiting.length ? [(written) => ({ do: 'batch.fail', batch: batch.id, kind: 'question', detail: `card${waiting.length > 1 ? 's' : ''} ${b.cardsOf(waiting).map((c) => c.no).join(' ')} stopped on a question to the lead`, card: waiting[0], questions: written.filter((w) => w.do === 'question').map((w) => w.id), commit: tip ?? undefined })] : [];
  const reported = ctx.append([{ do: 'batch.report', batch: batch.id, carrier: sign ?? undefined, tip, cards, not_covered: data.not_covered ?? undefined, test_rewrites: rewrites.length ? rewrites : undefined, probe_twins: twins.length ? twins : undefined, withdrawn_twins: withdrawn.size ? [...withdrawn] : undefined, empty: empty || undefined, carries: inGit ? carriedPass(ctx, batch, wt, tip) : undefined, disputes: disputes.length ? disputes : undefined, ruling: ruling || undefined, links: links.length ? links : undefined, commits: said ?? undefined, message: message ?? undefined, on_tip: stack.onTip, base: stack.base, waiting: waiting.length ? waiting : undefined, lands: carried.length ? carried : undefined, placed: tree?.placed.length ? tree.placed : undefined, test_accounts: tree?.accounts.length ? tree.accounts : undefined, renames: tree?.renames.length ? tree.renames : undefined, edits_named: tree?.edits.length ? tree.edits : undefined }, ...(tree?.naming ?? []), ...docEdits, ...stuckEvents, ...wait]);
  writeLog(ctx.root, reportLog(batch, reported[0]), JSON.stringify(data, null, 2));
  b = ctx.board();
  batch = b.batches.get(batch.id);
  const lines = sendUppersBack(ctx, batch);
  lines.push(...shownLines);
  lines.push(...reportTwinLines(ctx.board(), batch, new Set(twinsGiven.map((t) => t.probe.id)), withdrawn));
  for (const q of stuckEvents) {
    const no = b.cards.get(q.card).no;
    lines.push(`card ${no} waits in B${batch.no} on a question to the lead; after the answer a worker continues it in ${wt}, on branch ${batch.branch ?? 'its branch'}`);
  }
  for (const id of ruledOut) {
    const q = answered.get(id);
    lines.push(`card ${b.cards.get(id).no} back in Ready, ${q ? `still unreproduced after the answer to Q${q.no}` : 'not reproduced, and nothing is asked: what was tried stands on the card'}: the next batch works it by its criteria${carried.includes(id) ? `, and B${batch.no}'s committed work goes on without it` : ''}`);
  }
  for (const id of parked) {
    const c = b.cards.get(id);
    const open = b.openWaits(c);
    lines.push(`card ${c.no} back in Ready, waits for card${open.length > 1 ? 's' : ''} ${open.map((x) => x.no).join(' ')}${keepsWork ? `, and B${batch.no}'s committed work goes on without it` : ''}`);
  }
  const missing = batch.cards.filter((id) => !cards[id] && !batch.active.includes(id) && b.cards.get(id)?.stuck?.state === 'missing');
  if (missing.length) lines.push(`card${missing.length > 1 ? 's' : ''} ${b.cardsOf(missing).map((c) => c.no).join(' ')} missing from the report: back in Ready`);
  for (const f of found) if (!f.addsTo && proposes(f)) f.addsTo = sameProposal(ctx.board(), f.title);
  for (const f of found) if (!f.addsTo && f.brings) f.addsTo = sameDefect(ctx.board(), f);
  const within = b.cardsOf(batch.cards);
  for (const f of found) {
    const p = pruningOf(b, f, { cards: b.cardsOf(branchOf(b, f, within)), tags: [...new Set([...f.tags, ...b.releaseTagsOf(within)])] });
    if (p) f.under = p.id;
  }
  const knocked = found.filter((f) => f.under);
  if (knocked.length) {
    ctx.append(knocked.map((f) => knockEvent(ctx.board(), b.prunings.get(f.under), f, batch.id)));
    for (const f of knocked) lines.push(knockLine(ctx.board(), f, f.under));
    found = found.filter((f) => !f.under);
  }
  const sifting = [];
  const adds = found.filter((f) => f.addsTo);
  sifting.push(...adds.map((f) => ({ card: f.addsTo.id, finding: f })));
  if (adds.length) {
    ctx.append(adds.map((f) => findingEvent(f, f.addsTo.id, batch.id)));
    const back = adds.filter((f) => proposes(f) && isProposal(f.addsTo));
    const plain = adds.filter((f) => !back.includes(f));
    if (plain.length) lines.push(`added to ${plain.map((f) => `${f.addsTo.no}: ${cut(f.title, 60)}`).join(' · ')}`);
    for (const f of back) lines.push(...proposalLines(ctx.board(), ctx.board().cards.get(f.addsTo.id), { again: true }));
  }
  const fresh = found.filter((f) => !f.addsTo);
  const defectKey = (f) => JSON.stringify([f.redTest?.test, f.cmd, f.seen, criteriaNamed(f.brings)]);
  const repeated = fresh.filter((f, i) => f.brings && fresh.findIndex((x) => x.brings && defectKey(x) === defectKey(f)) < i);
  const filed = fresh.filter((f) => !repeated.includes(f));
  if (filed.length) {
    // a finding beyond or against what is written is a task that waits for a yes: it hangs where a proposal would, and carries no probe, which would take it in
    const inputs = filed.map((f) => ({
      title: f.title, why: f.why ?? null, plain: f.plain, criteria: f.criteria, brings: f.brings, redTest: f.redTest, seen: f.brings ? f.seen : null, probeRun: faults.get(f) ?? null, fallback: !f.brings, probe: proposes(f) ? null : f.probe ?? null, class: f.class ?? null, kind: f.kind ?? (proposes(f) ? 'task' : f.test ? 'idea' : 'defect'), difficulty: f.difficulty ?? null,
      area: f.area ?? null, tags: b.findingTagsOf(f.tags), workTags: [...f.tags, ...b.inheritedTagsOf(b.cardsOf(batch.cards))], refs: f.refs, for: f.for ?? null, needs: f.needs ?? [], result: f.result ?? (holdsMatters(b) ? 'record' : null), on: f.on ?? null, after: [], caused_by: [],
      from: [`B${batch.no}`, ...new Set([...linkTokens(f.from), ...(f.requirement ? [String(f.requirement.no)] : []), ...(proposes(f) ? branchOf(b, f, within).map((id) => String(b.cards.get(id).no)) : [])])], related: f.related ?? [], linkFix: f.linkFix, doc: f.doc ?? null,
      repo: batch.repo ?? null, top: false, done: false, breaks: f.breaks, beyond: f.beyond, argues: f.argues ?? undefined, stops: f.stops ?? undefined, finding: true,
      probeOpts: { cwd: wt, where: 'batch', batch: batch.id },
    }));
    const res = fileCards(ctx, inputs, { silent: true });
    lines.push(`filed ${res.map((r) => cardLine(ctx, r.card)).join(' · ')}`);
    for (const r of res) if (isProposal(r.card)) lines.push(...proposalLines(ctx.board(), r.card, { hang: ctx.cmd(`edit ${r.card.no} --from <requirement>`) }));
    for (const r of res) if (r.probeNote) lines.push(r.probeNote);
    sifting.push(...res.map((r, i) => ({ card: r.card.id, finding: filed[i] })));
    if (repeated.length) {
      const on = repeated.map((f) => ({ f, card: res[filed.findIndex((x) => x.brings && defectKey(x) === defectKey(f))].card }));
      ctx.append(on.map(({ f, card }) => findingEvent(f, card.id, batch.id)));
      lines.push(`added to ${on.map(({ f, card }) => `${card.no}: ${cut(f.title, 60)}`).join(' · ')}`);
      sifting.push(...on.map(({ f, card }) => ({ card: card.id, finding: f })));
    }
  }
  lines.push(...siftFindings(ctx, sifting));
  for (const x of exhibits) {
    const card = ctx.board().cardOf(x.card);
    if (!card) continue;
    const gone = batch.left.find((l) => l.card === card.id);
    if (gone) {
      lines.push(`exhibit ${x.path} skipped: card ${card.no} left B${batch.no} for ${b.label(gone.to)}`);
      continue;
    }
    const src = path.resolve(wt, x.path);
    if (!fs.existsSync(src)) {
      lines.push(`exhibit ${x.path} not found in ${wt}: skipped`);
      continue;
    }
    if (!fs.statSync(src).isFile()) {
      lines.push(`exhibit ${x.path} is not a file in ${wt}: skipped`);
      continue;
    }
    addExhibit(ctx, card, src, x.caption, { batch: batch.id });
  }
  b = ctx.board();
  batch = b.batches.get(batch.id);
  if (waiting.length) {
    lines.push(`B${batch.no} waits for the answer, with its branch and checkout; nothing lands before the next report. Your part is done.`);
    return { lines, batch };
  }
  // ruledOut is empty in a report after a red landing check: the card ruled to land is already out of the batch, and its work still waits for the landing
  const ruledHeld = b.cardsOf(batch.cards).filter((c) => !batch.active.includes(c.id) && c.stuck?.lands && c.stuck.batch === batch.id);
  if (!batch.active.length && !((ruledOut.length || ruledHeld.length) && keepsWork)) {
    const end = cancel(ctx, batch, 'the report left no card in the batch');
    lines.push(`B${batch.no} ended: no card is done; its cards are back in Ready`, ...end.slice(1));
    return { lines, batch: ctx.board().batches.get(batch.id) };
  }
  const swapped = new Set(b.swaps(batch).map((t) => t.probe));
  const waitsForRun = (text, said = null) => {
    lines.push(`B${batch.no} waits: ${text}; the check runs again at the next landing. Your part is done.`, ...(said ? [said] : []));
    return { lines, batch: ctx.board().batches.get(batch.id) };
  };
  const sentBack = (fail, text, tails) => {
    ctx.append([{ do: 'batch.fail', batch: batch.id, ...fail }]);
    // the answer comes last: a probe's output can print another batch's commands
    lines.push(...tails.filter(Boolean), `B${batch.no} back to you: ${text}`);
    return { lines, batch: ctx.board().batches.get(batch.id), back: true };
  };
  const looks = findingLooks(b, batch).filter((x) => !x.probe || !swapped.has(x.probe.id));
  const wholeRuns = (check) => (ctx.board().config.check(check).only ? [] : ctx.board().runsOfCheck(check).filter((r) => r.commit === tip && ctx.board().outcomeRun(r, check)));
  const went = looksNow(ctx, looks, { cwd: wt, where: 'batch', batch: batch.id, repo: batch.repo ?? null, whole: wholeRuns });
  const { left, lines: off } = letOff(ctx, batch.repo, went, inGit ? withoutBatch(b, batch, wt, tip) : null);
  lines.push(...off);
  const { bad, blind } = sortLooks(left);
  if (bad.length) {
    const keys = keysOf(bad);
    return sentBack({ ...backKind(bad), run: bad[0].run.id, unmended: keys }, `${bad.map((x) => unmendedText(x)).join('; ')}; ${wayOut(ctx, batch, keys)}`, bad.filter((x) => !x.check).map((x) => x.run.tail));
  }
  b = ctx.board();
  batch = b.batches.get(batch.id);
  for (const p of new Set(b.cardsOf(batch.active).flatMap((c) => c.probes).map((pid) => b.probes.get(pid)))) {
    if (!p || p.retired || swapped.has(p.id) || looks.some((x) => x.probe?.id === p.id)) continue;
    const r = runProbe(ctx, p, wt, { expect: 'pass', where: 'batch', batch: batch.id });
    if (heldProbe(r)) return waitsForRun(`P${p.no} not run, ${notRunWhy(r)} (R${r.no})`, saidBy(p.cmd, r));
    if (r.exit !== 0) return sentBack({ kind: 'probe', detail: `P${p.no}`, run: r.id }, `P${p.no} still fails (R${r.no})${saidBy(p.cmd, r)}`, []);
  }
  if (blind.length) {
    // what did not run has shown nothing: the pass this tip would have on what showed its findings is not there
    if (b.passedAt(batch)?.probes) ctx.append([{ do: 'batch.unshown', batch: batch.id, run: blind[0].run?.id }]);
    return waitsForRun(`${blind.map((x) => unmendedText(x)).join('; ')}; ${wayOut(ctx, batch, keysOf(blind), { waits: true })}`);
  }
  lines.push(...left.map(mendedText));
  // one card reported is one thing checked: its named tests run alone in its checkout, unless a whole run of their check at the reported tip lists them already
  for (const g of namedGroups(ctx.board(), ctx.board().cardsOf(batch.active))) {
    const whole = ctx.board().runsOfCheck(g.check).filter((r) => r.batch === batch.id && r.commit === tip);
    const got = checkGroup(ctx, g, { cwd: wt, where: 'batch', batch: batch.id, repo: batch.repo ?? null, whole });
    if (got.noSelection) {
      lines.push(namedWaitText(g));
      continue;
    }
    if (got.run && notRunOf(got.run)) {
      lines.push(`${g.check} not run, ${notRunWhy(got.run)} (R${got.run.no}): it says nothing of the work, and the landing runs it again`);
      continue;
    }
    const vs = groupVerdicts(ctx, g, got.run);
    const red = vs.filter((v) => v.verdict === 'red');
    if (red.length) {
      ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'tests', detail: red.map(redText).join('; '), run: got.run.id }]);
      lines.push(`B${batch.no} back to you: ${red.map(redText).join('; ')} (R${got.run.no})`);
      return { lines, batch: ctx.board().batches.get(batch.id), back: true };
    }
    for (const v of vs) lines.push(`[run] ${v.index + 1} of ${ofCard(v.card)}: ${v.text}`);
  }
  b = ctx.board();
  batch = b.batches.get(batch.id);
  const second = b.secondOf(batch);
  if (second) {
    lines.push(`B${batch.no} reported, held: ${secondText(second)}`, `next: ${ctx.cmd(`cancel B${second.open.at(-1).no} --why "…"`)}`);
    return { lines, batch };
  }
  if (b.needsReview(batch)) {
    const described = describedText(b, batch);
    if (described) lines.push(described);
    lines.push(`B${batch.no} reported: waits for a review. Your part is done.`);
    return { lines, batch };
  }
  if (!batch.own && engineLands(ctx, batch.repo ?? null)) {
    const hold = b.batchHold(batch);
    if (hold) lines.push(`B${batch.no} reported: card ${hold.card.no} is held by Q${hold.question.no}; the engine lands it after the answer. Your part is done.`);
    else lines.push(`B${batch.no} reported: the engine lands it with the other batches that are ready. Your part is done.`);
    return { lines, batch };
  }
  if (batch.own || b.config.get('land.auto')) {
    try {
      const r = land(ctx, batch, { auto: true });
      return { lines: [...lines, ...r.lines], batch: r.batch };
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      lines.push(...notLandedLines(`B${batch.no} reported, ${batch.own ? 'not finished' : 'not landed'}:`, e.message), /^do: /.test(e.tryLine ?? '') ? e.tryLine : `next: ${e.tryLine}`);
      return { lines, batch: ctx.board().batches.get(batch.id) };
    }
  }
  const hold = b.batchHold(batch);
  lines.push(hold ? `B${batch.no} reported: card ${hold.card.no} is held by Q${hold.question.no}, so it does not land before the answer` : `B${batch.no} reported: ready to land (${ctx.m} land B${batch.no})`);
  return { lines, batch };
}

// the report against what its cards serve, read on the branch's own changes: from where it parts from the target to its tip
function treeCheck(ctx, batch, data, cards, wt, tip) {
  const b = ctx.board();
  // a test stands on a requirement's criterion: a board with no requirement has none, so its reports are not checked against what its cards serve
  if (![...b.cards.values()].some((c) => c.kind === 'requirement' && !c.mark)) return null;
  const target = batch.here ? batch.base : targetOf(b, batch.repo ?? null).ref;
  const from = target ? git(wt, ['merge-base', target, tip], { allowFail: true }).out.trim() : '';
  if (!from) return null;
  return checkReport(b, batch, { data, cards, dir: wt, from, tip, refuse: (what) => {
    throw reportRefusal(ctx, what);
  } });
}

// tells the engine that a check runs, so it starts other work meanwhile
export function whileChecking(ctx, fn) {
  ctx.checking?.(true);
  try {
    return fn();
  } finally {
    ctx.checking?.(false);
  }
}

function verifyLanding(ctx, batch, dir, how = {}) {
  return whileChecking(ctx, () => runLandingChecks(ctx, batch, dir, how));
}

// a check its time limit stopped twice or whose command could not start, or a probe held as not run, did not run: the landing waits on it, and nothing is sent back to the worker
const saidOf = (v) => (v.held.said ? [v.held.said] : []);

function heldText(v, target) {
  return `${v.held.text ?? `${v.held.name} not run, ${notRunWhy(v.held.run)} (R${v.held.run.no})`}; ${target} was not touched`;
}

// a check red on the target by itself is known: what the target fails by itself charges nobody and holds no landing, except the landing of the batch that carries its fix;
// a failure the target's own run does not have is the landing's own, and the batch that carries the fix is not held to failures the target took from others since
// what the checks of a landing need of the board, read in a call of its own: the landing holds no board while its checks run
function landingPlan(b, members, repo) {
  const carried = new Set(members.flatMap((x) => x.active));
  return {
    known: new Map(b.knownRed(repo).filter((k) => !carried.has(k.card.id)).map((k) => [k.key, k])),
    fixing: new Map(b.knownFixes(repo).filter((k) => carried.has(k.card.id)).map((k) => [k.key, { ...k, repo }])),
    target: b.branchOf(repo),
    checks: b.config.landChecks().map((lc) => ({ lc, chk: b.config.check(lc) })),
  };
}

function probesPlan(b, members, repo, { skipOwn }) {
  const own = [];
  for (const x of members) for (const c of b.cardsOf(x.active)) for (const pid of c.probes) {
    const p = b.probes.get(pid);
    if (p && !p.retired && !own.includes(p)) own.push(p);
  }
  const twins = skipOwn ? [] : members.flatMap((x) => twinsOf(x).map((t) => ({ x, t, old: b.probes.get(t.probe)?.no })));
  const replaced = new Set(twins.map(({ t }) => t.probe));
  const here = (p) => !replaced.has(p.id);
  const looks = skipOwn ? [] : members.flatMap((x) => findingLooks(b, x)).filter((x) => !x.probe || here(x.probe));
  const mine = skipOwn ? [] : own.filter((p) => here(p) && !looks.some((x) => x.probe?.id === p.id));
  return { looks, mine, twins };
}

const groupsPlan = (b, members) => namedGroups(b, members.flatMap((x) => b.cardsOf(x.active)));

function runLandingChecks(ctx, batch, dir, { skipOwn = false, group = null, onTip = null, tip = null, before = null } = {}) {
  const where = 'landing';
  const members = group ?? [batch];
  const repo = members[0].repo ?? null;
  const of = group ? { group: group.map((x) => x.id) } : { batch: batch.id };
  const out = { runs: [], checks: [], probes: { total: 0, green: 0 }, known: [], left: [], found: [], said: [], repo };
  const holdOn = (name, run) => {
    out.held = { name, run };
    return out;
  };
  const { known, fixing, target, checks } = landingPlan(ctx.board(), members, repo);
  // a red on the merge whose check could not be run on the target: nothing says whose it is, so the work waits
  const noVerdict = (r, t) => {
    if (t && !notRunOf(t)) return false;
    out.held ??= { name: r.item.check, run: t ?? r.red.run, text: `${r.red.text}, and ${t ? `on ${target} ${r.item.check} not run, ${notRunWhy(t)} (R${t.no})` : `git could not check out ${target} to run it there`}: nothing says whose the red is` };
    return true;
  };
  // the target may have moved since its last run: a merge that fails more than that run is compared with the tip before anyone is charged
  const against = (k, r) => {
    const sorted = sortFailures(ctx, k, r.red.run);
    if (!sorted?.beyond.length || !onTip || sorted.base.commit === tip) return sorted;
    if (noVerdict(r, onTip([r.item])[0])) return null;
    return ctx.board().knownBase(k) ? sortFailures(ctx, k, r.red.run) : { green: true };
  };
  const settle = (reds) => {
    const fresh = [];
    for (const r of reds) {
      const k = known.get(r.key);
      const f = fixing.get(r.key);
      if (!k && !f) {
        fresh.push(r);
        continue;
      }
      const sorted = against(k ?? f, r);
      if (out.held) return null;
      if (f) {
        if (sorted?.fixes && !sorted.beyond.length && !sorted.fixed.length) out.left.push({ k: f, base: sorted.base, failing: sorted.mine });
        else fresh.push(r);
        continue;
      }
      if (sorted?.green) return r.red;
      if (sorted?.beyond.length) return { ...r.red, text: `${r.red.text}: it is known red on ${target}, but fails more here than on ${target} (${runName(sorted.base)}): ${failText(sorted.beyond)}` };
      out.known.push(k);
    }
    if (!fresh.length) return null;
    const kept = fresh.find((r) => fixing.has(r.key));
    if (!onTip || kept) return (kept ?? fresh[0]).red;
    const onTarget = onTip(fresh.map((r) => r.item));
    const back = [];
    fresh.forEach((r, i) => {
      const t = onTarget[i];
      if (noVerdict(r, t)) return;
      if (t.exit === 0) return back.push(r);
      out.found.push({ key: r.key, check: r.item.check, run: t });
      const extra = r.item.check ? beyondTarget(ctx.root, r.red.run, t) : [];
      if (extra.length) back.push({ ...r, red: { ...r.red, text: `${r.red.text}: ${target} is red too (R${t.no}), but it fails more here than on ${target}: ${failText(extra)}` } });
    });
    return back[0]?.red ?? null;
  };
  for (const { lc, chk } of checks) {
    const r = runCommand(ctx, { check: lc, cmd: chk.cmd, cwd: dir, where, ...of, repo, timeout: chk.timeout, retries: chk.retries });
    out.check ??= r;
    out.checks.push(r);
    if (notRunOf(r)) return holdOn(lc, r);
    if (r.exit !== 0) {
      out.red = settle([{ key: `check:${lc}`, item: { check: lc }, red: { kind: 'red', run: r, text: `landing check ${lc} RED (R${r.no})` } }]) ?? undefined;
      if (out.red || out.held) return out;
    }
  }
  const { looks, mine, twins } = probesPlan(ctx.board(), members, repo, { skipOwn });
  // what showed the findings that stand is looked at first and whole, so the answer names each that keeps the work out
  const went = looksNow(ctx, looks, { cwd: dir, where, ...of, repo, whole: (check) => out.checks.filter((r) => r.check === check) });
  const { left, lines: off } = letOff(ctx, repo, went, before);
  out.said.push(...off);
  const { bad, blind } = sortLooks(left);
  if (bad.length) {
    const keys = keysOf(bad);
    out.red = { ...backKind(bad, ' after the merge'), unmended: keys, text: `${bad.map((x) => unmendedText(x, ' after the merge')).join('; ')}; ${wayOut(ctx, members.find((x) => x.id === bad[0].of[0].batch), keys)}` };
    return out;
  }
  if (blind.length) {
    out.held = { name: blind[0].check ?? 'a command', run: blind[0].run, text: `${blind.map((x) => unmendedText(x)).join('; ')}; ${wayOut(ctx, members.find((x) => x.id === blind[0].of[0].batch), keysOf(blind), { waits: true })}` };
    return out;
  }
  const commands = went.filter((x) => !x.check).length;
  out.probes = { total: mine.length + commands, green: commands };
  for (const [k, r] of runProbes(ctx, mine, dir, { where, ...of }).entries()) {
    if (heldProbe(r)) {
      out.held = { name: `P${mine[k].no}`, run: r, said: saidBy(mine[k].cmd, r) };
      return out;
    }
    if (r.exit !== 0) {
      out.red = { kind: 'probe', run: r, text: `P${mine[k].no} still fails after the merge (R${r.no})${saidBy(mine[k].cmd, r)}`, detail: `P${mine[k].no}` };
      return out;
    }
    out.probes.green++;
  }
  // a landing checks the named tests of the cards it carries: from its own run of their check when that lists them, else by running only them
  if (!skipOwn) {
    for (const g of groupsPlan(ctx.board(), members)) {
      const got = checkGroup(ctx, g, { cwd: dir, where, ...of, repo, whole: out.checks });
      if (!got.run) continue;
      if (notRunOf(got.run)) return holdOn(g.check, got.run);
      // a defect of the check's own result is let off with the check, when what still fails there is not what it was filed for
      const letOffCheck = out.left.some((l) => l.k.check === g.check);
      const red = groupVerdicts(ctx, g, got.run).filter((v) => v.verdict === 'red' && !(letOffCheck && failedNames(v).every((n) => n === g.check)));
      if (red.length) {
        out.red = { kind: 'tests', run: got.run, text: `${red.map(redText).join('; ')} after the merge (R${got.run.no})`, detail: red.map(redText).join('; ') };
        return out;
      }
    }
  }
  out.twins = new Map();
  for (const { x, t, old } of twins) {
    const r = runTwin(ctx, x, t, dir, where, of);
    out.probes.total++;
    if (heldProbe(r)) return holdOn(`the twin of P${old}`, r);
    if (r.exit !== 0) {
      out.red = { kind: 'probe', run: r, text: `the twin of P${old} fails after the merge`, detail: `the twin of P${old}` };
      return out;
    }
    out.twins.set(twinKey(x, t), r);
    out.probes.green++;
  }
  return out;
}

// the failing tests a run names: the outcomes it recorded, else the lines of its output
function failingIn(root, run) {
  const failed = (run.tests ?? []).filter((t) => t.outcome === 'failed').map((t) => t.name);
  return failed.length ? new Set(failed) : failuresOf(root, run);
}

// the failures of a red run of a known check against the target's own last run: those the target does not have, and those the check's defect was filed for;
// null when either run names no failing test, and then nothing tells them apart
function sortFailures(ctx, k, run) {
  const b = ctx.board();
  const base = b.knownBase(k);
  if (!base) return null;
  const mine = [...failingIn(ctx.root, run)];
  const theirs = failingIn(ctx.root, base);
  if (!mine.length || !theirs.size) return null;
  const filed = failingIn(ctx.root, b.runs.get(k.run) ?? base);
  // a defect filed for one test is not what the other tests of that red run broke: each has a defect of its own
  const one = run.tests?.length ? k.card.redTest?.test : null;
  return { base, mine, beyond: mine.filter((x) => !theirs.has(x)), fixed: mine.filter((x) => (one ? sameTest(x, one) : filed.has(x))), fixes: !!one || filed.size > 0 };
}

// the failing tests of a run that the target's run does not name; none when the target's run names none, as nothing tells them apart then
function beyondTarget(root, run, onTarget) {
  const theirs = failingIn(root, onTarget);
  return theirs.size ? [...failingIn(root, run)].filter((x) => !theirs.has(x)) : [];
}

function failText(failing) {
  const shown = failing.slice(0, 3).map((x) => cut(x, 120)).join('; ');
  return failing.length > 3 ? `${shown}; and ${failing.length - 3} more` : shown;
}

// what the landing says of the checks it ran: the landing check, and every known red it did not charge
function knownLines(b, v) {
  const target = b.branchOf(v.repo ?? null);
  const out = [...(v.said ?? []), ...(v.known?.length ? [`not charged, known red on ${target} and being fixed: ${v.known.map((k) => b.knownText(k)).join(', ')}`] : [])];
  for (const l of v.left ?? []) {
    out.push(`not charged for what still fails in ${l.k.check}: it fails on ${target} too (${runName(l.base)}) and is not what card ${l.k.card.no} fixes: ${failText(l.failing)}`);
  }
  return out;
}

function greenAtCommit(ctx, batch, commit) {
  const b = ctx.board();
  const runs = [...b.runs.values()].filter((r) => (r.batch === batch.id || !!r.group?.includes(batch.id)) && r.commit === commit && r.state === 'done');
  const checks = [];
  for (const lc of b.config.landChecks()) {
    const green = runs.filter((r) => r.check === lc && !r.probe && r.exit === 0 && !r.dirty).pop();
    if (!green) return null;
    checks.push(green);
  }
  const [check = null] = checks;
  const probes = runs.filter((r) => r.probe);
  return { check, checks, group: (check ?? runs[0])?.group ?? null, probes: { total: probes.length, green: probes.filter((r) => r.exit === 0).length } };
}

const PROTECT_PATH = /(^|\/)(tests?|specs?|__tests__|e2e|[^/]+\.tests?)\/|(^|\/)\.github\/workflows\/|(^|\/)([^/]*(\.(test|spec)|_(test|spec))\.[^/.]+|test_[^/]*\.py)$/i;
const SKIP_RE = /(\.skip\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|t\.Skip\(|#\[ignore\])/;
const DEFAULT_RULES = { paths: PROTECT_PATH, skips: SKIP_RE };
const REGEX_SPECIAL = /[.+^${}()|[\]\\]/g;

// one glob of the board's list: `*` is a part of a name, `**` any folders, `?` one character; a name with no slash matches at any depth
function globSource(glob) {
  let s = '';
  for (let i = 0; i < glob.length; i++) {
    if (glob[i] === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { s += '(?:.*/)?'; i += 2; } else { s += '.*'; i += 1; }
    } else if (glob[i] === '*') s += '[^/]*';
    else if (glob[i] === '?') s += '[^/]';
    else s += glob[i].replace(REGEX_SPECIAL, '\\$&');
  }
  return glob.includes('/') ? s : `(?:.*/)?${s}`;
}

// protect.paths and protect.skips replace the defaults when the board sets them; with neither set, the defaults hold
export function protectRules(config) {
  const paths = config.get('protect.paths');
  const markers = config.get('protect.skips');
  if (!paths && !markers) return DEFAULT_RULES;
  return {
    paths: paths ? new RegExp(`^(?:${paths.map(globSource).join('|')})$`) : PROTECT_PATH,
    skips: markers ? new RegExp(markers.map((m) => `${/^\w/.test(m) ? '(?<!\\w)' : ''}${m.replace(REGEX_SPECIAL, '\\$&')}`).join('|')) : SKIP_RE,
  };
}

const PRODUCT_DESCRIPTION = 'README.md';

function productSentences(dir, from, to) {
  const diff = git(dir, ['diff', '--unified=0', from, to, '--', PRODUCT_DESCRIPTION], { allowFail: true }).out;
  return diff.split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => l.slice(1).trim())
    .filter((t) => /[\p{L}\p{N}]/u.test(t) && !t.startsWith('```'))
    .map((t) => `new sentence in the product description (${PRODUCT_DESCRIPTION}): ${cut(t, 100)}`);
}

export function ownChecks(b, batch) {
  const carried = new Set(batch.cards);
  return [...b.probes.values()]
    .filter((p) => !p.retired && !p.replaces && !carried.has(p.card) && b.runs.get(p.run)?.batch === batch.id)
    .map((p) => `new command P${p.no} shows a defect on card ${b.cards.get(p.card)?.no ?? '?'}, which this batch does not carry: ${cut(p.cmd, 80)}`);
}

export function protection(dir, from, to, maxSize, rules) {
  const items = [];
  let lines = 0;
  for (const f of numstat(dir, from, to)) {
    lines += f.added + f.deleted;
    if (rules.paths.test(f.path) && f.deleted > f.added) items.push(`deleted test lines: ${f.path} (-${f.deleted} +${f.added})`);
  }
  const diff = git(dir, ['diff', '--unified=0', from, to], { allowFail: true }).out;
  let file = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('+') && rules.paths.test(file ?? '') && rules.skips.test(line)) items.push(`added skip: ${file}: ${cut(line.slice(1).trim(), 60)}`);
  }
  items.push(...fileFlags(dir, from, to, maxSize));
  items.push(...productSentences(dir, from, to));
  return { items, lines };
}

function sizeText(n) {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;
}

function fileFlags(dir, from, to, maxSize) {
  const raw = git(dir, ['diff', '--raw', '--no-abbrev', '--no-renames', '-z', from, to], { allowFail: true }).out.split('\0');
  const files = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, , , blob, status] = raw[i].replace(/^:/, '').split(' ');
    if (status && status !== 'D') files.push({ path: raw[i + 1], blob, status });
  }
  if (!files.length) return [];
  const binary = new Set();
  for (const l of git(dir, ['diff', '--numstat', '--no-renames', '-z', from, to], { allowFail: true }).out.split('\0')) {
    const [a, d, p] = l.split('\t');
    if (a === '-' && d === '-' && p) binary.add(p);
  }
  const sizes = git(dir, ['cat-file', '--batch-check=%(objectsize)'], { allowFail: true, input: files.map((f) => f.blob).join('\n') + '\n' }).out.split('\n');
  const items = [];
  files.forEach((f, i) => {
    const size = Number(sizes[i]);
    if (maxSize != null && size > maxSize) items.push(`large file: ${f.path} (${sizeText(size)})`);
    else if (f.status === 'A' && binary.has(f.path)) items.push(`new binary file: ${f.path} (${sizeText(size)})`);
  });
  return items;
}

const OPEN_MARK = /^<{7}(\s|$)/;
const CLOSE_MARK = /^>{7}(\s|$)/;

function realMarker(lines, i) {
  if (!lines || i >= lines.length) return true;
  if (OPEN_MARK.test(lines[i]) || CLOSE_MARK.test(lines[i])) return true;
  return lines.slice(0, i).some((l) => OPEN_MARK.test(l)) && lines.slice(i + 1).some((l) => CLOSE_MARK.test(l));
}

function conflictMarkers(dir, from, to) {
  const r = git(dir, ['diff', '--check', from, to], { allowFail: true });
  const hits = r.out.split('\n').map((l) => l.match(/^(.+):(\d+): leftover conflict marker$/)).filter(Boolean);
  const files = new Map();
  const linesOf = (file) => {
    if (!files.has(file)) {
      const s = git(dir, ['show', `${to}:${file}`], { allowFail: true });
      files.set(file, s.ok ? s.out.split('\n') : null);
    }
    return files.get(file);
  };
  return hits.filter((m) => realMarker(linesOf(m[1]), Number(m[2]) - 1)).map((m) => `${m[1]}:${m[2]}`);
}

// a dev container is found by the folder it was started for, and it keeps running after that folder is gone; a container a command started
// with the folder mounted has no such label, so it is found by its mount too
export function removeWorktree(ctx, repoDir, wt) {
  try {
    if (ctx.inside(wt)) process.chdir(repoDir);
  } catch {}
  // the label may hold the folder's real path rather than the one given here
  const dirs = dirsOf(wt);
  const r = git(repoDir, ['worktree', 'remove', '--force', wt], { allowFail: true });
  if (r.ok) {
    removeDevContainers(containersHolding(dirs));
    removeDevImages(dirs);
  } else if (!samePath(wt, repoDir)) {
    // a checkout git cannot delete gives up its dev container too, as a group landing does; the main checkout keeps its own
    removeDevContainers(containersHolding(dirs));
  }
  return r.ok ? null : [`the worktree ${wt} stays: ${r.err}`, ...containerLines(dirs, wt)].join('\n');
}

// A finished batch gives up its copy's dev container and images whether the copy stays or not. A running agent on the batch keeps them
// until its run ends, and the end of that run (reconcileAgents) gives them up.
export function releaseBatchEnvironment(ctx, batch) {
  if (batch.here || !batch.worktree) return;
  const b = ctx.board();
  if (b.isOpenBatch(b.batches.get(batch.id) ?? batch)) return;
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (repoDir && samePath(repoDir, batch.worktree)) return;
  if (b.openBatches().some((x) => x.id !== batch.id && x.worktree && samePath(x.worktree, batch.worktree))) return;
  if ([...b.agents.values()].some((a) => a.ref === batch.id && a.state === 'running')) return;
  const dirs = dirsOf(batch.worktree);
  removeDevContainers(containersHolding(dirs));
  removeDevImages(dirs);
}

function openUserOf(b, dir, branch) {
  return b.openBatches().find((y) => !y.here && ((dir && y.worktree && samePath(y.worktree, dir)) || (branch && y.branch === branch))) ?? null;
}

export function tidyLandedElsewhere(ctx) {
  const b = ctx.board();
  if (b.mode !== 'shared') return [];
  const me = writerId(ctx.root);
  const machine = machineName(ctx.env);
  const lines = [];
  for (const x of b.batches.values()) {
    if (x.state !== 'landed' || x.here || !x.worktree || x.machine !== machine || !fs.existsSync(x.worktree)) continue;
    const landedBy = b.landedBy.get(x.id);
    if (!landedBy || landedBy === me) continue;
    const repoDir = ctx.repoDir(x.repo ?? null, { quiet: true });
    const own = repoDir && commonDir(x.worktree);
    if (!own || !samePath(own, commonDir(repoDir))) continue;
    const user = openUserOf(b, x.worktree, x.branch);
    if (user) {
      lines.push(`B${x.no} landed from another clone: kept ${goneText(x.worktree, x.branch)}, which B${user.no} works in now`);
      continue;
    }
    releaseBatchEnvironment(ctx, x);
    const dirty = dirtyFiles(x.worktree, [ctx.rec]);
    if (dirty.length) {
      lines.push(`B${x.no} landed from another clone; its checkout ${x.worktree}${x.branch ? ` and branch ${x.branch}` : ''} stay here, holding uncommitted changes (${filesShown(dirty)}): take what you need, then git -C ${quote(repoDir)} worktree remove --force ${quote(x.worktree)}${x.branch ? ` and git -C ${quote(repoDir)} branch -D ${x.branch}` : ''}`);
      continue;
    }
    const res = retireCheckout(ctx, x, repoDir, x.worktree);
    const gone = !res.failed && res.dropped.state !== 'stays';
    const kept = res.kept ? `; ${keptNote(repoDir, x, res.kept)}` : '';
    lines.push(gone ? `B${x.no} landed from another clone: its checkout ${x.worktree}${x.branch ? ` and branch ${x.branch}` : ''} removed here${kept}` : `B${x.no} landed from another clone: ${retiredLine(x, res)}`);
  }
  return lines;
}

// The commits a cancelled batch made that no other branch holds. Null when none is left; { error } when git cannot count them.
function heldNowhere(repoDir, dir, branch) {
  const tips = [branch ? revParse(repoDir, `refs/heads/${branch}`) : null, dir && fs.existsSync(dir) ? head(dir) : null].filter(Boolean);
  const counts = tips.map((tip) => onNoOtherBranch(repoDir, [tip], branch));
  if (counts.includes(null)) return { error: 'git could not tell which of its commits stand on another branch' };
  const count = Math.max(0, ...counts);
  return count ? { count } : null;
}

function goneText(dir, branch) {
  if (dir && branch) return `the worktree and the branch ${branch}`;
  if (branch) return `the branch ${branch}`;
  return dir ? `the worktree ${dir}` : '';
}

// what was kept of a batch's commits, in words: those a landed batch made after its report did not land with it
function keptNote(repoDir, batch, kept, { dry = false } = {}) {
  const after = batch.state === 'landed' && batch.tip && kept.refs.every((r) => r.tip !== batch.tip && isAncestor(repoDir, batch.tip, r.tip)) && (batch.result ?? 'merge') === 'merge';
  if (!after) return keptText(kept, { dry });
  const held = dry ? 'would be' : kept.count === 1 ? 'is' : 'are';
  return `${plural(kept.count, 'commit')} on ${batch.branch} came after the report and did not land, and ${held} kept under ${refsText(kept)}`;
}

const unlandedName = (batch) => `B${batch.no}-unlanded`;

function dropBatchBranch(ctx, batch, repoDir, branch, { dry = false } = {}) {
  return dropBranch(repoDir, branch, { loop: ctx.board().loop, name: unlandedName(batch), dry });
}

// Keeps what would be lost, then removes the checkout; its branch goes only by dropBranch. A failure names what stays.
function retireCheckout(ctx, batch, repoDir, dir, { branch = batch.branch } = {}) {
  releaseBatchEnvironment(ctx, batch);
  const there = dir && fs.existsSync(dir) ? dir : null;
  const tip = branch ? revParse(repoDir, `refs/heads/${branch}`) : null;
  const keep = keepCommits(repoDir, [tip, there ? head(there) : null], { loop: ctx.board().loop, name: unlandedName(batch), without: branch });
  if (keep.error) return { repoDir, dir: null, failed: `kept ${goneText(there, branch)}: ${keep.error}`, kept: null, dropped: { state: 'gone' } };
  let failed = null;
  if (there) failed = removeWorktree(ctx, repoDir, there);
  else git(repoDir, ['worktree', 'prune'], { allowFail: true });
  return { repoDir, dir: failed ? null : there, failed, kept: keep.kept, dropped: dropBatchBranch(ctx, batch, repoDir, branch) };
}

// what went, what was kept of it and what stays, of one batch
function retiredLine(batch, { repoDir, dir, failed, kept, dropped }) {
  const gone = goneText(dir, dropped.state === 'removed' ? dropped.branch : null);
  return [gone && `removed ${gone}`, kept && keptNote(repoDir, batch, kept), failed, staysText(dropped)].filter(Boolean).join('; ');
}

const saysMore = (res) => !!(res.failed || res.kept || res.dropped.state === 'stays');

// A show or a record keeps its copy while it holds commits the target lacks: a record lands no commit, a show keeps its work where it was done.
function keptByResult(b, repoDir, batch) {
  if (batch.result === 'record') return commitsBeyondBase(repoDir, batch);
  const now = batch.branch ? revParse(repoDir, `refs/heads/${batch.branch}`) : null;
  if (!batch.tip || !now || now === batch.tip) return 0;
  const r = git(repoDir, ['rev-list', '--count', now, `^${batch.tip}`, `^${targetRef(b, batch.repo ?? null)}`], { allowFail: true });
  return r.ok ? Number(r.out || 0) : null;
}

function keptWhy(batch, later) {
  return batch.result === 'record'
    ? `${plural(later, 'commit')} in its copy: a record lands no commit`
    : `${plural(later, 'commit')} on ${batch.branch} came after the report and did not land`;
}

function branchSet(repoDir) {
  const r = git(repoDir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], { allowFail: true });
  return r.ok ? new Set(r.out.split('\n').filter(Boolean)) : null;
}

// A folder whose git link still leads to an existing record is a live checkout of some repository, not a leftover of this one.
function orphanFolder(wt) {
  try {
    const link = path.join(wt, '.git');
    if (!fs.existsSync(link)) return true;
    if (fs.statSync(link).isDirectory()) return false;
    const gitdir = /^gitdir: (.+)$/m.exec(fs.readFileSync(link, 'utf8'))?.[1]?.trim();
    return !!gitdir && !fs.existsSync(path.resolve(wt, gitdir));
  } catch {
    return false;
  }
}

// a batch whose folder the tool gives up: one that landed by a merge, or a cancelled one that had a branch of its own
function leftByTool(x) {
  if (x.state === 'cancelled') return !x.own && !!x.branch;
  return (x.result ?? 'merge') === 'merge' && !!x.landed?.commit;
}

// the commit a left folder's files were checked out from: a cancelled batch's own commits are kept under a reference before its branch goes
function filesFrom(b, repoDir, x) {
  if (x.state === 'landed') return x.landed.commit;
  return revParse(repoDir, keepRef(b.loop, `B${x.no}-unlanded`)) ?? revParse(repoDir, keepRef(b.loop, `B${x.no}-unlanded-head`)) ?? (x.branch ? revParse(repoDir, `refs/heads/${x.branch}`) : null) ?? x.tip ?? x.base;
}

// Git drops a checkout's record even when it cannot delete the folder: a folder a landing or a cancel could not delete (a process still works in it,
// as on Windows) is then left with nothing to find it by. Its files are those of the commit it was at, minus those git already deleted; any other file is work nobody committed.
function leftChanges(repoDir, wt, commit) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-left-'));
  try {
    const env = { GIT_WORK_TREE: wt, GIT_INDEX_FILE: path.join(scratch, 'index') };
    if (!git(repoDir, ['read-tree', commit], { allowFail: true, env }).ok) return null;
    // against that commit only: the target's head, which git status also compares with, says nothing about this folder
    const changed = git(repoDir, ['diff', '--name-only', '--diff-filter=d'], { allowFail: true, env });
    const extra = git(repoDir, ['ls-files', '--others', '--exclude-standard'], { allowFail: true, env });
    if (!changed.ok || !extra.ok) return null;
    return [changed.out, extra.out].flatMap((out) => out.split('\n').filter(Boolean));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function removeLeftFolder(ctx, repoDir, wt) {
  let err = null;
  try { if (ctx.inside(wt)) process.chdir(repoDir); } catch {}
  try { fs.rmSync(wt, { recursive: true, force: true }); } catch (e) { err = e; }
  git(repoDir, ['worktree', 'prune'], { allowFail: true });
  return fs.existsSync(wt) ? `the checkout ${wt} stays on the disk: ${cut(String(err?.message ?? 'it could not be removed').split('\n')[0], 200)}` : null;
}

// The checkouts and branches finished batches left on this machine. In a sweep (the engine's), a copy whose commits are found in no
// other branch stays while one of its cancelled batch's cards is still open. A batch that landed by merge gives its copy up at once;
// the commits made after its report are kept under a reference of the record. Otherwise the copy is removed as tidy removes it.
export function finishedCheckouts(ctx, { dry = false, sweep = false } = {}) {
  const b = ctx.board();
  const me = machineName(ctx.env);
  const trees = new Map();
  const heads = new Map();
  const worktreesOf = (repoDir) => {
    if (!trees.has(repoDir)) trees.set(repoDir, worktreeList(repoDir));
    return trees.get(repoDir);
  };
  const branchHere = (repoDir, branch) => {
    if (!heads.has(repoDir)) heads.set(repoDir, branchSet(repoDir));
    const set = heads.get(repoDir);
    return set ? set.has(branch) : !!revParse(repoDir, `refs/heads/${branch}`);
  };
  const out = { lines: [], cleared: 0, stayed: 0, checkouts: 0, branches: 0, kept: [], named: [] };
  const stay = (line) => {
    out.stayed += 1;
    out.kept.push(line);
    out.lines.push(line);
  };
  for (const x of b.batches.values()) {
    if ((x.state !== 'landed' && x.state !== 'cancelled') || x.here || (!x.worktree && !x.branch)) continue;
    if (b.mode === 'shared' && x.machine && x.machine !== me) continue;
    const repoDir = ctx.repoDir(x.repo ?? null, { quiet: true });
    if (!repoDir) continue;
    const listed = worktreesOf(repoDir);
    const dir = x.worktree ? listed.find((w) => samePath(w.path, x.worktree))?.path ?? null : null;
    if (dir && samePath(dir, listed[0]?.path ?? '')) continue;
    const left = !dir && leftByTool(x) && x.worktree && fs.existsSync(x.worktree) && orphanFolder(x.worktree) ? x.worktree : null;
    const folder = dir ?? left;
    let branch = x.branch && x.branch !== b.branchOf(x.repo ?? null) && x.branch !== x.landed?.kept && branchHere(repoDir, x.branch) ? x.branch : null;
    if (!folder && !branch) continue;
    const inFolder = folder ? openUserOf(b, folder, null) : null;
    if (inFolder) {
      stay(`B${x.no} ${x.state}: kept ${goneText(folder, branch)}, which B${inFolder.no} works in now`);
      continue;
    }
    const landed = x.state === 'landed';
    const working = landed ? null : [...b.agents.values()].find((a) => a.ref === x.id && a.state === 'running' && pidAlive(a.pid));
    if (working) {
      stay(`B${x.no} cancelled: kept ${goneText(folder, branch)}: ${b.label(working)} is still at work`);
      continue;
    }
    if (landed && (x.result ?? 'merge') !== 'merge') {
      const held = keptByResult(b, repoDir, x);
      if (held === null || held > 0) {
        stay(`B${x.no} landed: kept ${goneText(folder, branch)}: ${held === null ? `git could not compare its commits with ${b.branchOf(x.repo ?? null)}` : keptWhy(x, held)}`);
        continue;
      }
    }
    const dirty = dir ? dirtyFiles(dir, [ctx.rec]) : left ? leftChanges(repoDir, left, filesFrom(b, repoDir, x)) : [];
    if (dirty === null) {
      stay(`B${x.no} ${x.state}: its checkout ${left} stays: git could not compare what it holds with the commit ${landed ? 'that landed' : 'it was at'}`);
      continue;
    }
    if (dirty.length) {
      if (sweep && !dry) releaseBatchEnvironment(ctx, x);
      stay(`B${x.no} ${x.state}: its checkout ${folder} stays: it holds uncommitted changes in ${filesShown(dirty)}`);
      continue;
    }
    const open = branch ? openUserOf(b, null, branch) : null;
    if (open) {
      stay(`B${x.no} ${x.state}: kept the branch ${branch}, which B${open.no} works in now`);
      branch = null;
      if (!folder) continue;
    }
    if (sweep && !landed && !b.allFinished(b.cardsOf([...new Set([...x.cards, ...(x.left ?? []).map((l) => l.card)])]))) {
      // a branch another checkout holds is not this batch's to count: git refuses to delete it anyway
      const theirs = !!branch && listed.some((w) => w.branch === branch && !(dir && samePath(w.path, dir)));
      const work = heldNowhere(repoDir, dir, theirs ? null : branch);
      if (work) {
        if (!dry) releaseBatchEnvironment(ctx, x);
        const why = work.error ?? `${plural(work.count, 'commit')} ${work.count === 1 ? 'is' : 'are'} found in no other branch`;
        stay(`B${x.no} cancelled: kept ${goneText(dir, branch)}: ${why}`);
        // a folder git has no record of is no checkout any more: it goes, and the branch holds the work
        if (!left) continue;
        branch = null;
      }
    }
    if (dry) {
      const would = dropBatchBranch(ctx, x, repoDir, branch, { dry: true });
      const what = goneText(folder, would.state === 'removed' ? branch : null);
      if (!what) continue;
      out.cleared += 1;
      if (folder) out.checkouts += 1;
      if (would.state === 'removed') out.branches += 1;
      out.lines.push(`B${x.no} ${x.state}: would remove ${what}${would.kept ? `; ${keptNote(repoDir, x, would.kept, { dry: true })}` : ''}`);
      continue;
    }
    let res;
    if (left) {
      releaseBatchEnvironment(ctx, x);
      const stays = removeLeftFolder(ctx, repoDir, left);
      if (stays) {
        stay(`B${x.no} ${x.state}: ${stays}`);
        continue;
      }
      const dropped = dropBatchBranch(ctx, x, repoDir, branch);
      res = { repoDir, dir: left, failed: null, kept: dropped.kept, dropped };
    } else res = retireCheckout(ctx, x, repoDir, dir, { branch });
    if (res.dir) out.checkouts += 1;
    if (res.dropped.state === 'removed') out.branches += 1;
    const line = `B${x.no} ${x.state}: ${retiredLine(x, res)}`;
    if (res.failed || res.dropped.state === 'stays') stay(line);
    else {
      out.cleared += 1;
      out.lines.push(line);
      // a pass that only counts what it removed still names what it kept
      if (res.kept) out.named.push(line);
    }
  }
  return out;
}

export function tidyFinished(ctx, { dry = false } = {}) {
  const b = ctx.board();
  const { lines, cleared, stayed } = finishedCheckouts(ctx, { dry });
  const open = b.openBatches().filter((x) => !x.here && x.worktree);
  const openHere = open.filter((x) => fs.existsSync(x.worktree)).length;
  lines.push(`${dry ? 'would clear' : 'cleared'} ${plural(cleared, 'finished batch', 'finished batches')} · ${plural(stayed, 'checkout')} kept · open batches with a checkout here: ${openHere} of ${open.length}`);
  return lines;
}

function withMarkers(prot, markers, batch) {
  if (markers.length) prot.items.push(`${batch?.markersFine?.review ? MARKERS_REVIEWED : MARKERS_ITEM}${markersShown(markers)}`);
  return prot;
}

// Joins the reported tip into the checkout, detached at the target's tip, the way the board says a landing joins: a merge, one squashed commit, or the commits themselves on top of the target. A squash or a rebase makes commits of its own, so it says which card each of them serves.
function joinBatch(ctx, batch, wt, tip, reported) {
  const b = ctx.board();
  const how = b.config.joinOf(batch.repo ?? null);
  const message = landingMessage(b, batch);
  const said = message ? ['-m', message] : ['--no-edit'];
  if (how === 'merge') {
    const r = git(wt, ['merge', '--no-ff', '-q', ...said, reported], { allowFail: true, env: ENGLISH });
    if (r.ok) return { commit: head(wt) };
    const merging = revParse(wt, 'MERGE_HEAD');
    const files = merging ? unmerged(wt) : [];
    git(wt, ['merge', '--abort'], { allowFail: true });
    if (files.length) return { conflict: files };
    return merging && r.code === 1 ? { hook: hookSaid(r) } : { refused: hookSaid(r) };
  }
  if (how === 'squash') {
    const r = git(wt, ['merge', '--squash', '-q', reported], { allowFail: true });
    if (!r.ok) {
      const files = unmerged(wt);
      git(wt, ['reset', '-q', '--hard', tip], { allowFail: true });
      return files.length ? { conflict: files } : { refused: hookSaid(r) };
    }
    if (git(wt, ['diff', '--cached', '--quiet'], { allowFail: true }).ok) return { commit: head(wt) };
    const c = git(wt, ['commit', '-q', ...said], { allowFail: true, env: ENGLISH });
    if (!c.ok) {
      git(wt, ['reset', '-q', '--hard', tip], { allowFail: true });
      return c.code === 1 ? { hook: hookSaid(c) } : { refused: hookSaid(c) };
    }
    const commit = head(wt);
    return { commit, commits: Object.fromEntries(batch.active.map((id) => [id, [commit]])) };
  }
  if (isAncestor(wt, tip, reported)) {
    const co = git(wt, ['checkout', '-q', '--detach', reported], { allowFail: true });
    return co.ok ? { commit: reported } : { refused: hookSaid(co) };
  }
  const co = git(wt, ['checkout', '-q', '--detach', reported], { allowFail: true });
  if (!co.ok) return { refused: hookSaid(co) };
  const r = git(wt, ['rebase', '-q', tip], { allowFail: true });
  if (!r.ok) {
    const files = unmerged(wt);
    git(wt, ['rebase', '--abort'], { allowFail: true });
    git(wt, ['checkout', '-q', '-f', '--detach', tip], { allowFail: true });
    return files.length ? { conflict: files } : { refused: hookSaid(r) };
  }
  const commit = head(wt);
  return { commit, commits: remadeCommits(batch, wt, `${tip}..${reported}`, `${tip}..${commit}`) };
}

// git exits 1 when a commit hook refuses the commit, and 128 when git itself fails (a signature, an identity)
const ENGLISH = { LC_ALL: 'C' };

// the last lines git and the repository's hooks printed
function hookSaid(r) {
  const lines = `${r.out ?? ''}\n${r.err ?? ''}`.split('\n').map((l) => l.trim()).filter((l) => l && !/^Not committing merge;/.test(l));
  return cut(lines.slice(-10).join(' · ') || 'it gave no reason', 600);
}

function unmerged(wt) {
  return [...new Set(git(wt, ['diff', '--name-only', '--diff-filter=U'], { allowFail: true }).out.split('\n').filter(Boolean))];
}

function doneLine(ctx, batch) {
  const b = ctx.board();
  const parts = [];
  const active = b.cardsOf(batch.active);
  const done = active.filter((c) => b.column(c) === 'done');
  const aside = active.filter((c) => ['dropped', 'parked'].includes(b.column(c)) && (c.landed || c.done));
  const checking = active.filter((c) => b.column(c) !== 'done' && (c.landed || c.done) && !aside.includes(c));
  const back = [...b.cardsOf(batch.cards.filter((id) => !batch.active.includes(id))), ...active.filter((c) => b.column(c) !== 'done' && !c.landed && !c.done)];
  if (done.length) parts.push(`cards ${cardsNos(done)} done`);
  if (checking.length) parts.push(`${cardsNos(checking)} checking`);
  for (const column of ['dropped', 'parked']) {
    const there = aside.filter((c) => b.column(c) === column);
    if (there.length) parts.push(`${cardsNos(there)} ${column}`);
  }
  if (back.length) parts.push(`${cardsNos(back)} back in Ready`);
  return parts.join(', ');
}

function debtLine(ctx, repo) {
  const b = ctx.board();
  const d = b.debt(repo);
  if (!b.debtDue(d)) return null;
  return `debt ${plural(d.cards, 'card')}, ${plural(d.lines, 'line')}: review due (${ctx.cmd(debtReviewCall(b, repo))})`;
}

function keptRef(b, batch) {
  return keepRef(b.loop, `B${batch.no}`);
}

function dropScopeRefs(b, batch, repoDir) {
  if (!repoDir) return;
  for (const r of b.batchReviews(batch)) if (r.merged && r.from) dropKeptRef(repoDir, b.loop, `V${r.first}-from`);
}

function uncommitted(ctx, batch) {
  return !batch.here && batch.worktree && fs.existsSync(batch.worktree) ? dirtyFiles(batch.worktree, [ctx.rec]) : [];
}

// the target changed files this batch's checkout changes too (committed since they last stood together, or not committed yet): a landing would conflict there, so the batch catches up while its worker still works
export function catchUpOf(ctx, batch) {
  const b = ctx.board();
  if (!['open', 'back'].includes(batch.state) || batch.here || !batch.worktree || !batch.branch || deliversPr(b, batch.repo ?? null) || (batch.result ?? 'merge') !== 'merge' || !fs.existsSync(batch.worktree)) return null;
  const wt = batch.worktree;
  const target = targetOf(b, batch.repo ?? null);
  const tip = revParse(wt, target.ref);
  const at = revParse(wt, 'HEAD');
  if (!tip || !at || isAncestor(wt, tip, at)) return null;
  const base = git(wt, ['merge-base', at, tip], { allowFail: true }).out;
  if (!base) return null;
  const moved = git(wt, ['diff', '--no-renames', '--name-only', base, tip], { allowFail: true }).out.split('\n').filter(Boolean);
  const ours = new Set([...git(wt, ['diff', '--no-renames', '--name-only', base, at], { allowFail: true }).out.split('\n'), ...uncommitted(ctx, batch)]);
  const files = moved.filter((f) => ours.has(f));
  return files.length ? { target: target.name, files } : null;
}

export function catchUpText(ctx, batch, c, then = 'keep working on your cards') {
  return `${c.target} changed ${filesShown(c.files)}, which this checkout changes too: merge ${c.target} into your branch to catch up (git merge ${c.target}), resolve what conflicts without leaving conflict markers, commit, and ${then}. Catching up is not an attempt.`;
}

// Asked at the report: after a landing the target holds every tip. Work done in place, or merged before its report, is on the target too, so a commit there is left out only when the record shows that another batch brought it.
function noOwnCommit(ctx, batch, dir, tip, swaps, said = null) {
  const b = ctx.board();
  if (!tip || !batch.base) return false;
  if (tip === batch.base) return true;
  const ref = targetOf(b, batch.repo ?? null).ref;
  if (!swaps || !revParse(dir, ref) || !isAncestor(dir, tip, ref)) return false;
  const commits = changesIn(ctx, dir, batch.base, tip);
  if (!commits) return false;
  const others = broughtByOthers(b, batch, dir, tip, commits);
  return commits.every((c) => !servesBatch(b, batch, c, said) && others.has(c.hash));
}

// a branch that merged the target and holds nothing the target does not: merges alone are no work of the batch's own
function onlyCaughtUp(ctx, batch, dir, tip) {
  const b = ctx.board();
  const ref = targetOf(b, batch.repo ?? null).ref;
  if (!revParse(dir, ref)) return false;
  // a branch the target holds whole: what was committed on it, or what a message gives to the batch, is its own work wherever it stands now
  if (isAncestor(dir, tip, ref)) {
    const commits = batch.here ? null : changesIn(ctx, dir, batch.base, tip);
    return !!commits && !commits.some((c) => servesBatch(b, batch, c)) && !committedOn(dir);
  }
  const shared = git(dir, ['merge-base', ref, tip], { allowFail: true });
  return shared.ok && git(dir, ['diff', '--quiet', shared.out.trim(), tip, ...outsideRecord(ctx, dir)], { allowFail: true }).ok;
}

// whether a commit was ever made on the checkout's branch, as its reflog has it; one that cannot be read counts as made
function committedOn(dir) {
  const branch = git(dir, ['symbolic-ref', '-q', 'HEAD'], { allowFail: true });
  const log = branch.ok ? git(dir, ['log', '-g', '--format=%gs', branch.out.trim()], { allowFail: true }) : null;
  return !log?.ok || !log.out.trim() || log.out.split('\n').some((l) => /^(commit|cherry-pick|revert|am)\b/.test(l));
}

function outsideRecord(ctx, dir) {
  const pre = commonDir(ctx.root) && samePath(commonDir(ctx.root), commonDir(dir)) ? git(ctx.root, ['rev-parse', '--show-prefix'], { allowFail: true }) : null;
  return pre?.ok ? ['--', ':(top)', `:(top,exclude,literal)${pre.out}.minions`] : [];
}

// the commits of a range that change a file outside the record, or null when git cannot tell
function changesIn(ctx, dir, from, to) {
  const paths = outsideRecord(ctx, dir);
  const r = git(dir, ['log', '--full-history', '--format=%H%x00%s', `${from}..${to}`, ...paths], { allowFail: true });
  if (!r.ok) return null;
  return r.out.split('\n').filter(Boolean).map((l) => {
    const [hash, subject] = l.split('\0');
    return { hash, subject };
  });
}

function broughtByOthers(b, batch, dir, tip, commits) {
  const out = new Set();
  const add = (c, from = null) => git(dir, ['rev-list', c, `^${from ?? `${c}^1`}`], { allowFail: true }).out.split('\n').filter(Boolean).forEach((h) => out.add(h));
  const inRange = (c) => c && revParse(dir, c) && isAncestor(dir, c, tip) && !isAncestor(dir, c, batch.base);
  for (const x of b.batches.values()) {
    if (x.id === batch.id) continue;
    if (inRange(x.reverted?.commit)) add(x.reverted.commit);
    const landed = x.landed?.commit;
    if (!landed || b.broughtNothing(x) || !revParse(dir, landed)) continue;
    if (inRange(landed) && (x.landed.from ? revParse(dir, x.landed.from) : broughtAt(dir, x, landed))) add(landed, x.landed.from);
    for (const c of commits) if (servesBatch(b, x, c) && isAncestor(dir, c.hash, landed)) out.add(c.hash);
  }
  return out;
}

// a batch whose work was on the target already lands at whatever commit stands there, which can be another's
function broughtAt(dir, x, landed) {
  if (x.here || !x.tip || x.tip === landed) return false;
  const info = commitInfo(dir, landed);
  return info.parents.length > 1 ? isAncestor(dir, x.tip, landed) && !isAncestor(dir, x.tip, info.parents[0]) : !isAncestor(dir, x.tip, landed);
}

// the files the ranges change, or null when git cannot tell
function filesIn(dir, ranges) {
  if (!dir || !ranges.length || ranges.some(([from, to]) => !from || !to)) return null;
  const out = new Set();
  for (const [from, to] of ranges) {
    const r = git(dir, ['diff', '--no-renames', '--name-only', from, to], { allowFail: true });
    if (!r.ok) return null;
    r.out.split('\n').filter(Boolean).forEach((f) => out.add(f));
  }
  return [...out];
}

// a batch sent back while its landing was checked does not land on what was built before
function cameBack(ctx, batch, lines = []) {
  ctx.invalidate();
  const now = ctx.board().batches.get(batch.id);
  if (ctx.board().isFreed(now) && !reachedTarget(ctx, now)) return { lines: [...lines, `B${batch.no} not landed: ${freedText(ctx.board(), now)}`], batch: now };
  if (now.state !== 'back') return null;
  return { lines: [...lines, ...ctx.backLines.splice(0), `B${batch.no} not landed: ${now.lastBack.detail}; it is back to its worker`], batch: now, back: true };
}

// A commit given here is on the target already, so its landing is recorded whatever became of its cards since
function finishGreen(ctx, batch, given) {
  const { commit, checked, v, auto, repoDir, prot, dirty = [], away = null, from = null, commits = null, changed = null, again = 3 } = given;
  const b = ctx.board();
  // the debt review reads only what a landing records: a batch without a review of its own has no other record of the checks it adds for other cards
  const protect = [...prot.items, ...ownChecks(b, batch)];
  const files = from && commit && repoDir ? git(repoDir, ['diff', '--no-renames', '--name-only', from, commit], { allowFail: true }).out.split('\n').filter(Boolean) : null;
  const nowBatch = b.batches.get(batch.id);
  const renames = nowBatch.reports.at(-1)?.renames ?? [];
  const account = landedAccount(b, nowBatch, repoDir, { commit, from, made: commits });
  const unnamed = commit ? unnamedCommits(ctx, nowBatch, repoDir) : { shas: [] };
  const untold = unnamed.why ? { ...Object.fromEntries(nowBatch.active.map((id) => [id, unnamed.why])), ...account.untold } : account.untold;
  const freed = commit ? freedMeanwhile(ctx, batch, commit) : [];
  try {
    ctx.append([{ do: 'batch.land', batch: batch.id, commit, checked: checked ?? undefined, depth: depthOf(repoDir, commit) ?? undefined, run: v.check?.id, auto: !!auto, protect, lines: prot.lines, req: b.batchRequirement(nowBatch), from: from && from !== commit ? from : undefined, commits: account.commits ?? undefined, stood: account.stood, untold, unnamed: unnamed.shas?.length ? unnamed.shas : undefined, served: commit ? servedRecord(b, nowBatch, account) : undefined, renames: commit && renames.length ? renames : undefined, files: commit ? (files ?? changed ?? undefined) : undefined }], undefined, { check: commit ? undefined : (now) => refuseFreed(ctx, batch, now) });
  } catch (err) {
    if (!commit || !(err instanceof Refusal)) throw err;
    ctx.invalidate();
    // others changed the record while the target moved: what the landing says of its cards is worked out anew on what stands now
    if (err.came === 'refused' && again > 0) return finishGreen(ctx, ctx.board().batches.get(batch.id), { ...given, again: again - 1 });
    throw new Refusal(`B${batch.no}'s work is on ${b.branchOf(batch.repo ?? null)} at ${short(commit)}, and its landing is not in the record yet: ${err.message}`, `do: record it once that is settled: ${ctx.cmd(`land B${batch.no}`)}`);
  }
  releaseBatchEnvironment(ctx, batch);
  const lines = settleTwins(ctx, batch, checked ?? commit, v.twins);
  leaveMended(ctx);
  // a known red let through is the target's own run from now on
  for (const r of (v.checks ?? []).filter((x) => x.exit !== 0)) lines.push(...filedLines(ctx, r.check, fileRed(ctx, r.id)));
  if (ctx.board().broughtNothing(batch)) lines.unshift(`B${batch.no} brought no commit of its own`);
  if (repoDir) dropKeptRef(repoDir, ctx.board().loop, `B${batch.no}`);
  dropScopeRefs(ctx.board(), batch, repoDir);
  if (away) lines.push(`its checkout ${batch.worktree}${batch.branch ? ' and its branch stay' : ' stays'} on ${away}`);
  else if (dirty.length) lines.push(`uncommitted changes in ${batch.worktree} did not land (${filesShown(dirty)}); the branch and the worktree stay`);
  else if (!batch.here && repoDir && batch.worktree) {
    const landedNow = ctx.board().batches.get(batch.id);
    const res = retireCheckout(ctx, landedNow, repoDir, batch.worktree);
    if (saysMore(res)) lines.push(retiredLine(landedNow, res));
  }
  const nb = ctx.board().batches.get(batch.id);
  lines.unshift(`B${batch.no} landed at ${short(commit)} · ${checksLine(v)}${v.probes.total ? ` · probes ${v.probes.green}/${v.probes.total}` : ''} · ${doneLine(ctx, nb)}`, ...freed, ...knownLines(ctx.board(), v));
  for (const x of ctx.board().endedOf(({ key }) => nb.tally.mends.some((y) => y.key === key))) lines.push(`finding ${endedLine(ctx.board(), x)}`);
  if (protect.length) lines.push(`protection changes: ${protect.join('; ')}`);
  lines.push(...forceLines(ctx.board(), nb));
  const loose = b.sameRepo(batch.repo, null) ? notIntegratedLine(ctx) : null;
  if (loose) lines.push(loose);
  const dl = debtLine(ctx, batch.repo ?? null);
  if (dl) lines.push(dl);
  if (repoDir && commit) lines.push(...waitingConflicts(ctx, nb, repoDir));
  return { lines, batch: nb, landed: true };
}

// a revert that took a change out of force rewrites, in its own write, the changes on their way that stood on what it brought
function revertedChanges(ctx, batch, reading) {
  const b = ctx.board();
  const out = [];
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (ch?.outs.at(-1)?.out.batch === batch.id && !ch.inForce) out.push(...rewriteLines(b, ch, 'revert'));
  }
  return [...out, ...tellReadAgain(ctx, reading)];
}

// the changes this landing brought into force, in its own write, and how far those on their way are
function forceLines(b, batch) {
  const out = [];
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || !ch.cards.some((c) => batch.active.includes(c))) continue;
    b.wholeOf(ch);
    const req = b.cards.get(ch.on);
    if (ch.inForce?.batch === batch.id) out.push(`C${ch.no} in force now: ${forceText(b, ch)}, and it is proven as a requirement is delivered`, ...rewriteLines(b, ch, 'force'));
    else if (!ch.inForce) {
      const { live, landed } = changeCards(b, ch);
      out.push(`C${ch.no} on its way: ${landed.length} of ${live.length} cards landed${lackText(b, ch) && `, ${lackText(b, ch)}`}; the earlier text of requirement ${req?.no} holds`);
    }
  }
  return out;
}

// a reported batch nobody works in, which this landing put in conflict with the target, goes back now instead of at its own landing; git merges in memory, so its checkout is not touched
function waitingConflicts(ctx, landed, repoDir) {
  const b = ctx.board();
  if (deliversPr(b, landed.repo ?? null)) return [];
  const repo = landed.repo ?? null;
  const { name: target, ref } = targetOf(b, repo);
  const tip = revParse(repoDir, ref);
  if (!tip) return [];
  const lines = [];
  for (const x of b.openBatches()) {
    if (x.id === landed.id || x.state !== 'reported' || !b.sameRepo(x.repo, repo) || x.here || (x.result ?? 'merge') !== 'merge' || !x.tip || !x.branch) continue;
    if (x.busy || b.landing?.has(x.id) || b.batchHold(x) || b.orphanOf(x) || b.standsOn(x) || ctx.awayBatch(x) || !revParse(repoDir, x.tip)) continue;
    const r = git(repoDir, ['merge-tree', '--write-tree', '--name-only', '--no-messages', tip, x.tip], { allowFail: true });
    if (r.code !== 1) continue;
    const files = [...new Set(r.out.split('\n').slice(1).map((l) => l.trim()).filter(Boolean))];
    if (!files.length) continue;
    ctx.append([{ do: 'batch.fail', batch: x.id, kind: 'conflict', detail: files.join(', '), files, commit: tip }]);
    lines.push(`B${x.no} back to its worker: B${landed.no} put it in conflict with ${target} in ${files.join(', ')} while it waited to land: merge ${target} into its branch, resolve, commit, report again`);
  }
  return lines;
}

function checksLine(v) {
  const runs = v.checks?.length ? v.checks : v.check ? [v.check] : [];
  return runs.length ? runs.map((r) => (r.exit !== 0 ? `${r.check} red, known (R${r.no})` : `${r.check} green in ${secs(r.secs)} (R${r.no})`)).join(' · ') : 'no landing check';
}

function targetRef(b, repo = null) {
  return b.deliversPush(repo) ? remoteTarget(b, repo).ref : `refs/heads/${b.branchOf(repo)}`;
}

// The act of a landing is written on the newest record, before the target moves, and not at all once another machine has freed a card of the batch meanwhile
function noteLanding(ctx, batches, acts) {
  const own = batches.filter((x) => !ctx.board().isFreed(ctx.board().batches.get(x.id)));
  ctx.append(acts, undefined, { check: (now) => own.forEach((x) => refuseFreed(ctx, x, now)) });
}

// what a host says of a push it refuses: its own line, else git's
function saidOfPush(r) {
  const lines = (r.err || r.out).split('\n').map((l) => l.replace(/^remote:\s*/, '').trim()).filter(Boolean);
  return cut(lines.find((l) => /^(error|fatal|GH\d+|GitLab)\b/i.test(l) && !/^error: failed to push/.test(l)) ?? lines.find((l) => l.startsWith('!')) ?? lines[0] ?? 'it gave no reason', 200);
}

// a push the remote or the way to it refused carries git's own line; one a hook here stopped has only what the hook wrote
const stoppedHere = (r) => /^error: failed to push/m.test(r.err) && !/^(\s*!|remote:|fatal:)/m.test(r.err);

// Puts a commit onto the branch at the remote, never by force. Each host words a refusal its own way, so what became of the push is read from the branch.
function pushOnto(ctx, repoDir, commit, from, { repo, batch }) {
  const b = ctx.board();
  const t = remoteTarget(b, repo);
  const r = remoteGit(b, repoDir, ['push', '-q', t.remote, `${commit}:refs/heads/${t.branch}`]);
  if (r.ok) {
    git(repoDir, ['update-ref', t.ref, commit], { allowFail: true });
    return { ok: true };
  }
  const now = freshTarget(ctx, repoDir, { repo, batch });
  if (now.unfetched) return { ok: false, lost: now.unfetched };
  if (now.tip && isAncestor(repoDir, commit, now.tip)) return { ok: true };
  return now.tip === from ? { ok: false, refused: saidOfPush(r), hook: stoppedHere(r) } : { ok: false, moved: true };
}

// why the push of a landing or of a revert brought nothing onto the branch
function notPushed(ctx, repo, move, what, again) {
  const b = ctx.board();
  const t = remoteTarget(b, repo);
  const name = repo ?? b.product;
  if (move.lost) return new Refusal(`${what}: ${t.remote} did not answer the push onto ${t.branch} (${move.lost}), so nobody knows yet whether it went in`, `do: when ${t.remote} answers, ${again}: it looks there first`);
  if (move.hook) return new Refusal(`${what}: a hook of this machine stopped the push onto ${t.branch} ("${move.refused}"), and ${t.remote} was never asked; nothing is recorded`, `do: mend what the hook names, then ${again}`);
  return new Refusal(`${what}: ${t.remote} refuses the push onto ${t.branch} ("${move.refused}"), so either this machine gets the right to push there or the owner sends the work through pull requests; nothing is recorded`, `do: once ${t.remote} takes the push, ${again}; or with the owner's words ${ctx.cmd(`set ${name ? `deliver.${name}` : 'deliver'} pr --words "<the owner's exact words>"`)}`);
}

// The branch of the same name on this machine goes along with the one at the remote; a checkout with uncommitted changes, and commits of its own, keep it where it is, and the line says so
function followTarget(ctx, repoDir, repo) {
  const t = remoteTarget(ctx.board(), repo);
  const [own, tip] = [`refs/heads/${t.branch}`, t.ref].map((ref) => revParse(repoDir, ref));
  if (!own || !tip || isAncestor(repoDir, tip, own)) return null;
  const tc = checkoutOf(repoDir, t.branch);
  const stays = (why) => `${t.branch}${tc ? ` in ${tc}` : ''} stays at ${short(own)}, behind ${t.name}: ${why}`;
  if (!isAncestor(repoDir, own, tip)) return stays(`it holds commits ${t.name} lacks`);
  if (tc && dirtyFiles(tc, [ctx.rec], { tracked: true }).length) return stays('it has uncommitted changes');
  const r = tc ? git(tc, ['merge', '--ff-only', '-q', tip], { allowFail: true }) : git(repoDir, ['update-ref', `refs/heads/${t.branch}`, tip, own], { allowFail: true });
  return r.ok ? null : stays(cut((r.err || r.out).split('\n').filter(Boolean).slice(0, 2).join(' '), 200));
}

// after a landing or a revert is recorded: where it went straight onto the branch at the remote, its CI is followed and this machine's branch goes along
function afterPush(ctx, repoDir, commit, repo) {
  if (!ctx.board().deliversPush(repo)) return [];
  notePushed(ctx, repo, commit);
  return [followTarget(ctx, repoDir, repo)].filter(Boolean);
}

function moveTarget(ctx, repoDir, commit, from, repo = null, batch = undefined) {
  const b = ctx.board();
  if (b.deliversPush(repo)) return pushOnto(ctx, repoDir, commit, from, { repo, batch });
  const tc = checkoutOf(repoDir, b.branchOf(repo));
  if (!tc) {
    const r = git(repoDir, ['update-ref', targetRef(b, repo), commit, from], { allowFail: true });
    if (r.ok) return { ok: true };
    return { ok: false, moved: revParse(repoDir, targetRef(b, repo)) !== from, err: r.err };
  }
  if (head(tc) !== from) return { ok: false, moved: true };
  const r = git(tc, ['merge', '--ff-only', '-q', commit], { allowFail: true });
  if (r.ok) return { ok: true, checkout: tc };
  return { ok: false, moved: revParse(repoDir, targetRef(b, repo)) !== from, checkout: tc, err: (r.err || r.out).split('\n').filter(Boolean).slice(0, 4).join(' ') };
}

// a refused landing: the line with its reason comes first; what was left beside it (a checkout that stays) gets lines of its own
export function notLandedLines(prefix, message) {
  const parts = String(message).split('\n');
  const at = Math.max(0, parts.findIndex((l) => /^B\S+ not landed: /.test(l)));
  return [`${prefix} ${parts[at].replace(/^B\S+ not landed: /, '')}`, ...parts.filter((_, i) => i !== at)];
}

export function recoverLanding(ctx, repoDir, repo = null) {
  const left = clearCheckouts(ctx, repoDir);
  return [...left, ...recordMissedLanding(ctx, repoDir, repo)];
}

function recordMissedLanding(ctx, repoDir, repo) {
  const b = ctx.board();
  if (!b.branchOf(repo)) return [];
  const noted = [...b.batches.values()].filter((x) => x.state === 'reported' && b.sameRepo(x.repo, repo) && x.landing?.commit);
  const push = b.deliversPush(repo);
  // a revert of the tool's own stands under no branch: its push got no answer
  const undone = push ? [...b.batches.values()].filter((x) => x.state === 'landed' && b.sameRepo(x.repo, repo) && x.reverting && !x.reverting.branch) : [];
  if (push && !noted.length && !undone.length) return [];
  const tip = push ? freshTarget(ctx, repoDir, { repo }).tip : revParse(repoDir, targetRef(b, repo));
  if (!tip) return [];
  const back = undone.filter((x) => isAncestor(repoDir, x.reverting.commit, tip)).flatMap((x) => [
    ...recordRevert(ctx, repoDir, x, { commit: x.reverting.commit, why: x.reverting.why, how: 'found a revert that was not recorded: recorded it' }), ...afterPush(ctx, repoDir, x.reverting.commit, repo),
  ]);
  if (back.length) return [...back, ...recordMissedLanding(ctx, repoDir, repo)];
  // another machine may have landed on top of it since
  const intended = noted.find((x) => x.landing.commit === tip || (!x.landing.checked && isAncestor(repoDir, x.landing.commit, tip)));
  if (intended) return recordIntended(ctx, repoDir, repo, intended, intended.landing.commit);
  if (push) return [];
  const info = commitInfo(repoDir, tip);
  if (!info || info.parents.length < 2 || info.trailers['Minions-Loop'] !== b.loop) return [];
  const said = parseLabel(String(info.trailers['Minions-Batch'] ?? ''));
  if (said?.kind !== 'batch') return [];
  const batch = b.findLabel(said);
  if (!batch || batch.state !== 'reported' || [...b.batches.values()].some((x) => x.landed?.commit === info.hash)) return [];
  const v = greenAtCommit(ctx, batch, info.hash);
  if (!v) return [`${b.branchOf(repo)} is at ${short(info.hash)}, a merge of B${batch.no} with no green landing check recorded: not recorded`];
  const lines = [];
  for (const { batch: x, info: c } of [...(v.group ? groupBelow(b, repoDir, info, v.group) : []), { batch, info }]) {
    const nx = ctx.board().batches.get(x.id);
    const prot = withMarkers(protection(repoDir, c.parents[0], c.hash, b.config.get('land.size'), protectRules(b.config)), conflictMarkers(repoDir, c.parents[0], c.hash), nx);
    const r = finishGreen(ctx, nx, { commit: c.hash, checked: c.hash === info.hash ? undefined : info.hash, v, auto: false, repoDir, prot, dirty: uncommitted(ctx, nx), changed: filesIn(repoDir, [[c.parents[0], c.hash]]) });
    lines.push(`found a landing of B${nx.no} that was not recorded: recorded it`, ...r.lines);
  }
  return lines;
}

// The landing of a batch whose cards were freed after its work had reached the target: there is nothing left to refuse, only to record
function landReached(ctx, batch, { auto, named, lockWait }) {
  const repo = batch.repo ?? null;
  const repoDir = ctx.repoDir(repo, { quiet: true });
  const fetched = !!repoDir && (ctx.board().deliversPush(repo) || (!batch.here && deliversPr(ctx.board(), repo)));
  if (fetched) freshTarget(ctx, repoDir, { repo, batch: batch.id });
  const there = reachedTarget(ctx, batch);
  if (!there) refuseFreed(ctx, batch);
  const release = landLock(ctx, repoDir, lockWait == null ? {} : { waitMs: lockWait });
  try {
    const lines = recoverLanding(ctx, repoDir, repo);
    const now = ctx.board().batches.get(batch.id);
    if (now.state !== 'reported') return { lines, batch: now, landed: now.state === 'landed' };
    if (batch.landing?.commit === there) throw withLines(new Refusal(`B${batch.no}'s work is on ${ctx.board().branchOf(repo)} at ${short(there)}, and this machine has no green landing check of that commit, so its landing is not recorded`, ctx.cmd(`show B${batch.no}`)), lines);
    const r = batch.here ? landHereBatch(ctx, now, { repoDir, auto }) : landPr(ctx, now, { repoDir, auto, named: named ?? (isAncestor(repoDir, batch.tip, there) ? null : there), away: ctx.awayBatch(batch) });
    return { ...r, lines: [...lines, ...r.lines] };
  } finally {
    release();
  }
}

// The first look of this machine records each landing that it had begun and that stands on the target, though the cards were freed before the record had it.
// cards: only of the batches that hold these
export function recordReached(ctx, cards = null, { fetch = true } = {}) {
  const lines = [];
  for (const { id } of ctx.board().freedBatches()) {
    const x = ctx.board().batches.get(id);
    if (x.state !== 'reported' || !x.landing || (cards && !cards.some((c) => x.active.includes(c.id)))) continue;
    const there = () => reachedTarget(ctx, x) === x.landing.commit;
    // a push that got no answer may have gone in
    const dir = !there() && fetch && ctx.board().deliversPush(x.repo ?? null) ? ctx.repoDir(x.repo ?? null, { quiet: true }) : null;
    if (dir) freshTarget(ctx, dir, { repo: x.repo ?? null, batch: x.id });
    if (!there()) continue;
    try {
      lines.push(...landReached(ctx, x, { auto: true, named: null, lockWait: 0 }).lines);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      // the landing that holds the lock records it itself
      if (!(e instanceof LockHeld)) lines.push(e.message);
    }
  }
  return lines;
}

// the record holds the landing it was about to make, with the target's tip it started from; a group's top holds every member in order
function recordIntended(ctx, repoDir, repo, batch, tip) {
  const b = ctx.board();
  if ([...b.batches.values()].some((x) => x.landed?.commit === tip)) return [];
  const v = greenAtCommit(ctx, batch, tip);
  if (!v) return [`${b.branchOf(repo)} is at ${short(tip)}, the landing of B${batch.no} with no green landing check recorded: not recorded`];
  const members = (batch.landing.group ?? [batch.id]).map((id) => b.batches.get(id)).filter((x) => x?.state === 'reported' && x.landing?.commit);
  const lines = [];
  for (const x of members) {
    const nx = ctx.board().batches.get(x.id);
    const { commit, from, commits } = x.landing;
    const prot = withMarkers(protection(repoDir, from, commit, b.config.get('land.size'), protectRules(b.config)), conflictMarkers(repoDir, from, commit), nx);
    const r = finishGreen(ctx, nx, { commit, checked: commit === tip ? undefined : tip, v, auto: false, repoDir, prot, dirty: uncommitted(ctx, nx), from, commits });
    lines.push(`found a landing of B${nx.no} that was not recorded: recorded it`, ...r.lines);
  }
  return [...lines, ...afterPush(ctx, repoDir, tip, repo)];
}

// a group lands as a chain of merges on the target's first parents, checked once at the top
function groupBelow(b, repoDir, top, group) {
  const out = [];
  for (let c = commitInfo(repoDir, top.parents[0]); c && c.parents.length >= 2 && c.trailers['Minions-Loop'] === b.loop; c = commitInfo(repoDir, c.parents[0])) {
    const said = parseLabel(String(c.trailers['Minions-Batch'] ?? ''));
    const x = said?.kind === 'batch' ? b.findLabel(said) : null;
    if (!x || x.state !== 'reported' || !group.includes(x.id)) break;
    out.unshift({ batch: x, info: c });
  }
  return out;
}

function backToBranch(wt, branch) {
  if (currentBranch(wt) === branch) return;
  git(wt, ['checkout', '-q', '-f', branch], { allowFail: true });
}

// no commit was made, so the worker has nothing to change: the batch waits, it is not sent back
function hookRefusal(ctx, batch, said, tip, target) {
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'hook', detail: said, commit: tip }]);
  return {
    lines: [`B${batch.no} not landed: the repository's commit hook refused the landing commit: ${cut(said, 300)}; ${target} was not touched; when the hook accepts it: ${ctx.cmd(`land B${batch.no}`)}`],
    batch: ctx.board().batches.get(batch.id),
    busy: true,
  };
}

// git stopped the landing with no file in conflict: nothing for the worker to resolve, so the batch waits for the landing to be tried again
function refusedMerge(ctx, batch, said, tip, target, wt) {
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'refused', detail: said, commit: tip }]);
  return {
    lines: [`B${batch.no} not landed: git refused the landing merge with no file in conflict: ${cut(said, 300)}; ${target} was not touched; settle what git says in ${wt}, then ${ctx.cmd(`land B${batch.no}`)}`],
    batch: ctx.board().batches.get(batch.id),
    busy: true,
  };
}

function busyAnswer(ctx, batch, move, commit, repoDir) {
  const b = ctx.board();
  git(repoDir, ['update-ref', keptRef(b, batch), commit], { allowFail: true });
  backToBranch(batch.worktree, batch.branch);
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'busy', detail: cut(move.err ?? 'the target checkout has changes that overlap the landing', 300), commit }]);
  return {
    lines: [`B${batch.no} green, not landed: uncommitted changes in ${move.checkout} overlap the landing (${short(commit)} is kept); when they are committed or put aside: ${ctx.cmd(`land B${batch.no}`)}`],
    batch: ctx.board().batches.get(batch.id),
    busy: true,
  };
}

function remakeWorktree(ctx, batch, repoDir, { not = 'not landed', again = null } = {}) {
  const wt = batch.worktree;
  if (firstCheckout(ctx, batch, repoDir) || fs.existsSync(wt)) return null;
  if (!revParse(repoDir, `refs/heads/${batch.branch}`)) throw new Refusal(`B${batch.no} ${not}: its worktree ${wt} and its branch ${batch.branch} are gone`, ctx.cmd(`cancel B${batch.no} --why "its work is gone"`));
  git(repoDir, ['worktree', 'prune'], { allowFail: true });
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  const r = git(repoDir, ['worktree', 'add', '-q', wt, batch.branch], { allowFail: true });
  if (!r.ok) throw new Refusal(`B${batch.no} ${not}: git could not make its worktree again at ${wt}: ${cut(r.err.split('\n')[0], 200)}`, `do: look at ${repoDir} (git worktree list), then ${again ?? ctx.cmd(`land B${batch.no}`)}`);
  writeRootPointer(wt, ctx.root);
  return `the worktree of B${batch.no} was gone: made it again at ${wt}`;
}

export function remadeCopy(ctx, batch, opts = {}) {
  if ((batch.state !== 'open' && batch.state !== 'back') || batch.here || batch.own || !batch.worktree || !batch.branch || ctx.awayBatch(batch)) return null;
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  return repoDir ? remakeWorktree(ctx, batch, repoDir, opts) : null;
}

function filesShown(files) {
  return `${files.slice(0, 8).join(', ')}${files.length > 8 ? ' …' : ''}`;
}

function refuseDirty(ctx, batch) {
  const wt = batch.worktree;
  const dirty = uncommitted(ctx, batch);
  if (dirty.length) throw new Refusal(`B${batch.no} not landed: its worktree ${wt} has uncommitted changes in ${filesShown(dirty)}, and the landing is checked there on a clean tree`, `do: commit them in ${wt} or put them aside, then ${ctx.cmd(`land B${batch.no}`)}`);
}

function markersShown(found) {
  return `${found.slice(0, 5).join(', ')}${found.length > 5 ? ' …' : ''}`;
}

function markersBack(ctx, batch, wt, found, where) {
  if (wt) backToBranch(wt, batch.branch);
  const shown = markersShown(found);
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'markers', detail: shown, files: [...new Set(found.map((m) => m.replace(/:\d+$/, '')))] }]);
  return {
    lines: [`B${batch.no} back to you: conflict markers in ${shown}: resolve them, commit, report again; ${where}`, `when the markers are meant to be there, the owner decides: ${ctx.cmd(`fine B${batch.no}`)} --words "…" lets them land`],
    batch: ctx.board().batches.get(batch.id),
    back: true,
  };
}

// runs the reds of a merge again on the target's own tip; one that cannot run there says nothing of the target
function checkTip(ctx, batch, wt, tip, merged, items) {
  const co = git(wt, ['checkout', '-q', '-f', '--detach', tip], { allowFail: true });
  if (!co.ok) return items.map(() => null);
  try {
    return items.map((it) => {
      const chk = ctx.board().config.check(it.check);
      return runCommand(ctx, { check: it.check, cmd: chk.cmd, cwd: wt, where: 'target', batch: batch.id, repo: batch.repo ?? null, timeout: chk.timeout, retries: chk.retries });
    });
  } finally {
    const back = git(wt, ['checkout', '-q', '-f', '--detach', merged], { allowFail: true });
    if (!back.ok) throw new Refusal(`B${batch.no} not landed: git could not check out the merge ${short(merged)} again in ${wt}: ${cut(back.err.split('\n')[0], 200)}`, `do: look at ${wt}, then ${ctx.cmd(`land B${batch.no}`)}`);
  }
}

// each check red on the target by itself is known by the defects its run there filed
function recordKnown(ctx, batch, v, tip) {
  const lines = [];
  const repo = batch.repo ?? null;
  const target = ctx.board().branchOf(repo);
  for (const f of v.found) {
    const { run, check } = f;
    const { done, none } = run.filing ?? { done: [], none: [] };
    const filed = done.filter((x) => x.filed).map((x) => x.card);
    const card = ctx.board().knownFixes(repo).find((k) => k.key === f.key)?.card ?? done[0]?.card ?? null;
    if (card) ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'known', detail: `${check} red on ${target} at ${short(tip)} by itself`, run: run.id, card: card.id, check, commit: tip }]);
    const held = done.filter((x) => !x.filed && x.card.id !== card?.id).map((x) => x.card.no);
    const said = [
      filed.length ? `filed ${filed.map((c) => cardLine(ctx, ctx.board().cards.get(c.id))).join(' · ')}` : null,
      card && !filed.some((c) => c.id === card.id) ? `card ${card.no} fixes it already` : null,
      held.length ? `cards ${held.join(' ')} hold results of it already` : null,
      none.length ? `${unfiledText(none, check)}: ${nameCheckCmd(ctx, check)}` : null,
      card ? `it holds no landing until it is green on ${target} again` : null,
    ].filter(Boolean).join('; ');
    lines.push(`B${batch.no} not charged for ${check}: it is red on ${target} by itself too (${runName(run)}); ${said}`);
  }
  return lines;
}

function mergeChecked(ctx, batch, { repoDir, tip, reported, target }) {
  const wt = batch.worktree;
  refuseDirty(ctx, batch);
  const co = git(wt, ['checkout', '-q', '--detach', tip], { allowFail: true });
  if (!co.ok) throw new Refusal(`B${batch.no} not landed: git could not check out ${target} in ${wt}: ${cut(co.err.split('\n')[0], 200)}`, `do: make ${wt} clean (commit or remove what is there), then ${ctx.cmd(`land B${batch.no}`)}`);
  const joined = joinBatch(ctx, batch, wt, tip, reported);
  if (!joined.commit) {
    backToBranch(wt, batch.branch);
    if (joined.hook) return { answer: hookRefusal(ctx, batch, joined.hook, tip, target) };
    if (joined.refused != null) return { answer: refusedMerge(ctx, batch, joined.refused, tip, target, wt) };
    const files = joined.conflict;
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'conflict', detail: files.join(', '), files, commit: tip }]);
    return { answer: { lines: [`B${batch.no} back to you: conflict with ${target} in ${files.join(', ')}: merge ${target} into your branch, resolve, commit, report again`], batch: ctx.board().batches.get(batch.id), back: true } };
  }
  const commit = joined.commit;
  if (changelogMerged(wt, tip, commit) && !releasedIn(ctx.board(), batch)) {
    backToBranch(wt, batch.branch);
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'changelog', detail: CHANGELOG, files: [CHANGELOG], commit: tip }]);
    return { answer: { lines: [`B${batch.no} back to you: ${changelogRefusal(ctx, batch)}; ${target} was not touched`, `do: ${changelogUndo(batch, target)}`], batch: ctx.board().batches.get(batch.id), back: true } };
  }
  const described = descriptionFile(ctx.board());
  if (described && fileMerged(wt, tip, commit, described) && !releasedIn(ctx.board(), batch) && guardedDescription(ctx.board())) {
    backToBranch(wt, batch.branch);
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'description', detail: described, files: [described], commit: tip }]);
    return { answer: { lines: [`B${batch.no} back to you: ${descriptionRefusal(batch, described)}; ${target} was not touched`, `do: ${descriptionUndo(batch, target, described)}`], batch: ctx.board().batches.get(batch.id), back: true } };
  }
  const markers = conflictMarkers(wt, tip, commit);
  if (markers.length && !ctx.board().markersCleared(batch, markers)) return { answer: markersBack(ctx, batch, wt, markers, `${target} was not touched`) };
  const onTip = !isAncestor(repoDir, reported, tip) || ctx.board().broughtNothing(batch) ? (items) => checkTip(ctx, batch, wt, tip, commit, items) : null;
  const v = verifyLanding(ctx, batch, wt, { onTip, tip, before: onTip ? tip : null });
  const known = recordKnown(ctx, batch, v, tip);
  if (v.held) known.push(...v.said);
  if (v.held) {
    backToBranch(wt, batch.branch);
    return { answer: { lines: [`B${batch.no} waits: ${heldText(v, target)}; the check runs again at the next landing`, ...saidOf(v), ...known], batch: ctx.board().batches.get(batch.id), back: false } };
  }
  if (v.red) {
    backToBranch(wt, batch.branch);
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: v.red.kind, detail: v.red.detail ?? v.red.text, run: v.red.run.id, unmended: v.red.unmended }]);
    const out = [`B${batch.no} back to you: ${v.red.text}; ${target} was not touched`];
    if (v.red.run.tail) out.push(cutTail(v.red.run.tail, 1500));
    if (v.red.run.no) out.push(`full output: ${ctx.cmd(`log R${v.red.run.no}`)}`);
    out.push(...known);
    return { answer: { lines: out, batch: ctx.board().batches.get(batch.id), back: true } };
  }
  return { commit, v, markers, lines: known, commits: joined.commits };
}

// The commits a push of this batch's landing would carry onto the branch at the remote though they are nobody's report: what lay on this machine's branch
// before the batch started or came in with a merge of it, and in the target checkout also what was committed after the report.
function foreignOf(ctx, batch, dir, commit, t) {
  if (batch.here) return [...new Set([...carriedBelow(dir, commit, [batch.base], t.tip), ...(batch.tip ? revList(dir, ['--no-merges', commit, `^${batch.tip}`, `^${t.tip}`]) : [])])];
  const foreign = carriedBelow(dir, commit, [batch.base, `refs/heads/${t.branch}`], t.tip);
  if (!foreign.length) return foreign;
  // a report counts all its branch brings, also what lay there before the batch; of the rest, what somebody merged here by hand is still the batch's
  const own = servesOf(batch);
  const before = new Set(carriedBelow(dir, commit, [batch.base], t.tip));
  return foreign.filter((c) => before.has(c) || !own.has(c));
}

// Such a batch goes back: the commits stay with whoever made them, and only its own work goes out.
function foreignBack(ctx, batch, repoDir, dir, commit, t) {
  const foreign = foreignOf(ctx, batch, dir, commit, t);
  if (!foreign.length) return null;
  refuseLacking(ctx, repoDir, t, `B${batch.no} not landed`);
  const [top] = foreign;
  const many = foreign.length > 1;
  const said = `its landing would take ${plural(foreign.length, 'commit')} along to ${t.remote} that ${many ? 'are' : 'is'} not its work: ${commitsNamed(dir, foreign)}`;
  const at = `git -C ${quote(dir)}`;
  const late = batch.here && foreign.every((c) => isAncestor(dir, batch.tip, c));
  const way = `keep ${many ? 'them' : 'it'} on a branch apart and off this one: ${late ? `${at} branch <name>, then ${at} reset --keep ${short(batch.tip)}` : `${at} branch <name> ${short(top)}, then ${at} rebase --onto ${t.name} ${short(top)}`}, then report B${batch.no} again${late ? `, or report it as it is when ${many ? 'they are' : 'it is'} its work after all` : ''}`;
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'foreign', detail: `${said}; ${way}`, commit: top }]);
  return { lines: [`B${batch.no} back to you: ${said}; nothing was pushed`, `do: ${way}`], batch: ctx.board().batches.get(batch.id), back: true };
}

function landInWorktree(ctx, batch, { repoDir, auto, turn }) {
  const push = ctx.board().deliversPush(batch.repo ?? null);
  const target = targetOf(ctx.board(), batch.repo ?? null).name;
  const landSize = ctx.board().config.get('land.size');
  const wt = batch.worktree;
  const lines = [];
  const remade = remakeWorktree(ctx, batch, repoDir);
  if (remade) lines.push(remade);
  const reported = batch.tip ?? batch.branch;
  const dirty = uncommitted(ctx, batch);
  const known = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const t = fetchTarget(ctx, batch, repoDir);
    if (!t.tip) throw noTarget(ctx, t, repoDir);
    const foreign = push ? foreignBack(ctx, batch, repoDir, wt, reported, t) : null;
    if (foreign) return { ...foreign, lines: [...lines, ...foreign.lines] };
    const { tip } = t;
    const kept = batch.busy?.commit;
    let commit = null;
    let v = null;
    let markers = [];
    let commits = null;
    const intended = batch.landing?.commit === kept && batch.landing?.from === tip;
    if (kept && (intended || commitInfo(repoDir, kept)?.parents[0] === tip)) {
      v = greenAtCommit(ctx, batch, kept);
      if (v) {
        commit = kept;
        commits = intended ? batch.landing.commits : null;
        markers = conflictMarkers(repoDir, tip, commit);
      }
    }
    if (!commit) {
      const m = mergeChecked(ctx, batch, { repoDir, tip, reported, target });
      if (m.answer) return { ...m.answer, lines: [...lines, ...m.answer.lines] };
      ({ commit, v, markers, commits } = m);
      known.push(...m.lines);
    }
    const back = cameBack(ctx, batch, [...lines, ...known]);
    if (back) {
      backToBranch(wt, batch.branch);
      return back;
    }
    // a batch whose turn is before this one's can report while this one is checked
    const ahead = turn?.(ctx.board().batches.get(batch.id));
    if (ahead) {
      backToBranch(wt, batch.branch);
      return { lines: [...lines, `B${batch.no} green, not landed: ${turnText(ahead)}`, ...known], batch: ctx.board().batches.get(batch.id), yielded: true };
    }
    // the record knows the landing before the target moves, so a landing cut short is found again by its commit
    try {
      noteLanding(ctx, [batch], [{ do: 'batch.landing', batch: batch.id, commit, from: tip, commits: commits ?? undefined }]);
    } catch (e) {
      backToBranch(wt, batch.branch);
      throw e;
    }
    const move = moveTarget(ctx, repoDir, commit, tip, batch.repo ?? null, batch.id);
    if (move.ok) {
      const prot = withMarkers(protection(repoDir, tip, commit, landSize, protectRules(ctx.board().config)), markers, batch);
      const res = finishGreen(ctx, batch, { commit, v, auto, repoDir, prot, dirty, from: tip, commits });
      return { ...res, lines: [...lines, res.lines[0], ...known, ...res.lines.slice(1), ...afterPush(ctx, repoDir, commit, batch.repo ?? null)] };
    }
    if (push && !move.moved) {
      backToBranch(wt, batch.branch);
      throw withLines(notPushed(ctx, batch.repo ?? null, move, `B${batch.no} not landed`, ctx.cmd(`land B${batch.no}`)), [...lines, ...known]);
    }
    if (!move.moved) {
      const busy = busyAnswer(ctx, batch, move, commit, repoDir);
      return { ...busy, lines: [...busy.lines, ...known] };
    }
    lines.push(`${target} moved while B${batch.no} was checked: merging again`);
    batch = ctx.board().batches.get(batch.id);
  }
  if (push) {
    backToBranch(wt, batch.branch);
    return { lines: [...lines, `B${batch.no} green, not landed: other machines landed on ${target} three times while it was checked; it waits as reported and is tried again in the next round, or now: ${ctx.cmd(`land B${batch.no}`)}`], batch, waits: true };
  }
  throw new Refusal(`B${batch.no} not landed: ${target} keeps moving`, `do: wait until nothing else commits on ${target}, then ${ctx.cmd(`land B${batch.no}`)}`);
}

function holdRefusal(ctx, batch, hold) {
  return new Refusal(`B${batch.no} not landed: card ${hold.card.no} is held by Q${hold.question.no}: it waits for the answer`, ctx.cmd(`show Q${hold.question.no}`));
}

function awayRefusal(ctx, batch, away) {
  return new Refusal(`B${batch.no} not landed here: its checkout ${batch.worktree} is on ${away}${batch.adopted ? '' : ', the clone that opened it'}, and it lands there`, `do: land it on ${away}: ${ctx.cmd(`land B${batch.no}`)}`);
}

export function bringTip(ctx, batch, repoDir, t) {
  if (!batch.tip || !batch.branch || revParse(repoDir, batch.tip)) return;
  const ref = keepRef(ctx.board().loop, `B${batch.no}-pushed`);
  remoteGit(ctx.board(), repoDir, ['fetch', '-q', '--no-write-fetch-head', t.remote, `+refs/heads/${batch.branch}:${ref}`]);
  git(repoDir, ['update-ref', '-d', ref], { allowFail: true });
}

export function checkApart(ctx, batch, repoDir, commit, lines = []) {
  const wt = landingPlace(ctx, repoDir, `${ctx.board().loop}-B${batch.no}-landing`);
  recordCheckout(repoDir, wt, true);
  try {
    git(repoDir, ['worktree', 'add', '-q', '--detach', wt, commit]);
    return verifyLanding(ctx, batch, wt);
  } finally {
    lines.push(...endLandingFolder(ctx, repoDir, wt));
  }
}

// a check of a batch or of the target runs in a folder of its own: a batch's commit with the files the batch has changed, added or removed copied in, or with `atCommit` that commit alone. The process that runs the check makes that folder and ends it (execMain), so a sweep clears one only when that process has died.
export function reserveCheckCopy(ctx, dir, name, atCommit = null) {
  const repoDir = mainCheckout(dir);
  return { repoDir, from: atCommit ? null : dir, commit: atCommit ?? undefined, wt: landingPlace(ctx, repoDir, name.replace(/[^A-Za-z0-9._-]/g, '-')) };
}

// makes the folder reserveCheckCopy named; it is recorded like a landing's, and held while the process that made it runs. It takes no landing lock: a landing that runs its checks in a batch's checkout holds that lock while it waits for them.
export function makeCheckCopy({ repoDir, from, commit, wt }) {
  const hold = dirLock(sweepHold(repoDir, wt), { waitMs: 0, staleMs: null, pidCheck: true });
  const copy = { repoDir, wt, hold };
  try {
    recordCheckout(repoDir, wt, true);
    git(repoDir, ['worktree', 'add', '-q', '--detach', wt, commit ?? head(from)]);
    if (from) copyChanges(from, wt);
  } catch (e) {
    try {
      endCheckCopy(copy);
    } catch {}
    throw e;
  }
  return copy;
}

// ends a folder makeCheckCopy made, with its containers; the lines say what stays on the disk, and a later landing clears a folder recorded as still there
export function endCheckCopy({ repoDir, wt, hold }) {
  try {
    return endLandingFolder(null, repoDir, wt);
  } finally {
    hold();
  }
}

// the changes of a batch's checkout, as git status lists them: its committed files are already in the commit the copy starts at
function copyChanges(from, to) {
  const r = git(from, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { raw: true });
  const parts = r.out.split('\0');
  const paths = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    paths.push(parts[i].slice(3));
    // a rename or a copy names its old path in the next field
    if (/[RC]/.test(parts[i].slice(0, 2))) paths.push(parts[++i]);
  }
  for (const rel of paths) copyPath(from, to, rel);
}

function copyPath(from, to, rel) {
  const src = path.join(from, rel);
  const dst = path.join(to, rel);
  fs.rmSync(dst, { force: true, recursive: true });
  let st;
  try {
    st = fs.lstatSync(src);
  } catch {
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(src), dst);
  else if (st.isFile()) fs.copyFileSync(src, dst);
}

function withLandLock(ctx, repoDir, fn) {
  const release = landLock(ctx, repoDir, { waitMs: 0 });
  try {
    return fn();
  } finally {
    release();
  }
}

function sweepHold(repoDir, wt) {
  return path.join(commonDir(repoDir), `minions-sweep-${path.basename(wt)}.lock`);
}

// A gate's sweep runs in a folder at the target's tip, under a lock of its own while its check runs: a landing clears the recorded folders but skips a held one.
// The landing lock is taken only to make the folder and to end it, so a landing goes on while the check runs.
export function sweepAt(ctx, repoDir, name, commit, fn) {
  const wt = landingPlace(ctx, repoDir, name);
  const lines = [];
  const hold = dirLock(sweepHold(repoDir, wt), { waitMs: 0, staleMs: null, pidCheck: true });
  let recorded = false;
  try {
    let made;
    try {
      made = withLandLock(ctx, repoDir, () => {
        recordCheckout(repoDir, wt, true);
        recorded = true;
        return git(repoDir, ['worktree', 'add', '-q', '--detach', wt, commit], { allowFail: true });
      });
    } catch (e) {
      if (e instanceof LockHeld) return { lines, made: false, busy: true };
      throw e;
    }
    if (!made.ok) {
      lines.push(`git could not make ${wt}: ${cut(made.err.split('\n')[0], 200)}`);
      return { lines, made: false };
    }
    return { lines, made: true, value: fn(wt) };
  } finally {
    if (recorded) lines.push(...endSweepFolder(ctx, repoDir, wt));
    hold();
  }
}

// a landing that holds the lock leaves the folder recorded, and the next landing clears it
function endSweepFolder(ctx, repoDir, wt) {
  try {
    return withLandLock(ctx, repoDir, () => endLandingFolder(ctx, repoDir, wt));
  } catch (e) {
    if (e instanceof LockHeld) return [];
    throw e;
  }
}

export function engineLands(ctx, repo = null) {
  const b = ctx.board();
  return !!b.engine.on && !!b.config.get('land.auto') && !deliversPr(b, repo) && !!engineDriver(ctx.root);
}

// while the landing runs, its area stays held: a card of that area must not start from the code without this landing
export function land(ctx, batch, opts = {}) {
  const unmark = markLanding(ctx.root, [batch.id]);
  let r;
  try {
    r = landBatch(ctx, batch, opts);
  } finally {
    unmark();
  }
  return r.landed && !batch.own ? { ...r, lines: [...r.lines, ...gatesAfter(ctx, batch.repo ?? null)] } : r;
}

function landBatch(ctx, batch, { auto = false, named = null, lockWait, turn, held = false } = {}) {
  if (batch.state === 'landed') throw new Refusal(`B${batch.no} landed already at ${short(batch.landed.commit)}`, ctx.cmd(`show B${batch.no}`));
  if (ctx.board().isFreed(batch)) return landReached(ctx, batch, { auto, named, lockWait });
  if (batch.state !== 'reported') throw new Refusal(`B${batch.no} is not reported (${batch.state})`, ctx.cmd(`report B${batch.no}`));
  if (ctx.board().needsReview(batch)) throw new Refusal([`B${batch.no} needs a review before it lands`, describedText(ctx.board(), batch)].filter(Boolean).join(': '), ctx.cmd(`review B${batch.no}`));
  const second = ctx.board().secondOf(batch);
  if (second) throw new Refusal(secondText(second), ctx.cmd(`cancel B${second.open.at(-1).no} --why "…"`));
  refuseOrphan(ctx, batch, 'not landed');
  const away = ctx.awayBatch(batch);
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  const fromForge = deliversPr(ctx.board(), batch.repo ?? null) && !batch.here && !!repoDir && (batch.result ?? 'merge') === 'merge';
  if (away && !fromForge) throw awayRefusal(ctx, batch, away);
  if ((batch.result ?? 'merge') !== 'merge') return keepResult(ctx, batch, { repoDir, auto });
  const hold = ctx.board().batchHold(batch);
  if (hold && !(deliversPr(ctx.board(), batch.repo ?? null) && !batch.here && repoDir)) throw holdRefusal(ctx, batch, hold);
  if (batch.own) return finishOwn(ctx, batch, { auto });
  if (!repoDir) return landPlain(ctx, batch, { auto });
  const locked = () => landLocked(ctx, batch, { repoDir, auto, named, away, lockWait, turn });
  // --here and --commit say which work and where it stands, which the process of another landing is not told
  if (held || batch.here || named) return locked();
  const entry = lockWait == null ? askLanding(repoDir, { root: ctx.root, batch: batch.id, by: ctx.who.by, auto }) : null;
  const release = takeTurn(repoDir, { batches: `B${batch.no}` });
  if (!release) {
    if (!entry) throw turnHeld(repoDir);
    return { lines: [`B${batch.no} lands next: ${landingNow(repoDir)} and takes B${batch.no} when it is done. Your part is done; see: ${ctx.cmd(`show B${batch.no}`)}`], batch, next: true };
  }
  return inTurn(ctx, repoDir, release, entry, locked);
}

function landLocked(ctx, batch, { repoDir, auto, named, away, lockWait, turn }) {
  const release = landLock(ctx, repoDir, lockWait == null ? {} : { waitMs: lockWait });
  try {
    const recovered = recoverLanding(ctx, repoDir, batch.repo ?? null);
    batch = ctx.board().batches.get(batch.id);
    if (batch.state !== 'reported') return { lines: recovered, batch };
    try {
      const gone = batch.here ? [] : leftCommits(ctx.board(), batch, repoDir, batch.tip ?? batch.branch);
      if (gone.length) {
        const back = leftBack(ctx, batch, gone);
        return { ...back, lines: [...recovered, ...back.lines] };
      }
      const r = batch.here ? landHereBatch(ctx, batch, { repoDir, auto }) : deliversPr(ctx.board(), batch.repo ?? null) ? landPr(ctx, batch, { repoDir, auto, named, away }) : landInWorktree(ctx, batch, { repoDir, auto, turn });
      return { ...r, lines: [...recovered, ...r.lines] };
    } catch (e) {
      throw withLines(e, recovered);
    }
  } finally {
    release();
  }
}

// runs a landing this process has the turn for, then lands what was asked for meanwhile; its own answer comes last
function inTurn(ctx, repoDir, release, entry, fn) {
  let result;
  try {
    result = fn();
  } catch (e) {
    throw withLines(e, handOver(ctx, repoDir, release, entry));
  }
  const others = handOver(ctx, repoDir, release, entry);
  return others.length ? { ...result, lines: [...others, ...result.lines] } : result;
}

// an ask written while the turn is let go finds it taken or free: what still waits after the release is taken again
function handOver(ctx, repoDir, release, entry) {
  if (entry) endAsked([entry]);
  const lines = [];
  const gates = [];
  for (let turn = release; turn; turn = askedLandings(repoDir).length ? takeTurn(repoDir, {}) : null) {
    try {
      while (askedLandings(repoDir).length) lines.push(...landAsked(ctx, repoDir, gates));
    } finally {
      turn();
    }
  }
  for (const [c, repo] of gates) lines.push(...gatesAfter(c, repo));
  return lines.length ? ['landed for others meanwhile:', ...lines] : lines;
}

function boardOfAsk(ctx, root, by) {
  if (samePath(root, ctx.root)) return ctx;
  const other = new Ctx({ args: parseArgs(['--by', by ?? ctx.who.by]), cwd: root, env: ctx.env, stdin: () => '', command: 'land' });
  other.root = root;
  return other;
}

// every batch asked for at this moment, of the board of the first ask: as one group, and one at a time what the group leaves
function landAsked(ctx, repoDir, gates) {
  const asked = askedLandings(repoDir);
  const { root, by } = asked[0];
  const mine = asked.filter((x) => x.root === root);
  const lines = [];
  try {
    const c = boardOfAsk(ctx, root, by);
    c.invalidate();
    const autos = new Map(mine.map((x) => [x.batch, x.auto]));
    const waiting = [...autos.keys()].map((id) => c.board().batches.get(id)).filter((x) => x?.state === 'reported');
    const repos = new Map();
    for (const x of waiting) repos.set(c.board().repoKey(x.repo), [...(repos.get(c.board().repoKey(x.repo)) ?? []), x]);
    for (const list of repos.values()) {
      let rest = [...list].sort((x, y) => reportedAt(x) - reportedAt(y));
      const unmark = markLanding(c.root, rest.map((x) => x.id));
      try {
        const landed = () => rest.some((x) => c.board().batches.get(x.id).state === 'landed');
        const g = landTogetherBatches(c, rest, { lockWait: 4 * 3600 * 1000 });
        lines.push(...g.lines);
        let any = landed();
        for (const x of g.rest) {
          const batch = c.board().batches.get(x.id);
          if (batch.state !== 'reported') continue;
          try {
            const r = landBatch(c, batch, { auto: autos.get(x.id), held: true });
            lines.push(...r.lines);
            any ||= !!r.landed;
          } catch (e) {
            if (!(e instanceof Refusal)) throw e;
            lines.push(...notLandedLines(`B${batch.no} not landed:`, e.message));
          }
        }
        if (any) gates.push([c, list[0].repo ?? null]);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        lines.push(e.message);
      } finally {
        unmark();
      }
    }
  } catch (e) {
    // a board that cannot be read any more keeps no other board waiting
    lines.push(`the landing asked for on the board in ${root} was not run: ${cut(e.message.split('\n')[0], 200)}`);
  }
  endAsked(mine.map((x) => x.file));
  return lines;
}

function reportedAt(x) {
  return x.reports[x.reports.length - 1]?.n ?? x.n;
}

function joins(ctx, batch, repoDir) {
  const b = ctx.board();
  if (batch.state !== 'reported' || batch.here || (batch.result ?? 'merge') !== 'merge' || batch.busy || !batch.tip || !batch.branch) return false;
  if (b.needsReview(batch) || b.batchHold(batch) || b.secondOf(batch) || b.orphanOf(batch) || b.standsOn(batch) || ctx.awayBatch(batch)) return false;
  if (!batch.worktree || !fs.existsSync(batch.worktree) || uncommitted(ctx, batch).length || !revParse(repoDir, batch.tip)) return false;
  return !leftCommits(b, batch, repoDir, batch.tip).length;
}

// a new path each time: the dev container of a folder is found by its path, and a container whose folder is removed keeps that path
function landingPlace(ctx, repoDir, name) {
  let wt;
  do wt = worktreePath(ctx, repoDir, `${name}-${randomBase36(10)}`);
  while (fs.existsSync(wt));
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  return wt;
}

function checkoutRecord(repoDir) {
  return path.join(commonDir(repoDir), 'minions-landing-checkouts.json');
}

function recordedCheckouts(repoDir) {
  const list = readJson(checkoutRecord(repoDir), []);
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
}

// the record is read and written under a lock that nothing holds while it waits for another, so the folders of checks that run side by side are all recorded
function recordCheckout(repoDir, wt, add) {
  const release = dirLock(path.join(commonDir(repoDir), 'minions-landing-checkouts.lock'));
  try {
    const list = [...recordedCheckouts(repoDir).filter((x) => x !== wt), ...(add ? [wt] : [])];
    if (list.length) writeJson(checkoutRecord(repoDir), list);
    else fs.rmSync(checkoutRecord(repoDir), { force: true });
  } finally {
    release();
  }
}

function dirsOf(wt) {
  return [...new Set([wt, realpath(wt)])];
}

function containerLines(dirs, wt) {
  const ids = containersHolding(dirs);
  return ids.length ? [`the dev container ${ids.join(', ')} of the checkout ${wt} could not be removed: docker rm -f -v ${ids.join(' ')} removes it`] : [];
}

// nobody works in a landing or revert folder, so its containers go even when git could not remove the folder
function removeFolderContainers(dirs) {
  removeDevContainers(containersHolding(dirs));
  removeDevImages(dirs);
}

// returns the lines a caller must show when the folder or a dev container in it stays; it leaves the record either way, or every later landing would report that folder again
function endLandingFolder(ctx, repoDir, wt) {
  const dirs = dirsOf(wt);
  removeWorktree(ctx, repoDir, wt);
  let err = null;
  try { fs.rmSync(wt, { recursive: true, force: true }); } catch (e) { err = e; }
  git(repoDir, ['worktree', 'prune'], { allowFail: true });
  recordCheckout(repoDir, wt, false);
  removeFolderContainers(dirs);
  const stays = fs.existsSync(wt) ? [`the checkout ${wt} stays on the disk: ${cut(String(err?.message ?? 'it could not be removed').split('\n')[0], 200)}`] : [];
  return [...stays, ...containerLines(dirs, wt)];
}

// a folder a sweep holds is skipped: the sweep ends it, or a later landing does once the sweep is over
function clearCheckouts(ctx, repoDir) {
  return recordedCheckouts(repoDir).flatMap((wt) => {
    let hold;
    try {
      hold = dirLock(sweepHold(repoDir, wt), { waitMs: 0, staleMs: null, pidCheck: true });
    } catch (e) {
      if (e instanceof LockHeld) return [];
      throw e;
    }
    try {
      return endLandingFolder(ctx, repoDir, wt);
    } finally {
      hold();
    }
  });
}

// a refused step shows the lines already made before it
function withLines(err, lines) {
  if (err instanceof Refusal && lines.length) err.message = [...lines, err.message].join('\n');
  return err;
}

export function landTogether(ctx, batches, opts = {}) {
  const unmark = markLanding(ctx.root, batches.map((x) => x.id));
  try {
    const repo = batches[0]?.repo ?? null;
    const repoDir = ctx.repoDir(repo, { quiet: true });
    if (!repoDir || deliversPr(ctx.board(), repo) || batches.length < 2) return landTogetherBatches(ctx, batches, opts);
    const release = takeTurn(repoDir, { batches: batches.map((x) => `B${x.no}`).join(' ') });
    if (!release) throw turnHeld(repoDir);
    return inTurn(ctx, repoDir, release, null, () => landTogetherBatches(ctx, batches, opts));
  } finally {
    unmark();
  }
}

// whether the landing of one batch can change the criteria the cards of another name
function movesNamed(b, first, other) {
  const moved = new Set(b.cardsOf(first.active).flatMap((c) => changesOfCard(b, c)).flatMap((ch) => changeParts(ch).map((p) => p.on)));
  return b.cardsOf(other.active).some((c) => (c.brings ?? []).some((x) => moved.has(x.ref)));
}

// each batch merges on the one before it, so the last merge holds them all and one check covers the group; rest keeps report order, the order a red group lands in one at a time
function landTogetherBatches(ctx, batches, { lockWait = 0, turn } = {}) {
  const repo = batches[0]?.repo ?? null;
  const all = [...batches].sort((x, y) => reportedAt(x) - reportedAt(y));
  const repoDir = ctx.repoDir(repo, { quiet: true });
  if (!repoDir || deliversPr(ctx.board(), repo) || all.length < 2) return { lines: [], rest: all };
  const release = landLock(ctx, repoDir, { waitMs: lockWait });
  const lines = [];
  let wt = null;
  try {
    lines.push(...recoverLanding(ctx, repoDir, repo));
    const now = all.map((x) => ctx.board().batches.get(x.id)).filter((x) => x.state === 'reported');
    const able = now.filter((x) => joins(ctx, x, repoDir));
    if (able.length < 2) return { lines, rest: now };
    const t = freshTarget(ctx, repoDir, { repo });
    const { tip, unfetched, name: target } = t;
    if (!tip || unfetched) return { lines, rest: now };
    const fit = t.remote ? able.filter((x) => !foreignOf(ctx, x, repoDir, x.tip, t).length) : able;
    if (fit.length < 2) return { lines, rest: now };
    const landSize = ctx.board().config.get('land.size');
    wt = landingPlace(ctx, repoDir, `${ctx.board().loop}-landing`);
    recordCheckout(repoDir, wt, true);
    const made = git(repoDir, ['worktree', 'add', '-q', '--detach', wt, tip], { allowFail: true });
    if (!made.ok) {
      lines.push(`the reported batches land one at a time: git could not make ${wt}: ${cut(made.err.split('\n')[0], 200)}`);
      return { lines, rest: now };
    }
    const members = [];
    for (const batch of fit) {
      if (members.some((m) => movesNamed(ctx.board(), m.batch, batch))) continue;
      const before = head(wt);
      const joined = joinBatch(ctx, batch, wt, before, batch.tip);
      if (!joined.commit) {
        git(wt, ['checkout', '-q', '-f', '--detach', before], { allowFail: true });
        continue;
      }
      const commit = joined.commit;
      const markers = conflictMarkers(wt, before, commit);
      if (markers.length && !ctx.board().markersCleared(batch, markers)) {
        git(wt, ['checkout', '-q', '-f', '--detach', before], { allowFail: true });
        continue;
      }
      members.push({ batch, parent: before, commit, markers, commits: joined.commits ?? null });
    }
    if (members.length < 2) return { lines, rest: now };
    const names = members.map((m) => `B${m.batch.no}`).join(' ');
    const stillReported = () => now.filter((x) => ctx.board().isOpenBatch(ctx.board().batches.get(x.id)) && ctx.board().batches.get(x.id).state === 'reported');
    const candidate = members[members.length - 1].commit;
    const v = verifyLanding(ctx, null, wt, { group: members.map((m) => m.batch), before: tip });
    if (v.held) {
      lines.push(`${names} together: ${heldText(v, target)}; they wait and the check runs again at the next landing`, ...saidOf(v));
      return { lines, rest: now };
    }
    if (v.red) {
      lines.push(`${names} together: ${v.red.text}; ${target} was not touched; they land one at a time`);
      return { lines, rest: now };
    }
    ctx.invalidate();
    if (members.some((m) => cameBack(ctx, m.batch))) {
      lines.push(`${names} together: green, not landed: one of them went back to its worker; they land one at a time`);
      return { lines, rest: stillReported() };
    }
    for (const m of members) {
      const ahead = turn?.(ctx.board().batches.get(m.batch.id));
      if (!ahead) continue;
      lines.push(`${names} together: green, not landed: ${turnText(ahead)}, and B${m.batch.no} changes that file too`);
      return { lines, rest: [] };
    }
    try {
      noteLanding(ctx, members.map((m) => m.batch), members.map((m) => ({ do: 'batch.landing', batch: m.batch.id, commit: m.commit, from: m.parent, commits: m.commits ?? undefined, checked: m.commit === candidate ? undefined : candidate, group: m.commit === candidate ? members.map((x) => x.batch.id) : undefined })));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      ctx.invalidate();
      lines.push(`${names} together: green, not landed: ${e.message}`);
      return { lines, rest: stillReported() };
    }
    const move = moveTarget(ctx, repoDir, candidate, tip, repo);
    if (!move.ok) {
      const why = move.moved ? `${target} moved while they were checked` : move.checkout ? `uncommitted changes in ${move.checkout} overlap the landing` : `the push onto ${target} did not go through (${move.lost ?? move.refused})`;
      lines.push(`${names} together: green, but ${why}; they land one at a time`);
      return { lines, rest: now };
    }
    lines.push(`${names} landed together at ${short(candidate)} · ${checksLine(v)}${v.probes.total ? ` · probes ${v.probes.green}/${v.probes.total}` : ''}`, ...knownLines(ctx.board(), v));
    const landed = new Set();
    for (const m of members) {
      const batch = ctx.board().batches.get(m.batch.id);
      const prot = withMarkers(protection(repoDir, m.parent, m.commit, landSize, protectRules(ctx.board().config)), m.markers, batch);
      const res = finishGreen(ctx, batch, { commit: m.commit, checked: m.commit === candidate ? undefined : candidate, v: { ...v, known: [], left: [], said: [] }, auto: true, repoDir, prot, from: m.parent, commits: m.commits });
      lines.push(...res.lines);
      landed.add(batch.id);
    }
    lines.push(...afterPush(ctx, repoDir, candidate, repo));
    return { lines, rest: now.filter((x) => !landed.has(x.id)) };
  } finally {
    try {
      if (wt) lines.push(...endLandingFolder(ctx, repoDir, wt));
    } finally {
      release();
    }
  }
}


export function goneCards(b, batch) {
  const went = (batch.left ?? []).map((l) => ({ ...l, card: b.cards.get(l.card) })).filter((l) => l.card);
  const stuck = b.cardsOf(batch.cards).filter((c) => !batch.active.includes(c.id) && c.stuck?.batch === batch.id && !c.stuck.lands);
  return [...went, ...stuck.map((c) => ({ card: c, to: null, why: c.stuck.state }))];
}

// the work of a card that does not land with the batch: the commits the record says serve it and no card that lands
export function leftCommits(b, batch, dir, tip, omitted = [], said = null) {
  const left = [...goneCards(b, batch), ...omitted.map((card) => ({ card, to: null, why: 'missing' }))];
  if (!dir || !tip || !revParse(dir, tip)) return [];
  const t = targetOf(b, batch.repo ?? null);
  const from = revParse(dir, t.ref) ? t.ref : batch.base;
  if (!from) return [];
  const r = git(dir, ['log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e', `${from}..${tip}`], { allowFail: true });
  if (!r.ok) return [];
  const commits = r.out.split('\x1e').map((x) => x.replace(/^\n+/, '')).filter((x) => x.trim()).map((x) => {
    const [sha, subject, body = ''] = x.split('\x1f');
    return { sha, subject, body };
  });
  const reverted = commits.flatMap((c) => [...c.body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)].map((m) => m[1]));
  const standing = commits.filter((c) => !reverted.some((r) => c.sha.startsWith(r)));
  const serves = servesOf(batch, said);
  const gone = new Set(left.map((l) => l.card.id));
  const lands = (sha) => [...(serves.get(sha) ?? [])].some((id) => batch.cards.includes(id) && !gone.has(id));
  return [...left.map((l) => ({ ...l, commits: standing.filter((c) => serves.get(c.sha)?.has(l.card.id) && !lands(c.sha)) })), ...unheldCommits(b, batch, dir, standing, serves)].filter((l) => l.commits.length);
}

// A batch that stands on another one carries that batch's commits, which land with it. They are not counted here: a stacked batch would be sent back for work it must keep.
function unheldCommits(b, batch, dir, commits, serves) {
  const held = new Set([...batch.cards, ...(batch.left ?? []).map((l) => l.card)]);
  const below = [b.batches.get(batch.on)?.tip, batch.onTip].filter((x) => x && revParse(dir, x));
  const theirs = new Map();
  for (const x of b.batches.values()) {
    if (x.id === batch.id) continue;
    for (const [sha, ids] of servesOf(x)) theirs.set(sha, new Set([...(theirs.get(sha) ?? []), ...ids]));
  }
  const out = new Map();
  for (const c of commits) {
    const named = [...new Set([...(serves.get(c.sha) ?? []), ...(theirs.get(c.sha) ?? [])])].map((id) => b.cards.get(id)).filter((card) => card && !held.has(card.id));
    if (!named.length || below.some((x) => isAncestor(dir, c.sha, x))) continue;
    for (const card of named) {
      if (!out.has(card.id)) out.set(card.id, { card, to: null, why: null, outside: true, commits: [] });
      out.get(card.id).commits.push(c);
    }
  }
  return [...out.values()];
}

function leftText(b, l) {
  const what = l.outside ? 'is not in this batch' : l.to ? `went to ${b.label(l.to)}` : `came back to Ready as ${l.why}`;
  return `card ${l.card.no} ${what}, and its work is still on this branch: ${l.commits.map((c) => `${short(c.sha)} ${cut(c.subject, 60)}`).join(', ')}; take it out (git revert --no-edit ${l.commits.map((c) => short(c.sha)).join(' ')}), commit, report again`;
}

function leftBack(ctx, batch, gone) {
  const b = ctx.board();
  const detail = gone.map((l) => leftText(b, l)).join('; ');
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'left', detail, commit: batch.tip ?? undefined }]);
  return { lines: [`B${batch.no} back to you: ${detail}; ${b.branchOf(batch.repo ?? null)} was not touched`], batch: ctx.board().batches.get(batch.id), back: true };
}

function commitsBeyondBase(repoDir, batch) {
  const tip = batch.branch ?? (fs.existsSync(batch.worktree) ? head(batch.worktree) : null);
  return batch.base && tip ? Number(git(repoDir, ['rev-list', '--count', `${batch.base}..${tip}`], { allowFail: true }).out || 0) : 0;
}

function keepResult(ctx, batch, { repoDir, auto }) {
  const b = ctx.board();
  const show = batch.result === 'show';
  const lines = [];
  let kept = null;
  if (show && repoDir && batch.tip) {
    kept = keptBranch(b, batch, repoDir);
    const r = git(repoDir, ['branch', '-f', kept, batch.tip], { allowFail: true });
    if (!r.ok) throw new Refusal(`B${batch.no} not shown: git could not keep its work on the branch ${kept}: ${cut((r.err || r.out).split('\n')[0], 200)}`, `do: look at ${repoDir}, then ${ctx.cmd(`land B${batch.no}`)}`);
  }
  ctx.append([{ do: 'batch.land', batch: batch.id, commit: null, auto: !!auto, protect: [], lines: 0, req: b.batchRequirement(batch), result: batch.result, kept: kept ?? undefined, tip: batch.tip ?? undefined }], undefined, { check: (now) => refuseFreed(ctx, batch, now) });
  releaseBatchEnvironment(ctx, batch);
  lines.push(...settleTwins(ctx, batch, null, null, b.swaps(batch)));
  leaveMended(ctx);
  if (repoDir && batch.worktree && !batch.here) {
    const extra = batch.branch && batch.base ? Number(git(repoDir, ['rev-list', '--count', `${batch.tip ?? batch.base}..${batch.branch}`], { allowFail: true }).out || 0) : 0;
    const own = show ? 0 : commitsBeyondBase(repoDir, batch);
    if (extra || own) lines.push(`${plural(extra || own, 'commit')} ${batch.branch ? `on ${batch.branch}` : `in ${batch.worktree}`} ${show ? 'came after the report' : 'landed nowhere: a record lands no commit'}; ${batch.branch ? `the branch and ${batch.worktree} stay` : 'that copy stays'}`);
    else {
      const res = retireCheckout(ctx, batch, repoDir, batch.worktree);
      if (saysMore(res)) lines.push(retiredLine(batch, res));
    }
  }
  const nb = ctx.board().batches.get(batch.id);
  const head = show
    ? `B${batch.no} shown: ${kept ? `its work is kept on the branch ${kept}` : 'its work stays where it was done'}${nb.links?.length ? `, to look at: ${nb.links.join(' ')}` : ''}; ${repoDir ? `nothing was merged into ${b.branchOf(batch.repo ?? null)}` : 'nothing lands'}`
    : `B${batch.no} recorded: ${repoDir ? `nothing was merged into ${b.branchOf(batch.repo ?? null)}` : 'nothing lands'}`;
  return { lines: [`${head} · ${doneLine(ctx, nb)}`, ...lines], batch: nb, landed: true };
}

export function sweepShown(ctx) {
  let b;
  try {
    b = ctx.board();
  } catch {
    return [];
  }
  const out = [];
  for (const x of b.batches.values()) {
    if (x.landed?.result !== 'show' || !x.landed.kept || x.kept || x.sweep) continue;
    const cards = b.cardsOf(x.active);
    if (!cards.every((c) => b.column(c) === 'dropped' || (b.column(c) === 'done' && b.ownerLooked(c)))) continue;
    const repoDir = ctx.repoDir(x.repo ?? null, { quiet: true });
    if (!repoDir) continue;
    const dropped = dropBranch(repoDir, x.landed.kept, { loop: b.loop, name: `B${x.no}-shown` });
    if (dropped.state === 'stays') {
      out.push(`B${x.no}: ${staysText(dropped)}`);
      continue;
    }
    ctx.append([{ do: 'batch.sweep', batch: x.id, branch: x.landed.kept }], { by: 'engine' });
    out.push(`B${x.no}: its cards are done or dropped and the owner has looked, so the branch ${x.landed.kept} is removed${dropped.kept ? `; ${keptText(dropped.kept)}` : ''}`);
  }
  return out;
}

export function deliversPr(b, repo = null) {
  return b.config.deliverOf(repo) === 'pr';
}

function remoteTarget(b, repo = null) {
  const remote = b.config.get('deliver.remote');
  const branch = b.branchOf(repo);
  return { remote, ref: `refs/remotes/${remote}/${branch}`, name: `${remote}/${branch}`, branch, repo };
}

export function startOf(b, batch) {
  const on = batch?.on ? b.batches.get(batch.on) : null;
  return on && b.isOpenBatch(on) && on.branch ? on.branch : targetOf(b, batch?.repo ?? null).name;
}

function targetHint(ctx, repo) {
  const name = ctx.board().config.has(`target.${repo}`) ? repo : ctx.board().otherRepo(repo);
  return ctx.cmd(`set ${name ? `target.${name}` : 'target'} <branch> --words "<the owner's exact words>"`);
}

export function targetOf(b, repo = null) {
  const branch = b.branchOf(repo);
  return b.landsAtRemote(repo) ? remoteTarget(b, repo) : { remote: null, ref: `refs/heads/${branch}`, name: branch, branch, repo };
}

function noteRemote(ctx, { remote, repo, batch, failed }) {
  const where = repo ?? undefined;
  if (!failed) {
    if (ctx.board().remotes.has(ctx.board().repoKey(repo))) ctx.append([{ do: 'remote.up', repo: where }]);
    return;
  }
  ctx.append([{ do: 'remote.down', repo: where, remote, said: failed, batch }]);
}

// how git ls-remote --exit-code ends when the remote answers and has no such branch
const NO_SUCH_REF = 2;

export function freshTarget(ctx, repoDir, { repo = null, batch } = {}) {
  const b = ctx.board();
  const t = targetOf(b, repo);
  if (!t.remote) return { ...t, tip: revParse(repoDir, t.ref), unfetched: null };
  const f = remoteGit(b, repoDir, ['fetch', '-q', '--no-write-fetch-head', t.remote, `+refs/heads/${t.branch}:${t.ref}`]);
  const failed = f.ok ? null : cut((f.err || f.out).split('\n')[0], 200);
  // a remote that answers and refuses the fetch, such as for a branch it lacks, is no hold
  const asked = failed && !f.timedOut ? remoteGit(b, repoDir, ['ls-remote', '-q', '--exit-code', t.remote, `refs/heads/${t.branch}`]) : null;
  const missing = asked?.code === NO_SUCH_REF;
  noteRemote(ctx, { remote: t.remote, repo, batch, failed: asked?.ok || missing ? null : failed });
  return missing ? { ...t, tip: null, unfetched: null } : { ...t, tip: revParse(repoDir, t.ref), unfetched: failed };
}

export function noTarget(ctx, t, repoDir) {
  const b = ctx.board();
  if (!t.remote) return new Refusal(`the target branch ${t.branch} does not exist in ${repoDir}`, targetHint(ctx, t.repo));
  if (t.unfetched) return new Refusal(`git could not fetch ${t.branch} from ${t.remote}${t.tip ? '' : `, and ${repoDir} has no ${t.name} fetched before`}: ${t.unfetched}`, `do: make ${t.remote} reachable from ${repoDir}, then run the command again`);
  const own = revParse(repoDir, `refs/heads/${t.branch}`) ? t.branch : 'HEAD';
  return new Refusal(`${t.remote} answers and has no branch ${t.branch}`, `do: make it there: git -C ${quote(repoDir)} push ${t.remote} ${own}:refs/heads/${t.branch}, then run the command again; or name another branch with the owner's words: ${targetHint(ctx, t.repo)}`);
}

function fetchTarget(ctx, batch, repoDir) {
  const t = freshTarget(ctx, repoDir, { repo: batch.repo ?? null, batch: batch.id });
  if (!t.unfetched) return t;
  const b = ctx.board();
  const retried = b.engine.on && b.config.get('land.auto') && b.batches.get(batch.id).remote;
  throw new Refusal(`B${batch.no} not landed: git could not fetch ${b.branchOf(batch.repo ?? null)} from ${t.remote}: ${t.unfetched}`, retried ? `do: nothing more: the engine tries ${t.remote} again and lands B${batch.no} when it answers` : `do: make ${t.remote} reachable from ${repoDir}, then ${ctx.cmd(`land B${batch.no}`)}`);
}

function prNext(ctx, batch) {
  return batch.pr
    ? `when it is merged: ${ctx.cmd(`land B${batch.no}`)}; after a squash or a rebase, name the commit that brought it: ${ctx.cmd(`land B${batch.no} --commit <commit>`)}`
    : `next: ${ctx.cmd(`pr B${batch.no} <address>`)}`;
}

function treeOf(dir, ref) {
  return revParse(dir, ref) ? git(dir, ['rev-parse', `${ref}^{tree}`], { allowFail: true }).out : null;
}

function mergedTree(dir, a, b) {
  const r = git(dir, ['merge-tree', '--write-tree', a, b], { allowFail: true });
  return r.code === 0 ? r.out.split('\n')[0].trim() : null;
}

function holds(dir, commit, tip) {
  const tree = mergedTree(dir, commit, tip);
  return !!tree && tree === treeOf(dir, commit);
}

export function landingOnTarget(dir, tip, targetTip) {
  if (tip === targetTip) return tip;
  const chain = git(dir, ['rev-list', '--first-parent', '--ancestry-path', '--reverse', `${tip}..${targetTip}`], { allowFail: true }).out.split('\n').filter(Boolean);
  const first = chain[0] ? commitInfo(dir, chain[0]) : null;
  if (!first) return targetTip;
  return first.parents[0] === tip ? tip : first.hash;
}

function namedCommit(ctx, batch, repoDir, t, named, from) {
  const b = ctx.board();
  const c = revParse(repoDir, named);
  if (!c) throw new Refusal(`B${batch.no} not landed: there is no commit ${named} in ${repoDir}, even after fetching ${t.name}`, `do: name a commit of ${t.name} (git log ${t.name}), then ${ctx.cmd(`land B${batch.no} --commit <commit>`)}`);
  if (!isAncestor(repoDir, c, t.tip)) throw new Refusal(`B${batch.no} not landed: ${short(c)} is not in ${t.name} (fetched at ${short(t.tip)})`, `do: name the commit of ${t.name} that brought B${batch.no}'s change, then ${ctx.cmd(`land B${batch.no} --commit <commit>`)}`);
  const info = commitInfo(repoDir, c);
  const parent = info.parents[0] ?? null;
  const files = git(repoDir, ['diff', '--name-only', from, batch.tip], { allowFail: true }).out.split('\n').filter(Boolean);
  const shown = `${files.slice(0, 5).join(', ')}${files.length > 5 ? ' …' : ''}`;
  if (!holds(repoDir, c, batch.tip)) throw new Refusal(`B${batch.no} not landed: ${short(c)} does not bring B${batch.no}'s change to ${shown || 'its files'}: what it holds there is not what was reported and checked at ${short(batch.tip)}`, `do: when the pull request brought something else, report what it holds again; otherwise name the right commit: ${ctx.cmd(`land B${batch.no} --commit <commit>`)}`);
  if (parent && holds(repoDir, parent, batch.tip)) throw new Refusal(`B${batch.no} not landed: ${short(c)} does not bring B${batch.no}'s change: ${short(parent)} before it holds it already`, `do: name the commit of ${t.name} that brought it, then ${ctx.cmd(`land B${batch.no} --commit <commit>`)}`);
  return c;
}

const SEARCH_MAX = 500;

export function squashFound(repoDir, batch, t) {
  const from = batch.green?.target ?? batch.base;
  if (!batch.tip || !from || !t.tip) return null;
  for (const c of revList(repoDir, ['--first-parent', '--reverse', `${from}..${t.tip}`]).slice(0, SEARCH_MAX)) {
    if (!holds(repoDir, c, batch.tip)) continue;
    const parent = commitInfo(repoDir, c)?.parents[0];
    return parent && holds(repoDir, parent, batch.tip) ? null : c;
  }
  return null;
}

function prHeads(ctx, batch, repoDir, t) {
  const b = ctx.board();
  const heads = [revParse(repoDir, `refs/heads/${batch.branch}`)];
  if (batch.branch) {
    const ref = keepRef(b.loop, `B${batch.no}-pushed`);
    const f = remoteGit(b, repoDir, ['fetch', '-q', '--no-write-fetch-head', t.remote, `+refs/heads/${batch.branch}:${ref}`]);
    if (f.ok) heads.push(revParse(repoDir, ref));
    git(repoDir, ['update-ref', '-d', ref], { allowFail: true });
  }
  return [...new Set(heads.filter(Boolean))];
}

function revList(dir, args) {
  return git(dir, ['rev-list', ...args], { allowFail: true }).out.split('\n').filter(Boolean);
}

function upperTips(b, batch, repoDir) {
  return [...b.batches.values()].filter((x) => x.on === batch.id && x.tip && x.tip !== batch.tip && (x.state === 'landed' || (x.state === 'reported' && x.green?.tip === x.tip)) && revParse(repoDir, x.tip) && isAncestor(repoDir, batch.tip, x.tip)).map((x) => x.tip);
}

function ownAfterReport(repoDir, batch, h, t, uppers = []) {
  const merges = new Set();
  const sidesOut = [...uppers];
  for (const c of revList(repoDir, ['--merges', `${batch.tip}..${h}`])) {
    const info = commitInfo(repoDir, c);
    if (info?.parents.length !== 2) continue;
    const sides = info.parents.filter((p) => (isAncestor(repoDir, p, t.tip) && !isAncestor(repoDir, batch.tip, p)) || uppers.includes(p));
    if (sides.length !== 1 || mergedTree(repoDir, info.parents[0], info.parents[1]) !== treeOf(repoDir, c)) continue;
    merges.add(c);
    sidesOut.push(sides[0]);
  }
  return revList(repoDir, [`${batch.tip}..${h}`, ...sidesOut.map((x) => `^${x}`)]).filter((c) => !merges.has(c));
}

// the tip an approval, or what showed each finding, covers, when all the branch did since is take in the target with no conflict resolved by hand: nobody has anything new to judge
function carriedPass(ctx, batch, dir, tip) {
  const b = ctx.board();
  const from = b.passedAt(batch)?.tip;
  const target = from && tip && from !== tip ? revParse(dir, targetOf(b, batch.repo ?? null).ref) : null;
  if (!target || !revParse(dir, from) || !isAncestor(dir, from, tip)) return undefined;
  return ownAfterReport(dir, { tip: from }, tip, { tip: target }).length ? undefined : from;
}

function rebasedCopy(repoDir, batch, h, t) {
  const listed = git(repoDir, ['cherry', batch.tip, h], { allowFail: true });
  if (!listed.ok) return false;
  const rows = listed.out.split('\n').filter(Boolean).map((l) => ({ same: l[0] === '-', c: l.slice(2).trim() }));
  const first = rows.find((r) => r.same);
  if (!first) return false;
  const onto = commitInfo(repoDir, first.c)?.parents[0];
  if (!onto || !isAncestor(repoDir, onto, t.tip)) return false;
  if (rows.some((r) => !r.same && !isAncestor(repoDir, r.c, onto))) return false;
  return mergedTree(repoDir, onto, batch.tip) === treeOf(repoDir, h);
}

function beyondReport(ctx, batch, repoDir, commit, t, checked) {
  const refuse = (what) => new Refusal(`B${batch.no} not landed: ${what}; the landing check never ran on what ${t.name} holds`, `do: bring what the pull request holds into ${batch.branch} in ${batch.worktree}, report again so the tool checks it, then ${ctx.cmd(`land B${batch.no}`)}`);
  const uppers = upperTips(ctx.board(), batch, repoDir);
  for (const h of prHeads(ctx, batch, repoDir, t)) {
    if (h === batch.tip || holds(repoDir, checked, h)) continue;
    if (!isAncestor(repoDir, h, t.tip) && !holds(repoDir, t.tip, h)) continue;
    if (!isAncestor(repoDir, batch.tip, h) && rebasedCopy(repoDir, batch, h, t)) continue;
    const own = isAncestor(repoDir, batch.tip, h) ? ownAfterReport(repoDir, batch, h, t, uppers).length : revList(repoDir, [`${batch.tip}..${h}`]).length;
    if (own === 0 && isAncestor(repoDir, batch.tip, h)) continue;
    return refuse(`the pull request carries ${own ? plural(own, 'commit') : 'changes'} made after the report, and ${t.name} holds them`);
  }
  if (commit === batch.tip) return null;
  const parent = commitInfo(repoDir, commit)?.parents[0];
  if (parent && [batch.tip, ...uppers].some((x) => mergedTree(repoDir, parent, x) === treeOf(repoDir, commit))) return null;
  return refuse(`${short(commit)} brings more than the reported tip ${short(batch.tip)}`);
}

function takenOut(repoDir, batch, commit, t) {
  if (!isAncestor(repoDir, batch.tip, t.tip) && holds(repoDir, t.tip, batch.tip)) return null;
  const before = commit === batch.tip ? batch.green?.target ?? batch.base : commitInfo(repoDir, commit)?.parents[0];
  if (!before) return null;
  const changed = (a, b, files = []) => git(repoDir, ['diff', '--no-renames', '--name-only', a, b, '--', ...files], { allowFail: true }).out.split('\n').filter(Boolean);
  const files = changed(before, commit);
  if (!files.length) return null;
  let out = null;
  for (const c of revList(repoDir, ['--first-parent', '--reverse', `${commit}..${t.tip}`])) {
    const differ = new Set(changed(before, c, files));
    const back = files.filter((f) => !differ.has(f));
    if (back.length) out ??= { commit: c, files: back };
    else if (out && !changed(commit, c, files).length) out = null;
  }
  return out;
}

function landedRange(b, repoDir, batch, commit, green) {
  const lower = batch.on ? b.batches.get(batch.on) : null;
  const stacked = !!lower && (b.isOpenBatch(lower) || lower.state === 'landed');
  if (green && !holds(repoDir, green.target, batch.tip)) return !stacked || holds(repoDir, green.target, batch.base) ? [green.target, green.commit] : [batch.base, batch.tip];
  if (commit !== batch.tip) return [commitInfo(repoDir, commit).parents[0], commit];
  return [batch.base, commit];
}

// the commits a squash or a rebase of the pull request put on the target in the place of the reported ones, by the cards they serve: the one that completed the
// batch's work, and those right below it that hold nothing but that work; null when the target holds the reported ones
function madeByForge(repoDir, batch, commit) {
  if (isAncestor(repoDir, batch.tip, commit)) return null;
  const whole = treeOf(repoDir, commit);
  let from = commitInfo(repoDir, commit)?.parents[0] ?? null;
  for (let info = from && commitInfo(repoDir, from); info?.parents.length === 1 && !isAncestor(repoDir, from, batch.tip) && mergedTree(repoDir, info.parents[0], batch.tip) === whole; info = commitInfo(repoDir, from)) from = info.parents[0];
  const base = git(repoDir, ['merge-base', batch.tip, commit], { allowFail: true }).out || batch.base;
  if (!from) return null;
  const count = (range) => revList(repoDir, ['--no-merges', range]).length;
  if (count(`${from}..${commit}`) === 1 && count(`${base}..${batch.tip}`) > 1) return Object.fromEntries(batch.active.map((id) => [id, [commit]]));
  return remadeCommits(batch, repoDir, `${base}..${batch.tip}`, `${from}..${commit}`);
}

function landPr(ctx, batch, opts) {
  const lines = [];
  try {
    return landPrSteps(ctx, batch, opts, lines);
  } catch (e) {
    throw withLines(e, lines);
  }
}

function landPrSteps(ctx, batch, { repoDir, auto, named, away }, lines) {
  const target = ctx.board().branchOf(batch.repo ?? null);
  const kept = keptRef(ctx.board(), batch);
  const landSize = ctx.board().config.get('land.size');
  const remade = away ? null : remakeWorktree(ctx, batch, repoDir);
  if (remade) lines.push(remade);
  const dirty = away ? [] : uncommitted(ctx, batch);
  const t = fetchTarget(ctx, batch, repoDir);
  if (!t.tip) throw new Refusal(`B${batch.no} not landed: ${t.remote} has no branch ${target}`, targetHint(ctx, batch.repo ?? null));
  if (away) bringTip(ctx, batch, repoDir, t);
  const green = batch.green && batch.green.tip === batch.tip ? batch.green : null;
  const hold = ctx.board().batchHold(batch);
  if (hold && !named && !isAncestor(repoDir, batch.tip, t.tip)) throw holdRefusal(ctx, batch, hold);
  if (!green && !named && !isAncestor(repoDir, batch.tip, t.tip)) {
    if (away) throw awayRefusal(ctx, batch, away);
    const reported = batch.tip ?? batch.branch;
    const m = mergeChecked(ctx, batch, { repoDir, tip: t.tip, reported, target: t.name });
    if (m.answer) return { ...m.answer, lines: [...lines, ...m.answer.lines] };
    git(repoDir, ['update-ref', kept, m.commit], { allowFail: true });
    backToBranch(batch.worktree, batch.branch);
    ctx.append([{ do: 'batch.green', batch: batch.id, commit: m.commit, target: t.tip, tip: reported, run: m.v.check?.id }]);
    const nb = ctx.board().batches.get(batch.id);
    const lc = checksLine(m.v);
    lines.push(`B${batch.no} green on ${t.name} at ${short(t.tip)} · ${lc}${m.v.probes.total ? ` · probes ${m.v.probes.green}/${m.v.probes.total}` : ''} · nothing moved: it lands when the tool finds its work in ${t.name}`, ...m.lines);
    lines.push(nb.pr ? `in a pull request: ${nb.pr.url}; ${prNext(ctx, nb)}` : `it waits for its pull request: open one into ${target} and record it: ${ctx.cmd(`pr B${batch.no} <address>`)}`);
    return { lines, batch: nb, waits: true };
  }
  const lower = ctx.board().standsOn(batch);
  if (lower) throw new Refusal(`B${batch.no} not landed: it stands on B${lower.no}, which has not landed yet: ${lower.pr ? `${lower.pr.url} is merged` : `B${lower.no}'s pull request is merged`} and B${lower.no} lands first`, ctx.cmd(`land B${lower.no}`));
  let commit = null;
  let how = null;
  if (isAncestor(repoDir, batch.tip, t.tip)) {
    commit = landingOnTarget(repoDir, batch.tip, t.tip);
    how = `its reported tip ${short(batch.tip)} is in ${t.name}`;
  } else if (named) {
    commit = namedCommit(ctx, batch, repoDir, t, named, green?.target ?? batch.base);
    how = `${short(commit)} in ${t.name} brings its change`;
  } else {
    throw new Refusal(`B${batch.no} not landed: ${t.name} at ${short(t.tip)} does not hold its work yet${batch.pr ? ` (${batch.pr.url})` : ''}`, batch.pr ? `do: ${prNext(ctx, batch)}` : ctx.cmd(`pr B${batch.no} <address>`));
  }
  const extra = beyondReport(ctx, batch, repoDir, commit, t, green?.commit ?? commit);
  if (extra) throw extra;
  const out = takenOut(repoDir, batch, commit, t);
  if (out) throw new Refusal(`B${batch.no} not landed: ${short(commit)} brought its work into ${t.name}, and ${short(out.commit)} took it out again (${out.files.slice(0, 5).join(', ')}${out.files.length > 5 ? ' …' : ''}): ${t.name} does not hold it`, `do: when the work is still wanted, bring it into ${t.name} again; when it was taken out on purpose, ${ctx.cmd(`cancel B${batch.no} --why "…"`)}`);
  let checked = green?.commit ?? null;
  let v = green ? greenAtCommit(ctx, batch, green.commit) ?? { check: null, probes: { total: 0, green: 0 } } : null;
  const greenHere = green && revParse(repoDir, green.commit) ? green : null;
  const greenTree = greenHere ? treeOf(repoDir, green.commit) : green ? mergedTree(repoDir, green.target, batch.tip) : null;
  if (!green || treeOf(repoDir, commit) !== greenTree) {
    if (away) v = checkApart(ctx, batch, repoDir, commit, lines);
    else {
      const wt = batch.worktree;
      refuseDirty(ctx, batch);
      const co = git(wt, ['checkout', '-q', '--detach', commit], { allowFail: true });
      if (!co.ok) throw new Refusal(`B${batch.no} not landed: git could not check out ${short(commit)} in ${wt}: ${cut(co.err.split('\n')[0], 200)}`, `do: make ${wt} clean (commit or remove what is there), then ${ctx.cmd(`land B${batch.no}`)}`);
      v = verifyLanding(ctx, batch, wt);
      backToBranch(wt, batch.branch);
    }
    if (v.held) return { lines: [...lines, `B${batch.no} waits: ${heldText(v, t.name)}; the check runs again at the next landing`, ...saidOf(v)], batch: ctx.board().batches.get(batch.id), back: false };
    if (v.red) {
      ctx.append([{ do: 'batch.fail', batch: batch.id, kind: v.red.kind, detail: v.red.detail ?? v.red.text, run: v.red.run.id, unmended: v.red.unmended, commit }]);
      const out = [...lines, `B${batch.no} back to you: ${t.name} holds its work at ${short(commit)}, ${green ? 'on a target that moved since the check' : 'merged before the tool checked it'}, and there ${v.red.text}: fix it on your branch, commit, report again`];
      if (v.red.run.tail) out.push(cutTail(v.red.run.tail, 1500));
      if (v.red.run.no) out.push(`full output: ${ctx.cmd(`log R${v.red.run.no}`)}`);
      return { lines: out, batch: ctx.board().batches.get(batch.id), back: true };
    }
    checked = null;
    lines.push(green ? `${t.name} moved since the check: checked again on ${short(commit)}, where its work is` : `${t.name} held its work before the tool checked it: checked on ${short(commit)}, where its work is`);
  }
  const back = cameBack(ctx, batch, lines);
  if (back) return back;
  const [from, to] = landedRange(ctx.board(), repoDir, batch, commit, greenHere);
  const prot = withMarkers(protection(repoDir, from, to, landSize, protectRules(ctx.board().config)), conflictMarkers(repoDir, from, to), batch);
  const res = finishGreen(ctx, batch, { commit, checked, v, auto, repoDir, prot, dirty, away, commits: madeByForge(repoDir, batch, commit), changed: filesIn(repoDir, [[from, to]]) });
  res.lines.splice(1, 0, `found in ${t.name}: ${how}`);
  res.lines.push(...stackedLines(ctx, batch));
  return { ...res, lines: [...lines, ...res.lines] };
}

function landedApart(ctx, lower) {
  const repoDir = ctx.repoDir(lower.repo ?? null, { quiet: true });
  return !!repoDir && !!lower.tip && !!lower.landed?.commit && !!revParse(repoDir, lower.tip) && !isAncestor(repoDir, lower.tip, lower.landed.commit);
}

function rebaseLine(ctx, upper, lower) {
  const t = targetOf(ctx.board(), upper.repo ?? null);
  const from = upper.onTip ?? lower.tip;
  return `git fetch ${t.remote}, then git rebase --onto ${t.name} ${from} ${upper.branch ?? '<its branch>'}, which keeps only its own commits, then git push --force-with-lease ${t.remote} ${upper.branch ?? '<its branch>'}`;
}

export function mergeInLine(ctx, upper, lower) {
  const b = ctx.board();
  const t = targetOf(b, upper.repo ?? null);
  const onPr = upper.pr ? `: when the forge did not point ${upper.pr.url} at ${b.branchOf(upper.repo ?? null)} by itself, point it there and record it: ${ctx.cmd(`pr B${upper.no} ${upper.pr.url} --base ${b.branchOf(upper.repo ?? null)}`)}` : '';
  if (landedApart(ctx, lower)) return `B${upper.no} stood on B${lower.no}, which landed at ${short(lower.landed.commit)} as new commits (a squash or a rebase), so B${lower.no}'s own commits on ${upper.branch ?? 'its branch'} are not in ${t.name}: never merge ${t.name} in, rebase instead: ${rebaseLine(ctx, upper, lower)}; report again: the tool takes the report only when its change against ${t.name} is its own; its pull request now goes into ${b.branchOf(upper.repo ?? null)}${onPr}`;
  return `B${upper.no} stood on B${lower.no}, which landed at ${short(lower.landed.commit)}: merge ${t.name} into ${upper.branch ?? 'its branch'} (git fetch ${t.remote}, then git merge ${t.name}), commit, report again; its pull request now goes into ${b.branchOf(upper.repo ?? null)}${onPr}`;
}

function stackOnReport(ctx, batch, wt, tip) {
  const b = ctx.board();
  const lower = batch.on ? b.batches.get(batch.on) : null;
  if (!lower || !tip) return {};
  if (b.isOpenBatch(lower) && lower.tip) {
    if (isAncestor(wt, lower.tip, tip)) return { onTip: lower.tip !== batch.onTip ? lower.tip : undefined };
    const again = batch.onTip && batch.onTip !== lower.tip;
    throw new Refusal(`B${batch.no} not taken: it stands on B${lower.no}, and its branch does not hold B${lower.no}'s reported tip ${short(lower.tip)}${again ? `: B${lower.no} was reported again since this batch stood on it at ${short(batch.onTip)}` : ''}`, `do: merge B${lower.no}'s branch into yours (git merge ${lower.branch}), commit, then ${ctx.retry()}`);
  }
  if (lower.state !== 'landed' || !batch.onTip) return {};
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (!repoDir) return {};
  const t = freshTarget(ctx, repoDir, { repo: batch.repo ?? null, batch: batch.id });
  if (!t.tip || !revParse(wt, batch.onTip)) return {};
  const below = new Set(revList(wt, [batch.onTip, `^${t.tip}`, ...(lower.base ? [`^${lower.base}`] : [])]));
  const carried = revList(wt, [tip, `^${t.tip}`]).filter((c) => below.has(c));
  if (carried.length) throw new Refusal(`B${batch.no} not taken: its change against ${t.name} is not only its own: it carries ${plural(carried.length, 'commit')} of B${lower.no} (${carried.slice(0, 3).map(short).join(' ')}${carried.length > 3 ? ' …' : ''}) that ${t.name} does not hold, since B${lower.no} landed there as new commits at ${short(lower.landed.commit)}; through this pull request they would bring B${lower.no}'s work back as it was before it landed`, `do: ${rebaseLine(ctx, batch, lower)}; then ${ctx.retry()}`);
  if (batch.base && !isAncestor(wt, batch.base, tip)) {
    const base = git(wt, ['merge-base', tip, t.tip], { allowFail: true }).out.trim();
    return base ? { base } : {};
  }
  return {};
}

function sendUppersBack(ctx, lower) {
  const b = ctx.board();
  const lines = [];
  for (const x of b.openBatches().filter((y) => y.on === lower.id && y.onTip && y.onTip !== lower.tip)) {
    if (x.state === 'reported') {
      ctx.append([{ do: 'batch.fail', batch: x.id, kind: 'below', commit: lower.tip, detail: `B${lower.no}, which it stands on, was reported again at ${short(lower.tip)}: merge ${lower.branch} into ${x.branch}, commit, report again` }]);
      lines.push(`B${x.no} stood on B${lower.no} at ${short(x.onTip)} and goes back to its worker: it merges ${lower.branch} at ${short(lower.tip)} into ${x.branch} and reports again`);
    } else lines.push(`B${x.no} stands on B${lower.no} at ${short(x.onTip)}, an older state: its worker merges ${lower.branch} into ${x.branch} before it reports`);
  }
  return lines;
}

function stackedLines(ctx, batch) {
  const b = ctx.board();
  const landed = b.batches.get(batch.id);
  if (!landed?.landed) return [];
  const uppers = b.openBatches().filter((x) => x.on === batch.id && (x.result ?? 'merge') === 'merge');
  const apart = landedApart(ctx, landed);
  const lines = uppers.map((x) => mergeInLine(ctx, x, landed));
  for (const x of uppers.filter((y) => apart && y.state === 'reported')) {
    ctx.append([{ do: 'batch.fail', batch: x.id, kind: 'below', commit: landed.landed.commit, detail: `B${landed.no}, which it stood on, landed at ${short(landed.landed.commit)} as new commits (a squash or a rebase): rebase, never merge: ${rebaseLine(ctx, x, landed)}; report again` }]);
    lines.push(`B${x.no} goes back to its worker: its pull request would bring B${landed.no}'s commits from before the squash, so it is rebased and reported again before it can be merged`);
  }
  return lines;
}

export function recordPr(ctx, batch, url, base = null) {
  const b = ctx.board();
  if (!deliversPr(b, batch.repo ?? null)) throw new Refusal(`this board lands its work itself (deliver ${b.config.deliverOf(batch.repo ?? null)}): there is no pull request to record`, ctx.cmd(`land B${batch.no}`));
  refuseFreed(ctx, batch);
  if (batch.state !== 'reported') throw new Refusal(`B${batch.no} is ${batch.state}: only a reported batch that is green on the target waits for a pull request`, ctx.cmd(`show B${batch.no}`));
  if (!batch.green || batch.green.tip !== batch.tip) throw new Refusal(`B${batch.no} has no green check on ${remoteTarget(b, batch.repo ?? null).name} at its reported tip yet`, ctx.cmd(`land B${batch.no}`));
  if (!url || /\s/.test(url)) throw new Refusal('a pull request is recorded by its address: one word, no spaces', ctx.cmd(`pr B${batch.no} <address>`));
  refuseOrphan(ctx, batch, 'not recorded');
  const on = b.standsOn(batch);
  const into = base ?? (on && !on.landed ? on.branch : b.branchOf(batch.repo ?? null));
  const allowed = [b.branchOf(batch.repo ?? null), ...(on && !on.landed && on.branch ? [on.branch] : [])];
  if (!allowed.includes(into)) {
    throw new Refusal(`B${batch.no} not recorded: its pull request goes into ${into}, and work lands only in ${b.branchOf(batch.repo ?? null)}${on ? ` or, while B${on.no} waits for its own, in ${on.branch}, which it stands on` : ''}`, `do: point the pull request at ${allowed.join(' or ')} on the forge, then ${ctx.cmd(`pr B${batch.no} ${url} --base ${allowed[allowed.length - 1]}`)}`);
  }
  ctx.append([{ do: 'batch.pr', batch: batch.id, url, base: into }]);
  const nb = ctx.board().batches.get(batch.id);
  const hold = b.batchHold(nb);
  return [`B${batch.no} in a pull request: ${url}${into === b.branchOf(batch.repo ?? null) ? '' : ` into ${into}`} · cards ${cardsNos(b.cardsOf(nb.active))}`, hold ? `do not merge it yet: card ${hold.card.no} is held by Q${hold.question.no}` : prNext(ctx, nb)];
}

export function closedPr(ctx, batch, why) {
  const b = ctx.board();
  if (!deliversPr(b, batch.repo ?? null)) throw new Refusal(`this board lands its work itself (deliver ${b.config.deliverOf(batch.repo ?? null)}): there is no pull request to close`, ctx.cmd(`show B${batch.no}`));
  if (batch.state !== 'reported' || !batch.pr) throw new Refusal(`B${batch.no} has no pull request recorded`, ctx.cmd(`show B${batch.no}`));
  ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'closed', detail: `${batch.pr.url}: ${why}` }]);
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (repoDir) dropKeptRef(repoDir, b.loop, `B${batch.no}`);
  return [`B${batch.no} back to you: its pull request ${batch.pr.url} was closed: ${why}`, `fix what that asks, commit, report again; a new pull request is recorded after the batch is green again`];
}

function landHereBatch(ctx, batch, { repoDir, auto }) {
  const tc = ctx.targetCheckout(batch.repo ?? null);
  const dirty = dirtyFiles(tc, [ctx.rec], { tracked: true });
  if (dirty.length) {
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: 'busy', detail: cut(`uncommitted changes: ${dirty.join(', ')}`, 300) }]);
    return {
      lines: [`B${batch.no} not landed: ${tc} has uncommitted changes in ${dirty.slice(0, 8).join(', ')}${dirty.length > 8 ? ' …' : ''}; when they are committed or put aside: ${ctx.cmd(`land B${batch.no}`)}`],
      batch: ctx.board().batches.get(batch.id),
      busy: true,
    };
  }
  const commit = head(tc);
  const repo = batch.repo ?? null;
  const t = ctx.board().deliversPush(repo) ? fetchTarget(ctx, batch, repoDir) : null;
  const again = ctx.cmd(`land B${batch.no}`);
  if (t && !t.tip) throw noTarget(ctx, t, repoDir);
  if (t && !isAncestor(tc, t.tip, commit)) throw new Refusal(`B${batch.no} not landed: ${tc} does not hold what ${t.name} holds`, `do: git -C ${quote(tc)} merge ${t.name}, then ${again}`);
  const foreign = t ? foreignBack(ctx, batch, repoDir, tc, commit, t) : null;
  if (foreign) return foreign;
  const own = batch.base ? ownRanges(ctx.board(), batch, tc, commit) : [];
  const markers = own.flatMap(([from, to]) => conflictMarkers(tc, from, to));
  if (markers.length && !ctx.board().markersCleared(batch, markers)) return markersBack(ctx, batch, null, markers, 'nothing was reset (the work is in place)');
  const v = verifyLanding(ctx, batch, tc);
  if (v.held) return { lines: [`B${batch.no} waits: ${heldText(v, ctx.board().branchOf(batch.repo ?? null))}; the check runs again at the next landing`, ...saidOf(v)], batch: ctx.board().batches.get(batch.id), back: false };
  if (v.red) {
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: v.red.kind, detail: v.red.detail ?? v.red.text, run: v.red.run.id, unmended: v.red.unmended }]);
    const lines = [];
    if (v.red.run.tail) lines.push(cutTail(v.red.run.tail, 1500));
    // the answer comes last: a check's output can print another batch's commands
    lines.push(`B${batch.no} back to you: ${v.red.text}; nothing was reset (the work is in place)`);
    return { lines, batch: ctx.board().batches.get(batch.id), back: true };
  }
  const prot = withMarkers(rangesProtection(tc, own, ctx.board().config.get('land.size'), protectRules(ctx.board().config)), markers, batch);
  const back = cameBack(ctx, batch);
  if (back) return back;
  if (t) {
    noteLanding(ctx, [batch], [{ do: 'batch.landing', batch: batch.id, commit, from: t.tip }]);
    const move = moveTarget(ctx, repoDir, commit, t.tip, repo, batch.id);
    if (move.moved) throw new Refusal(`B${batch.no} not landed: ${t.name} moved while it was checked`, `do: git -C ${quote(tc)} merge ${t.name}, then ${again}`);
    if (!move.ok) throw notPushed(ctx, repo, move, `B${batch.no} not landed`, again);
  }
  const res = finishGreen(ctx, batch, { commit, v, auto, repoDir, prot, changed: batch.base ? filesIn(tc, own) : null });
  return { ...res, lines: [...res.lines, ...afterPush(ctx, repoDir, commit, repo)] };
}

// work landed or reverted by other batches in the target's checkout since this batch's base is theirs; another batch worked in place leaves no commit of its own to tell apart
function ownRanges(b, batch, dir, commit) {
  const line = firstParents(dir, batch.base, commit);
  if (!line?.length) return [[batch.base, commit]];
  const theirs = new Set();
  for (const x of b.batches.values()) {
    if (x.id === batch.id || x.here) continue;
    for (const c of [x.landed?.commit, x.landed?.checked, x.reverted?.commit, x.reverted?.checked]) if (c) theirs.add(c);
    if (x.landed?.commit && x.base && x.landed.commit === x.tip) (firstParents(dir, x.base, x.tip) ?? []).forEach((h) => theirs.add(h));
  }
  const oldest = [...line].reverse();
  if (!oldest.some((h) => theirs.has(h))) return [[batch.base, commit]];
  const ranges = [];
  let open = null;
  oldest.forEach((h, i) => {
    if (theirs.has(h)) open = null;
    else if (open) open[1] = h;
    else ranges.push((open = [i ? oldest[i - 1] : batch.base, h]));
  });
  return ranges;
}

function rangesProtection(dir, ranges, maxSize, rules) {
  const items = new Set();
  let lines = 0;
  for (const [from, to] of ranges) {
    const p = protection(dir, from, to, maxSize, rules);
    p.items.forEach((x) => items.add(x));
    lines += p.lines;
  }
  return { items: [...items], lines };
}

// a card of a board with no code is finished by its report where it was worked: nothing merges, nothing lands, and no lines go into the review debt
function finishOwn(ctx, batch, { auto }) {
  const v = verifyLanding(ctx, batch, batch.worktree ?? ctx.root);
  if (v.held) return { lines: [`B${batch.no} waits: ${v.held.text ?? `${v.held.name} not run, ${notRunWhy(v.held.run)} (R${v.held.run.no})`}; it runs again at the next report`, ...saidOf(v)], batch: ctx.board().batches.get(batch.id), back: false };
  if (v.red) {
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: v.red.kind, detail: v.red.detail ?? v.red.text, run: v.red.run.id, unmended: v.red.unmended }]);
    // the answer comes last: a check's output can print another batch's commands
    return { lines: [...(v.red.run.tail ? [cutTail(v.red.run.tail, 1500)] : []), `B${batch.no} back to you: ${v.red.text}`], batch: ctx.board().batches.get(batch.id), back: true };
  }
  const back = cameBack(ctx, batch);
  if (back) return back;
  const b = ctx.board();
  ctx.append([{ do: 'batch.land', batch: batch.id, commit: null, run: v.check?.id, auto: !!auto, protect: ownChecks(b, batch), lines: 0, req: b.batchRequirement(batch), result: 'report' }], undefined, { check: (now) => refuseFreed(ctx, batch, now) });
  releaseBatchEnvironment(ctx, batch);
  const lines = settleTwins(ctx, batch, null, v.twins);
  leaveMended(ctx);
  const nb = ctx.board().batches.get(batch.id);
  const runs = v.checks?.length || v.probes.total ? ` · ${checksLine(v)}${v.probes.total ? ` · probes ${v.probes.green}/${v.probes.total}` : ''}` : '';
  lines.unshift(`B${batch.no} finished by its report in ${nb.worktree}: nothing lands${runs} · ${doneLine(ctx, nb)}`);
  return { lines, batch: nb, landed: true };
}

function landPlain(ctx, batch, { auto }) {
  const v = verifyLanding(ctx, batch, ctx.root);
  if (v.held) return { lines: [`B${batch.no} waits: ${heldText(v, ctx.board().branchOf(batch.repo ?? null))}; the check runs again at the next landing`, ...saidOf(v)], batch: ctx.board().batches.get(batch.id), back: false };
  if (v.red) {
    ctx.append([{ do: 'batch.fail', batch: batch.id, kind: v.red.kind, detail: v.red.detail ?? v.red.text, run: v.red.run.id, unmended: v.red.unmended }]);
    // the answer comes last: a check's output can print another batch's commands
    return { lines: [...(v.red.run.tail ? [cutTail(v.red.run.tail, 1500)] : []), `B${batch.no} back to you: ${v.red.text}`], batch: ctx.board().batches.get(batch.id), back: true };
  }
  return cameBack(ctx, batch) ?? finishGreen(ctx, batch, { commit: null, v, auto, repoDir: null, prot: { items: [], lines: 0 } });
}

// Where work that lies in the target checkout begins, when its landing goes to the remote: a commit below that which the remote lacks is somebody's own, and so may be
// all but one of several when nobody said where the work begins.
function ownFrom(ctx, repoDir, tc, { repo, cards, base, since }) {
  const t = freshTarget(ctx, repoDir, { repo });
  if (t.unfetched || !t.tip) throw noTarget(ctx, t, repoDir);
  const not = `card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} not landed`;
  refuseLacking(ctx, repoDir, t, not);
  const tip = head(tc);
  if (!isAncestor(tc, t.tip, tip)) throw new Refusal(`${not}: ${tc} does not hold what ${t.name} holds`, `do: git -C ${quote(tc)} merge ${t.name}, then run the command again`);
  if (since) {
    const below = carriedBelow(tc, tip, [base], t.tip);
    if (!below.length) return base;
    throw new Refusal(`${not}: ${tc} holds ${plural(below.length, 'commit')} below ${short(base)} that ${t.name} lacks, and the push would take ${below.length > 1 ? 'them' : 'it'} along: ${commitsNamed(tc, below)}`, `do: keep ${below.length > 1 ? 'them' : 'it'} on a branch apart and off this one: git -C ${quote(tc)} branch <name> ${short(below[0])}, then git -C ${quote(tc)} rebase --onto ${t.name} ${short(below[0])}, then ${ctx.cmd(`land ${cardsNos(cards)} --here --since ${t.name}`)}`);
  }
  const alone = carriedBelow(tc, tip, [tip], t.tip);
  if (alone.length > 1) throw new Refusal(`${not}: ${tc} holds ${alone.length} commits ${t.name} lacks, and nobody said which of them are this work: ${commitsNamed(tc, alone)}`, `do: name the commit its first one stands on: ${ctx.cmd(`land ${cardsNos(cards)} --here --since <commit>`)}; when all of them are this work, that is ${t.name}`);
  return base && isAncestor(tc, base, t.tip) ? base : t.tip;
}

export function landHere(ctx, cards, { since } = {}) {
  for (const l of recordReached(ctx, cards)) ctx.out(l);
  const b = ctx.board();
  cards = cards.map((c) => b.cards.get(c.id) ?? c);
  refuseKept(ctx, cards, { here: true });
  for (const c of cards) {
    const col = b.column(c);
    if (notWorked(b, c)) throw new Refusal(notWorked(b, c), c.for === 'owner' ? ctx.cmd(`tick ${c.no} --words "…"`) : ctx.cmd(cutForm(b, c.no, '<a task cut from it>')));
    if (col === 'ideas') throw new Refusal(`card ${c.no} waits in ${col}: only accepted cards are worked`, acceptCmd(ctx, [c]));
    if (col !== 'ready') throw new Refusal(`card ${c.no} is ${col}, not ready`, ctx.cmd(`show ${c.no}`));
    refuseBlocked(ctx, c, b.blockers(c).filter((x) => x.kind === 'reached'));
    if ((c.result ?? 'merge') !== 'merge') throw new Refusal(`card ${c.no}'s result is ${c.result}: work already on ${b.branchOf(c.repo ?? null)} is merged, so it cannot be attached to it`, ctx.cmd(`show ${c.no}`));
    const held = b.blockers(c).filter((x) => x.kind === 'question');
    if (held.length) throw new Refusal(`card ${c.no} is held by ${held.map((x) => `Q${x.question.no}`).join(', ')}: it waits for the answer`, ctx.cmd(`show Q${held[0].question.no}`));
    const changed = b.blockers(c).filter((x) => x.kind === 'requirement');
    if (changed.length) throw new Refusal(`card ${c.no} is held by ${changed.map((x) => blockerText(x)).join(', ')}: it waits until the owner agrees it again`, ctx.cmd(`show ${changed[0].card.no}`));
  }
  const repo = cards[0].repo ?? null;
  const lack = ctx.lacks(cards);
  if (lack.length) throw new Refusal(`this machine cannot reach ${lack.join(', ')}: card${cards.length > 1 ? 's' : ''} ${cardsNos(cards)} ${cards.length > 1 ? 'are' : 'is'} not landed here`, `do: land ${cards.length > 1 ? 'them' : 'it'} on a machine that reaches ${lack.join(' and ')}; when this one does, say so: ${ctx.cmd(`reach ${lack.join(' ')}`)}`);
  const repoDir = ctx.repoDir(repo, { quiet: true });
  let base = null;
  let tc = ctx.root;
  if (repoDir) {
    tc = ctx.targetCheckout(repo);
    if (since) {
      base = revParse(tc, since);
      if (!base) throw new Refusal(`no commit ${since}`, ctx.retry());
    } else {
      const landed = [...b.batches.values()].filter((x) => x.landed?.commit && b.sameRepo(x.repo, repo)).sort((x, y) => y.landed.n - x.landed.n)[0];
      base = landed?.landed.commit ?? b.init?.commit ?? null;
    }
    if (b.deliversPush(repo)) base = ownFrom(ctx, repoDir, tc, { repo, cards, base, since });
  }
  const [ev] = ctx.append([{ do: 'batch.open', ...takerHere(ctx), no: NEXT, cards: cards.map((c) => c.id), worker: ctx.who.by === 'owner' ? ctx.who.caller : ctx.who.by, repo: repo ?? undefined, branch: repoDir ? b.branchOf(repo) : null, base, worktree: tc, here: true }]);
  const tip = repoDir ? head(tc) : null;
  const rep = {};
  for (const c of cards) rep[c.id] = { state: 'done', note: undefined, proof: undefined };
  const commits = repoDir ? commitsByCard(ctx, ctx.board().batches.get(ev.id), tc, tip, rep, []) : null;
  ctx.append([{ do: 'batch.report', batch: ev.id, tip, cards: rep, commits: commits ?? undefined }]);
  const batch = ctx.board().batches.get(ev.id);
  if (ctx.board().needsReview(batch)) return { lines: [`B${batch.no} opened in place over ${short(base)}..${short(tip)}: waits for a review (${ctx.cmd(`review B${batch.no}`)})`], batch };
  return land(ctx, batch, { auto: false });
}

// a probe that a revert brings back stays retired when the batch that registered it is reverted too
function standsAfterRevert(b, batch, p) {
  return !p.batch || (p.batch !== batch.id && b.batches.get(p.batch)?.state !== 'reverted');
}

// the newest standing twin of a chain guards the card alone: an older probe it replaced stays retired
function newerStanding(b, batch, p) {
  const newer = p.retired?.twin ? b.probes.get(p.retired.twin) : null;
  return newer && standsAfterRevert(b, batch, newer) ? newer : null;
}

// without a commit the target does not move
function revertInRecord(ctx, batch, why, repoDir) {
  const release = repoDir ? landLock(ctx, repoDir) : null;
  const lines = [];
  try {
    if (repoDir) lines.push(...recoverLanding(ctx, repoDir, batch.repo ?? null));
    const b = ctx.board();
    const undo = undoTwins(ctx, batch);
    const reading = readingAgainKeys(b);
    ctx.append([{ do: 'batch.revert', batch: batch.id, commit: null, why }, ...undo.events]);
    lines.push(`B${batch.no} reverted in the record${b.broughtNothing(batch) ? ', since it brought no commit of its own' : ''}; ${backText(ctx, batch)}`);
    lines.push(...undo.lines, ...revertedChanges(ctx, batch, reading));
    return lines;
  } finally {
    release?.();
  }
}

// a batch of another machine has no number here
function landedBy(b, { landed }) {
  const own = b.batches.get(landed.batch);
  if (own) return `B${own.no}`;
  const by = b.past?.writer(landed.batch);
  return `a batch of ${by ? `${by.person} on ${by.machine}` : 'another machine'}${landed.commit ? ` at ${short(landed.commit)}` : ''}`;
}

// after a revert: a card that landed again with a batch that stands stays landed
function backText(ctx, batch) {
  const b = ctx.board();
  const [stay, back] = [true, false].map((x) => b.cardsOf(batch.active).filter((c) => !!c.landed === x));
  return [...(back.length || !stay.length ? [`cards ${cardsNos(back)} back in Ready`] : []), ...stay.map((c) => `card ${c.no} stays landed by ${landedBy(b, c)}`)].join(' · ');
}

function undoTwins(ctx, batch) {
  const b = ctx.board();
  const events = [];
  const lines = [];
  const undone = new Set();
  const unwind = (replacer, old) => {
    const key = `${replacer.id} ${old.id}`;
    if (undone.has(key)) return;
    undone.add(key);
    unwindReplacement(b, batch, replacer, old, events, lines);
  };
  for (const t of b.probes.values()) {
    if (t.batch !== batch.id || !t.replaces) continue;
    const old = b.probes.get(t.replaces);
    if (!old || old.retired?.twin !== t.id) {
      if (!t.retired) lines.push(`P${t.no} stays on guard: the probe it replaced was retired without it`);
      continue;
    }
    if (!t.retired || t.retired.mended) events.push({ do: 'probe.retire', probe: t.id, why: `B${batch.no} was reverted` });
    unwind(t, old);
  }
  // what a reverted fix had mended shows its defect again
  for (const p of b.probes.values()) {
    if (p.retired?.mended !== batch.id || (p.batch === batch.id && p.replaces)) continue;
    events.push({ do: 'probe.unretire', probe: p.id, why: `B${batch.no} was reverted` });
  }
  return { events, lines };
}

function unwindReplacement(b, batch, replacer, old, events, lines) {
  let twin = replacer;
  let back = old;
  for (;;) {
    const newer = newerStanding(b, batch, twin);
    if (newer) {
      lines.push(`P${back.no} stays retired: its twin P${twin.no} was replaced by P${newer.no}, which stands`);
      break;
    }
    if (standsAfterRevert(b, batch, back)) {
      events.push({ do: 'probe.unretire', probe: back.id, why: `B${batch.no} was reverted` });
      lines.push(`P${back.no} guards card ${b.cards.get(back.card)?.no} again: its twin P${twin.no} is retired`);
      break;
    }
    lines.push(`P${back.no} stays retired: B${b.batches.get(back.batch)?.no} was reverted too; its twin P${twin.no} is retired`);
    const older = back.replaces ? b.probes.get(back.replaces) : null;
    if (!older || older.retired?.twin !== back.id) break;
    twin = back;
    back = older;
  }
}

// git's own message for a revert of the landing, unless the one who reverts gives one by the repository's rules
function recordRevert(ctx, repoDir, batch, { commit, checked, why, how }) {
  const undo = undoTwins(ctx, batch);
  const reading = readingAgainKeys(ctx.board());
  ctx.append([{ do: 'batch.revert', batch: batch.id, commit, checked, depth: depthOf(repoDir, commit) ?? undefined, why: why ?? undefined }, ...undo.events]);
  return [`B${batch.no} reverted at ${short(commit)} · ${how} · ${backText(ctx, batch)}`, ...undo.lines, ...revertedChanges(ctx, batch, reading)];
}

function revertMessage(dir, batch, given) {
  if (given && given.trim()) return given.trim();
  const subject = git(dir, ['log', '-1', '--format=%s', batch.landed.commit], { allowFail: true }).out.trim();
  return `Revert "${subject}"\n\nThis reverts commit ${batch.landed.commit}.`;
}

export function revert(ctx, batch, why, { named = null, message = null } = {}) {
  const b = ctx.board();
  if (batch.state !== 'landed') throw new Refusal(`B${batch.no} is ${batch.state}, not landed`, ctx.cmd(`show B${batch.no}`));
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (!repoDir || !batch.landed.commit || b.broughtNothing(batch)) return revertInRecord(ctx, batch, why, repoDir);
  if (deliversPr(b, batch.repo ?? null) && !batch.here) return revertPr(ctx, batch, why, repoDir, named, message);
  if (named) throw new Refusal(`--commit names where a revert made for a pull request was found; B${batch.no} is reverted by the tool itself`, ctx.retry('', { drop: ['commit'] }));
  const release = landLock(ctx, repoDir);
  const lines = [];
  let wt = null;
  try {
    try {
      lines.push(...recoverLanding(ctx, repoDir, batch.repo ?? null));
      batch = ctx.board().batches.get(batch.id);
      if (batch.state === 'reverted') return lines;
      why ??= batch.reverting?.why;
      refuseMixedRevert(ctx, batch, repoDir);
      const t = b.deliversPush(batch.repo ?? null) ? freshTarget(ctx, repoDir, { repo: batch.repo ?? null }) : null;
      if (t?.unfetched) throw new Refusal(`B${batch.no} not reverted: git could not fetch ${t.branch} from ${t.remote}: ${t.unfetched}`, `do: make ${t.remote} reachable from ${repoDir}, then run the revert again`);
      if (t && !t.tip) throw noTarget(ctx, t, repoDir);
      const tip = t ? t.tip : revParse(repoDir, targetRef(b, batch.repo ?? null));
      wt = landingPlace(ctx, repoDir, `${b.loop}-B${batch.no}-revert`);
      recordCheckout(repoDir, wt, true);
      git(repoDir, ['worktree', 'add', '-q', '--detach', wt, tip]);
      const info = commitInfo(wt, batch.landed.commit);
      const from = batch.landed.from && revParse(wt, batch.landed.from) ? batch.landed.from : null;
      // a squashed or rebased landing has no merge to revert: its change, from where it started, is taken back as one
      const back = from && info.parents.length < 2 ? git(wt, ['-c', 'user.name=minions', '-c', 'user.email=minions@localhost', 'commit-tree', `${from}^{tree}`, '-p', batch.landed.commit, '-m', 'undo'], { allowFail: true }).out : null;
      const args = back ? ['cherry-pick', '--no-commit', back] : info.parents.length > 1 ? ['revert', '--no-commit', '-m', '1', batch.landed.commit] : ['revert', '--no-commit', `${batch.base}..${batch.landed.commit}`];
      const r = git(wt, args, { allowFail: true });
      if (!r.ok) {
        git(wt, [back ? 'cherry-pick' : 'revert', '--abort'], { allowFail: true });
        throw new Refusal(`git could not revert B${batch.no}: ${cut(r.err.split('\n')[0], 200)}`, `do: merge ${b.branchOf(batch.repo ?? null)} into what conflicts, or ask the owner how to take B${batch.no} back`);
      }
      git(wt, ['commit', '-q', '-m', revertMessage(wt, batch, message)]);
      const commit = head(wt);
      const v = verifyLanding(ctx, batch, wt, { skipOwn: true });
      if (v.held) throw new Refusal(`B${batch.no} not reverted: ${heldText(v, b.branchOf(batch.repo ?? null))}`, `do: run the revert again once the check runs`);
      if (v.red) throw new Refusal(`B${batch.no} not reverted: ${v.red.text} on the revert; ${b.branchOf(batch.repo ?? null)} was not touched`, `do: look at the output (${ctx.cmd(`log R${v.red.run.no}`)}), then decide what to file`);
      // the record knows the revert before its push, so one whose answer never came is found again by its commit
      if (t) ctx.append([{ do: 'batch.reverting', batch: batch.id, commit, why, run: v.check?.id }]);
      const move = moveTarget(ctx, repoDir, commit, tip, batch.repo ?? null);
      if (t && !move.ok && !move.lost) ctx.append([{ do: 'batch.unreverting', batch: batch.id, why: `its push onto ${t.branch} did not go through` }]);
      if (move.lost || move.refused) throw notPushed(ctx, batch.repo ?? null, move, `B${batch.no} not reverted`, 'run the revert again');
      if (!move.ok) throw new Refusal(`B${batch.no} not reverted: ${move.moved ? `${b.branchOf(batch.repo ?? null)} moved meanwhile` : `uncommitted changes in ${move.checkout} overlap the revert`}`, `do: ${move.moved ? 'run the revert again' : 'commit or put aside those changes, then run the revert again'}`);
      const how = v.check ? `${v.check.check} ${v.check.exit === 0 ? 'green' : 'red, known'} (R${v.check.no})` : 'no landing check';
      lines.push(...recordRevert(ctx, repoDir, batch, { commit, why, how }), ...afterPush(ctx, repoDir, commit, batch.repo ?? null));
      return lines;
    } finally {
      if (wt) lines.push(...endLandingFolder(ctx, repoDir, wt));
    }
  } catch (e) {
    throw withLines(e, lines);
  } finally {
    release();
  }
}

// without a landing commit of its own, what the batch brought can only be told from the rest of the target by the commits the record says are its own
function refuseMixedRevert(ctx, batch, repoDir) {
  const b = ctx.board();
  if (batch.here || !batch.tip || !batch.base || batch.landed.from || broughtAt(repoDir, batch, batch.landed.commit)) return;
  const others = batch.tip === batch.landed.commit ? (changesIn(ctx, repoDir, batch.base, batch.tip) ?? []).filter((c) => !servesBatch(b, batch, c)) : null;
  if (others && !others.length) return;
  const name = b.branchOf(batch.repo ?? null);
  throw new Refusal(`B${batch.no} not reverted: its commits were on ${name} before it landed, and the tool cannot tell them apart from ${others ? `${short(others[0].hash)} ${cut(others[0].subject, 60)}` : 'what came after them'}`, `do: ask the owner which commits of ${short(batch.base)}..${short(batch.tip)} to take back`);
}

function revertedChange(ctx, repoDir, batch) {
  if (batch.landed.from && revParse(repoDir, batch.landed.from)) return { from: batch.landed.from, to: batch.landed.commit };
  const info = commitInfo(repoDir, batch.landed.commit);
  const own = info?.parents.length > 1 && ctx.board().findLabel(parseLabel(info.trailers['Minions-Batch'] ?? '')) === batch && info.trailers['Minions-Loop'] === ctx.board().loop;
  if (own) return { from: info.parents[0], to: info.hash };
  const tip = batch.tip && revParse(repoDir, batch.tip);
  if (tip) {
    const from = git(repoDir, ['merge-base', tip, batch.green?.target ?? batch.base], { allowFail: true }).out;
    if (from) return { from, to: tip };
  }
  return info?.parents.length > 1 ? { from: info.parents[0], to: info.hash } : null;
}

function revertNext(ctx, batch) {
  return `when it is merged: ${ctx.cmd(`revert B${batch.no}`)}; after a squash or a rebase, name the commit that brought it: ${ctx.cmd(`revert B${batch.no} --commit <commit>`)}`;
}

function findRevert(ctx, batch, repoDir, t, named) {
  const b = ctx.board();
  const w = batch.reverting;
  let commit = null;
  let how = null;
  if (isAncestor(repoDir, w.commit, t.tip)) {
    commit = landingOnTarget(repoDir, w.commit, t.tip);
    how = `the revert ${short(w.commit)} is in ${t.name}`;
  } else if (named) {
    const c = revParse(repoDir, named);
    if (!c || !isAncestor(repoDir, c, t.tip)) throw new Refusal(`B${batch.no} not reverted yet: ${c ? `${short(c)} is not in ${t.name} (fetched at ${short(t.tip)})` : `there is no commit ${named} in ${repoDir}`}`, `do: name the commit of ${t.name} that brought the revert of B${batch.no}, then ${ctx.cmd(`revert B${batch.no} --commit <commit>`)}`);
    if (!holds(repoDir, c, w.commit)) throw new Refusal(`B${batch.no} not reverted yet: ${short(c)} does not hold its revert ${short(w.commit)}`, `do: name the commit of ${t.name} that brought it, then ${ctx.cmd(`revert B${batch.no} --commit <commit>`)}`);
    commit = c;
    how = `${short(c)} in ${t.name} brings the revert`;
  } else {
    throw new Refusal(`B${batch.no} not reverted yet: ${t.name} at ${short(t.tip)} does not hold its revert ${short(w.commit)} (branch ${w.branch})`, `do: push ${w.branch} and open a pull request into ${b.branchOf(batch.repo ?? null)}; ${revertNext(ctx, batch)}; when its pull request was closed: ${ctx.cmd(`revert B${batch.no} --closed --why "…"`)}`);
  }
  const lines = recordRevert(ctx, repoDir, batch, { commit, checked: commit === w.commit ? undefined : w.commit, why: w.why, how: `found in ${t.name}: ${how}` });
  const dropped = !w.branch || checkoutOf(repoDir, w.branch) ? null : dropBranch(repoDir, w.branch, { loop: ctx.board().loop, name: `B${batch.no}-revert` });
  if (dropped?.state === 'stays') lines.push(staysText(dropped));
  return lines;
}


export function closedRevert(ctx, batch, why) {
  const w = batch.reverting;
  if (!w) throw new Refusal(`B${batch.no} has no revert waiting for a pull request`, ctx.cmd(`show B${batch.no}`));
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  const t = repoDir ? freshTarget(ctx, repoDir, { repo: batch.repo ?? null }) : null;
  if (t?.tip && revParse(repoDir, w.commit) && isAncestor(repoDir, w.commit, t.tip)) throw new Refusal(`B${batch.no}'s revert is not forgotten: ${t.name} holds its revert ${short(w.commit)}`, ctx.cmd(`revert B${batch.no}`));
  ctx.append([{ do: 'batch.unreverting', batch: batch.id, why }]);
  const lines = [`B${batch.no}'s revert is forgotten: ${why} · cards ${cardsNos(ctx.board().cardsOf(batch.active))} stay landed; to make it again: ${ctx.cmd(`revert B${batch.no} --why "…"`)}`];
  if (repoDir && w.branch && revParse(repoDir, `refs/heads/${w.branch}`)) {
    const dropped = dropBranch(repoDir, w.branch, { loop: ctx.board().loop, name: `B${batch.no}-revert` });
    if (dropped.kept) lines.push(`the branch ${w.branch}: ${keptText(dropped.kept)}`);
    if (dropped.state === 'stays') lines.push(`${staysText(dropped)}: delete it before the revert is made again`);
  }
  return lines;
}

function revertPr(ctx, batch, why, repoDir, named, message = null) {
  const b = ctx.board();
  const t = freshTarget(ctx, repoDir, { repo: batch.repo ?? null });
  const again = ctx.cmd(`revert B${batch.no} --why "…"`);
  if (t.unfetched) throw new Refusal(`B${batch.no} not reverted: git could not fetch ${b.branchOf(batch.repo ?? null)} from ${t.remote}: ${t.unfetched}`, `do: make ${t.remote} reachable from ${repoDir}, then ${batch.reverting ? ctx.cmd(`revert B${batch.no}`) : again}`);
  if (!t.tip) throw noTarget(ctx, t, repoDir);
  if (batch.reverting && (batch.reverting.branch || isAncestor(repoDir, batch.reverting.commit, t.tip))) return findRevert(ctx, batch, repoDir, t, named);
  if (named) throw new Refusal(`B${batch.no} has no revert made yet: --commit names where one was found`, ctx.retry('', { drop: ['commit'] }));
  if (!isAncestor(repoDir, batch.landed.commit, t.tip)) throw new Refusal(`B${batch.no} not reverted: ${t.name} at ${short(t.tip)} no longer holds its landing ${short(batch.landed.commit)}`, `do: ask the owner how to take B${batch.no} back`);
  const change = revertedChange(ctx, repoDir, batch);
  if (!change) throw new Refusal(`B${batch.no} not reverted: its reported tip ${short(batch.tip)} is gone from ${repoDir}, so the tool cannot tell its change apart from what ${short(batch.landed.commit)} holds`, `do: ask the owner how to take B${batch.no} back`);
  const branch = branchName(b, batch.repo ?? null, workName(b.cards.get(batch.cards[0]), 'revert-'), repoDir);
  const release = landLock(ctx, repoDir);
  const lines = recoverLanding(ctx, repoDir, batch.repo ?? null);
  try {
    const wt = landingPlace(ctx, repoDir, `${b.loop}-B${batch.no}-revert`);
    let made = false;
    let keep = false;
    recordCheckout(repoDir, wt, true);
    try {
      git(repoDir, ['worktree', 'add', '-q', '-b', branch, wt, t.tip]);
      made = true;
      const undo = git(repoDir, ['-c', 'user.name=minions', '-c', 'user.email=minions@localhost', 'commit-tree', `${change.from}^{tree}`, '-p', change.to, '-m', `undo B${batch.no}`]).out;
      const r = git(wt, ['cherry-pick', '--no-commit', undo], { allowFail: true });
      if (!r.ok) {
        git(wt, ['cherry-pick', '--abort'], { allowFail: true });
        throw new Refusal(`git could not revert B${batch.no} on ${t.name}: ${cut((r.err || r.out).split('\n')[0], 200)}`, `do: ask the owner how to take B${batch.no} back`);
      }
      const c = git(wt, ['commit', '-q', '-m', revertMessage(wt, batch, message)], { allowFail: true });
      if (!c.ok) throw new Refusal(`B${batch.no} not reverted: ${t.name} at ${short(t.tip)} holds none of its change any more`, `do: ask the owner how to take B${batch.no} back`);
      const commit = head(wt);
      const v = verifyLanding(ctx, batch, wt, { skipOwn: true });
      if (v.held) throw new Refusal(`B${batch.no} not reverted: ${heldText(v, t.name)}; nothing was kept`, `do: run the revert again once the check runs`);
      if (v.red) throw new Refusal(`B${batch.no} not reverted: ${v.red.text} on the revert; nothing was kept`, `do: look at the output (${ctx.cmd(`log R${v.red.run.no}`)}), then decide what to file`);
      ctx.append([{ do: 'batch.reverting', batch: batch.id, commit, branch, why, run: v.check?.id }]);
      keep = true;
      const runText = v.check ? `${v.check.check} ${v.check.exit === 0 ? 'green' : 'red, known'} (R${v.check.no})` : 'no landing check';
      const nb = ctx.board().batches.get(batch.id);
      lines.push(
        `B${batch.no} revert made at ${short(commit)} on branch ${branch}, on ${t.name} at ${short(t.tip)} · ${runText} · nothing moved: cards ${cardsNos(b.cardsOf(batch.active))} stay landed until ${t.name} holds the revert`,
        `it waits for its pull request: push ${branch} and open one into ${b.branchOf(batch.repo ?? null)}; ${revertNext(ctx, nb)}`,
      );
      return lines;
    } finally {
      const dirs = dirsOf(wt);
      removeFolderContainers(dirs);
      const removed = made ? removeWorktree(ctx, repoDir, wt) : null;
      try { fs.rmSync(wt, { recursive: true, force: true }); } catch {}
      git(repoDir, ['worktree', 'prune'], { allowFail: true });
      if (made && !keep) git(repoDir, ['branch', '-D', branch], { allowFail: true });
      const stays = fs.existsSync(wt);
      if (stays) lines.push(removed ?? `the checkout ${wt} stays on the disk`);
      else recordCheckout(repoDir, wt, false);
      if (!stays || !removed) lines.push(...containerLines(dirs, wt));
    }
  } catch (e) {
    throw withLines(e, lines);
  } finally {
    release();
  }
}

export function takeover(ctx, batch, { worker, model, why, hand = false, carrier }) {
  const b = ctx.board();
  carrier = carrierArg(ctx, carrier);
  if (carrier && !hand) throw new Refusal('--carrier names who carries a batch by hand: a plain takeover gives it to the engine', ctx.retry('--hand'));
  refuseFreed(ctx, batch);
  if (!b.isOpenBatch(batch)) throw new Refusal(`B${batch.no} is ${batch.state}: there is nothing to take over`, ctx.cmd(`show B${batch.no}`));
  const held = b.cardsOf(batch.active);
  const notOurs = held.filter((c) => notToWorker(c));
  if (notOurs.length) throw new Refusal(`card${notOurs.length > 1 ? 's' : ''} ${cardsNos(notOurs)} of B${batch.no} ${notOurs.length > 1 ? 'are' : 'is'} no work for a worker (a requirement, or the owner's own task): no worker takes ${notOurs.length > 1 ? 'them' : 'it'} over`, ctx.cmd(`cancel B${batch.no} --why "…"`));
  const lack = ctx.lacks(held);
  if (lack.length) throw new Refusal(`this machine cannot reach ${lack.join(', ')}, which B${batch.no} needs: no worker takes it over here`, `do: take it over on a machine that reaches ${lack.join(' and ')}; when this one does, say so: ${ctx.cmd(`reach ${lack.join(' ')}`)}`);
  const limit = b.config.get('takeovers');
  if (batch.takeovers.length >= limit) throw new Refusal(`B${batch.no} was taken over ${plural(batch.takeovers.length, 'time')}, the most the owner allows (takeovers ${limit}): it waits for the lead, who cancels it, and only the owner raises takeovers`, ctx.cmd(`cancel B${batch.no} --why "…"`));
  const w = worker ?? `w${batch.no}-${batch.workers.length + 1}`;
  refuseOwnerName(ctx, w, 'worker', ctx.retry(`--worker w${batch.no}-${batch.workers.length + 1}`, { drop: ['worker'] }));
  if (batch.workers.includes(w)) throw new Refusal(`${w} worked B${batch.no} already: name a fresh worker`, ctx.retry(`--worker w${batch.no}-${batch.workers.length + 1}`, { drop: ['worker'] }));
  if (workGone(ctx, batch)) throw new Refusal(`B${batch.no} cannot be taken over: ${workGoneText(batch)}; cancel it, and its cards go back to Ready to start again from ${targetOf(b, batch.repo ?? null).name}`, workGoneMove(ctx, batch));
  const repoDir = !batch.here && !batch.own && batch.worktree && batch.branch ? ctx.repoDir(batch.repo ?? null, { quiet: true }) : null;
  const remade = repoDir && !ctx.awayBatch(batch) ? remakeWorktree(ctx, batch, repoDir, { not: 'not taken over', again: ctx.retry() }) : null;
  ctx.append([{ do: 'batch.takeover', batch: batch.id, worker: w, model: model ?? undefined, why, hand: hand || undefined, carrier: carrier ?? undefined }]);
  const nb = ctx.board();
  const x = nb.batches.get(batch.id);
  const head = `B${x.no} taken over by ${w} · cards ${cardsNos(b.cardsOf(x.active))} · ${waitsForCheckout(x) ? "waits for its worker's checkout" : x.worktree}`;
  const told = (lines) => (remade ? [lines[0], remade, ...lines.slice(1)] : lines);
  if (nb.engine.on && !hand) {
    return told([head, `${engineStartsText(ctx, `worker ${w}`)}: raise no agent for it yourself; to have a helper this session raises carry it, take it over with --hand instead`]);
  }
  return told(spawnLines(ctx, {
    head, model, cards: b.cardsOf(x.active), role: 'worker', lbl: `B${x.no}`, dir: x.worktree,
    prompt: raisePrompt(ctx, x),
  }));
}

// stopped before the copy is read: a write after that read would be lost
// not the agent that makes this call: a worker that reports a batch left with no card cancels it from its own process
// the pid of another writer's agent means nothing on this machine: only this writer's agents are stopped
function stopAgentsOn(ctx, batch, why) {
  const self = String(ctx.env.MINIONS_AGENT ?? '');
  const mine = writerId(ctx.root);
  const running = [...ctx.board().agents.values()].filter((a) => a.ref === batch.id && a.state === 'running' && `${splitId(a.id)[0]}-A${a.first}` !== self);
  const here = running.filter((a) => splitId(a.id)[0] === mine);
  const working = here.filter((a) => lingeringThreadOf(ctx, a));
  const stopped = here.filter((a) => !working.includes(a));
  for (const a of stopped) stopAgentTree(ctx, a, why);
  if (stopped.length) reconcileAgents(ctx);
  return { stopped, working, elsewhere: running.filter((a) => splitId(a.id)[0] !== mine) };
}

function machineOfWriter(root, writer) {
  return readBoard(root).machineOf(writer) ?? 'another machine';
}

export function cancel(ctx, batch, why) {
  const b = ctx.board();
  const kept = stillHolds(b, batch);
  if (!kept) refuseFreed(ctx, batch);
  if (!kept && !b.isOpenBatch(batch)) throw new Refusal(`B${batch.no} is ${batch.state}: there is nothing to cancel`, ctx.cmd(`show B${batch.no}`));
  const stood = b.standingFindings(batch);
  ctx.append([{ do: 'batch.cancel', batch: batch.id, why }]);
  haltRuns(ctx, batch.id);
  const listed = listStranded(ctx, stood, `B${batch.no} was cancelled, and no card holds it`);
  const { stopped, working, elsewhere } = stopAgentsOn(ctx, batch, `B${batch.no} was cancelled${why ? `: ${why}` : ''}`);
  releaseBatchEnvironment(ctx, batch);
  dropScopeRefs(b, batch, ctx.repoDir(batch.repo ?? null, { quiet: true }));
  if (batch.busy) {
    const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
    if (repoDir) dropKeptRef(repoDir, b.loop, `B${batch.no}`);
  }
  const lines = [`B${batch.no} cancelled: cards ${cardsNos(b.cardsOf(batch.active).filter((c) => !kept || c.batch === batch.id))} back in Ready`, ...listed];
  for (const a of stopped) lines.push(`${b.label(a)} stopped: it worked on B${batch.no}, which is cancelled`);
  for (const a of working) lines.push(`${b.label(a)} is not stopped: it worked on B${batch.no}, which is cancelled; its run in T3 has ended, but its thread still works, and Minions cannot stop a T3 thread: stop its thread in T3; ${b.label(a)} ends when the thread does`);
  for (const a of elsewhere) lines.push(`${b.label(a)} is not stopped here: it worked on B${batch.no}, which is cancelled, and still runs on ${machineOfWriter(ctx.root, splitId(a.id)[0])}`);
  for (const x of b.openBatches().filter((y) => y.on === batch.id)) lines.push(`B${x.no} stands on B${batch.no} and holds its work: it cannot be reported, recorded or landed now; ${ctx.cmd(`cancel B${x.no} --why "B${batch.no}, which it stood on, was cancelled"`)} sends its cards back to Ready to start again from ${targetOf(b, batch.repo ?? null).name}`);
  const taken = b.cardsOf(batch.active).filter((c) => b.engine.on && b.inEngineTags(c));
  if (taken.length && !why?.startsWith(NO_CHECKOUT)) lines.push(`the engine is on and will take card${taken.length > 1 ? 's' : ''} ${cardsNos(taken)} again at once, since ${taken.length > 1 ? 'their tags are' : 'its tags are'} on its list: to keep ${taken.length > 1 ? 'them' : 'it'} out of its reach, put ${taken.length > 1 ? 'them' : 'it'} away, which takes his words: ${ctx.cmd(`defer ${cardsNos(taken)} --why "…" --words "<his exact words>"`)}`);
  if (isUnmade(ctx, batch)) dropUnmade(ctx, batch, ctx.repoDir(batch.repo ?? null, { quiet: true }));
  else if (!batch.here && batch.worktree) {
    const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
    const dirty = uncommitted(ctx, batch);
    if (working.length) {
      lines.push(`the worktree ${batch.worktree}${batch.branch ? ` and the branch ${batch.branch} stay` : ' stays'}: B${batch.no} still has ${working.map((a) => b.label(a)).join(' and ')} at work; after that, ${ctx.cmd('tidy')} clears what it left`);
    } else if (dirty.length) {
      const count = repoDir ? commitsBeyondBase(repoDir, batch) : 0;
      const holds = [count > 0 ? plural(count, 'commit') : null, `uncommitted changes in ${filesShown(dirty)}`].filter(Boolean).join(' and ');
      lines.push(`the worktree ${batch.worktree}${batch.branch ? ` and the branch ${batch.branch} stay: they hold` : ' stays: it holds'} ${holds}`);
    } else if (repoDir && (batch.branch || fs.existsSync(batch.worktree))) {
      const dir = fs.existsSync(batch.worktree) ? batch.worktree : null;
      const line = retiredLine(batch, retireCheckout(ctx, batch, repoDir, dir));
      if (line) lines.push(line);
    }
  }
  return lines;
}

function carrierArg(ctx, carrier) {
  if (carrier == null) return null;
  const text = typeof carrier === 'string' ? carrier.trim() : '';
  if (!text) throw new UsageError('--carrier names the thread or the label of whoever carries the batch', ctx.retry('--carrier <thread id or label>', { drop: ['carrier'] }));
  return text;
}

// the agent the engine started on the batch that makes this call, known by what the engine set in its environment
function engineAgentHere(ctx, batch) {
  const self = String(ctx.env.MINIONS_AGENT ?? '');
  if (!self) return null;
  return [...ctx.board().agents.values()].find((a) => a.ref === batch.id && a.by === 'engine' && `${splitId(a.id)[0]}-A${a.first}` === self) ?? null;
}

// An agent the engine started on a batch that someone else carries by hand, and that hands in no work and no done card, found that worker there: the batch stays with its carrier.
function standsDown(ctx, batch, cards, keepsWork) {
  if (!batch.carrier || keepsWork || Object.values(cards).some((r) => r.state === 'done')) return null;
  const agent = engineAgentHere(ctx, batch);
  if (!agent) return null;
  return { agent, note: Object.values(cards).find((r) => r.state === 'stuck')?.note ?? null };
}

// A batch handed out by hand with no carrier named gets one from its worker's first sign: the checkout it takes, or its first report.
function firstSign(ctx, batch) {
  if (!batch || batch.carrier || !handHolder(ctx.board(), batch) || engineAgentHere(ctx, batch)) return null;
  return batch.worker;
}
