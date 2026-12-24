import { offText } from './live.mjs';
import { cardMark } from './shown.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { NEXT, writerId, loopFile, makeRecord, lookThere } from './store.mjs';
import { isPresent } from './trial.mjs';
import { elsewhereText, freedLines, freeing, holdersOf, sameHolders, takerHere } from './freeing.mjs';
import { machineName } from './machine.mjs';
import { LOCAL_IGNORES } from './ownfolder.mjs';
import { notMetJson, notMetText, itemsMet, itemsText, namesCheck } from './outcomes.mjs';
import { REC, isRecord, boardInForce } from './root.mjs';
import { git, currentBranch, head, topLevel, revParse } from './git.mjs';
import { nameLeadThread, leadThread } from './watch.mjs';
import { rewordable, takenOver, waitsKept, meanwhileKept, keptActs, endOf, stillWaiting, stillOpen, askedAnew } from './instead.mjs';
import { parseValue, REPO_NAME, whenText } from './config.mjs';
import { homeOf } from './record/door.mjs';
import { keyAct } from './owneracts.mjs';
import { clearsGround, ruleOfWords } from './flags.mjs';
import { readySettings } from './ready.mjs';
import { localText, sendsItself } from './sync.mjs';
import { readParts } from './parts.mjs';
import { parseCards, parseCriteria, parseCriterion, emptyCriterion, criterionText, readJsonInput, splitTokens, selectCards, refuseDropped } from './input.mjs';
import { registerProbe, probeRunOf, unrunText, runWaitingProbes, pendingProbes, runsInContainer, probeCheckout, runProbe, showsFault, cannotLook } from './probes.mjs';
import { refuseCommand } from './faultshown.mjs';
import { worktreePattern, worktreePath, removeWorktree, targetOf, refuseBlocked, freshTarget } from './batches.mjs';
import { lackLines, landedRepos } from './landedthere.mjs';
import { listStranded } from './reviews.mjs';
import { workGone, workGoneText, workGoneMove } from './moves.mjs';
import { CONTAINER_WAITS, probeContainer } from './runs.mjs';
import { parseLabel, compareNos, KINDS as NUMBERED } from './ids.mjs';
import { farParts, knownBoards, boardsNamed, readBoard } from './boards.mjs';
import { PLAIN_HOW, QUESTION_HOW, plainProblem, ownerSample } from './plain.mjs';
import { readQuestion, FILE_FORM } from './question-form.mjs';
import { fieldGivenTwice } from './verdictform.mjs';
import { clockMs } from './clock.mjs';
import { PARTS_HOW, partsProblem, partsEvent, splitOption, askCommand } from './asked.mjs';
import { refsArg, refsEdit, refuseRepeats } from './refs.mjs';
import { tagsArg, tagArg, byFamily, sortTags } from './tags.mjs';
import { findingWorkTags } from './proposals.mjs';
import { hasSeries } from './inplace.mjs';
import { PLAN_CHANGES_LOOK, PLAN_LOOK } from './lookplan.mjs';
import { DIFFICULTIES, PICK_ROLES, parsePick, pickText } from './agents.mjs';
import { aboutFinished, aboutOf, answerArgs, cardsAbout, cardsHeld, leftToDo, namesNothing, ruleGrounds, saidOrShown, thingsOf, thingsText, unreadWords, wentOnWith } from './about.mjs';
import { namedOn } from './ending.mjs';
import { decisionLine, laterTarget, showTag, untaggedNote, endedRuleLines } from './views.mjs';
import { untilText, tomorrow, parseUntil, refuseSelfWait, waitingFor, behind } from './later.mjs';
import { parseActs, runOptionAct, actText, actDoing, alreadyHeld } from './optacts.mjs';
import { namedGroups, checkGroup, groupVerdicts, waitText as namedWaitText, quotedNames, ofCard } from './named.mjs';
import { changedSinceAgreed, agreedRequirement, carriedText, blockerText, byRank, agreedText, OWN_TESTS, ownTested, changeCards, readsAgain, FIX_PRIORITY, endingText, newCriteria, partOn, partBase } from './state.mjs';
import { earlierOf, namedBeforeChange, renameText } from './rewording.mjs';
import { proposeChange, waitsAsProposal, touchOf, countsText, staleLine, replayArgv, partsText, changesOfCard, travelState, travelsWith, forceRule, lackText, inChange, addPart, partLines, forceText, writtenOn, ontoSet, refuseMeeting, rewritePart, tellReadAgain, readingAgainKeys, rewriteLines, holdIfOpen, refuseOpenNew, readyToAgree, refuseReplaced, refuseReplacedInPart, refuseSameRule } from './changes.mjs';
import { criteriaBack } from './criteria.mjs';
import { accountLines } from './account.mjs';
import { bareMatter, changesProduct, unbacked, unbackedText, mendLines, unagreedChanges, reasons, exempt, isMatter, resultAfter, matterNames, matterRule, ideaStep, requirementsNamed, HELD, markDoorStart, filesMatters, keepsMatter, repoNameOf, nameProduct, NO_PRODUCT, criteriaNamed, criterionNo, productLine } from './door.mjs';
import { leaves, sameText, textOf } from './rebase.mjs';
import { Refusal, UsageError, hasWords, ensureDir, randomBase36, readJson, writeJson, cut, quote, realpath, samePath, plural, sha256File, localDay, short, runLabel } from './util.mjs';
import { parseWindow } from './windows.mjs';
import { removedRunnerLine, SWITCH } from './runners.mjs';
import { sweepT3Checkouts } from './t3checkouts.mjs';
import { refuseUnsent, itemStageText } from './owed.mjs';
import { readingCmd, recordWords, refuseReading, refuseUnread, stillUnread, wordsToRead } from './spoken.mjs';
import { readDraft, recordDraft, strangerStreak, siftChange } from './sift.mjs';
import { followEdits, followLine } from './relink.mjs';
import { takeBrings, refuseCardText, bringsEdit, asNamed, namesToo, unnamedLine, shapeCmd, namesOnly } from './bring.mjs';

export const CLASSES = ['routine', 'standard', 'critical'];
export const KINDS = ['task', 'defect', 'idea', 'requirement'];
export const KINDS_TEXT = 'task, defect, idea or requirement';

export function cmdInit(ctx) {
  const a = ctx.args;
  const goal = a.pos[0];
  if (!goal) throw new UsageError('init needs the goal', `${ctx.m} init "<goal in the owner's words>" --words "<the owner's exact words>"`);
  ctx.requireOwner('init');
  const root = realpath(a.get('root') ? path.resolve(ctx.cwd, a.get('root')) : ctx.cwd);
  const inForce = boardInForce(root);
  if (inForce) {
    throw new Refusal(
      `${root} is in a working copy of a repository that has its board already: the board in force here is ${inForce}; nothing is written`,
      `do: work on that board from here as it is; for a throwaway board, make a repository of its own in a temporary folder (git init <folder>) and name that folder in every command: ${ctx.m} init "<goal>" --words "<the owner's exact words>" --root <folder>`,
    );
  }
  if (isRecord(root)) throw new Refusal(`a record exists at ${path.join(root, REC)}`, ctx.cmd('next'));
  if (a.bool('shared') && a.bool('local')) throw new Refusal('--shared and --local contradict each other; nothing is written', ctx.retry());
  const mode = a.get('mode');
  if (mode != null && parseValue('mode', mode).error) throw new Refusal(parseValue('mode', mode).error, ctx.retry());
  const checks = [];
  for (const c of a.all('check')) {
    const i = String(c).indexOf('=');
    if (i <= 0) throw new Refusal(`--check takes name=command, got ${c}`, ctx.retry());
    checks.push([c.slice(0, i).trim(), c.slice(i + 1).trim()]);
  }
  const top = topLevel(root);
  const remote = top ? git(top, ['remote'], { allowFail: true }).out.split('\n').find(Boolean) ?? null : null;
  if (a.bool('shared') && remote && samePath(root, top)) {
    throw new Refusal(
      `${root} is the top of a repository that has the remote ${remote}: a board there works on that repository, and a board never becomes shared inside a code repository; nothing is written`,
      `do: start a shared board in the Workspace topic of its product (a folder such as Topics/<product> in the workspace repository) and point it at this repository with ${ctx.m} repo add <name> ${top}; or start a local board here, without --shared`,
    );
  }
  const unsaid = !a.bool('shared') && !a.bool('local') && !!remote;
  const ownRepo = unsaid && samePath(root, top);
  const byRemote = unsaid && !ownRepo;
  const shared = a.bool('shared') || byRemote;
  const ready = top ? readySettings(git(top, ['remote', 'get-url', 'origin'], { allowFail: true }).out) : null;
  const target = a.get('target') ?? (top ? currentBranch(top) : 'main');
  const commit = top ? head(top) : null;
  const rec = path.join(root, REC);
  ensureDir(path.join(rec, 'local', 'inbox'));
  const kept = makeRecord(root, ctx.env);
  fs.writeFileSync(path.join(rec, '.gitignore'), shared ? `local/\n/${kept}/\n` : LOCAL_IGNORES);
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  ctx.root = root;
  writerId(root);
  const loop = randomBase36(6);
  // a board at the top of a repository works on that repository; anywhere else the owner names the product himself
  const product = top && samePath(root, top) ? repoNameOf(top) : null;
  if (product) writeJson(ctx.local('repos.json'), { [product]: top });
  const evs = [{ do: 'init', goal, target, mode: shared ? 'shared' : 'local', loop, commit, standing: true }];
  if (product) evs.push({ do: 'config', key: 'product', value: product });
  if (mode) evs.push({ do: 'config', key: 'mode', value: mode });
  for (const [name, cmd] of checks) evs.push({ do: 'config', key: `checks.${name}.cmd`, value: cmd });
  for (const [key, value] of Object.entries(ready ?? {})) evs.push({ do: 'config', key, value });
  ctx.append(evs);
  if (shared) fs.writeFileSync(loopFile(root), loop + '\n');
  const thread = ctx.env.T3CODE_THREAD_ID || null;
  if (thread) nameLeadThread(ctx, thread);
  const b = ctx.board();
  const cfg = b.config;
  ctx.out(`record at ${rec} (${shared ? 'shared' : 'local'}) · loop ${loop}`);
  ctx.out(`goal: ${cut(goal, 120)}`);
  if (!product) ctx.out(`${NO_PRODUCT}: a card is filed with words of its own and finished by its report; to change a product, name its repository: ${ctx.cmd('repo add <name> <its folder>')}, then ${nameProduct(ctx)}`);
  else ctx.out(productLine(ctx, `, the repository it lies in, ${top}`));
  ctx.out(thread ? `lead thread: ${thread}, the T3 thread of this session, which leads the board: the hub sends it each event of the watch, what waits for the lead among them` : `no lead thread: this session runs in no T3 thread, so the watch's events reach no session until the one that leads the board sets its own (${ctx.cmd('watch thread here')})`);
  ctx.out(`target ${target ?? 'none'}${top ? '' : ' (for named repositories: this folder is in none)'} · mode ${cfg.get('mode')} (routine ${cfg.get('review.routine')}, standard ${cfg.get('review.standard')}, critical ${cfg.get('review.critical')})`);
  const checkList = cfg.checks().map((c) => `${c.name} (${whenText(cfg.gateWhen(c.name))})`).join(', ') || 'none';
  ctx.out(`checks ${checkList} · land.auto ${cfg.get('land.auto')} · rounds ${cfg.get('rounds')} · attempts ${cfg.get('attempts')} · wip ${cfg.get('wip')}`);
  if (ready) ctx.out(`ready scripts of this repository's host set: ${Object.keys(ready).join(', ')}`);
  if (byRemote) ctx.out(`shared because ${top} has the remote ${remote}: a board whose record stays on this machine alone is started with --local; if ${top} is a code repository the board changes, remove ${rec} and start it again with --local, or start it in a workspace`);
  if (ownRepo) ctx.out(`local, though ${top} has the remote ${remote}: a board at the top of a repository works on that repository, and a board never becomes shared inside a code repository; a shared board lies in the Workspace topic of its product (a folder such as Topics/<product> in the workspace repository), started there with ${ctx.m} init and pointed at this repository with ${ctx.m} repo add <name> ${top}`);
  if (!shared) ctx.out(localText(ctx));
  if (shared) ctx.out(`other clones read this board from its record line after their first sync, which travels through ${top ?? 'the repository this folder is in'}: that is a repository the board does not work on, such as a workspace, never a code repository it changes (point the board at those with ${ctx.m} repo add <name> <folder>); commit ${rec} there once${kept === 'record' ? ' and push it' : `, allow the push (${ctx.m} set sync.push true --words "…") and run ${ctx.m} sync`}`);
  if (shared && kept === 'record') ctx.out(sendsItself(ctx, top ?? 'the repository this folder is in', lookThere(root)));
  if (!cfg.landCheck()) ctx.out(`no landing check: work will land unverified by a machine (${ctx.m} set checks.fast.cmd "<command>" --words "<the owner\'s exact words>")`);
  ctx.next(ctx.cmd(product ? 'add "<what the product does>" --kind requirement --c "<criterion>" --plain "…"' : 'add "<title>" --c "<criterion>" --plain "…"'));
}

// the settings of a record of event files, which a board that sends each act at once has no use for
const GONE_WITH_SHARING = ['sync.push', 'sync.keep'];

export function setConfig(ctx, key, raw, extra = {}) {
  const b = ctx.board();
  if (GONE_WITH_SHARING.includes(key) && isPresent(ctx.root)) throw new Refusal(`there is no ${key} on this board: ${key === 'sync.push' ? 'the owner\'s words that share a board are the leave to send its record, and every act is sent when it is made' : 'nothing of a run is sent to another machine'}; nothing is recorded`, ctx.cmd('config'));
  const p = parseValue(key, raw);
  if (p.error) throw new Refusal(p.error, ctx.cmd('config'));
  const old = b.config.get(key);
  // a board that holds an agreed requirement keeps the rule that work stands under one, and only his words take its product away or give it another
  const unlocks = key === 'product' && old != null && p.value !== old && [...b.cards.values()].some((c) => !c.mark && agreedRequirement(c));
  const signed = keyAct(key) === 'owner' || unlocks;
  if (signed) ctx.requireOwner('setting', `setting ${key}`);
  const written = ctx.append([{ do: 'config', key, value: p.value, ...extra }]);
  ctx.out(`${key} = ${Array.isArray(p.value) ? p.value.join(' ') : (p.value ?? '(none)')}${old != null && JSON.stringify(old) !== JSON.stringify(p.value) ? ` (was ${Array.isArray(old) ? old.join(' ') : old})` : ''}${isPresent(ctx.root) ? ` · kept by ${homeOf(key)}` : ''}`);
  if (key === 'product' && p.value && !ctx.repoDir(p.value, { quiet: true })) ctx.out(`no folder of ${p.value} is recorded on this machine, so none of its cards is worked here: ${ctx.cmd(`repo add ${p.value} <its folder>`)}`);
  if (signed) sayRule(ctx, ctx.args.get('words'));
  return written;
}

function sayRule(ctx, words) {
  const b = ctx.board();
  const rule = ruleOfWords(b, words);
  if (rule) ctx.out(`on his words of rule ${b.label(rule.id)}`);
}

function engineTagNotes(ctx, cards) {
  const b = ctx.board();
  const list = b.engineTags() ?? [];
  const agent = !!ctx.agentHere();
  return cards.filter((c) => c.tags.length && !c.finding && !b.inEngineTags(c)).map((c) => {
    const head = `the engine will not take card ${c.no}: none of its tags (${c.tags.join(' ')}) is on the engine's list (${list.join(' ') || 'none'}).`;
    if (agent) return `${head} The engine's list is the owner's, and nothing of yours waits for it`;
    return `${head} To put ${c.tags[0]} on the list: ${ctx.cmd(`set engine.tags ${quote([...list, c.tags[0]].join(' '))} --words "<the owner's exact words>"`)}`;
  });
}

export function cmdSet(ctx) {
  const [key, ...rest] = ctx.args.pos;
  if (!key || !rest.length) throw new UsageError('set needs a key and a value', `${ctx.m} set <key> <value>`);
  setConfig(ctx, key, rest.join(' '));
  if (key !== 'deliver' && !/^deliver\./.test(key)) return;
  const b = ctx.board();
  const [, name] = key.split(/\.(.*)/s);
  const repos = [...landedRepos(b)].filter((repo) => !name || name === 'remote' || b.sameRepo(repo, name));
  lackLines(ctx, repos, (dir, repo) => freshTarget(ctx, dir, { repo })).forEach((l) => ctx.out(l));
}

export function cmdMode(ctx) {
  const v = ctx.args.pos[0];
  if (!v) throw new UsageError('mode needs fast, balanced or strict', `${ctx.m} mode balanced`);
  setConfig(ctx, 'mode', v);
}

export function cmdConfig(ctx) {
  const b = ctx.board();
  const eff = b.config.effective();
  if (isPresent(ctx.root)) for (const key of GONE_WITH_SHARING) delete eff[key];
  const wt = worktreePattern(ctx);
  eff.worktrees = wt.pattern;
  const homes = isPresent(ctx.root) ? Object.fromEntries(Object.keys(eff).map((k) => [k, homeOf(k)])) : null;
  if (ctx.json) return { ...eff, ...(homes ? { homes } : {}), ...(wt.fromEnv ? { 'worktrees.from': 'MINIONS_WORKTREES' } : {}), ...(clearsGround(b) ? { 'review.clears.ground': clearsGround(b) } : {}) };
  const ground = clearsGround(b);
  for (const [k, v] of Object.entries(eff)) ctx.out(`${k} = ${v ?? '(none)'}${k === 'worktrees' && wt.fromEnv ? '   (set by the environment variable MINIONS_WORKTREES)' : ''}${k === 'review.clears' && ground ? `   (${ground})` : ''}${homes ? `   · ${homes[k]}` : ''}`);
}

export function cmdGoal(ctx) {
  const goal = ctx.args.pos[0];
  if (!goal) throw new UsageError('goal needs the text', `${ctx.m} goal "<goal>" --words "<the owner's exact words>"`);
  ctx.requireOwner('goal');
  ctx.append([{ do: 'goal', goal }]);
  ctx.out(`goal: ${cut(goal, 120)}`);
}

export function cmdTag(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  if (!a.pos[0]) {
    for (const s of b.series.values()) {
      const p = b.seriesProgress(s.tag);
      ctx.out(`${s.tag}${s.title ? ` (${s.title})` : ''} ${p.done}/${p.total} · ${b.tagState(s.tag)}`);
    }
    return { tags: [...b.series.values()].map((s) => ({ tag: s.tag, title: s.title, state: b.tagState(s.tag), ...b.seriesProgress(s.tag) })) };
  }
  const tag = tagArg(ctx, a.pos[0]);
  if (a.has('window')) return tagWindow(ctx, tag);
  const s = b.series.get(tag);
  const moved = parentMove(ctx, tag);
  const before = moved?.event ? [moved.event] : [];
  const away = heldAway(b, tag);
  const said = () => moved && ctx.out(moved.text + (moved.event ? awayNote(away, heldAway(ctx.board(), tag)) : ''));
  const change = ['close', 'reopen', 'park', 'unpark'].find((f) => a.bool(f));
  if (change) {
    ctx.requireConsole({ close: 'closing', reopen: 'reopening', park: 'putting away', unpark: 'bringing back' }[change] + ` the tag ${tag}`);
    if (change === 'park') {
      ctx.append([...before, { do: 'tag', tag, state: 'parked', why: a.get('why') }]);
      said();
      const n = b.tagCards(tag).filter((c) => !['done', 'dropped'].includes(b.column(c))).length;
      ctx.out(`tag ${tag} parked: ${plural(n, 'card')} put away`);
      return;
    }
    if (change === 'close') return closeTag(ctx, tag, before, said);
    ctx.append([...before, { do: 'tag', tag, state: 'open' }]);
    said();
    const now = heldAway(ctx.board(), tag);
    ctx.out(change === 'reopen' ? `tag ${tag} open again` : `tag ${tag} back${now.cards ? awayNote(away, now) : ''}`);
    return;
  }
  const criteria = parseCriteria(ctx, a.all('c'), b.config.landCheck());
  if (a.has('title') || criteria.length) {
    ctx.requireConsole(`giving the tag ${tag} a title or criteria`);
    ctx.append([...before, { do: 'tag', tag, title: a.get('title') ?? s?.title ?? null, criteria: criteria.length ? criteria : s?.criteria ?? [], state: s?.state ?? 'open', declare: true }]);
    said();
    const p = ctx.board().seriesProgress(tag);
    ctx.out(`tag ${tag} declared: ${p.done}/${p.total} done${criteria.length ? ` · ${plural(criteria.length, 'criterion', 'criteria')} of its own` : ''}`);
    return;
  }
  if (moved) {
    if (moved.event) ctx.append(before);
    said();
    return;
  }
  if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag}`, ctx.cmd('list tags'));
  return showTag(ctx, tag);
}

function tagWindow(ctx, tag) {
  const a = ctx.args;
  const b = ctx.board();
  const others = ['title', 'c', 'parent', 'unparent', 'close', 'reopen', 'park', 'unpark'].filter((f) => a.has(f));
  if (others.length) throw new Refusal(`--window sets the window of tag ${tag} on its own: give it without ${others.map((f) => `--${f}`).join(' and ')}; nothing is recorded`, ctx.retry('', { drop: others }));
  if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag}`, ctx.cmd('list tags'));
  ctx.requireOwner('window', `setting the window of the tag ${tag}`);
  const window = windowArg(ctx, a.get('window'), { clear: true });
  if ((b.series.get(tag)?.window ?? null) === window) {
    ctx.out(window ? `tag ${tag} has the window ${window} already: nothing is recorded` : `tag ${tag} has no window: nothing is recorded`);
    return;
  }
  ctx.append([{ do: 'tag', tag, window }]);
  ctx.out(window ? `tag ${tag} window ${window}: work on every card under it starts only inside it` : `tag ${tag} window cleared`);
}

// Closing ends every rule hung on the branch; the owner sees them first, so that a lasting one can be moved to an area.
function closeTag(ctx, tag, before, said) {
  const b = ctx.board();
  const left = b.cardsLeft(tag).sort(compareNos);
  if (left.length) {
    const tree = b.tagSubtree(tag);
    const lines = left.map((c) => `  ${c.no} · ${cut(c.title, 80)}   [${c.tags.filter((t) => tree.has(t)).join(' ')}] (${b.column(c)})`);
    throw new Refusal(`tag ${tag} is not closed: ${plural(left.length, 'card')} under it ${left.length === 1 ? 'is' : 'are'} not finished, and closing would leave ${left.length === 1 ? 'it' : 'them'} under a closed tag:\n${lines.join('\n')}\nfinish, drop or retag ${left.length === 1 ? 'it' : 'them'} first; nothing is recorded`, ctx.cmd(`show tag:${tag}`));
  }
  const was = b.decisionsInForce();
  ctx.append([...before, { do: 'tag', tag, state: 'closed' }]);
  said();
  const nb = ctx.board();
  const ended = was.filter((d) => !nb.decisionInForce(nb.decisions.get(d.id)));
  ctx.out(`tag ${tag} closed`);
  for (const line of endedRuleLines(ctx, nb, ended)) ctx.out(line);
}

function heldAway(b, tag) {
  const cards = b.tagCards(tag).filter((c) => b.column(c) === 'parked' && b.seriesParked(c));
  const holders = [...new Set(cards.flatMap((c) => c.tags.flatMap((t) => [t, ...b.tagAncestors(t)])))].filter((t) => b.series.get(t)?.state === 'parked');
  return { cards: cards.length, holders };
}

function awayNote(was, now) {
  if (now.cards) return `; its unfinished cards ${was.cards ? 'stay' : 'are'} put away because ${now.holders.join(' and ')} ${now.holders.length === 1 ? 'is' : 'are'} put away`;
  return was.cards ? '; its unfinished cards are no longer put away' : '';
}

// A parent is set, changed or taken away only with the owner's words, as a new tag is his; a tag is never its own ancestor.
function parentMove(ctx, tag) {
  const a = ctx.args;
  if (!a.has('parent') && !a.bool('unparent')) return null;
  const b = ctx.board();
  if (a.has('parent') && a.bool('unparent')) throw new Refusal('--parent and --unparent say opposite things: give one; nothing is recorded', ctx.retry('', { drop: ['unparent'] }));
  if (a.has('parent') && a.get('parent') === '') throw new Refusal('--parent is given an empty name: write the tag it moves under, or use --unparent to take the tag out of the tree; nothing is recorded', ctx.retry('', { drop: ['parent'] }));
  const parent = a.has('parent') ? tagArg(ctx, a.get('parent')) : null;
  ctx.requireConsole(parent ? `putting the tag ${tag} under ${parent}` : `taking the tag ${tag} out of the tree`);
  const now = b.tagParent(tag);
  if (!parent) {
    if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag}`, ctx.cmd('list tags'));
    if (!now) return { event: null, text: `tag ${tag} has no parent: nothing to take away` };
    return { event: { do: 'tag', tag, parent: null }, text: `tag ${tag} taken out of the tree: it was under ${now}` };
  }
  if (parent === tag) throw new Refusal(`a tag cannot be its own parent: ${tag} under ${tag}; nothing is recorded`, ctx.cmd(`show tag:${tag}`));
  const above = b.tagAncestors(parent);
  if (above.includes(tag)) {
    const path = [parent, ...above.slice(0, above.indexOf(tag) + 1)].reverse().join(' › ');
    throw new Refusal(`${parent} stands under ${tag} already (${path}), so ${tag} would be its own ancestor; nothing is recorded`, ctx.cmd(`show tag:${tag}`));
  }
  if (now === parent) return { event: null, text: `tag ${tag} is under ${parent} already` };
  const closed = b.closedAbove(parent);
  const left = closed ? b.cardsLeft(tag) : [];
  if (left.length) {
    const said = closed === parent ? `the tag ${parent} is closed` : `the tag ${parent} stands under ${closed}, which is closed`;
    throw new Refusal(`${said}, so ${tag} with ${plural(left.length, 'unfinished card')} cannot be put under it, since the rules of ${closed} have ended; nothing is recorded`, `do: ${reopenStep(ctx, closed)}, then run the command again; or put ${tag} under an open tag, or take it out of the tree`);
  }
  return { event: { do: 'tag', tag, parent }, text: now ? `tag ${tag} moved from under ${now} to under ${parent}` : `tag ${tag} put under ${parent}` };
}

export function cmdRepo(ctx) {
  const [sub, name, p] = ctx.args.pos;
  if (!sub || sub === 'list') {
    const repos = readJson(ctx.local('repos.json'), {});
    const names = Object.keys(repos).sort();
    if (!names.length) {
      ctx.out(`no repository is recorded on this machine: ${ctx.cmd('repo add <name> <path>')}`);
      return;
    }
    for (const repo of names) ctx.out(`${repo} at ${repos[repo]}${fs.existsSync(repos[repo]) ? '' : ' (folder gone)'}`);
    return;
  }
  if (sub !== 'add' || !name || !p) throw new UsageError('repo add needs a name and a path', `${ctx.m} repo add <name> <path>`);
  if (!REPO_NAME.test(name)) throw new Refusal(`a repository's name is letters, digits, dots, dashes and underscores, so that merge.by.<name> can say who merges its pull requests: ${JSON.stringify(name)} is not`, ctx.cmd(`repo add ${name.replace(/[^A-Za-z0-9_.-]+/g, '-')} ${p}`));
  if (name === 'remote') throw new Refusal('a repository cannot be named remote: deliver.remote is the name of the remote, not a repository\'s setting', ctx.cmd(`repo add remote-repo ${p}`));
  const abs = realpath(path.resolve(ctx.cwd, p));
  if (!topLevel(abs)) throw new Refusal(`${abs} is not a git repository`, ctx.retry());
  const file = ctx.local('repos.json');
  const repos = readJson(file, {});
  repos[name] = abs;
  writeJson(file, repos);
  const b = ctx.board();
  const by = b.config.mergeBy(name);
  ctx.out(`repository ${name} at ${abs} · its pull requests are merged by ${by === 'worker' ? 'the worker that stays with them' : 'the owner'} (${b.config.mergeByKey(name)}; the owner's words change it)`);
  const branch = b.branchOf(name);
  if (branch && !revParse(abs, `refs/heads/${branch}`)) ctx.out(`${name} has no branch ${branch}, where its work would land: name the one it lands on: ${ctx.cmd(`set target.${name} <branch> --words "<the owner's exact words>"`)}`);
}

export function cmdReach(ctx) {
  const a = ctx.args;
  const file = ctx.local('reach.json');
  const own = ctx.boardReach();
  const drop = a.has('drop') ? needsList(ctx, a.all('drop')) : [];
  const add = needsList(ctx, a.pos);
  if (add.length || drop.length) {
    const now = [...new Set([...own, ...add])].filter((x) => !drop.includes(x)).sort();
    writeJson(file, { reach: now });
  }
  const reach = ctx.reach();
  ctx.out(`this machine reaches: ${reach.join(', ') || 'nothing named'}`);
  for (const x of drop.filter((n) => reach.includes(n))) ctx.out(`${x} stays reached: this machine names it itself; ${ctx.m} hub resource ${x} --drop takes it away`);
  return { reach };
}

export function cmdEngine(ctx) {
  const v = ctx.args.pos[0];
  if (!['on', 'off'].includes(v)) throw new UsageError('engine takes on or off', `${ctx.m} engine on`);
  const b = ctx.board();
  if (v === 'on') {
    ctx.requireConsole('turning the engine on');
    if (!b.config.has('runner.worker.cmd')) throw new Refusal('the engine needs a worker runner', ctx.cmd(`runner preset t3-workflow --words "<the owner's exact words>"`));
    if (removedRunnerLine(ctx)) throw new Refusal(`${removedRunnerLine(ctx)}; the engine stays off`, ctx.cmd(SWITCH));
  }
  if (v === 'off') return engineOff(ctx, b);
  // a record of entries is one for all its clones and only one of them gives the numbers: there the act names the machine that takes them over
  const entries = b.mode === 'shared' && !isPresent(ctx.root);
  const numbers = entries && (b.numbering?.pending?.writer ?? b.numbering?.writer) !== writerId(ctx.root);
  if (!b.engine.on || numbers) ctx.append([{ do: 'engine', on: true, ...(entries ? { machine: machineName(ctx.env) } : {}) }]);
  const day = markDoorStart(ctx);
  const swept = sweepT3Checkouts(ctx);
  ctx.out(`engine on${b.mode === 'shared' ? ' on this machine' : ''}: it runs while ${ctx.m} hub runs`);
  if (swept && (swept.removed || swept.stays)) ctx.out(sweptText(swept));
  if (day) ctx.out(day);
}

function engineOff(ctx, b) {
  const given = ctx.args.get('why');
  if (given != null && /[\r\n]/.test(given.trim())) throw new Refusal('why the engine goes off is one line; nothing is switched', ctx.retry('--why "<one line>"', { drop: ['why'] }));
  const why = String(given ?? ctx.args.get('words') ?? '').replace(/\s+/g, ' ').trim();
  if (!why) throw new Refusal('switching the engine off takes one line of why; the engine stays as it was', ctx.retry('--why "<one line>"', { drop: ['why'] }));
  const already = !b.engine.on && b.engine.at;
  ctx.append([{ do: 'engine', on: false, why }]);
  ctx.out(already ? `the engine is off already: ${offText(b.engine)}` : 'engine off');
}

function sweptText(s) {
  return `removed ${plural(s.removed, 'T3 checkout')} that finished agents left on this machine${s.stays ? ` · ${plural(s.stays, 'checkout')} stay: uncommitted changes or commits that exist nowhere else` : ''}`;
}

function normalizeInputCard(raw, defaults) {
  const c = { ...defaults, ...raw };
  const crit = raw.criteria ?? raw.c ?? defaults.criteria ?? defaults.c ?? [];
  const tags = raw.tags ?? raw.tag ?? defaults.tags ?? defaults.tag ?? [];
  return {
    title: c.title, why: c.why ?? null, plain: c.plain ?? null, criteria: Array.isArray(crit) ? crit : [crit], probe: c.probe ?? null, class: c.class ?? null, difficulty: c.difficulty ?? null, kind: c.kind ?? null,
    area: c.area ?? null, tags: Array.isArray(tags) ? tags : [tags], after: c.after ?? [], caused_by: raw.caused_by ?? raw['caused-by'] ?? defaults.caused_by ?? defaults['caused-by'] ?? [],
    from: c.from ?? null, related: c.related ?? [], doc: c.doc ?? null, for: c.for ?? null, needs: raw.needs ?? raw.need ?? defaults.needs ?? defaults.need ?? [], result: c.result ?? null, on: c.on ?? null, repo: c.repo ?? null, done: !!c.done, note: c.note ?? null, top: !!c.top, refs: raw.refs ?? raw.ref ?? defaults.refs ?? defaults.ref ?? [], out: c.out ?? null, once: !!c.once,
    remark: raw.remark ?? null,
    priority: c.priority ?? null,
    window: c.window ?? null,
    under: c.under ?? null,
    test: c.test ?? null,
    seen: c.seen ?? null,
    about: c.about ?? null,
  };
}

function refList(ctx, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return [];
  const tokens = Array.isArray(v) ? v.map(String) : [String(v)];
  return parseCards(ctx, tokens).map((c) => c.id);
}

function outArg(ctx, raw, refs) {
  if (raw == null || raw === '') return null;
  const [ref] = refsArg(ctx, [raw]);
  if (!refs.includes(ref)) throw new Refusal(`a card goes out under one of its own references, and ${ref} is not one of them${refs.length ? ` (${refs.join(' ')})` : ''}; nothing is recorded`, ctx.retry(`--ref ${ref}`));
  return ref;
}

function waitList(ctx, v) {
  const tokens = splitTokens(v);
  if (!tokens.some((t) => t.toLowerCase() === 'none')) return refList(ctx, v);
  if (tokens.length > 1) throw new Refusal('--after none takes every wait off the card, so it names no card beside it', ctx.retry('--after none', { drop: ['after'] }));
  return [];
}

const DOC_MAX = 20000;

export function normDoc(text) {
  return String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
}

export function docProblem(doc) {
  if (doc == null) return null;
  if (typeof doc !== 'string') return 'the document is one string of markdown';
  const n = normDoc(doc).length;
  return n > DOC_MAX ? `the document is ${n} characters, and a document holds at most ${DOC_MAX}` : null;
}

function docFromFlag(ctx) {
  const v = ctx.args.get('doc');
  let text;
  if (v === '-') text = ctx.stdin();
  else {
    const f = path.resolve(ctx.cwd, String(v ?? ''));
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      throw new Refusal(`cannot read the document ${f}`, ctx.retry('--doc <file>', { drop: ['doc'] }));
    }
  }
  const problem = docProblem(text);
  if (problem) throw new Refusal(`${problem}; nothing is recorded`, `do: shorten it to at most ${DOC_MAX} characters (keep a longer text in the repository and name it in the document), then ${ctx.retry()}`);
  return normDoc(text);
}

export function linkTokens(v) {
  if (v == null || v === '') return [];
  return [v].flat().flatMap((s) => String(s).split(',')).flatMap((part) => (farParts(part) ? [part.trim()] : splitTokens([part])));
}

export function linkRefs(ctx, from, related, { fix, self } = {}) {
  const b = ctx.board();
  const out = { from: null, cards: [], related: [], far: { from: [], related: [] } };
  const missing = [];
  const others = [];
  const redo0 = fix ?? (() => ctx.retry());
  // the try line drops every token the next run would refuse too, not only the one this refusal names
  const refusedToo = (t, related) => {
    if (farParts(t)) return false;
    const p = parseLabel(t);
    if (!p || (related && p.kind !== 'card')) return true;
    if (p.kind !== 'card') {
      try {
        ctx.resolve(t);
        return false;
      } catch (err) {
        if (err instanceof Refusal || err instanceof UsageError) return true;
        throw err;
      }
    }
    const c = b.find('card', p.no);
    return !c || (!!self && c.id === self.id);
  };
  const redo = (bad) => redo0([...new Set([...bad, ...linkTokens(from).filter((t) => refusedToo(t, false)), ...linkTokens(related).filter((t) => refusedToo(t, true))])]);
  const take = (t, list) => {
    const c = b.find('card', parseLabel(t).no);
    if (!c) return missing.push(t);
    if (self && c.id === self.id) throw new Refusal(`card ${c.no} cannot link to itself`, redo([t]));
    if (!list.includes(c.id)) list.push(c.id);
  };
  let boards = null;
  const takeFar = (t, far, list, far_list) => {
    boards ??= knownBoards(ctx.env);
    const here = realpath(ctx.root);
    const hit = boardsNamed(boards, far.name);
    if (!hit.length) throw new Refusal(`the hub knows no board ${far.name}: a card of another board is written <board>#<number>, and the hub finds boards by its patterns`, `do: ${ctx.m} hub find list, then ${redo([t])}`);
    if (hit.length > 1) throw new Refusal(`${far.name} names ${hit.length} boards: write ${hit.map((x) => `${x.key}#${far.no}`).join(' or ')}`, redo([t]));
    if (hit[0].root === here) return take(String(far.no), list);
    const other = readBoard(hit[0].root);
    const oc = other?.find('card', far.no);
    if (!oc) throw new Refusal(`the board ${hit[0].name} has no card ${far.no}`, redo([t]));
    if (!far_list.some((x) => x.board === other.loop && (x.no === oc.no || x.no === oc.alias))) far_list.push({ board: other.loop, name: hit[0].name, no: oc.no });
  };
  for (const t of linkTokens(from)) {
    const far = farParts(t);
    if (far) {
      takeFar(t, far, out.cards, out.far.from);
      continue;
    }
    const p = parseLabel(t);
    if (!p) throw new Refusal(`--from takes cards and labels such as V2, B3, R7, Q1 or D4, got ${t}`, redo([t]));
    if (p.kind === 'card') take(t, out.cards);
    else others.push(t);
  }
  for (const t of linkTokens(related)) {
    const far = farParts(t);
    if (far) {
      takeFar(t, far, out.related, out.far.related);
      continue;
    }
    const p = parseLabel(t);
    if (!p || p.kind !== 'card') throw new Refusal(`--related takes cards, got ${t}`, redo([t]));
    take(t, out.related);
  }
  if (missing.length) throw new Refusal(`there ${missing.length > 1 ? 'are no cards' : 'is no card'} ${missing.map((t) => t.replace(/^#/, '')).join(' ')}: a card links only to cards on the board`, redo(missing));
  if (others.length > 1) throw new Refusal(`--from takes one label that is not a card (a review, batch, run, question or decision), got ${others.join(' and ')}`, redo(others.slice(1)));
  if (others.length) {
    try {
      out.from = ctx.resolve(others[0]).id;
    } catch (err) {
      if (!(err instanceof Refusal || err instanceof UsageError)) throw err;
      throw new Refusal(err.message, redo([others[0]]));
    }
  }
  return out;
}

export function linkFix(ctx, { alone = false } = {}) {
  return (bad) => {
    const given = (name) => ctx.args.all(name).flatMap((v) => linkTokens(v));
    const extra = ['from', 'related'].flatMap((n) => {
      const k = given(n).filter((t) => !bad.includes(t));
      return k.length ? [`--${n} ${quote(k.join(','))}`] : [];
    });
    if (alone && !extra.length) extra.push(`--${given('from').some((t) => bad.includes(t)) ? 'from' : 'related'} "<a card on the board>"`);
    return ctx.retry(extra.join(' '), { drop: ['from', 'related'] });
  };
}

export function listLinkFix(ctx, where) {
  return (bad) => `do: take ${bad.join(' ')} out of "from" or "related" of ${where}, then ${ctx.retry()}`;
}

export function acceptCmd(ctx, cards) {
  const no = (list) => list.map((c) => c.no).join(' ');
  const words = cards.filter((c) => c.kind === 'idea' || c.kind === 'requirement' || c.finding || isMatter(c));
  const plain = cards.filter((c) => !words.includes(c));
  return [
    ...(plain.length ? [ctx.cmd(`accept ${no(plain)}`)] : []),
    ...(words.length ? [ctx.cmd(`accept ${no(words)} --words "<the owner's exact words>"`)] : []),
  ].join('; ');
}

export function acceptReason(ctx, card) {
  const b = ctx.board();
  const a = card.accepted;
  if (!a) return null;
  if (a.rule === 'owner') return 'owner';
  if (a.rule === 'defect') {
    if (card.from) return `defect from ${b.label(card.from)}`;
    return `defect caused by ${b.cardsOf(card.caused_by).map((c) => c.no).join(' ')}`;
  }
  if (a.rule === 'decision') return `rule ${b.label(a.decision)}`;
  if (a.rule === 'under' && card.kind !== 'defect') return 'under the criteria it names, which the owner agreed';
  if (a.rule === 'under') return `defect under criterion ${card.breaks?.criterion} of requirement ${b.cards.get(card.breaks?.ref)?.no}, which the owner agreed`;
  return `accepted by ${a.by}`;
}

export function classText(card) {
  return card.classGiven ? card.class : `${card.class} (default)`;
}

export function classesText(cards) {
  return [...new Set(cards.map(classText))].map((cls) => `class ${cls}: ${cards.filter((c) => classText(c) === cls).map((c) => c.no).join(' ')}`).join(' · ');
}

export function cardLine(ctx, card) {
  const b = ctx.board();
  const col = b.column(card);
  if (col === 'ideas') {
    const step = ideaStep(b, card);
    return `${card.no} ${col} (waits for ${step.lead ? 'the session that leads the board' : 'the owner'}: ${ctx.m} ${step.args})`;
  }
  if (col === 'ready') {
    const why = acceptReason(ctx, card);
    const extra = [];
    const bl = b.holdingBack(card).filter((x) => x.kind !== 'release');
    if (b.waitsForRelease(card)) extra.push('waits for the release');
    if (bl.length) extra.push(`blocked by ${bl.map((x) => (x.kind === 'deep' || x.kind === 'two' || x.kind === 'lands' || x.kind === 'reached' || x.kind === 'pruned' || x.kind === 'unbacked' || x.kind === 'beyond' ? blockerText(x) : x.kind === 'requirement' ? `requirement ${x.card.no}, changed since agreed` : x.kind === 'sent' ? 'another board' : x.card ? x.card.no : b.label(x.question))).join(' ')}`);
    if (b.unshaped(card)) extra.push('unshaped: no criterion');
    if (ctx.noCheckout(card.repo)) extra.push(`no checkout of ${card.repo} here`);
    for (const n of ctx.lacks(card)) extra.push(`needs ${n}: this machine cannot reach it`);
    return `${card.no} ready (${why})${extra.length ? ' · ' + extra.join(' · ') : ''}`;
  }
  if (col === 'owner') {
    if (!card.accepted) return `${card.no} the owner's own task, proposed by ${card.by}: it waits for him to take it (${ctx.m} accept ${card.no} --words "…") or drop it`;
    return `${card.no} the owner's own task: he does it himself; his tick closes it (${ctx.m} tick ${card.no} --words "…")`;
  }
  if (col === 'agreed' || col === 'delivered') return `${card.no} ${col} (${acceptReason(ctx, card)}) · ${requirementText(b, card)}`;
  if (col === 'done' && card.for === 'owner') return `${card.no} done: the owner closed his own task`;
  if (col === 'done' && card.done && !card.landed) return `${card.no} done (register entry)`;
  if (col === 'checking') return `${card.no} checking (${missingText(ctx, card)})`;
  return `${card.no} ${col}`;
}

// where the target stands now, kept with a tick or a look at a requirement so that its delivery names the commit it was proven at
function targetCommit(ctx, repo) {
  const dir = ctx.repoDir(repo, { quiet: true });
  if (!dir || !ctx.board().branchOf(repo)) return undefined;
  return revParse(dir, targetOf(ctx.board(), repo).ref) ?? undefined;
}

export function momentText(m) {
  return `on ${localDay(m.at)}${m.commit ? ` at ${short(m.commit)}` : ''}`;
}

export function momentJson(m) {
  return m ? { day: localDay(m.at), at: m.at, commit: m.commit ?? null } : null;
}

export function deliveryJson(r) {
  return { by: r.by, delivered: momentJson(r.deliveredAt), notMet: notMetJson(r.notMet), tests: testsJson(r) };
}

const runItems = (r) => r.own.items.filter((x) => x.c.by === 'run');

// each [run] criterion of a requirement with the tests of its own, and whether only the whole suite proves it, as it did for a requirement agreed before tests of their own
export function testsJson(r) {
  return runItems(r).map((x) => ({ criterion: x.index + 1, tests: (x.tests ?? []).map((p) => `P${p.no}`), ...(x.named ? { named: namedJson(x.named) } : {}), proven: !!x.ok, wholeSuiteOnly: !!(x.suite && x.ok) }));
}

// the tests a criterion names, the check they are tests of, and how each went in the run that settles them
export function namedJson(x) {
  return { check: x.check, tests: x.tests, ...(x.every ? { every: true, items: itemsMet(x) } : {}), run: x.run ? runLabel(x.run) : null, commit: x.run?.commit ?? null, verdict: x.verdict, outcomes: x.outcomes ?? [] };
}

export function testsParts(r) {
  const items = runItems(r);
  const nos = (xs) => xs.map((x) => `[run] ${x.index + 1}`).join(', ');
  const untested = items.filter((x) => !ownTested(x) && !x.earlier);
  const reworded = items.filter((x) => x.earlier);
  const suite = untested.filter((x) => x.suite && x.ok);
  return [...(reworded.length ? [`text changed, no result named on it yet: ${nos(reworded)}`] : []), ...(untested.length ? [`no test of its own: ${nos(untested)}`] : []), ...(suite.length ? [`proven by the whole suite only: ${nos(suite)}`] : [])];
}

// agreeing a requirement asks for the test of each [run] criterion that has none
export function testAsks(ctx, card) {
  const b = ctx.board();
  if (card.kind !== 'requirement' || !card.accepted || card.mark === 'dropped') return [];
  const untested = runItems(b.requirementState(card)).filter((x) => !ownTested(x));
  return untested.map((x) => x.earlier ? `[run] ${x.index + 1} of requirement ${card.no}: ${renameText(ctx.m, card, x.index, x.earlier)}` : `[run] ${x.index + 1} of requirement ${card.no} has no test of its own: only the results named on it prove it, and a green run proves no criterion that does not name it; name one: ${ctx.m} probe ${card.no} --test "<test name>" --criterion ${x.index + 1}`);
}

// a change on its way says how far its cards are; a new requirement on its way holds no text in force until it comes in
export function wayParts(b, card) {
  return b.onItsWay(card).map((w) => {
    const label = `C${w.ch.no}`;
    if (!w.agreed) return `${label} waits for the owner's yes, travelling with ${w.live.length === 1 ? 'card' : 'cards'} ${w.live.map((c) => c.no).join(' ')}`;
    const far = `${w.landed.length} of ${w.live.length} cards`;
    const lacks = lackText(b, w.ch) && `, ${lackText(b, w.ch)}`;
    if (w.part.what === 'retire') return `to be retired by ${label}${w.part.into?.length ? `, replaced by requirement ${w.part.into.map((id) => b.cards.get(id)?.no).join(' ')}` : ''}, ${far} landed${lacks}: its text holds until then`;
    if (w.part.what === 'new') return `on its way with ${label}: no text in force until it comes in, ${far} landed${lacks}`;
    const order = `${w.part.after && !b.changes.get(w.part.after)?.inForce ? `, after C${b.changes.get(w.part.after)?.no}` : ''}${w.ch.readAgain?.length ? ', to be read again' : ''}`;
    if (w.landed.length) return `being changed, ${far} of ${label} landed${lacks}${order}: the earlier text holds`;
    return `a change on its way: ${label}, 0 of ${w.live.length} cards landed${order}: the earlier text holds`;
  });
}

// what a requirement still lacks: its criteria not met on the target, or the owner's tick when only his criteria are left
function lacksText(r) {
  const all = r.own.items;
  if (!all.length) return 'no criterion of its own: nothing says when it is delivered';
  const nos = r.lacks.map((i) => i + 1).join(', ');
  const counts = `${all.length - r.lacks.length} of ${all.length} met`;
  if (r.lacks.every((i) => all[i].c.by === 'owner')) return `waits for the owner's tick: ${counts} (his: ${nos})`;
  return `its own criteria not proven on the target: ${counts} (not met: ${nos})`;
}

export function requirementText(b, card) {
  const r = b.requirementState(card);
  const parts = [];
  const way = wayParts(b, card);
  if (r.changed) parts.push('changed since agreed');
  if (card.reread) parts.push(`to be read again: C${card.reread.changeNo} was taken out of force, and a change that came into force on it since stands on what it brought; its text reads as it did, and the session writes what the product does now (edit ${card.no} … --words "…")`);
  parts.push(...way);
  if (card.retired) return [`retired by C${b.changes.get(card.retired.change)?.no}${card.retired.into.length ? `, replaced by requirement ${card.retired.into.map((id) => b.cards.get(id)?.no).join(' ')}` : ''}: it promises nothing, and stays in the record`, ...parts].join(' · ');
  if (b.onItsWay(card).some((w) => w.part.what === 'new' && w.agreed)) return [...parts, ...testsParts(r)].join(' · ');
  if (r.notMet?.length) parts.push(`in force, not met: ${notMetText(notMetJson(r.notMet))}`);
  if (r.delivered) parts.push(`${r.by === 'under' ? 'by the requirements under it' : 'its own criteria proven on the target'}${r.deliveredAt ? ` ${momentText(r.deliveredAt)}` : ''}`);
  if (r.holds) {
    parts.push(`holds ${plural(r.under.length, 'agreed requirement')}: ${r.under.length - r.openUnder.length} delivered`);
    if (!r.delivered && card.accepted && !r.changed) parts.push(r.under.length ? `delivered when every requirement under it is: waits for ${r.openUnder.map((c) => c.no).join(' ')}` : 'nothing agreed under it yet');
    return parts.join(' · ');
  }
  const cutWay = b.bringingChanges(card);
  if (r.cut.length) parts.push(r.done.length === r.cut.length ? `${plural(r.cut.length, 'card')} came from it, all done` : `${plural(r.cut.length, 'card')} came from it: ${r.done.length} done, ${r.seen.length} with a proof the tool saw`);
  else if (!cutWay.length) parts.push('nothing cut from it yet');
  if (!r.delivered && !r.notMet?.length && card.accepted && !r.changed) {
    const waits = cutWay.flatMap((w) => w.live.filter((c) => !w.landed.includes(c)));
    parts.push(waits.length ? `waits for ${waits.map((c) => c.no).join(' ')}` : lacksText(r));
  }
  parts.push(...testsParts(r));
  return parts.join(' · ');
}

export function notToWorker(c) {
  return c.kind === 'requirement' || c.for === 'owner';
}

export function notWorked(b, c) {
  const col = b.column(c);
  if (col === 'agreed' || col === 'delivered') return `card ${c.no} is a requirement: it is agreed, never worked; the cards cut from it are worked`;
  if (col === 'owner') return `card ${c.no} is the owner's own task: he does it himself, and nobody is sent to it`;
  return null;
}

export function missingText(ctx, card) {
  const b = ctx.board();
  const st = b.cardStatus(card);
  const parts = [];
  for (const it of st.items) {
    if (it.ok) continue;
    if (it.type === 'probe') parts.push(`probe P${it.probe.no} not green`);
    else if (it.type === 'look') parts.push('someone who is not its author looks at what it shows');
    else if (it.type === 'close') parts.push(`the lead closes it (${ctx.cmd(`done ${card.no} --note "…"`)})`);
    else if (it.c.by === 'run' && it.detail?.named) parts.push(`[run${it.c.check ? ':' + it.c.check : ''}] needs a run of ${it.detail.named.check} that lists ${it.detail.named.every ? 'every item of its scope' : quotedNames(it.detail.named.tests)} as passed`);
    else if (it.c.by === 'run') parts.push(`[run${it.c.check ? ':' + it.c.check : ''}] needs a green run${it.detail?.check ? ` of ${it.detail.check}` : ': no landing check'}`);
    else if (it.c.by === 'see') parts.push('[see] needs someone else to look');
    else parts.push(`[owner] tick ${it.index + 1}`);
  }
  if (!st.reviewOk) parts.push('a review the policy requires');
  for (const d of b.itemsToGo(card)) parts.push(`${b.label(d)} ${itemStageText(d)}`);
  return parts.join(', ') || 'nothing';
}

export function resolvedCriterion(title) {
  return { text: `resolved: ${String(title).trim()}`, by: 'see' };
}

export const NEED_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function needsList(ctx, v, where = '') {
  const list = [v ?? []].flat().flatMap((x) => String(x).split(/[\s,]+/)).filter(Boolean);
  const bad = list.find((x) => !NEED_RE.test(x));
  if (bad) throw new Refusal(`${where}a need is one word of letters, digits, . - and _, naming what a machine must reach: got ${bad}`, ctx.retry());
  return [...new Set(list)];
}

export const RESULTS = ['merge', 'show', 'record'];

export function resultValue(ctx, result, on, where = '') {
  const r = result == null || result === '' ? null : String(result);
  if (r != null && !RESULTS.includes(r)) throw new Refusal(`${where}--result is merge, show or record, got ${r}`, ctx.retry());
  const o = on == null || on === '' ? null : String(on).trim();
  if (o != null && r !== 'record') throw new Refusal(`${where}--on names the branch a record is made from, so it goes with --result record`, ctx.retry('--result record', { drop: ['result'] }));
  if (o != null && !/^[A-Za-z0-9._/-]+$/.test(o)) throw new Refusal(`${where}--on takes a branch name, got ${o}`, ctx.retry());
  return { result: r === 'merge' ? null : r, on: o };
}

export function forValue(ctx, v, where = '') {
  if (v == null || v === '') return null;
  if (v !== 'owner') throw new Refusal(`${where}--for takes owner: the card is the owner's own task; got ${v}`, ctx.retry());
  return 'owner';
}

export function forEditValue(ctx, v) {
  if (v == null || v === '') return null;
  if (v === 'agents') return null;
  if (v === 'owner') return 'owner';
  throw new Refusal(`--for takes owner, or agents to hand the task back to the agents; got ${v}`, ctx.retry());
}

function refuseOwnTaskWithoutWhat(ctx, inputs) {
  if (ctx.isOwner) return;
  inputs.forEach((inp, i) => {
    if (inp.for !== 'owner') return;
    if (inp.done) throw new Refusal(`${inputs.length > 1 ? `card ${i + 1} of the list: ` : ''}a task for the owner is closed only by his words, so an agent does not file it done; nothing is recorded`, inputs.length > 1 ? `do: leave "done" out of that card, then ${ctx.retry()}` : ctx.retry('', { drop: ['done', 'note'] }));
    const about = (inp.why && String(inp.why).trim()) || linkTokens(inp.from).length || linkTokens(inp.related).length || (inp.refs ?? []).length;
    if (!about) throw new Refusal(`${inputs.length > 1 ? `card ${i + 1} of the list: ` : ''}a task for the owner that an agent proposes says what it is about: its why, the card it is about, or a reference; nothing is recorded`, inputs.length > 1 ? `do: give that card "why", "from" or "related", then ${ctx.retry()}` : ctx.retry('--why "<what it is about>"', { drop: ['why'] }));
  });
}

// a finding that names a criterion of a requirement or of a card stands under it
function breaksBacking(b, breaks) {
  const c = breaks?.ref ? b.cards.get(breaks.ref) : null;
  return c ? [String(c.no)] : [];
}

// A card filed on a board that changes a product is taken in at filing only when the requirements it names are in force; any other waits in Ideas, whatever words it came
// with. His own task, work that is shown or recorded, a requirement, and a fix for a check red on the target pass.
function heldAtFiling(b, ev) {
  if (!changesProduct(b) || ev.kind === 'requirement') return null;
  return unbacked(b, { kind: ev.kind, for: ev.for ?? null, result: ev.result ?? null, from: ev.from ?? null, from_cards: ev.from_cards ?? [], brings: ev.brings ?? null, breaks: ev.breaks ?? null, argues: ev.argues ?? null, redFiled: ev.red_filed === true });
}

// a finding or a matter a rule of the owner's own words selects goes into work by itself, with the release and engine tags of the work it was found in,
// which a finding that waits never carries
function letFindingIn(ctx, ev, inp) {
  if (ev.kind === 'idea' || ev.beyond || ev.argues) return;
  const b = ctx.board();
  const have = b.seriesTags();
  const work = (inp.workTags ?? []).filter((t) => have.includes(t) && !b.tagInClosedBranch(t));
  const tags = sortTags([...new Set([...ev.tags, ...work])]);
  const rule = b.findingRule({ kind: ev.kind, class: ev.class ?? null, area: ev.area ?? null, tags, refs: ev.refs ?? [], remark: ev.remark ?? null, from: ev.from ?? null, selfNamed: !!ev.self_named }, inp.by ?? ctx.who.by);
  if (!rule) return;
  ev.tags = tags;
  ev.let_in = rule.id;
}

// a card the tool files itself carries its title as the owner's line: no agent is raised only to write one
export function fileCards(ctx, inputs, { silent = false, titleLine = false } = {}) {
  const results = [];
  const mended = [];
  // a command that may not stand refuses the whole list, before any card of it is filed
  for (const inp of inputs) if (inp.probe && !inp.probeOpts) refuseCommand(ctx.root, inp.probe, probeCheckout(ctx, { repo: inp.repo ?? null }));
  // no frame holds the board across an input: registering its probe runs the probe, which a sweep waits on without its board
  for (const inp of inputs) {
    const brings = inp.brings ?? null;
    if (!brings && (!inp.title || !String(inp.title).trim())) throw new UsageError('a card needs a title', ctx.cmd('add "<title>"'));
    if (inp.class && !CLASSES.includes(inp.class)) throw new Refusal(`class is routine, standard or critical, got ${inp.class}`, ctx.retry());
    if (inp.difficulty && !DIFFICULTIES.includes(inp.difficulty)) throw new Refusal(`difficulty is mechanical, ordinary, hard or hardest, got ${inp.difficulty}`, ctx.retry());
    if (inp.kind && !KINDS.includes(inp.kind)) throw new Refusal(`kind is ${KINDS_TEXT}, got ${inp.kind}`, ctx.retry());
    if (inp.repo) ctx.repoDir(inp.repo);
    const criteria = parseCriteria(ctx, inp.criteria, ctx.board().config.landCheck());
    const forWho = forValue(ctx, inp.for);
    const needs = needsList(ctx, inp.needs);
    const res = resultValue(ctx, inp.result, inp.on);
    const links = linkRefs(ctx, [...linkTokens(inp.from), ...breaksBacking(ctx.board(), inp.breaks), ...(brings ?? []).map((x) => String(ctx.board().cards.get(x.ref).no))], inp.related, { fix: inp.linkFix });
    const matter = isMatter({ kind: inp.kind, for: forWho, result: res.result });
    // the branch a finding hangs under is the tool's own link, which a matter does not take
    if (matter) links.cards = links.cards.filter((id) => ctx.board().cards.get(id).kind !== 'requirement');
    const remark = inp.remark ? remarkOn(ctx, inp.remark, links.from) : null;
    const doc = inp.doc == null ? '' : normDoc(inp.doc);
    const ev = {
      do: 'card.add', no: NEXT, ...(brings ? { brings } : { title: String(inp.title).trim(), why: inp.why ?? undefined, plain: inp.plain ? String(inp.plain).trim() : titleLine ? String(inp.title).trim() : undefined, criteria }), class: inp.class ?? undefined, difficulty: inp.difficulty ?? undefined, kind: inp.kind ?? 'task',
      area: inp.area ?? undefined, tags: inp.tags.filter(Boolean), after: refList(ctx, inp.after), caused_by: refList(ctx, inp.caused_by),
      from: links.from ?? undefined, from_cards: links.cards.length ? links.cards : undefined, related: links.related.length ? links.related : undefined,
      far_from: links.far.from.length ? links.far.from : undefined, far_related: links.far.related.length ? links.far.related : undefined,
      repo: inp.repo ?? undefined, rank: inp.top ? ctx.board().minRank() - 1 : ctx.board().maxRank() + 1, priority: inp.priority ?? undefined, window: inp.window ?? undefined, doc: doc || undefined,
      for: forWho ?? undefined, needs: needs.length ? needs : undefined, result: res.result ?? undefined, on: res.on ?? undefined,
      ...(inp.refs?.length ? { refs: inp.refs } : {}),
      ...(inp.out ? { out: inp.out } : {}),
      ...(remark ? { remark } : {}),
      ...(inp.asked ? { asked: inp.asked } : {}),
      ...(inp.by ? { by: inp.by } : {}),
      ...(selfNamed(ctx, inp) ? { self_named: true } : {}),
      ...(inp.breaks ? { breaks: inp.breaks } : {}),
      ...(inp.under?.agreed ? { under: true } : {}),
      ...(inp.redTest ? { red_test: inp.redTest } : {}),
      ...(inp.redFiled ? { red_filed: true } : {}),
      ...(inp.seen ? { seen: inp.seen } : {}),
      ...(brings && inp.about?.length ? { about: inp.about } : {}),
      ...(inp.beyond ? { beyond: true } : {}),
      ...(inp.argues ? { argues: inp.argues } : {}),
      ...(inp.stops ? { stops: inp.stops } : {}),
      ...(inp.finding ? { finding: true } : {}),
      ...(inp.cut ? { cut: true } : {}),
      ...(matter ? { matter: true } : {}),
      ...(inp.kind === 'requirement' ? { tests: OWN_TESTS } : {}),
      ...(inp.inChange ? { in_change: inp.inChange.id } : {}),
    };
    const probe = inp.probe;
    let probeNote = null;
    const shapeless = inp.fallback && !criteria.length;
    if (shapeless && !probe) ev.criteria = [resolvedCriterion(ev.title)];
    // a probe that runs in a dev container is filed with no run, so filing starts no container
    const deferred = !!probe && !inp.probeOpts && runsInContainer(ctx.root, probeCheckout(ctx, { repo: inp.repo ?? null }), probeContainer(ctx));
    // a paused board files nothing that a container would serve: the add says so, as a probe run does
    if (deferred && ctx.board().paused) throw new Refusal(`${CONTAINER_WAITS}; no card is filed`, `do: start the board with ${ctx.cmd('start')}, then add the card again`);
    // the probe runs before the card is filed, and the card goes into the record with its probe in one write: a probe stopped while it runs files nothing
    let attach = null;
    let outcome = null;
    let waiting = false;
    if (probe && inp.probeRun) attach = { run: inp.probeRun };
    else if (probe && !deferred) {
      const run = probeRunOf(ctx, { repo: inp.repo ?? null }, probe, inp.probeOpts ?? {});
      // a found card of a report is filed while its probe waits for the board's start, so the report goes on; an add by hand files nothing
      if (run.waits && !inp.probeOpts) throw new Refusal(`${CONTAINER_WAITS}; no card is filed`, `do: start the board with ${ctx.cmd('start')}, then add the card again`);
      if (run.waits) waiting = true;
      else if (run.exit !== 0 && showsFault(run)) attach = { run };
      else outcome = { passes: run.exit === 0, run };
    }
    if (outcome && !inp.probeOpts && (outcome.run.refused || (inp.kind === 'defect' && (outcome.passes || (brings && !inp.redTest))))) {
      throw new Refusal(`${outcome.passes ? `the probe passes already: it shows nothing broken (R${outcome.run.no})` : `the probe shows nothing (R${outcome.run.no}): ${unrunText(outcome.run)}`}; ${inputs.indexOf(inp) ? 'the cards before it are filed' : 'no card is filed'}`, `do: give a command that exits 1 while the fault is there (${ctx.retry('', { drop: ['probe'] })} --probe "<command>"), or the failing test (${ctx.retry('', { drop: ['probe'] })} --test "<test name>")`);
    }
    if (inp.acceptNow && outcome && !cannotLook(outcome.run)) {
      const why = outcome.passes ? `the probe passes already: it shows nothing (R${outcome.run.no})` : `the probe shows nothing (R${outcome.run.no}): ${unrunText(outcome.run)}`;
      throw new Refusal(`${why}; no card is filed`, `do: ${ctx.retry('', { drop: ['words'] })}, or with a probe that fails now: ${ctx.retry('', { drop: ['probe'] })} --probe "<a command that exits 1 while the fault is there>"`);
    }
    const held = heldAtFiling(ctx.board(), ev);
    // his words on the command line accept what they file, so what accept would refuse is refused here; an idea waits in Ideas whatever the words
    if (held && inp.acceptNow && ev.kind !== 'idea' && held.kind !== 'unagreed') {
      const named = reasons(ctx.board(), held);
      const what = held.kind === 'argues' ? 'a defect that says a text is wrong is a proposed change to that text, not work' : `a ${ev.kind ?? 'task'} with no agreed requirement behind it is taken in by nobody, the owner's words included: work enters Ready only under a requirement it builds or keeps`;
      throw new Refusal(`${what}; nothing is recorded${named.length ? ` (${named.join('; ')})` : ''}`, `do: ${brings ? `name a criterion of an agreed requirement (${ctx.retry('--under <requirement>.<n>', { drop: ['under'] })})` : `file it under the requirement it builds or keeps (${ctx.retry('--from <requirement>')})`}, or file it without his words and bring the requirement it needs with it (${ctx.cmd('add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with <card>')}), which his one yes agrees with the card`);
    }
    if (held && inp.done) {
      const at = inputs.indexOf(inp);
      throw new Refusal(`${inputs.length > 1 ? `card ${at + 1} of the list: ` : ''}a card filed done is blocked by: ${HELD}: filing it done is refused; ${at ? 'the cards before it are filed' : 'nothing is recorded'}`, `do: ${brings ? 'name a criterion of an agreed requirement (--under <requirement>.<n>)' : 'file it under the requirement it builds or keeps (--from <requirement>)'}, or as a register entry for something outside the product (--result record), then ${ctx.retry()}`);
    }
    if (held) ev.unbacked = true;
    if ((inp.finding || (matter && !ctx.isOwner)) && !held && !inp.done) letFindingIn(ctx, ev, inp);
    const items = [ev];
    // an idea waits in Ideas whatever words come with it: only an accept lets it in, so nothing here may accept it
    for (const c of inp.with ?? []) items.push((prev) => ({ do: 'card.edit', card: c.id, set: { from_cards: [...new Set([...c.from_cards, prev[0].id])], ...namesToo(c, prev[0].id) } }));
    if (inp.with?.length) items.push((prev) => ({ do: 'change', no: NEXT, what: 'new', on: prev[0].id, cards: inp.with.map((c) => c.id), summary: `the new requirement "${cut(ev.title, 60)}"`, ...(ctx.isOwner && !ev.criteria?.length ? { held: true } : {}), owner: true }));
    if (inp.inChange) items.push((prev) => ({ do: 'change.part', change: inp.inChange.id, part: { what: 'new', on: prev[0].id } }));
    if (inp.done) items.push((prev) => ({ do: 'card.done', cards: [prev[0].id], note: inp.note ?? undefined, ...(matter ? { register: true } : {}), ...(inp.by ? { by: inp.by } : {}) }));
    if (attach) items.push((prev) => ({ do: 'probe.add', no: NEXT, card: prev[0].id, cmd: probe, run: attach.run.id, filed: true }));
    if (deferred || waiting) items.push((prev) => ({ do: 'probe.add', no: NEXT, card: prev[0].id, cmd: probe, filed: true }));
    const reading = inp.with?.length ? readingAgainKeys(ctx.board()) : null;
    const added = ctx.append(items);
    const told = reading ? tellReadAgain(ctx, reading) : [];
    if (attach) probeNote = `P${added.find((e) => e.do === 'probe.add').no} registered: red now (R${attach.run.no})`;
    if (deferred) probeNote = `P${added.find((e) => e.do === 'probe.add').no} registered with no run yet: its first run, in its dev container, happens at dispatch or with ${ctx.cmd(`probe ${added[0].no}`)}, and it must show the fault`;
    if (waiting) probeNote = `P${added.find((e) => e.do === 'probe.add').no} registered with no run yet: ${CONTAINER_WAITS}; its first run, in its dev container, happens after the start, at dispatch or with ${ctx.cmd(`probe ${added[0].no}`)}, and it must show the fault`;
    if (outcome) {
      probeNote = outcome.passes ? `the probe passes already: it shows nothing (R${outcome.run.no}); card ${added[0].no} filed without it` : `the probe shows nothing (R${outcome.run.no}): ${unrunText(outcome.run)}; card ${added[0].no} filed without it`;
      if (shapeless) ctx.append([{ do: 'card.edit', card: added[0].id, set: { criteria: [resolvedCriterion(ev.title)] }, filing: true, ...(inp.by ? { by: inp.by } : {}) }]);
    }
    const card = ctx.board().cards.get(added[0].id);
    const joined = joinRemarks(ctx, [card]);
    results.push({ card, probeNote, joined });
    const brought = added.find((e) => e.do === 'change');
    const account = brought ? newAccount(ctx, card, brought) : [];
    if (!silent) {
      if (held && !card.accepted) {
        ctx.out(held.kind === 'unagreed' ? cardLine(ctx, card) : `${card.no} ideas, held: the owner's accept is refused until an agreed requirement stands behind it`);
        ctx.out(`it waits in Ideas: ${unbackedText(ctx.board(), card, held)}`);
        mended.push({ card, held });
      } else ctx.out(cardLine(ctx, card));
      if (brought) travelLine(ctx, card, brought);
      account.forEach((l) => ctx.out(l));
      told.forEach((l) => ctx.out(l));
      if (inp.inChange) partLines(ctx, inp.inChange.id);
      testAsks(ctx, card).forEach((l) => ctx.out(l));
      if (probeNote) ctx.out(probeNote);
      joined.forEach((l) => ctx.out(l));
    }
  }
  mended.forEach(({ card, held }) => mendLines(ctx, card, held).forEach((l) => ctx.out(l)));
  return results;
}

// a change that brings a new requirement answers its candidates as any change does, and words it was filed with agree it only once they are answered
function newAccount(ctx, req, e) {
  const ch = ctx.board().changes.get(e.id);
  if (!ch) return [];
  const lines = siftChange(ctx, ch, ['It would promise:', `"${req.title}"`, ...(req.plain ? [`In plain words: ${req.plain}`] : []), ...req.criteria.map((k) => `- ${criterionText(k)}`)]);
  lines.push(...accountLines(ctx, ctx.board(), ch), ...holdIfOpen(ctx, ch.id));
  return lines;
}

function travelLine(ctx, req, e) {
  const b = ctx.board();
  const ch = b.changes.get(e.id);
  if (!ch) return;
  ctx.out(`C${ch.no} filed: requirement ${req.no} is new, ${travelsWith(b, ch)}: it holds no text in force until it comes into force. ${forceRule(b, ch)}`);
  ctx.out(`C${ch.no} ${travelState(b, ch)}`);
}

export function remarkOn(ctx, url, batchId) {
  const b = ctx.board();
  const batch = batchId ? b.batches.get(batchId) : null;
  if (!url || /\s/.test(url)) throw new Refusal('a remark is named by its address: one word, no spaces', ctx.retry());
  if (!batch) throw new Refusal('a remark is on the pull request of a batch: name it with --from <B>', ctx.retry('--from <B>'));
  if (!b.deliversPr(batch.repo ?? null) || batch.here || !b.isOpenBatch(batch)) throw new Refusal(`B${batch.no} is ${batch.state}${b.isOpenBatch(batch) ? ' and lands by itself' : ''}: it has no pull request to take a remark from`, ctx.cmd(`show B${batch.no}`));
  const card = [...b.cards.values()].find((c) => c.remark?.url === url);
  const question = card ? null : [...b.questions.values()].find((q) => q.remark?.url === url);
  if (card || question) {
    const label = card ? `card ${card.no}` : `Q${question.no}`;
    throw new Refusal(`the remark ${url} is filed already, as ${label}: a remark is filed once`, ctx.cmd(`show ${card ? card.no : `Q${question.no}`}`));
  }
  return { batch: batch.id, url };
}

export function joinRemarks(ctx, cards) {
  const lines = [];
  for (const c0 of cards) {
    const b = ctx.board();
    const c = b.cards.get(c0.id);
    const batch = c?.remark ? b.batches.get(c.remark.batch) : null;
    if (!batch || !c.accepted || b.column(c) !== 'ready' || !b.isOpenBatch(batch) || batch.here || b.orphanOf(batch) || !b.deliversPr(batch.repo ?? null)) continue;
    if (!b.sameRepo(c.repo, batch.repo)) continue;
    ctx.append([{ do: 'batch.join', batch: batch.id, cards: [c.id] }]);
    lines.push(`card ${c.no} joins B${batch.no}${batch.pr ? `, in its pull request ${batch.pr.url}` : ''}: it came from the remark ${c.remark.url}; its worker commits the fix and reports again`);
  }
  return lines;
}

export function refuseNewTag(ctx, tags, how = 'run the command again') {
  const have = ctx.board().seriesTags();
  const fresh = [...new Set(tags.filter(Boolean).map(String))].filter((t) => !have.includes(t));
  if (!fresh.length || ctx.isOwner || ctx.isSession) return;
  const groups = byFamily(have);
  const listed = groups.some((g) => g.family)
    ? `, by family: ${groups.map((g) => `${g.family ?? 'no family'} (${g.tags.join(', ')})`).join(' · ')}`
    : `: ${have.join(', ')}`;
  const exist = have.length ? `the tags that exist${listed}` : 'no tag exists yet';
  throw new Refusal(`there is no tag ${fresh.join(', ')}, and a new tag is the console's: the session that leads the board starts it; ${exist}; nothing is recorded`,
    `do: use a tag that exists, or none, and ${how}: starting a new one is the lead's, and nothing of yours waits for it`);
}

function reopenStep(ctx, closed) {
  if (ctx.isOwner || ctx.isSession) return ctx.cmd(`tag ${closed} --reopen`);
  return `file it without ${closed}: reopening it is the lead's, and nothing of yours waits for it`;
}

export function refuseClosedTags(ctx, tags, how = 'run the command again') {
  const b = ctx.board();
  for (const tag of new Set(tags.filter(Boolean).map(String))) {
    const closed = [tag, ...b.tagAncestors(tag)].find((t) => b.series.get(t)?.state === 'closed');
    if (!closed) continue;
    const said = closed === tag ? `the tag ${tag} is closed: a card cannot be filed into it` : `the tag ${tag} stands under ${closed}, which is closed: a card cannot be filed under it`;
    throw new Refusal(`${said}, since the rules of ${closed} have ended; nothing is recorded`, `do: ${reopenStep(ctx, closed)}, then ${how}; or file the card under an open tag, or none`);
  }
}

// A card under a closed tag is unfinished work under it: the closed tag's rules have ended, so the card is refused, as a new one is
function refuseClosedCard(ctx, card, what) {
  const b = ctx.board();
  for (const tag of card.tags) {
    const closed = b.closedAbove(tag);
    if (!closed) continue;
    const said = closed === tag ? `the tag ${tag} is closed` : `the tag ${tag} stands under ${closed}, which is closed`;
    throw new Refusal(`card ${card.no} cannot ${what}: ${said}, since the rules of ${closed} have ended; nothing is recorded`, `do: ${reopenStep(ctx, closed)}, then run the command again`);
  }
}

const titleKey = (title) => String(title).normalize('NFKC').toLowerCase().replace(/[\p{P}\s`]+/gu, '') || String(title).trim();

function addToCard(ctx, card, inp) {
  const b = ctx.board();
  // an edit cannot add to work that has landed, and a second failing test would take the place of the one the card has
  if (card.landed || card.done || (inp.redTest && card.redTest && inp.redTest.test !== card.redTest.test)) return ctx.retry('--again');
  const given = [inp.criteria].flat().filter((t) => t != null && String(t).trim() !== '')
    .map((t) => (typeof t === 'object' ? { by: b.config.landCheck() ? 'run' : 'see', ...t } : parseCriterion(t, b.config.landCheck()).c));
  const criteria = given.filter((c) => !card.criteria.some((old) => sameCriterion(old, c))).map(criterionText);
  const flags = [];
  if (inp.why && !(card.why ?? '').includes(inp.why)) flags.push('--why', card.why ? `${card.why} · ${inp.why}` : inp.why);
  if (inp.plain && !card.plain) flags.push('--plain', inp.plain);
  if (inp.difficulty && inp.difficulty !== card.difficulty) flags.push('--difficulty', inp.difficulty);
  const tags = inp.tags.filter(Boolean).map(String).filter((t) => !card.tags.includes(t));
  if (tags.length && (!card.accepted || ctx.isOwner)) for (const t of new Set([...card.tags, ...tags])) flags.push('--tag', t);
  if (inp.probe) flags.push('--probe', inp.probe);
  if (inp.brings) {
    const have = criteriaNamed(card.brings);
    const more = criteriaNamed(inp.brings).filter((c) => !have.includes(c));
    if (more.length && have.length + more.length <= 2) for (const c of [...have, ...more]) flags.push('--under', criterionNo(b, c));
    if (inp.redTest && !card.redTest) flags.push('--kind', 'defect', '--test', inp.redTest.test);
    const items = [inp.about ?? []].flat().filter((x) => !card.about.includes(x));
    if (items.length) for (const x of [...card.about, ...items]) flags.push('--about', x);
  }
  const refs = (inp.refs ?? []).filter((r) => !card.refs.includes(r));
  for (const r of refs) flags.push('--ref', r);
  if (!criteria.length && !flags.length) {
    if (inp.brings || card.brings) return ctx.cmd(`show ${card.no}`);
    criteria.push('<criterion>');
  }
  const critFlag = card.criteria.length ? '--add-c' : '--c';
  for (const c of criteria) flags.push(critFlag, c);
  for (const name of ['words', 'by']) if (ctx.args.has(name)) flags.push(`--${name}`, ctx.args.get(name));
  return ctx.cmd(`edit ${card.no} ${flags.map(quote).join(' ')}`);
}

function refuseDuplicates(ctx, inputs) {
  const b = ctx.board();
  const open = [...b.cards.values()].filter((c) => !['done', 'dropped'].includes(b.column(c))).sort(compareNos);
  const listed = new Set();
  const claimed = new Set();
  for (const inp of inputs) {
    const wanted = criteriaNamed(inp.brings);
    for (const at of wanted) {
      const card = open.find((c) => criteriaNamed(c.brings).includes(at));
      if (card) throw new Refusal(`card ${card.no} (${b.column(card)}) names criterion ${criterionNo(b, at)} already: "${cut(card.title, 80)}". Add to it, or file a second card with --again`, addToCard(ctx, card, inp));
      if (claimed.has(at)) throw new Refusal(`two cards of the list name criterion ${criterionNo(b, at)}`, 'do: leave one of the two in the list, or file both with --again');
    }
    for (const at of wanted) claimed.add(at);
    if (wanted.length) continue;
    if (!inp.title || !String(inp.title).trim()) continue;
    const key = titleKey(inp.title);
    const card = open.find((c) => titleKey(c.title) === key);
    if (card) throw new Refusal(`card ${card.no} (${b.column(card)}) has this title already: "${cut(card.title, 80)}". Add to it, or file a second card with --again`, addToCard(ctx, card, inp));
    if (listed.has(key)) throw new Refusal(`the list holds the title "${cut(String(inp.title).trim(), 80)}" twice`, 'do: leave one of the two in the list, or file both with --again');
    listed.add(key);
  }
}

export function plainRefusal(what, problem, tryLine) {
  return new Refusal(`${what} needs a plain line for the owner, and ${problem}: write ${PLAIN_HOW}; nothing is recorded`, tryLine);
}

function refuseWithoutPlain(ctx, inputs, single) {
  inputs.forEach((inp, i) => {
    const problem = plainProblem(inp.plain);
    const notOne = inp.plain != null && typeof inp.plain !== 'string';
    if (inp.brings || !problem || (ctx.isOwner && !notOne)) return;
    if (single) throw plainRefusal(`a ${inp.kind === 'requirement' ? 'requirement' : 'card'} filed without the owner's words`, problem, ctx.retry('--plain "<what goes wrong for the owner, and what he loses>"', { drop: ['plain'] }));
    throw plainRefusal(`card ${i + 1} of the list ("${cut(String(inp.title ?? ''), 50)}")`, problem, `do: give that card "plain": "<what goes wrong for the owner, and what he loses>" in the list, then ${ctx.retry()}`);
  });
}

// only the owner's words and the session that leads the board file work: every other card is a finding,
// and so is a card from a remark on a pull request, whoever files it, since anyone who can comment there, a bot included, wrote it
function filesFinding(ctx, inp) {
  return !ctx.isOwner && !inp.done && (!ctx.isSession || !!inp.remark);
}

// a rule's by: matches only a name the tool gave: the agent it raised, known by what the engine set or by its checkout, and its own words for the
// session that leads the board and for its engine. A name a caller gives itself is matched by no by:
function selfNamed(ctx, inp) {
  if (inp.by) return false;
  const by = ctx.who.by;
  const named = ctx.toolNamedAgent();
  if (named) return named !== by;
  return !(['owner', 'lead'].includes(by) || (by === 'engine' && ctx.command === 'engine'));
}

export function letInLine(b, c) {
  return `card ${c.no} is a finding that ${b.label(c.accepted.decision)}, a rule of the owner's, takes into ${b.column(c)}`;
}

function underAddLine(b, card, under) {
  const at = `criterion ${under.n} of requirement ${under.req.no}`;
  if (card.accepted?.rule === 'under') return `${card.no} breaks ${at}, which the owner agreed: it goes into Ready with no words of his`;
  if (card.accepted) return `${card.no} breaks ${at}, and is in ${b.column(card)}${card.accepted.rule === 'owner' ? ': the owner\'s words took it in' : ''}`;
  return `${card.no} breaks ${at}, and waits in Ideas: ${under.why ?? 'nothing lets it in'}`;
}

export const FINDING_WAITS = 'it waits on the list of findings the owner reads at the release, with no release or engine tag, and no lead or engine takes it into work: only his words, or a rule of his own words that selects it';

export function cmdAdd(ctx) {
  return addCards(ctx, (...given) => {
    filesMatters(...given);
    takeBrings(...given);
  });
}

// what the tool files for itself goes in here, with the words it writes for it
export function addCards(ctx, shape = () => {}) {
  const a = ctx.args;
  const list = a.has('file') || a.pos[0] === '-';
  let inputs;
  if (list) {
    const { data } = readJsonInput(ctx, null);
    const list = Array.isArray(data) ? data : data.cards;
    if (!Array.isArray(list)) throw new Refusal('the input is a JSON array of cards or {"defaults": {…}, "cards": […]}', ctx.retry());
    inputs = list.map((c, i) => ({
      ...normalizeInputCard(typeof c === 'string' ? { title: c } : c, Array.isArray(data) ? {} : data.defaults ?? {}),
      linkFix: listLinkFix(ctx, `card ${i + 1} of the list`),
    }));
  } else {
    if (!a.pos[0] && !a.has('under')) throw new UsageError(changesProduct(ctx.board()) ? 'add needs what the card brings the code to: the criteria of a requirement' : 'add needs a title', changesProduct(ctx.board()) ? `${ctx.m} add --under <requirement>.<n>` : `${ctx.m} add "<title>" --c "<criterion>"`);
    inputs = [{ ...normalizeInputCard({
      title: a.pos.join(' '), why: a.get('why'), plain: a.get('plain'), criteria: a.all('c'), probe: a.get('probe'), class: a.get('class'), difficulty: a.get('difficulty'), kind: a.get('kind'), area: a.get('area'),
      tags: a.all('tag'), after: a.all('after'), caused_by: a.all('caused-by'), from: a.all('from'), related: a.all('related'), doc: a.has('doc') ? docFromFlag(ctx) : null, repo: a.get('repo'), done: a.bool('done'),
      note: a.get('note'), top: a.bool('top'), priority: a.get('priority'), window: a.get('window'), refs: a.all('ref'), out: a.get('out'), once: a.bool('once'), for: a.get('for'), needs: a.all('needs'), result: a.get('result'), on: a.get('on'), remark: a.get('remark'), under: a.all('under'), test: a.get('test'), seen: a.get('seen'), about: a.all('about'),
    }, {}), linkFix: linkFix(ctx) }];
  }
  if (a.has('parts')) {
    if (list || a.get('for') !== 'owner') throw new Refusal(`--parts holds what only the asker writes on a task of the owner's own: it goes on one card filed with --for owner; nothing is recorded`, ctx.retry('', { drop: ['parts'] }));
    inputs[0].asked = readParts(ctx, 'task');
  }
  const filer = inputs.some((inp) => inp.kind === 'requirement' && !(inp.remark && changesProduct(ctx.board()))) ? ctx.agentHere() : null;
  if (filer) {
    const listed = a.has('file') || a.pos[0] === '-';
    throw new Refusal(`a requirement is filed by the session that leads the board or by the owner: this call comes from ${filer}, an agent of this board, which files what the product should promise as a finding; nothing is recorded`, listed ? `do: leave "kind": "requirement" out of the list, then ${ctx.retry()}` : ctx.retry('', { drop: ['kind'] }));
  }
  // a list is refused before its first card is filed
  inputs.forEach((inp, i) => {
    const empty = emptyCriterion(inp.criteria);
    if (!empty) return;
    if (list) throw new Refusal(`card ${i + 1} of the list: ${empty}; nothing is recorded`, `do: give that card its criterion as a sentence, then ${ctx.retry()}`);
    parseCriteria(ctx, inp.criteria, false);
  });
  shape(ctx, inputs, { list });
  if (inputs.some((inp) => inp.done)) ctx.requireConsole('filing a card as done');
  // a requirement brought with a change on its way is agreed by the yes on the change, so its words only file it
  if (a.has('words') && !a.has('file') && a.pos[0] !== '-' && !a.has('with') && !a.has('in')) inputs[0].acceptNow = true;
  if (a.has('with')) {
    if (inputs.length !== 1 || a.has('file') || a.pos[0] === '-') throw new UsageError('--with files one new requirement with the cards it travels with: give it on the command line', `${ctx.m} add "<title>" --kind requirement --plain "…" --c "<criterion>" --from <branch> --with <card>`);
    if (inputs[0].kind !== 'requirement') throw new Refusal('--with files a new requirement with the cards that build it: give --kind requirement, or change a requirement that exists with edit <requirement> … --with <card>; nothing is recorded', ctx.retry('--kind requirement'));
    if (a.bool('done')) throw new Refusal('a requirement is never declared done: it comes into force when the last of its cards lands; nothing is recorded', ctx.retry('', { drop: ['done'] }));
    inputs[0].with = withCards(ctx);
  }
  if (a.has('in')) {
    if (a.has('with')) throw new UsageError('--in brings the new requirement into a change on its way as one of its parts, --with files a change of its own: give one of them', ctx.retry('', { drop: ['with'] }));
    if (inputs.length !== 1 || a.has('file') || a.pos[0] === '-') throw new UsageError('--in brings one new requirement into a change: give it on the command line', `${ctx.m} add "<title>" --kind requirement --plain "…" --c "<criterion>" --from <branch> --in C<n>`);
    if (inputs[0].kind !== 'requirement') throw new Refusal('--in brings a new requirement into a change as one of its parts: give --kind requirement; nothing is recorded', ctx.retry('--kind requirement'));
    if (a.bool('done')) throw new Refusal('a requirement is never declared done: it comes into force with the change it is a part of; nothing is recorded', ctx.retry('', { drop: ['done'] }));
    inputs[0].inChange = inChange(ctx);
  }
  inputs.forEach((inp, i) => {
    if (inp.priority == null) return;
    const where = inputs.length > 1 ? `card ${i + 1} of the list: ` : '';
    inp.priority = priorityArg(ctx, inp.priority);
    if (inp.kind === 'requirement') throw new Refusal(`${where}a requirement takes no priority: nobody works one; nothing is recorded`, ctx.retry('', { drop: ['priority'] }));
    if (inp.done) throw new Refusal(`${where}a card filed done takes no priority; nothing is recorded`, ctx.retry('', { drop: ['priority'] }));
  });
  inputs.forEach((inp, i) => {
    if (inp.window == null) return;
    const where = inputs.length > 1 ? `card ${i + 1} of the list: ` : '';
    inp.window = windowArg(ctx, inp.window, { where });
    if (inp.kind === 'requirement') throw new Refusal(`${where}a requirement takes no window: nobody works one; nothing is recorded`, ctx.retry('', { drop: ['window'] }));
    if (inp.done) throw new Refusal(`${where}a card filed done takes no window: no work on it starts; nothing is recorded`, ctx.retry('', { drop: ['window'] }));
  });
  inputs.forEach((inp, i) => {
    inp.refs = refsArg(ctx, inp.refs);
    inp.out = outArg(ctx, inp.out, inp.refs);
    inp.tags = tagsArg(ctx, inp.tags, inputs.length > 1 ? `card ${i + 1} of the list: ` : '');
  });
  inputs.forEach((inp, i) => {
    const problem = docProblem(inp.doc);
    if (problem) throw new Refusal(`card ${i + 1} of the list: ${problem}; nothing is recorded`, `do: give that card "doc" as one string of at most ${DOC_MAX} characters, then ${ctx.retry()}`);
    const links = linkRefs(ctx, inp.from, inp.related, { fix: inp.linkFix });
    const reqs = isMatter(inp) ? requirementsNamed(ctx.board(), [...links.cards, ...links.related]) : [];
    if (reqs.length) {
      const no = reqs.map((r) => String(r.no));
      throw new Refusal(`${matterNames(inputs.length > 1 ? `card ${i + 1} of the list` : 'this card', reqs)}; nothing is recorded`, inp.linkFix(no));
    }
    inp.finding = filesFinding(ctx, inp);
    if (inp.finding) {
      inp.workTags = inp.tags;
      inp.tags = ctx.board().findingTagsOf(inp.tags);
    }
  });
  refuseNewTag(ctx, inputs.flatMap((i) => i.tags));
  refuseClosedTags(ctx, inputs.flatMap((i) => i.tags));
  inputs.forEach((inp, i) => {
    const where = inputs.length > 1 ? `card ${i + 1} of the list: ` : '';
    forValue(ctx, inp.for, where);
    needsList(ctx, inp.needs, where);
    resultValue(ctx, inp.result, inp.on, where);
  });
  refuseOwnTaskWithoutWhat(ctx, inputs);
  refuseRepeats(ctx, inputs, titleKey);
  if (!a.bool('again')) refuseDuplicates(ctx, inputs);
  refuseWithoutPlain(ctx, inputs, !(a.has('file') || a.pos[0] === '-'));
  const res = fileCards(ctx, inputs);
  if (res.length) ctx.out(classesText(res.map((r) => r.card)));
  const filed = ctx.board();
  res.forEach((r, i) => {
    const c = filed.cards.get(r.card.id);
    if (inputs[i].brings && inputs[i].under?.req) ctx.out(underAddLine(filed, c, inputs[i].under));
    const waits = unnamedLine(ctx, c);
    if (waits) ctx.out(waits);
  });
  for (const r of res) for (const line of waitingLines(ctx, filed, filed.cards.get(r.card.id))) ctx.out(line);
  const findings = res.filter((r) => filed.cards.get(r.card.id).finding && !filed.cards.get(r.card.id).accepted);
  for (const r of res) {
    const c = filed.cards.get(r.card.id);
    if (c.finding && c.accepted?.rule === 'decision') ctx.out(letInLine(filed, c));
  }
  if (findings.length) ctx.out(`${findings.length > 1 ? 'cards' : 'card'} ${findings.map((r) => r.card.no).join(' ')} ${findings.length > 1 ? 'are findings' : 'is a finding'}: ${FINDING_WAITS} (${ctx.cmd('list findings')})`);
  engineTagNotes(ctx, res.map((r) => r.card)).forEach((n) => ctx.out(n));
  if (res.length === 1 && ctx.board().column(res[0].card) === 'ready' && ctx.board().unshaped(res[0].card)) {
    ctx.next(shapeCmd(ctx, ctx.board().cards.get(res[0].card.id)));
  }
  return { cards: res.map((r) => r.card.no) };
}

function sameCriterion(x, y) {
  return !!x && !!y && x.by === y.by && x.text === y.text && (x.check ?? null) === (y.check ?? null);
}

function refuseHandBack(ctx, card) {
  if (card.done || card.landed) throw new Refusal(`card ${card.no} is done: the owner's tick closed it, so it stays his`, ctx.cmd(`show ${card.no}`));
  if (card.accepted) throw new Refusal(`card ${card.no} is a task the owner took: only his exact words hand it back to the agents; nothing is recorded`, ctx.retry(`--words "<the owner's exact words>"`, { drop: ['words', 'by'] }));
  if (card.by !== ctx.who.by) throw new Refusal(`card ${card.no} is the owner's own task, added by ${card.by}: only the agent that added it hands it back to the agents`, ctx.cmd(`show ${card.no}`));
}

function editNeedsOwner(b, card, set) {
  if (!card.accepted) return null;
  if (set.tags) {
    const was = [...new Set(card.tags)].sort().join('\0');
    const now = [...new Set(set.tags)].sort().join('\0');
    if (was !== now) return `changing the tags of card ${card.no}`;
  }
  if (set.after) {
    const waits = b.cardsOf(set.after.filter((id) => !card.after.includes(id))).filter((c) => !c.accepted);
    if (waits.length) return `making card ${card.no} wait after card${waits.length > 1 ? 's' : ''} ${waits.map((c) => c.no).join(' ')}, which ${waits.length > 1 ? 'are' : 'is'} not accepted`;
  }
  if (set.brings) return `changing what card ${card.no} brings the code to`;
  if (set.class && CLASSES.indexOf(set.class) < CLASSES.indexOf(card.class)) return `lowering the class of card ${card.no} from ${card.class} to ${set.class}`;
  if (set.kind && set.kind !== card.kind) return `changing the kind of card ${card.no}`;
  if ('for' in set && (set.for ?? null) !== (card.for ?? null)) return set.for ? `making card ${card.no} the owner's own task` : `making card ${card.no} work for an agent`;
  if ('result' in set && ((set.result ?? null) !== (card.result ?? null) || (set.on ?? null) !== (card.on ?? null))) return `changing where the result of card ${card.no} goes`;
  if ('needs' in set && JSON.stringify([...(set.needs ?? [])].sort()) !== JSON.stringify([...(card.needs ?? [])].sort())) return `changing what card ${card.no} needs`;
  if (set.criteria) {
    if (set.criteria.length < card.criteria.length) return `removing a criterion of card ${card.no}`;
    for (let i = 0; i < card.criteria.length; i++) {
      const old = card.criteria[i];
      const now = set.criteria[i];
      if (sameCriterion(old, now)) continue;
      if (old.by !== 'run' || now.by !== 'run') return `changing the [${old.by}] criterion ${i + 1} of card ${card.no}`;
    }
  }
  return null;
}

// an edit that names a requirement on a matter, or makes product work a matter, meets what filing one meets
function refuseIntoMatter(ctx, card, set) {
  const b = ctx.board();
  const next = { ...card, ...set };
  next.result = resultAfter(card, next);
  if (!isMatter(next)) {
    const items = b.itemsOf(card);
    if (items.length) throw new Refusal(`card ${card.no} holds what goes out (${items.map((d) => b.label(d)).join(' ')}), and only a matter, work that does not change the product, holds it; nothing is recorded`, ctx.cmd(`show ${card.no}`));
    if ((isMatter(card) || ['idea', 'requirement'].includes(card.kind)) && changesProduct(b) && !unagreedChanges(b, card).length && !next.brings && !['requirement', 'idea'].includes(next.kind)) throw new Refusal(`card ${card.no} would hold no text of its own: it has words of its own as ${isMatter(card) ? 'a matter' : card.kind === 'idea' ? 'an idea' : 'a requirement'}, and work that changes the product reads as the criteria it names; nothing is recorded`, ctx.retry('--under <requirement>.<n>', { drop: ['under'] }));
    return;
  }
  const was = isMatter(card);
  const held = was ? [...card.from_cards, ...card.related] : [];
  const reqs = requirementsNamed(b, [...next.from_cards, ...next.related].filter((id) => !held.includes(id)));
  if (reqs.length) {
    const back = reqs.flatMap((r) => [...(card.from_cards.includes(r.id) ? [`--unfrom ${r.no}`] : []), ...(card.related.includes(r.id) ? [`--unrelated ${r.no}`] : [])]);
    throw new Refusal(`${matterNames(`card ${card.no}`, reqs)}; nothing is recorded`, back.length ? ctx.retry(back.join(' ')) : ctx.cmd(`show ${card.no}`));
  }
  if (was) return;
  const ch = changesOfCard(b, card)[0];
  if (ch) throw new Refusal(`card ${card.no} builds C${ch.no}, which changes the product, so it is no matter; nothing is recorded`, ctx.cmd(`show C${ch.no}`));
  if (card.accepted && card.accepted.rule !== 'owner' && !ctx.isOwner && !matterRule(b, next)) throw new Refusal(`card ${card.no} went into work without the owner's words, and a matter takes his yes or a rule of his own words: making it one waits for him; nothing is recorded`, ctx.retry('--words "<his exact words>"'));
}

const EDIT_FIELDS = ['title', 'why', 'plain', 'c', 'add-c', 'replace-c', 'class', 'difficulty', 'kind', 'area', 'tag', 'after', 'caused-by', 'repo', 'doc', 'ref', 'unref', 'replace-ref', 'out', 'for', 'needs', 'result', 'on', 'probe', 'window', 'under', 'test', 'about', 'parts'];

function linkTargets(ctx, card, tokens, flag) {
  const b = ctx.board();
  return linkTokens(tokens).filter((t) => !farLink(ctx, t)).map((t) => {
    const near = farParts(t);
    const p = parseLabel(near ? String(near.no) : t);
    if (!p || p.kind !== 'card') throw new Refusal(`--${flag} takes cards, got ${t}`, ctx.cmd(`edit ${card.no} --${flag} "<a card on the board>"`));
    const target = b.find('card', p.no);
    if (!target) throw new Refusal(`there is no card ${t.replace(/^#/, '')}: a card links only to cards on the board`, ctx.cmd(`show ${card.no}`));
    return target;
  });
}

function farLink(ctx, token) {
  const far = farParts(token);
  if (!far) return null;
  const hit = boardsNamed(knownBoards(ctx.env), far.name);
  if (hit.length === 1 && hit[0].root === realpath(ctx.root)) return null;
  return { far, hit };
}

function takeBackFarLinks(ctx, card, set, field, flag) {
  const tokens = linkTokens(ctx.args.all(flag));
  for (const t of tokens) {
    const link = farLink(ctx, t);
    if (!link) continue;
    const { far, hit } = link;
    const boards = hit.map((x) => readBoard(x.root)).filter(Boolean);
    const named = far.name.toLowerCase();
    const holds = set[field] ?? card[field];
    const matched = holds.filter((y) => {
      const other = boards.find((o) => o.loop === y.board);
      if (!other && y.name.toLowerCase() !== named) return false;
      const c = other?.find('card', far.no);
      return y.no === far.no || (c != null && (y.no === c.no || y.no === c.alias));
    });
    if (!matched.length) throw new Refusal(`card ${card.no} holds no such link to ${t}: a link another board holds to this card is taken back on that board`, ctx.cmd(`show ${card.no}`));
    if (new Set(matched.map((y) => y.board)).size > 1) throw new Refusal(`${far.name} names ${matched.length} boards card ${card.no} links to: write the board's key, as in <key>#${far.no}`, ctx.cmd(`show ${card.no}`));
    set[field] = holds.filter((y) => !matched.includes(y));
  }
}

// an accepted card not done keeps a requirement behind it: taking back the last link that backs it is refused, and names the way to put another first
function lastBacking(ctx, card, from, gone) {
  const b = ctx.board();
  if (!card.accepted || card.kind === 'requirement' || b.isDone(card) || card.mark === 'dropped' || exempt(card) || !changesProduct(b)) return;
  if (unbacked(b, card) || !unbacked(b, { ...card, from_cards: from })) return;
  const reqs = gone.filter((t) => t.kind === 'requirement');
  throw new Refusal(`card ${card.no} would be left with ${HELD}: ${reqs.length ? `requirement ${reqs.map((r) => r.no).join(' ')} is` : `card ${gone.map((t) => t.no).join(' ')} leads to`} the last agreed requirement it stands under; nothing is recorded`, `do: put it under the requirement that replaces it first (${ctx.cmd(`edit ${card.no} --from <requirement>`)}), then ${ctx.retry()}`);
}

function takeBackLinks(ctx, card, set) {
  takeBackFarLinks(ctx, card, set, 'far_from', 'unfrom');
  takeBackFarLinks(ctx, card, set, 'far_related', 'unrelated');
  const notes = [];
  const fromTargets = linkTargets(ctx, card, ctx.args.all('unfrom'), 'unfrom');
  const relatedTargets = linkTargets(ctx, card, ctx.args.all('unrelated'), 'unrelated');
  if (fromTargets.length) {
    const from = set.from_cards ?? card.from_cards;
    for (const t of fromTargets) {
      if ((set.brings ?? card.brings ?? []).some((x) => x.ref === t.id)) throw new Refusal(`card ${card.no} brings the code to requirement ${t.no}, so it stands under it: name what it brings the code to instead; nothing is recorded`, ctx.cmd(`edit ${card.no} --under <requirement>.<n>`));
      if (from.includes(t.id)) continue;
      if (t.from_cards.includes(card.id)) throw new Refusal(`card ${t.no} came from card ${card.no}: take the link back on card ${t.no}`, ctx.cmd(`edit ${t.no} --unfrom ${card.no}`));
      throw new Refusal(`card ${card.no} did not come from card ${t.no}`, ctx.cmd(`show ${card.no}`));
    }
    set.from_cards = from.filter((id) => !fromTargets.some((t) => t.id === id));
    lastBacking(ctx, { ...card, ...set, from_cards: card.from_cards }, set.from_cards, fromTargets);
  }
  if (relatedTargets.length) {
    const related = set.related ?? card.related;
    for (const t of relatedTargets) {
      if (related.includes(t.id)) continue;
      if (t.related.includes(card.id)) throw new Refusal(`card ${t.no} names card ${card.no} as related: take the link back on card ${t.no}`, ctx.cmd(`edit ${t.no} --unrelated ${card.no}`));
      throw new Refusal(`card ${card.no} is not related to card ${t.no}`, ctx.cmd(`show ${card.no}`));
    }
    set.related = related.filter((id) => !relatedTargets.some((t) => t.id === id));
    for (const t of relatedTargets) {
      if (t.related.includes(card.id)) notes.push(`card ${t.no} still names card ${card.no} as related: take it back there too: ${ctx.cmd(`edit ${t.no} --unrelated ${card.no}`)}`);
    }
  }
  return notes;
}

// a list or range of cards gets the same edit on each, or nothing: every card is checked before anything is recorded
export function cmdEdit(ctx) {
  const a = ctx.args;
  const cards = parseCards(ctx, a.pos, { what: 'card' });
  if (cards.length === 1) return editCard(ctx, cards[0]);
  if (a.has('with')) throw new UsageError(`a change travels with cards to one requirement: the edit of ${cards.length} cards takes no --with`, ctx.cmd(`edit <requirement> --add-c "…" --with <card>`));
  if (a.has('probe')) throw new Refusal(`a probe is registered on one card: the edit of ${cards.length} cards takes no probe, so nothing is recorded`, ctx.cmd(`edit ${cards[0].no} --probe "<a command that exits 1 while the fault is there>"`));
  if (a.has('priority')) throw new Refusal(`the edit of ${cards.length} cards takes no priority, so nothing is recorded`, ctx.cmd(`move ${cards.map((c) => c.no).join(',')} --priority <n>`));
  const items = [];
  const append = ctx.append;
  ctx.append = (list) => {
    const got = Array.isArray(list) ? list : [list];
    if (got.some((x) => x.do === 'change')) throw new Refusal(`the edit of ${cards.length} cards changes an agreed text, which waits for the owner as a proposal: edit those cards one at a time; nothing is recorded`, ctx.cmd(`edit ${cards[0].no} --title "…"`));
    items.push(...got);
    return [];
  };
  try {
    for (const card of cards) editCard(ctx, card);
  } finally {
    ctx.append = append;
  }
  if (items.length) ctx.append(items);
}

function refuseWorkersEdit(ctx, b, card) {
  const ob = !ctx.isOwner && b.inOpenBatch(card) ? b.batchOf(card) : null;
  if (ob?.workers.includes(ctx.who.by)) throw new Refusal(`you carry B${ob.no}: its worker does not edit its cards; the report is the record`, `do: say it in the report of B${ob.no}: a proof line, a note, a card in "found", or the card as "stuck" with the question`);
}

function editCard(ctx, card) {
  const a = ctx.args;
  const b = ctx.board();
  const set = {};
  refuseWorkersEdit(ctx, b, card);
  refuseCardText(ctx, card);
  if (a.has('title')) set.title = a.get('title');
  if (a.has('why')) set.why = a.get('why');
  if (a.has('plain')) {
    const problem = ctx.isOwner ? (hasWords(a.get('plain')) ? null : 'it holds no letter or digit') : plainProblem(a.get('plain'));
    if (problem) throw plainRefusal(`${card.kind === 'requirement' ? 'requirement' : 'card'} ${card.no}`, problem, ctx.retry('--plain "<what goes wrong for the owner, and what he loses>"', { drop: ['plain'] }));
    set.plain = String(a.get('plain')).trim();
  }
  if (a.has('c') && card.criteria.length) {
    throw new Refusal(`card ${card.no} already has ${card.criteria.length} criteri${card.criteria.length === 1 ? 'on' : 'a'}: --c would not say whether to add or replace them, so nothing is recorded`,
      `do: add one with ${ctx.cmd(`edit ${card.no} --add-c "<criterion>"`)}, or replace the whole list with ${ctx.cmd(`edit ${card.no} --replace-c "<criterion>"`)} (repeat the flag for each criterion)`);
  }
  if (a.has('c') && a.has('replace-c')) {
    throw new Refusal(`card ${card.no}: --c and --replace-c both given would drop the criteria of one of them without a word, so nothing is recorded`,
      `do: give the whole list under --replace-c, repeating the flag for each criterion: ${ctx.cmd(`edit ${card.no} --replace-c "<criterion>"`)}`);
  }
  if (a.has('c')) set.criteria = parseCriteria(ctx, a.all('c'), b.config.landCheck());
  // one empty --replace-c and nothing else is no criterion but the call that takes every criterion off
  if (a.has('replace-c')) set.criteria = a.all('replace-c').length === 1 && a.get('replace-c') === '' ? [] : parseCriteria(ctx, a.all('replace-c'), b.config.landCheck());
  if (a.has('add-c')) {
    const base = set.criteria ?? card.criteria;
    const added = parseCriteria(ctx, a.all('add-c'), b.config.landCheck()).filter((c) => !base.some((old) => sameCriterion(old, c)));
    if (added.length) set.criteria = [...base, ...added];
  }
  if (a.has('class')) {
    if (!CLASSES.includes(a.get('class'))) throw new Refusal(`class is routine, standard or critical, got ${a.get('class')}`, ctx.retry());
    set.class = a.get('class');
  }
  if (a.has('difficulty')) {
    if (!DIFFICULTIES.includes(a.get('difficulty'))) throw new Refusal(`difficulty is mechanical, ordinary, hard or hardest, got ${a.get('difficulty')}`, ctx.retry());
    set.difficulty = a.get('difficulty');
  }
  if (a.has('kind')) {
    if (!KINDS.includes(a.get('kind'))) throw new Refusal(`kind is ${KINDS_TEXT}, got ${a.get('kind')}`, ctx.retry());
    set.kind = a.get('kind');
  }
  if (a.has('area')) set.area = a.get('area') || null;
  if (a.has('tag')) set.tags = tagsArg(ctx, a.all('tag'));
  if (a.has('after')) set.after = waitList(ctx, a.all('after'));
  if (a.has('caused-by')) set.caused_by = refList(ctx, a.all('caused-by'));
  if (a.has('from') || a.has('related')) {
    const alone = !EDIT_FIELDS.some((f) => a.has(f));
    const l = linkRefs(ctx, a.all('from'), a.all('related'), { fix: linkFix(ctx, { alone }), self: card });
    if (a.has('from') && (l.from || (!l.cards.length && !l.far.from.length))) set.from = l.from;
    for (const [field, add] of [['far_from', l.far.from], ['far_related', l.far.related]]) {
      const fresh = add.filter((x) => !card[field].some((y) => y.board === x.board && y.no === x.no));
      if (fresh.length) set[field] = [...card[field], ...fresh];
    }
    if (l.cards.some((id) => !card.from_cards.includes(id))) set.from_cards = [...new Set([...card.from_cards, ...l.cards])];
    if (l.related.some((id) => !card.related.includes(id))) set.related = [...new Set([...card.related, ...l.related])];
  }
  if (a.has('repo')) set.repo = a.get('repo') || null;
  if (a.has('doc')) set.doc = docFromFlag(ctx) || null;
  if (a.has('replace-ref') && (a.has('ref') || a.has('unref'))) {
    throw new Refusal(`card ${card.no}: --replace-ref sets the whole list, and with --ref or --unref it would drop or add references of one of them without a word, so nothing is recorded`,
      `do: give the whole list under --replace-ref, repeating the flag for each reference: ${ctx.cmd(`edit ${card.no} --replace-ref <system>:<key>`)}`);
  }
  if (a.has('replace-ref')) set.refs = refsArg(ctx, a.all('replace-ref'));
  else if (a.has('ref') || a.has('unref')) {
    set.refs = refsEdit(ctx, card, { add: a.all('ref'), unref: a.all('unref') }) ?? card.refs ?? [];
  }
  if (a.has('out')) set.out = outArg(ctx, a.get('out'), set.refs ?? card.refs);
  if (a.has('for')) set.for = forEditValue(ctx, a.get('for'));
  if (a.has('parts')) {
    if (('for' in set ? set.for : card.for) !== 'owner') throw new Refusal(`--parts holds what only the asker writes on a task of the owner's own, and card ${card.no} is not one; nothing is recorded`, ctx.retry('', { drop: ['parts'] }));
    set.asked = readParts(ctx, 'task');
  }
  if (a.has('needs')) set.needs = needsList(ctx, a.all('needs'));
  if (a.has('result') || a.has('on')) {
    const r = resultValue(ctx, a.has('result') ? a.get('result') : card.result, a.has('on') ? a.get('on') : a.has('result') && a.get('result') !== 'record' ? null : card.on);
    set.result = r.result;
    set.on = r.on;
  }
  if (a.has('window')) {
    set.window = windowArg(ctx, a.get('window'), { clear: true });
    refuseWindow(ctx, b, card, set.kind ?? card.kind);
  }
  const priority = a.has('priority') ? priorityArg(ctx, a.get('priority'), { clear: true }) : undefined;
  if (priority !== undefined) refusePriority(ctx, b, card, set.kind ?? card.kind);
  if (a.has('in')) {
    if (a.has('with')) throw new UsageError('--in adds this text to a change on its way as one of its parts, --with files a change of its own: give one of them', ctx.retry('', { drop: ['with'] }));
    return editIn(ctx, card, set);
  }
  if (a.has('with')) return editWith(ctx, card, set);
  bringsEdit(ctx, card, set);
  const notes = [...takeBackLinks(ctx, card, set), ...engineTagNotes(ctx, 'tags' in set ? [{ no: card.no, tags: set.tags }] : [])];
  const keys = Object.keys(set);
  if (!keys.length && !a.has('probe') && priority === undefined) throw new UsageError('edit needs at least one field', ctx.retry(namesOnly(b, card) ? '--under <requirement>.<n>' : '--c "<criterion>"'));
  if (b.inOpenBatch(card)) {
    const ob = b.batchOf(card);
    const same = (x, y) => JSON.stringify([...(x ?? [])].sort()) === JSON.stringify([...(y ?? [])].sort());
    if ('needs' in set && !same(set.needs, card.needs)) throw new Refusal(`card ${card.no} is in work in B${ob.no}: what it needs changes only out of a batch, since its worker was sent where the old needs were met`, ctx.cmd(`cancel B${ob.no} --why "…"`));
    if ('result' in set && ((set.result ?? null) !== (card.result ?? null) || (set.on ?? null) !== (card.on ?? null))) throw new Refusal(`card ${card.no} is in work in B${ob.no}: where its result goes changes only out of a batch, since B${ob.no} lands as it was opened`, ctx.cmd(`cancel B${ob.no} --why "…"`));
  }
  if (b.inOpenBatch(card) && notToWorker({ kind: set.kind ?? card.kind, for: 'for' in set ? set.for : card.for })) {
    const ob = b.batchOf(card);
    throw new Refusal(`card ${card.no} is in work in B${ob.no}: it becomes ${(set.kind ?? card.kind) === 'requirement' ? 'a requirement' : "the owner's own task"} only out of a batch, since no worker may carry it`, ctx.cmd(`cancel B${ob.no} --why "…"`));
  }
  if ('for' in set && card.for === 'owner' && set.for == null && !ctx.isOwner) refuseHandBack(ctx, card);
  keepsMatter(ctx, card, set);
  if (set.criteria?.length && b.closedByLead(card)) ctx.requireConsole(`giving a criterion to card ${card.no}, a reported matter with none,`);
  const owners = editNeedsOwner(b, card, set);
  if (set.tags) refuseNewTag(ctx, set.tags);
  if (set.tags) refuseClosedTags(ctx, set.tags.filter((t) => !card.tags.includes(t)));
  const textChanges = card.kind === 'requirement' && card.accepted && agreedText({ ...card, ...set, criteria: set.criteria ?? card.criteria }) !== agreedText(card);
  // an import of requirement files files every change of an agreed text for the owner, whatever hangs under it
  if (textChanges && (ctx.importing || waitsAsProposal(ctx, { what: 'edit', on: card.id }))) {
    if (a.has('probe')) throw new Refusal(`this edit changes the agreed text of requirement ${card.no}, which has cards under it, so it waits as a proposal: register the probe in an edit of its own; nothing is recorded`, ctx.retry('', { drop: ['probe'] }));
    proposeChange(ctx, { what: 'edit', on: card.id, set, base: agreedText(card), summary: `the ${partsText(keys)} of requirement ${card.no} (${cut(card.title, 60)})` });
    notes.forEach((n) => ctx.out(n));
    return;
  }
  const reads = readsAfter(b, card, set);
  const criteria = reads ? reads.criteria : set.criteria;
  const hisTick = owners && criteria && card.criteria.some((c) => c.by === 'owner' && !criteria.some((x) => sameCriterion(c, x)));
  if (owners && textChanges) ctx.requireOwner('promise', `on requirement ${card.no}, ${owners}`);
  else if (hisTick) ctx.requireOwner('tick', `on an accepted card, removing or changing a criterion of card ${card.no} that waits for his tick`);
  else if (owners) ctx.requireConsole(`on an accepted card, ${owners}`);
  // only the owner's words agree a requirement: a card taken into work that anyone else makes one goes back to waiting for his yes
  const proposes = set.kind === 'requirement' && card.kind !== 'requirement' && !!card.accepted && !ctx.isOwner;
  if (proposes && !(set.plain ?? card.plain)) throw plainRefusal(`requirement ${card.no}`, plainProblem(null), ctx.retry('--plain "<what goes wrong for the owner, and what he loses>"'));
  refuseIntoMatter(ctx, card, set);
  const staleBefore = textChanges ? new Set([...b.cards.values()].filter((c) => b.suspended(c)).map((c) => c.id)) : null;
  let probeLine = null;
  if (a.has('probe')) {
    const r = registerProbe(ctx, card, a.get('probe'));
    if (r.passes) throw new Refusal(`the probe passes already: it shows nothing (R${r.run.no}); nothing of the edit is recorded`, ctx.retry('', { drop: ['probe'] }) + ' --probe "<a command that fails now>"');
    if (r.unrun) throw new Refusal(`the probe shows nothing (R${r.run.no}): ${unrunText(r.run)}; nothing of the edit is recorded`, ctx.retry('', { drop: ['probe'] }) + ' --probe "<a command that exits 1 while the fault is there>"');
    probeLine = `P${r.probe.no} registered: red now (R${r.run.no})`;
  }
  const asked = criteriaBack(ctx, card, criteria);
  const backs = [asked, wordingBack(ctx, card, reads ? (asked ? {} : { title: reads.title, why: reads.why }) : set)].filter(Boolean);
  const carriedBelow = b.dropsCarriedCriteria(card, set);
  const reading = card.kind === 'requirement' ? readingAgainKeys(b) : null;
  const moved = priority !== undefined && (card.priority ?? null) !== priority ? [{ do: 'card.priority', card: card.id, priority, rank: b.maxRank() + 1 }] : [];
  const shown = priority === undefined ? keys : [...keys, 'priority'];
  const { title } = card;
  if (keys.length) ctx.append([{ do: 'card.edit', card: card.id, set, ...(card.kind === 'requirement' || set.kind === 'requirement' ? { tests: OWN_TESTS } : {}), ...(carriedBelow ? { carriedBelow: true } : {}) }, ...moved, ...backs.map((x) => x.event)]);
  else if (moved.length) ctx.append(moved);
  const follow = 'title' in set ? followTitle(ctx, title, card.id) : null;
  if (probeLine) ctx.out(probeLine);
  const said = { brings: 'what it brings the code to', red_test: 'its failing test', about: 'the items it is about' };
  ctx.out(`${card.no} edited${shown.length ? `: ${shown.map((k) => said[k] ?? k).join(', ')}` : ''} · ${cardLine(ctx, ctx.board().cards.get(card.id))}`);
  if (proposes) ctx.out(`requirement ${card.no} waits for his yes: only the owner's words agree it (${ctx.cmd(`accept ${card.no} --words "<his exact words>"`)})`);
  const waits = set.brings ? unnamedLine(ctx, ctx.board().cards.get(card.id)) : null;
  if (waits) ctx.out(waits);
  if (priority !== undefined) waitingLines(ctx, ctx.board(), ctx.board().cards.get(card.id)).forEach((line) => ctx.out(line));
  if (a.has('window')) windowLines(ctx, ctx.board().cards.get(card.id)).forEach((line) => ctx.out(line));
  if (follow) ctx.out(follow);
  backs.forEach((x) => ctx.out(x.line));
  if (staleBefore) aboveLines(ctx, card, staleBefore);
  if (reading) tellReadAgain(ctx, reading).forEach((l) => ctx.out(l));
  notes.forEach((n) => ctx.out(n));
}

const TEXT_PARTS = ['title', 'plain', 'criteria', 'doc'];

// the cards a change travels with: work still to land, one change at a time
export function withCards(ctx, req = null) {
  const b = ctx.board();
  const cards = parseCards(ctx, ctx.args.all('with'), { what: 'cards the change travels with' });
  for (const c of cards) {
    if (req && c.id === req.id) throw new Refusal(`a change to requirement ${req.no} travels with the cards that build it, not with the requirement itself; nothing is recorded`, ctx.retry('', { drop: ['with'] }) + ' --with <card>');
    if (c.kind === 'requirement') throw new Refusal(`card ${c.no} is a requirement: a change travels with the cards that build it, never with a requirement; nothing is recorded`, ctx.cmd(`show ${c.no}`));
    if (c.mark === 'dropped') throw new Refusal(`card ${c.no} is dropped: a change travels with work still to land; nothing is recorded`, ctx.cmd(`reopen ${c.no} --why "…"`));
    if (c.landed || c.done) throw new Refusal(`card ${c.no} has ${c.landed ? 'landed' : 'been declared done'} already: a change travels with work still to land, and comes into force when the last of it lands; nothing is recorded`, ctx.cmd(`show ${c.no}`));
    if (isMatter(c)) throw new Refusal(`card ${c.no} is a matter, work that does not change the product: a change of a requirement travels only with cards that build it; nothing is recorded`, ctx.cmd(`show ${c.no}`));
    const other = changesOfCard(b, c);
    if (other.length) throw new Refusal(`card ${c.no} builds C${other[0].no} already (${cut(other[0].summary, 80)}): a card builds one change at a time; nothing is recorded`, ctx.cmd(`show C${other[0].no}`));
  }
  return cards;
}

// a card a change travels with stands under the requirement it changes: the same link it came from
export function linkUnder(b, req, cards) {
  return cards.map((c) => ({ card: c, set: { ...(c.from_cards.includes(req.id) ? {} : { from_cards: [...c.from_cards, req.id] }), ...namesToo(c, req.id) } }))
    .filter((x) => Object.keys(x.set).length).map((x) => ({ do: 'card.edit', card: x.card.id, set: x.set }));
}

// edit <requirement> … --with <card> files a change of its text that travels with the card, or with no text puts the card into the change on its way
function editWith(ctx, card, set) {
  const a = ctx.args;
  const b = ctx.board();
  if (card.kind !== 'requirement') throw new Refusal(`card ${card.no} is no requirement: a change of what is promised travels with cards to a requirement; nothing is recorded`, ctx.cmd(`edit <requirement> --add-c "…" --with ${card.no}`));
  if (card.mark === 'dropped') throw new Refusal(`requirement ${card.no} is dropped: it promises nothing to change; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  if (a.has('probe')) throw new Refusal(`a change that travels with cards carries the text only: register the probe in an edit of its own; nothing is recorded`, ctx.retry('', { drop: ['probe'] }));
  const keys = Object.keys(set);
  const other = keys.filter((k) => !TEXT_PARTS.includes(k));
  if (other.length) throw new Refusal(`a change that travels with cards carries the title, the plain line, the criteria and the document of a requirement, not ${other.join(', ')}: edit those in an edit of its own; nothing is recorded`, ctx.retry('', { drop: other.map((k) => ({ criteria: 'c', from_cards: 'from', caused_by: 'caused-by' }[k] ?? k)) }));
  const cards = withCards(ctx, card);
  const way = b.onItsWay(card);
  if (!keys.length) {
    if (!way.length) throw new Refusal(`no change is on its way to requirement ${card.no}: give the text it changes to, and the cards travel with that change; nothing is recorded`, ctx.cmd(`edit ${card.no} --add-c "<criterion>" --with ${cards.map((c) => c.no).join(' ')}`));
    if (way.length > 1) throw new Refusal(`${way.length} changes are on their way to requirement ${card.no} (${way.map((w) => `C${w.ch.no}`).join(' ')}): a card joins one of them; nothing is recorded`, ctx.cmd(`show ${card.no}`));
    const ch = way[0].ch;
    const reading = readingAgainKeys(b);
    ctx.append([{ do: 'change.join', change: ch.id, cards: cards.map((c) => c.id) }, ...linkUnder(b, card, cards)]);
    const nb = ctx.board();
    const now = nb.changes.get(ch.id);
    ctx.out(`card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')} join${cards.length > 1 ? '' : 's'} C${now.no}, ${travelsWith(nb, now)}; ${travelState(nb, now)}`);
    tellReadAgain(ctx, reading).forEach((l) => ctx.out(l));
    return;
  }
  if (!card.accepted) throw new Refusal(`requirement ${card.no} is not agreed yet, so no text of it is in force to change: edit it as it stands and put the card under it (${ctx.m} edit ${cards[0].no} --from ${card.no}); the owner's yes agrees them together; nothing is recorded`, ctx.retry('', { drop: ['with'] }));
  const { base, after } = writtenOn(ctx, card);
  const onto = ontoSet(ctx, set, base);
  if (sameText(leaves(base, onto), base)) throw new Refusal(`the edit changes nothing of the text of requirement ${card.no}${after ? ` that C${after.no} leaves` : ''}; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  refuseMeeting(ctx, card, base, onto, after);
  const reading = readingAgainKeys(b);
  proposeChange(ctx, { what: 'edit', on: card.id, set: onto, base: agreedText(base), baseParts: base, after: after?.id, cards: cards.map((c) => c.id), also: linkUnder(b, card, cards), summary: `the ${partsText(Object.keys(onto))} of requirement ${card.no} (${cut(card.title, 60)})` });
  if (after) ctx.out(`it is written onto the text C${after.no} leaves, and comes into force after it; if C${after.no} is dropped or taken out of force, it is rewritten on the text in force when that is clean, and otherwise it is to be read again`);
  tellReadAgain(ctx, reading).forEach((l) => ctx.out(l));
}

// edit <requirement> … --in C<n> adds a changed or narrowed text of the requirement to a change on its way, as one of its parts
function editIn(ctx, card, set) {
  const a = ctx.args;
  const b = ctx.board();
  if (card.kind !== 'requirement') throw new Refusal(`card ${card.no} is no requirement: a part of a change changes what a requirement promises; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  if (card.mark === 'dropped') throw new Refusal(`requirement ${card.no} is ${card.retired ? 'retired' : 'dropped'}: it promises nothing to change; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  if (a.has('probe')) throw new Refusal('a part of a change carries the text only: register the probe in an edit of its own; nothing is recorded', ctx.retry('', { drop: ['probe'] }));
  const keys = Object.keys(set);
  const other = keys.filter((k) => !TEXT_PARTS.includes(k));
  if (other.length) throw new Refusal(`a part of a change carries the title, the plain line, the criteria and the document of a requirement, not ${other.join(', ')}: edit those in an edit of its own; nothing is recorded`, ctx.retry('', { drop: other.map((k) => ({ criteria: 'c', from_cards: 'from', caused_by: 'caused-by' }[k] ?? k)) }));
  if (!keys.length) throw new UsageError('a part of a change gives the text it changes to: --title, --plain, --c, --add-c, --replace-c or --doc', ctx.retry('--replace-c "<criterion>"'));
  const named = /^C\d+$/i.test(String(a.get('in') ?? '').trim()) ? ctx.resolve(String(a.get('in')).trim(), ['change']) : null;
  if (named && readsAgain(named, card.id) && !named.dropped && !named.inForce) return rewritePart(ctx, named, card, set);
  const ch = inChange(ctx);
  const own = b.onItsWay(card).find((w) => w.ch.id === ch.id)?.part;
  if (own && own.what !== 'edit') throw new Refusal(`C${ch.no} ${own.primary ? 'is filed on' : own.what === 'new' ? 'brings' : 'retires'} requirement ${card.no} already: ${own.what === 'new' ? 'edit it as it stands, and the change brings it as it reads' : 'a change has one part on a requirement'}; nothing is recorded`, ctx.cmd(`show C${ch.no}`));
  if (own?.primary) throw new Refusal(`C${ch.no} is filed on requirement ${card.no}: its text travels as filed; nothing is recorded`, ctx.cmd(`show C${ch.no}`));
  if (!card.accepted) throw new Refusal(`requirement ${card.no} is not agreed yet, so no text of it is in force to change: edit it as it stands; nothing is recorded`, ctx.retry('', { drop: ['in'] }));
  const { base, after } = writtenOn(ctx, card);
  const onto = ontoSet(ctx, set, base);
  if (sameText(leaves(base, onto), base)) throw new Refusal(`the edit changes nothing of the text of requirement ${card.no}${after ? ` that C${after.no} leaves` : ''}; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  refuseMeeting(ctx, card, base, onto, after, ch);
  const reading = readingAgainKeys(b);
  addPart(ctx, ch, { what: 'edit', on: card.id, set: onto, base: agreedText(base), baseParts: base, ...(after ? { after: after.id } : {}) });
  tellReadAgain(ctx, reading).forEach((l) => ctx.out(l));
}

// the cards that name a renamed requirement by its title follow it at once: no change waits on them
export function followTitle(ctx, was, id) {
  const b = ctx.board();
  const req = b.cards.get(id);
  const events = followEdits(b, req, was);
  if (!events.length) return null;
  ctx.append(events);
  return followLine(b, events, req);
}

function aboveLines(ctx, card, staleBefore) {
  const b = ctx.board();
  const now = b.cards.get(card.id);
  const t = touchOf(b, { what: 'edit', on: card.id });
  if (!t.under) return;
  ctx.out(`the change touches ${countsText(t)}`);
  const stale = t.requirements.filter((c) => b.suspended(c) && !staleBefore.has(c.id));
  if (stale.length) ctx.out(staleLine(ctx, now, stale));
}

// how a card that names requirements reads once an edit of what it names, of its failing test or of its kind is in, or null when the edit is none of these
function readsAfter(b, card, set) {
  const brings = set.brings ?? (card.brings ? asNamed(card.brings) : null);
  if (!brings || !['brings', 'red_test', 'kind', 'about'].some((k) => k in set)) return null;
  return b.readsAs({ ...card, kind: set.kind ?? card.kind, redTest: set.red_test ?? card.redTest, about: set.about ?? card.about }, brings);
}

// its worker was sent with the title and the why as they read then, and only a batch sent back reaches it
function wordingBack(ctx, card, set) {
  const b = ctx.board();
  if (!b.inOpenBatch(card)) return null;
  const parts = [];
  if ('title' in set && (set.title ?? null) !== (card.title ?? null)) parts.push('title');
  if ('why' in set && (set.why ?? null) !== (card.why ?? null)) parts.push('why');
  if (!parts.length) return null;
  const what = parts.join(' and ');
  const x = b.batchOf(card);
  const at = standsAt(x);
  const who = ctx.isOwner ? 'the owner' : ctx.who.by;
  return {
    event: { do: 'batch.fail', batch: x.id, kind: 'wording', card: card.id, detail: `${who} changed the ${what} of card ${card.no} after B${x.no} was sent to its worker: what Cards shows now holds`, commit: at ?? undefined },
    line: `B${x.no} carries card ${card.no}: back to its worker, which reads the card's new ${what} under Cards`,
  };
}

const standsAt = (x) => (x.worktree && fs.existsSync(x.worktree) ? head(x.worktree) : null) ?? x.tip;

const PICK_DATA = /^\d{4}-\d{2}-\d{2}$/;

function realDay(s) {
  if (!PICK_DATA.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function cmdPick(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const cards = parseCards(ctx, a.pos);
  const given = PICK_ROLES.filter((r) => a.has(r));
  if (a.bool('clear') && given.length) throw new UsageError('--clear takes the pick away: give it alone', ctx.retry('', { drop: given }));
  if (!a.bool('clear') && !given.length) throw new UsageError('pick needs --worker, --reviewer or both', ctx.retry('--worker "<model> provider=<p> effort=<level>, because <why>" --reviewer "<model> provider=<p> effort=<level>, because <why>" --data <the day of the model data>'));
  const data = a.get('data');
  if (given.length && !realDay(String(data ?? ''))) throw new UsageError('--data is the day of the model data the pick was taken from, as yyyy-mm-dd: the model-choice skill gives it under its table', ctx.retry('--data <yyyy-mm-dd>', { drop: ['data'] }));
  const picks = {};
  for (const role of given) {
    const r = parsePick(a.get(role), data);
    if (r.error) throw new Refusal(`--${role}: ${r.error}; nothing is recorded`, ctx.retry());
    picks[role] = r.pick;
  }
  for (const c of cards) {
    if (notToWorker(c)) throw new Refusal(`card ${c.no} is ${c.kind === 'requirement' ? 'a requirement' : "the owner's own task"}: no agent is sent to it, so it takes no pick`, ctx.cmd(`show ${c.no}`));
    const ob = b.inOpenBatch(c) ? b.batchOf(c) : null;
    if (ob && ob.workers.includes(ctx.who.by)) throw new Refusal(`you carry B${ob.no}: its worker does not pick for its own cards`, `do: say it in the report of B${ob.no}`);
  }
  ctx.append(cards.map((c) => {
    const pick = a.bool('clear') ? null : { ...(c.pick ?? {}), ...picks };
    return { do: 'card.edit', card: c.id, set: { pick } };
  }));
  const nb = ctx.board();
  for (const c of cards) {
    const now = nb.cards.get(c.id);
    const was = PICK_ROLES.filter((r) => c.pick?.[r] && (a.bool('clear') || picks[r])).map((r) => `${r} was ${pickText(c.pick[r])}`);
    ctx.out(`${c.no} ${now.pick ? `picked: ${PICK_ROLES.filter((r) => now.pick[r]).map((r) => `${r} ${pickText(now.pick[r])}`).join(' · ')}` : 'has no pick: agents.<role>.<difficulty> chooses'}${was.length ? ` (${was.join(' · ')})` : ''}`);
  }
}

function leadNote(ctx) {
  if (!ctx.args.has('note') || !hasWords(ctx.args.get('note'))) throw new UsageError('accept by the lead needs --note: why the idea goes into Ready', ctx.retry('--note "<why it goes into Ready>"', { drop: ['note'] }));
}

// the cards the door lets in, and those it holds with why: a board that changes no product holds none
function sortAtDoor(ctx, cards, { words = false } = {}) {
  const b = ctx.board();
  if (!changesProduct(b)) return { ok: cards, held: [] };
  const ok = [];
  const held = [];
  for (const c of cards) {
    const why = unbacked(b, c, { words });
    if (why) held.push({ card: c, why });
    else ok.push(c);
  }
  return { ok, held };
}

function doorRefusal(ctx, held) {
  const b = ctx.board();
  return new Refusal(`${held.map((x) => unbackedText(b, x.card, x.why)).join('; ')}; nothing is recorded`, `do: ${mendLines(ctx, held[0].card, held[0].why).join('\n')}`);
}

function heldLines(ctx, held) {
  const b = ctx.board();
  return [
    `not accepted, with no agreed requirement behind ${held.length > 1 ? 'them' : 'it'}: ${held.map((x) => x.card.no).join(' ')}`,
    ...held.map((x) => `- ${unbackedText(b, x.card, x.why)}`),
    ...mendLines(ctx, held[0].card, held[0].why),
  ];
}

// the owner's one yes on a card agrees what it travels with: the new requirement it brings, or the change it builds
function broughtWith(ctx, cards) {
  const b = ctx.board();
  const reqs = new Map();
  const changes = new Map();
  for (const c of cards) {
    for (const ch of unagreedChanges(b, c)) {
      if (ch.what === 'new') {
        const r = b.cards.get(ch.on);
        if (r && !r.accepted && !cards.includes(r)) reqs.set(r.id, r);
      } else changes.set(ch.id, ch);
    }
  }
  return { reqs: [...reqs.values()], changes: [...changes.values()] };
}

// Only the owner's words agree a requirement: the session and every agent only propose one.
function refuseUnworded(ctx, cards) {
  const reqs = cards.filter((c) => c.kind === 'requirement');
  if (!reqs.length || ctx.args.has('words')) return;
  const list = reqs.map((c) => c.no).join(' ');
  const who = ctx.agentHere() ?? ctx.who.by;
  throw new Refusal(`${who} only proposes a requirement: agreeing requirement ${list} takes the owner's words; nothing is recorded`,
    ctx.isSession
      ? `do: show him the requirement and record his yes: ${ctx.cmd(`accept ${list} --words "<his exact words>"`)}`
      : `do: leave it proposed; when work he ordered cannot be finished without it, ask him: ${ctx.cmd(`ask "<one question>?" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" --blocks <cards>`)}`);
}

// his yes in the chat may name the text he read, by the mark the list shows with it
function refuseOtherText(ctx, cards) {
  const read = ctx.args.get('read');
  if (read === undefined) return;
  if (cards.length !== 1) throw new Refusal('--read names the text of one card: accept that card alone; nothing is recorded', ctx.cmd('owner'));
  if (String(read).trim() !== cardMark(cards[0])) throw new Refusal(`card ${cards[0].no} does not read as he read it; nothing is recorded`, `do: show it to him as it reads now (${ctx.cmd('owner')}) and record his yes to that`);
}

export function cmdAccept(ctx) {
  const b = ctx.board();
  const select = ctx.args.has('select') ? selectCards(ctx, ctx.args.get('select')).cards : [];
  const listed = select.length && !ctx.args.pos.length ? [] : parseCards(ctx, ctx.args.pos, { all: () => b.cardsIn('ideas') });
  const cards = [...listed, ...select.filter((c) => !listed.includes(c))];
  cards.forEach((c) => refuseUnread(ctx, c));
  refuseOtherText(ctx, cards);
  refuseOpenNew(ctx, cards);
  refuseUnworded(ctx, cards);
  const ruled = new Map(ctx.isOwner ? [] : cards.filter((c) => isMatter(c) && !c.accepted).map((c) => [c.id, matterRule(b, c)]).filter(([, rule]) => rule));
  const findings = ctx.isOwner ? [] : cards.filter((c) => c.finding && !c.accepted && !ruled.has(c.id));
  if (findings.length) throw new Refusal(`${findings.length > 1 ? 'cards' : 'card'} ${findings.map((c) => c.no).join(' ')} ${findings.length > 1 ? 'are findings' : 'is a finding'} an agent filed: ${FINDING_WAITS}; only the owner's words take ${findings.length > 1 ? 'them' : 'it'} in; nothing is recorded`, `do: leave ${findings.length > 1 ? 'them' : 'it'} on that list (${ctx.cmd('list findings')}); with his yes: ${ctx.cmd(`accept ${findings.map((c) => c.no).join(' ')} --words "<his exact words>"`)}`);
  const matters = ctx.isOwner ? [] : cards.filter((c) => isMatter(c) && !c.accepted && !ruled.has(c.id));
  if (matters.length) {
    const many = matters.length > 1;
    const nos = matters.map((c) => c.no).join(' ');
    throw new Refusal(`${many ? 'cards' : 'card'} ${nos} ${many ? 'are matters' : 'is a matter'}, work that does not change the product, filed by an agent: only the owner's yes, or a rule of his own words that selects ${many ? 'them' : 'it'}, takes ${many ? 'them' : 'it'} in; nothing is recorded`, ctx.cmd(`accept ${nos} --words "<his exact words>"`));
  }
  // the session that leads the board takes in what is about work he commissioned, with its note; a call takes nothing in
  const takeIn = ctx.isSession && ctx.who.by === 'lead' && !ctx.args.has('words') && cards.length > 0 && cards.every((c) => !c.accepted && b.aboutCommissioned(c));
  if (takeIn) leadNote(ctx);
  else {
    const ideas = cards.filter((c) => !c.accepted && c.kind === 'idea');
    if (ideas.length) ctx.requireOwner('idea', `taking in the idea${ideas.length > 1 ? 's' : ''} ${ideas.map((c) => c.no).join(' ')}`);
    else ctx.requireConsole('accepting cards');
  }
  const fresh = cards.filter((c) => !c.accepted);
  const agreed = fresh.filter((c) => c.kind === 'requirement');
  // a requirement this act agrees counts as agreed while the act's other cards are judged: one yes takes both in
  const again = cards.filter((c) => c.accepted && (changedSinceAgreed(c) || b.staleAbove(c).length));
  const judged = [
    ...(agreed.length && agreed.length < fresh.length ? [{ do: 'card.accept', cards: agreed.map((c) => c.id), tests: OWN_TESTS }] : []),
    ...(again.length && fresh.length ? [{ do: 'card.agree', cards: again.map((c) => c.id), tests: OWN_TESTS }] : []),
  ];
  if (judged.length) ctx.judgeAfter(judged);
  const { ok, held } = sortAtDoor(ctx, fresh, { words: ctx.isOwner });
  if (held.length && !ok.length && !again.length) throw doorRefusal(ctx, held);
  const brought = ctx.isOwner ? broughtWith(ctx, ok) : { reqs: [], changes: [] };
  refuseOpenNew(ctx, brought.reqs);
  brought.changes.forEach((ch) => readyToAgree(ctx, ch));
  refuseSameRule(ctx, brought.changes);
  const todo = [...ok, ...brought.reqs];
  const workTags = todo.flatMap((c) => {
    const tags = findingWorkTags(b, c);
    return tags.length ? [{ do: 'card.edit', card: c.id, set: { tags: sortTags([...c.tags, ...tags]) } }] : [];
  });
  if (!todo.length && !again.length) throw new Refusal(`card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')} ${cards.length > 1 ? 'are' : 'is'} accepted already`, ctx.cmd('next'));
  const tests = todo.some((c) => c.kind === 'requirement') ? { tests: OWN_TESTS } : {};
  const tasks = todo.filter((c) => c.kind === 'idea').map((c) => c.id);
  const letIn = todo.filter((c) => ruled.has(c.id)).map((c) => [c.id, ruled.get(c.id).id]);
  if (!takeIn) refuseDropped(ctx, ['note'], "the lead's taking in of an idea about work the owner commissioned");
  // the act records what it judged, so the board reads the record from here on
  ctx.ahead = null;
  ctx.append([
    ...brought.changes.map((ch) => ({ do: 'change.agree', change: ch.id })),
    ...(again.length ? [{ do: 'card.agree', cards: again.map((c) => c.id), tests: OWN_TESTS }] : []),
    ...workTags,
    ...(todo.length ? [{ do: 'card.accept', cards: todo.map((c) => c.id), ...(takeIn ? { note: ctx.args.get('note') } : {}), ...(tasks.length ? { tasks } : {}), ...(letIn.length ? { let_in: Object.fromEntries(letIn) } : {}), ...tests }] : []),
  ]);
  const joined = todo.length ? joinRemarks(ctx, todo) : [];
  const nb = ctx.board();
  if (todo.length) {
    const now = todo.map((c) => nb.cards.get(c.id));
    ctx.out(`accepted ${todo.map((c) => c.no).join(' ')}: ${[...new Set(now.map((c) => nb.column(c)))].join(', ')} · ${classesText(now)}`);
    if (tasks.length) ctx.out(`${nb.cardsOf(tasks).map((c) => c.no).join(' ')} ${tasks.length > 1 ? 'were ideas and are tasks' : 'was an idea and is a task'} now: an idea is never work`);
    for (const r of brought.reqs) ctx.out(`requirement ${r.no} agreed with the same words, with the card${ok.filter((c) => c.from_cards.includes(r.id)).length > 1 ? 's' : ''} that build${ok.filter((c) => c.from_cards.includes(r.id)).length > 1 ? '' : 's'} it`);
    for (const ch of brought.changes) ctx.out(`C${ch.no} agreed with the same words: ${travelState(nb, nb.changes.get(ch.id))}`);
    now.forEach((c) => testAsks(ctx, c).forEach((l) => ctx.out(l)));
    joined.forEach((l) => ctx.out(l));
    now.filter((c) => !c.tags.length && nb.outsideEngine(c)).forEach((c) => ctx.out(untaggedNote(ctx, c)));
  }
  for (const c of again) {
    ctx.out(`agreed again ${c.no}: its title, plain line, criteria and document as they read now are the agreed text; its cards not started are free`);
    testAsks(ctx, nb.cards.get(c.id)).forEach((l) => ctx.out(l));
  }
  if (held.length) heldLines(ctx, held).forEach((l) => ctx.out(l));
}

// the owner's mark of a requirement about the form of the code: a release gives it no line while it stands, and only his words set or take it off
export function cmdForm(ctx) {
  const a = ctx.args;
  const req = parseCards(ctx, [a.pos[0] ?? ''], { what: 'requirement' })[0];
  if (req.kind !== 'requirement') throw new Refusal(`card ${req.no} is no requirement: only a requirement is marked as about the form of the code`, ctx.cmd(`show ${req.no}`));
  ctx.requireOwner('form');
  const off = a.bool('off');
  if (!!req.form === !off) throw new Refusal(`requirement ${req.no} ${off ? 'is not marked as about the form of the code' : 'is marked as about the form of the code already'}; nothing is recorded`, ctx.cmd(`show ${req.no}`));
  ctx.append([{ do: 'card.form', card: req.id, form: !off }]);
  ctx.out(off
    ? `requirement ${req.no} is no longer marked as about the form of the code: a release gives it its line again`
    : `requirement ${req.no} is marked as about the form of the code: a release gives it no line, and names it among the requirements it left out`);
}

export function cmdMark(ctx, forced) {
  const a = ctx.args;
  const pos = [...a.pos];
  let state = forced;
  if (!state) {
    const last = pos[pos.length - 1];
    if (['dropped', 'deferred', 'open', 'drop', 'defer', 'reopen'].includes(last)) {
      state = { drop: 'dropped', defer: 'deferred', reopen: 'open' }[last] ?? last;
      pos.pop();
    }
  }
  if (!state) throw new UsageError('mark needs dropped, deferred or open', ctx.retry('dropped --why "…"'));
  const b = ctx.board();
  const cards = parseCards(ctx, pos);
  const doing = { dropped: 'dropping', deferred: 'putting away', open: 'reopening' }[state];
  if (state !== 'open' && !String(a.get('why') ?? '').trim()) throw new Refusal(`${doing} a card keeps its reason, so that whoever meets it later knows why: give --why; nothing is recorded`, ctx.retry('--why "…"', { drop: ['why'] }));
  for (const c of cards) {
    if (b.inOpenBatch(c)) {
      const bt = b.batchOf(c);
      throw new Refusal(`card ${c.no} is in the open batch B${bt.no}`, ctx.cmd(`cancel B${bt.no} --why "…"`));
    }
  }
  if (state === 'open') for (const c of cards) refuseClosedCard(ctx, c, 'be reopened');
  if (state !== 'open') for (const c of cards) if (state === 'dropped' || c.for !== 'owner') refuseUnread(ctx, c);
  const frees = state === 'open' ? [] : freeing(ctx, cards, a.get('why'));
  const freed = holdersOf(ctx, frees);
  const settle = state === 'dropped' ? settleOnDrop(ctx, cards) : null;
  const before = state === 'dropped' ? new Map(cards.flatMap((c) => changesOfCard(b, c)).map((ch) => [ch.id, ch])) : new Map();
  const reading = readingAgainKeys(b);
  ctx.append([...frees, { do: 'card.mark', cards: cards.map((c) => c.id), state, why: a.get('why'), ...(settle ? { settle } : {}) }], undefined, { check: state === 'open' ? undefined : sameHolders(ctx, cards) });
  const nb = ctx.board();
  freedLines(ctx, freed).forEach((l) => ctx.out(l));
  ctx.out(`${cards.map((c) => c.no).join(' ')} ${state === 'open' ? 'reopened' : state}: ${[...new Set(cards.map((c) => nb.column(nb.cards.get(c.id))))].join(', ')}`);
  for (const id of before.keys()) {
    const ch = nb.changes.get(id);
    const req = nb.cards.get(ch.on);
    if (ch.dropped) ctx.out(`C${ch.no} dropped with it: ${ch.dropped.why}; ${ch.what === 'new' ? `requirement ${req.no} holds no text in force` : `the earlier text of requirement ${req.no} holds`}`);
    else if (ch.inForce) ctx.out(`C${ch.no} in force now, narrowed to what landed: requirement ${req.no} reads its text`);
    else if (ch.settle?.way === 'revert') ctx.out(`C${ch.no} never comes into force: it drops once what landed of it is reverted: ${revertSteps(ctx, nb, ch)}`);
    else ctx.out(`C${ch.no} ${travelState(nb, ch)}`);
    rewriteLines(nb, ch, ch.dropped ? 'drop' : 'rewrite').forEach((l) => ctx.out(l));
  }
  tellReadAgain(ctx, reading).forEach((l) => ctx.out(l));
}

function revertSteps(ctx, b, ch) {
  const { landed } = changeCards(b, ch);
  const batches = [...new Set(landed.map((c) => c.landed?.batch).filter(Boolean))].map((id) => b.batches.get(id)).filter(Boolean);
  const done = landed.filter((c) => !c.landed);
  return [...batches.map((x) => ctx.cmd(`revert B${x.no} --why "…"`)), ...done.map((c) => `card ${c.no} was declared done with no landing: take its work out by hand, then ${ctx.cmd(`return ${c.no} --words "…"`)}`)].join(', then ') || 'nothing landed of it is left';
}

// Dropping a card of a change partly in the product leaves work no promise describes: the owner's words choose to narrow the promise to what landed, or to revert what landed
function settleOnDrop(ctx, cards) {
  const a = ctx.args;
  const b = ctx.board();
  const stakes = [];
  for (const c of cards) {
    for (const ch of changesOfCard(b, c)) {
      const { live, landed } = changeCards(b, ch);
      if (!landed.length || landed.includes(c)) continue;
      const x = stakes.find((y) => y.ch === ch) ?? stakes[stakes.push({ ch, live, landed, cards: [] }) - 1];
      x.cards.push(c);
    }
  }
  const narrow = a.bool('narrow');
  const revert = a.bool('revert');
  if (!stakes.length) {
    if (narrow || revert) throw new UsageError(`--${narrow ? 'narrow' : 'revert'} chooses how a change partly in the product ends, and no card here builds one`, ctx.retry('', { drop: ['narrow', 'revert'] }));
    return null;
  }
  if (stakes.length > 1) throw new Refusal(`the cards build ${stakes.length} changes partly in the product (${stakes.map((x) => `C${x.ch.no}`).join(' ')}): drop the cards of one change at a time; nothing is recorded`, ctx.cmd(`drop ${stakes[0].cards.map((c) => c.no).join(' ')} --why "…"`));
  const { ch, live, landed } = stakes[0];
  const req = b.cards.get(ch.on);
  const nos = stakes[0].cards.map((c) => c.no).join(' ');
  if (narrow === revert) {
    const base = `drop ${nos} --why "${a.get('why') ?? '…'}" --words "<his exact words>"`;
    const what = narrow ? 'both --narrow and --revert are given: his words choose one' : `card${stakes[0].cards.length > 1 ? 's' : ''} ${nos} build${stakes[0].cards.length > 1 ? '' : 's'} C${ch.no}, a change to requirement ${req.no}, and ${landed.length} of its ${live.length} cards landed (${landed.map((c) => c.no).join(' ')}): that part is in the product, so the change does not go with the card, and the owner's words choose one of two ways`;
    throw new Refusal(`${what}; nothing is recorded`, `do: narrow the promise to what landed, the text as it reads with what landed, which comes into force once the cards left have landed: ${ctx.cmd(`${base} --narrow --replace-c "<each criterion as it reads with what landed>"`)}; or revert what landed: the earlier text holds, and the change drops once ${revertSteps(ctx, b, ch)}: ${ctx.cmd(`${base} --revert`)}`);
  }
  ctx.requireOwner('promise', `choosing how C${ch.no}, partly in the product, ends`);
  if (revert) return { change: ch.id, way: 'revert' };
  const set = {};
  if (a.has('title')) set.title = a.get('title');
  if (a.has('plain')) set.plain = String(a.get('plain')).trim();
  if (a.has('replace-c')) set.criteria = parseCriteria(ctx, a.all('replace-c'), b.config.landCheck());
  if (a.has('doc')) set.doc = docFromFlag(ctx) || null;
  if (!Object.keys(set).length) throw new UsageError(`narrowing C${ch.no} gives the text as it reads with what landed: --replace-c "<criterion>" for each criterion, --plain, --title or --doc`, ctx.retry('--replace-c "<each criterion as it reads with what landed>"'));
  return { change: ch.id, way: 'narrow', set };
}

const samePriority = (x, y) => (x.priority ?? null) === (y.priority ?? null);
const priorityText = (c) => (c.priority == null ? 'has no priority' : `has priority ${c.priority}`);

// a priority is a whole number from 1; `none` clears one. 0 is the tool's own, for the fix it files for a red check.
function priorityArg(ctx, raw, { clear = false } = {}) {
  const text = String(raw).trim();
  if (clear && text === 'none') return null;
  if (/^[1-9]\d*$/.test(text)) return Number(text);
  throw new UsageError(`priority is a whole number from 1${clear ? ', or none to clear it' : ''}, got ${raw}`, ctx.retry(`--priority ${clear ? 'none' : '<n>'}`, { drop: ['priority'] }));
}

function refuseFixPlace(ctx, card) {
  if (card.priority === FIX_PRIORITY) throw new Refusal(`card ${card.no} is a fix the tool filed for a red check: it stands first, and no command changes its place or its priority`, ctx.cmd(`show ${card.no}`));
}

// a card that waits for an open card of a later place: the line that gives that card the same priority
function waitingLines(ctx, b, card) {
  if (card.priority == null) return [];
  const place = b.placeOf(card);
  return b.openWaits(card)
    .filter((w) => w.priority !== card.priority && (b.placeOf(w) ?? 0) > place)
    .map((w) => `card ${card.no} waits for card ${w.no}, which ${priorityText(w)}: ${ctx.cmd(`move ${w.no} --priority ${card.priority}`)}`);
}

// a window is two times of the day, <from>-<to>; none clears one
function windowArg(ctx, raw, { clear = false, where = '' } = {}) {
  if (clear && String(raw).trim().toLowerCase() === 'none') return null;
  const w = parseWindow(raw);
  const again = ctx.retry(`--window ${clear ? '<from>-<to>|none' : '<from>-<to>'}`, { drop: ['window'] });
  if (!w) throw new UsageError(`${where}a window is two times of the day, such as 23:00-07:00${clear ? ', or none to clear it' : ''}, got ${raw}`, again);
  if (w.from === w.to) throw new UsageError(`${where}a window from ${w.text.split('-')[0]} to the same time is no window: give two different times; nothing is recorded`, again);
  return w.text;
}

function windowLines(ctx, card) {
  const tagged = ctx.board().windowsOf(card).filter((w) => w.tag);
  if (!tagged.length) return [];
  const own = card.window ? `has window ${card.window} of its own` : 'has no window of its own';
  return [`card ${card.no} ${own}; ${tagged.map((w) => `the tag ${w.tag} ${card.window ? 'also' : 'still'} holds it to ${w.window}`).join('; ')}`];
}

function refuseWindow(ctx, b, card, kind) {
  if (kind === 'requirement') throw new Refusal(`card ${card.no} is a requirement: nobody works one, so it takes no window`, ctx.cmd(`show ${card.no}`));
  const ended = card.landed ? 'has landed' : card.done ? 'is done' : b.column(card) === 'dropped' ? 'is dropped' : null;
  if (ended) throw new Refusal(`card ${card.no} ${ended}: no work on it starts any more, so it takes no window`, ctx.cmd(`show ${card.no}`));
}

function refusePriority(ctx, b, card, kind) {
  if (kind === 'requirement') throw new Refusal(`card ${card.no} is a requirement: nobody works one, so it takes no priority`, ctx.cmd(`show ${card.no}`));
  const started = b.startedAs(card);
  if (started) throw new Refusal(`card ${card.no} ${started}: only a card that has not started takes a priority`, ctx.cmd(`show ${card.no}`));
  refuseFixPlace(ctx, card);
}

// move --priority: each card named takes the number, or none clears it, and joins the back of the group it joins: its place inside that group is set by --top, --bottom, --before or --after
function setPriority(ctx, a) {
  if (a.bool('top') || a.bool('bottom') || a.has('before') || a.has('after')) throw new UsageError('move --priority sets a priority; a place is a move of its own: --top, --bottom, --before or --after', ctx.retry('', { drop: ['top', 'bottom', 'before', 'after'] }));
  const value = priorityArg(ctx, a.get('priority'), { clear: true });
  const cards = parseCards(ctx, a.pos, { what: 'cards' });
  const b = ctx.board();
  for (const c of cards) refusePriority(ctx, b, c, c.kind);
  const back = b.maxRank();
  const joining = cards.filter((c) => (c.priority ?? null) !== value);
  if (joining.length) ctx.append(joining.map((c, i) => ({ do: 'card.priority', card: c.id, priority: value, rank: back + 1 + i })));
  const nb = ctx.board();
  const total = nb.wholeOrder().length;
  for (const c of cards) {
    const card = nb.cards.get(c.id);
    ctx.out(`${card.no} ${priorityText(card)} · ${nb.placeOf(card)} of ${total} in the whole order`);
    for (const line of waitingLines(ctx, nb, card)) ctx.out(line);
  }
}

// Equal ranks happen (two clones filing at once) and halving runs out of precision: then the cards right after the place are spread too, in the order they had.
function ranksBeside(b, card, other, before) {
  const list = [...b.cards.values()].filter((c) => c.id !== card.id && samePriority(c, card)).sort(byRank);
  const at = list.findIndex((c) => c.id === other.id) + (before ? 0 : 1);
  const prev = list[at - 1];
  const next = list[at];
  if (!prev) return [[card, next.rank - 1]];
  if (!next) return [[card, prev.rank + 1]];
  for (let end = at; ; end++) {
    const moved = [card, ...list.slice(at, end)];
    const lo = prev.rank;
    const hi = list[end]?.rank ?? lo + moved.length + 1;
    const ranks = moved.map((c, i) => [c, lo + ((hi - lo) * (i + 1)) / (moved.length + 1)]);
    if (ranks.every(([, r], i) => r > (i ? ranks[i - 1][1] : lo) && r < hi)) return ranks;
  }
}

export function cmdMove(ctx) {
  const a = ctx.args;
  if (a.has('priority')) return setPriority(ctx, a);
  const card = parseCards(ctx, [a.pos[0] ?? ''], { what: 'card' })[0];
  const b = ctx.board();
  const col = b.column(card);
  const list = b.cardsIn(col).filter((c) => c.id !== card.id && samePriority(c, card));
  const besideColumn = (end, before) => (end ? ranksBeside(b, card, end, before) : [[card, card.rank]]);
  if (a.bool('top') || a.bool('bottom')) refuseFixPlace(ctx, card);
  let ranks;
  if (a.bool('top')) ranks = list.length && byRank(card, list[0]) < 0 ? [[card, card.rank]] : besideColumn(list[0], true);
  else if (a.bool('bottom')) ranks = list.length && byRank(list[list.length - 1], card) < 0 ? [[card, card.rank]] : besideColumn(list[list.length - 1], false);
  else if (a.has('before') || a.has('after')) {
    const before = a.has('before');
    const other = parseCards(ctx, [a.get(before ? 'before' : 'after')], { what: 'card' })[0];
    if (other.id === card.id) throw new Refusal(`card ${card.no} cannot be placed ${before ? 'before' : 'after'} itself`, ctx.cmd(`move ${card.no} --top`));
    for (const c of [card, other]) {
      const started = b.startedAs(c);
      if (started) throw new Refusal(`card ${c.no} ${started}: only a card that has not started is placed before or after another`, ctx.cmd(`show ${c.no}`));
    }
    for (const c of [card, other]) refuseFixPlace(ctx, c);
    if (!samePriority(card, other)) throw new Refusal(`card ${card.no} ${priorityText(card)} and card ${other.no} ${priorityText(other)}: a card is placed only beside a card of its own priority`, ctx.cmd(`move ${card.no} --priority ${other.priority ?? 'none'}`));
    ranks = ranksBeside(b, card, other, before);
  } else throw new UsageError('move needs --top, --bottom, --before <card> or --after <card>', ctx.retry('--top'));
  ctx.append(ranks.map(([c, rank]) => ({ do: 'card.rank', card: c.id, rank })));
  const nb = ctx.board();
  const order = nb.cardsIn(col);
  const place = nb.placeOf(nb.cards.get(card.id));
  ctx.out(`${card.no} is ${order.findIndex((c) => c.id === card.id) + 1} of ${order.length} in ${col}${place ? ` · ${place} of ${nb.wholeOrder().length} in the whole order` : ''}`);
}

export function cmdProbe(ctx) {
  const a = ctx.args;
  if (a.pos[0] === 'retire') return probeRetire(ctx);
  const [cardText, ...cmdParts] = a.pos;
  const cmd = cmdParts.join(' ');
  if (cardText && (a.has('test') || a.has('check') || a.has('every'))) {
    if (cmd) throw new UsageError('a test of a criterion is a command or the names of tests of a check, not both', `${ctx.m} probe ${cardText} --test "<test name>" --criterion <n>`);
    return probeNamed(ctx, parseCards(ctx, [cardText], { what: 'card' })[0]);
  }
  if (cardText && !cmd && !a.has('at')) {
    const card = parseCards(ctx, [cardText], { what: 'card' })[0];
    if (pendingProbes(ctx.board(), card).length) return runFirstRuns(ctx, card);
  }
  if (!cardText || !cmd) throw new UsageError('probe needs a card and a command', `${ctx.m} probe <card> "<command that fails now>"`);
  const card = parseCards(ctx, [cardText], { what: 'card' })[0];
  if (card.kind === 'requirement') throw commandNoProof(ctx, card);
  refuseDropped(ctx, ['in', 'criterion'], 'naming tests');
  if (a.has('at')) return probeAt(ctx, card, cmd, a.get('at'));
  const r = registerProbe(ctx, card, cmd);
  if (r.passes) throw new Refusal(`the probe passes already: it shows nothing (R${r.run.no}); when the fix of card ${card.no} is in already, show it red on a commit before the fix`, `${ctx.m} probe ${card.no} ${quote(cmd)} --at <a commit without the fix>`);
  if (r.unrun) throw new Refusal(`the probe shows nothing (R${r.run.no}): ${unrunText(r.run)}; nothing is recorded`, `do: make the command exit 1 while the fault is there and another code when it cannot look, then ${ctx.m} probe ${card.no} "<that command>"`);
  ctx.out(`P${r.probe.no} guards card ${card.no}: red now (R${r.run.no}, exit ${r.run.exit})`);
}

function runFirstRuns(ctx, card) {
  const dir = probeCheckout(ctx, card);
  let refusal = null;
  for (const p of pendingProbes(ctx.board(), card)) {
    const run = runProbe(ctx, p, dir, { expect: 'fail', where: 'other' });
    if (run.waits) throw new Refusal(`P${p.no} of card ${card.no}: ${CONTAINER_WAITS}`, `do: start the board with ${ctx.cmd('start')}, then ${ctx.cmd(`probe ${card.no}`)} again`);
    if (showsFault(run)) {
      ctx.out(`P${p.no} guards card ${card.no}: red now (R${run.no}, exit ${run.exit})`);
      continue;
    }
    if (refusal) continue;
    const why = run.exit === 0 ? `the probe passes already: it shows nothing (R${run.no})` : `the probe shows nothing (R${run.no}): ${unrunText(run)}`;
    refusal = new Refusal(`P${p.no} of card ${card.no}: ${why}`, `do: fix the probe or the dev container that runs it, then ${ctx.cmd(`probe ${card.no}`)} again; or have the console retire P${p.no}: ${ctx.cmd(`probe retire P${p.no} --why "…"`)}`);
  }
  if (refusal) throw refusal;
}

// a result named on the earlier text of a criterion stands on the new one only with a word why it still covers it
function needsWhy(ctx, what, card, index) {
  if (hasWords(ctx.args.get('why'))) return;
  throw new Refusal(`${what} was named on the earlier text of [run] ${index + 1} of ${ofCard(card)}, which reads otherwise now: naming the same result again needs why it still covers it; nothing is recorded`, ctx.retry('--why "<why it still covers the text as it reads now>"', { drop: ['why'] }));
}

// what proves a requirement lies in the product with its code: a command kept in the board's record shows a defect and proves nothing
function commandNoProof(ctx, card) {
  const runs = card.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'run');
  const n = ctx.args.has('criterion') ? ctx.args.get('criterion') : runs.length ? runs[0].i + 1 : '<n>';
  return new Refusal(`a command kept in the board's record proves no criterion of requirement ${card.no}: only a named result of a check of the product does, and the script that gives it lies in the product with the code; nothing is recorded`,
    `do: ${ctx.m} probe ${card.no} --test "<a test, or the name of a check for its own result>" --criterion ${n}`);
}

// the check whose results a criterion may name: the one asked for, the criterion's own, the one it names itself, or the landing check
function checkNamed(ctx, crit, at, usage, names) {
  const a = ctx.args;
  const b = ctx.board();
  const check = a.get('check') ?? crit.check ?? names.find((n) => b.config.check(n)) ?? b.config.landCheck();
  if (!check) throw new UsageError(`${at} names no check and no check lands work: say whose tests these are`, usage.replace('[--check <check>]', '--check <check>'));
  if (crit.check && crit.check !== check) throw new Refusal(`${at} asks for check ${crit.check}: its tests are tests of ${crit.check}, not of ${check}; nothing is recorded`, ctx.retry('', { map: { check: () => crit.check } }));
  const chk = b.config.check(check);
  if (!chk) throw new Refusal(`there is no check named ${check}: named tests are read from the runs of a configured check; nothing is recorded`, ctx.cmd('config'));
  if (!chk.outcomes && !(names.length && names.every((n) => n === check))) throw new Refusal(`check ${check} names no way to read the outcome of each test (checks.${check}.outcomes): no run of it could say whether these tests passed; nothing is recorded`, `do: name in what you hand in, as waiting on the lead, that the lead sets checks.${check}.outcomes (junit <report file>, tap <report file> or command <a command that prints one line per test>), then ${ctx.retry()}`);
  return { check, chk };
}

// A [run] criterion of a requirement or a card may name the tests that prove it, tests of a check, instead of a command: the check's runs say how each went.
// Naming them checks one thing: only those tests run, through the check's command for chosen tests, where a run of the check would count for the criterion now.
function probeNamed(ctx, card) {
  const a = ctx.args;
  const b = ctx.board();
  const what = ofCard(card);
  const names = [...new Set(a.all('test').map((t) => String(t).trim()).filter(Boolean))];
  const usage = `${ctx.m} probe ${card.no} --test "<test name>" [--test "<another>"] [--check <check>] --criterion <n>`;
  const every = a.bool('every');
  if (every && names.length) throw new UsageError('a criterion holds over every item a check lists, or is proven by the tests named to it: give --every or --test, not both', ctx.retry('', { drop: ['test'] }));
  if (every && card.kind !== 'requirement') throw new Refusal(`--every measures a criterion of a requirement over its whole scope, and ${what} is none: a card says which items of the scope it is about; nothing is recorded`, ctx.cmd(`edit ${card.no} --about "<item>"`));
  if (!every && !names.length) throw new UsageError('--test names a test of the check, as its run records it; give it once for each test', usage);
  if (a.has('in')) return probeAhead(ctx, card, names, `${ctx.m} probe ${card.no} --test "<test name>" --criterion <n> --in C<n>`);
  if (a.has('at')) throw new UsageError('named tests are read from the runs of a check: --at is for a probe that is a command', usage);
  if (card.mark === 'dropped') throw new Refusal(`card ${card.no} is dropped: nothing is proven on it any more; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  const runs = card.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'run');
  if (!runs.length) throw new Refusal(`${what} has no [run] criterion: named tests prove only such a criterion; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  let index;
  if (a.has('criterion')) {
    const n = Number(a.get('criterion'));
    const hit = runs.find((x) => x.i + 1 === n);
    if (!hit) throw new Refusal(`criterion ${a.get('criterion')} of ${what} is no [run] criterion: its [run] criteria are ${runs.map((x) => x.i + 1).join(', ')}; nothing is recorded`, ctx.retry('', { map: { criterion: () => String(runs[0].i + 1) } }));
    index = hit.i;
  } else {
    const bare = runs.filter((x) => !b.namedTests(card, x.i) && !b.testsOf(card, x.i).length);
    if (runs.length > 1 && bare.length !== 1) throw new UsageError(`${what} has ${runs.length} [run] criteria (${runs.map((x) => x.i + 1).join(', ')}): name the one these tests stand for`, usage.replace('<n>', String((bare[0] ?? runs[0]).i + 1)));
    index = (bare[0] ?? runs[0]).i;
  }
  const measure = every ? null : b.namedTests(b.leafAt(card, index)?.req ?? card, b.leafAt(card, index)?.index ?? index);
  if (measure?.every && card.kind !== 'requirement') throw new Refusal(`[run] ${index + 1} of ${what} is measured by check ${measure.check} over every item of its scope: a card says which of them it is about; nothing is recorded`, ctx.cmd(`edit ${card.no} --about "<item>"`));
  const { check, chk } = checkNamed(ctx, card.criteria[index], `[run] ${index + 1} of ${what}`, usage, names);
  const before = earlierOf(b, card, index);
  const same = every ? before.every.filter((x) => x === check).map((x) => `every item ${x} lists`) : before.tests.filter((t) => names.includes(t)).map((t) => `"${t}"`);
  if (same.length) needsWhy(ctx, same.join(', '), card, index);
  else refuseDropped(ctx, ['why'], 'replacing the tests of a criterion, or retiring a probe');
  ctx.append([{ do: 'criterion.tests', card: card.id, criterion: index, check, tests: names, ...(every ? { every: true } : {}), ...(same.length ? { why: a.get('why') } : {}) }]);
  if (every) {
    const now = ctx.board().cards.get(card.id);
    const { items } = ctx.board().criteriaMet(now)[index];
    ctx.out(`[run] ${index + 1} of ${what} is measured by ${check}: each result of a whole run is one item of its scope, and it is met when there is at least one and all pass`);
    ctx.out(items.all ? `${itemsText(items)} on the target` : `nothing runs now: ${itemsText(items)} (${ctx.cmd(`run ${check}`)})`);
    ctx.out(`requirement ${card.no}: ${ctx.board().column(now)} · ${requirementText(ctx.board(), now)}`);
    return;
  }
  if (names.length === 1 && namesCheck(check, names)) ctx.out(`[run] ${index + 1} of ${what} is proven by the result of check ${check} itself: a whole run of it that ends green proves it, a red one makes it red`);
  else ctx.out(`[run] ${index + 1} of ${what} is proven by ${names.length > 1 ? 'the tests' : 'the test'} ${quotedNames(names)} of ${check}: every one passed in a run of ${check} proves it, one failed makes it red`);
  const nb = ctx.board();
  const now = nb.cards.get(card.id);
  const [g] = namedGroups(nb, [now]).filter((x) => x.items.some((y) => y.index === index)).map((x) => ({ ...x, names, items: x.items.filter((y) => y.index === index) }));
  const where = namedPlace(ctx, now);
  if (!where) ctx.out(`nothing runs now: card ${card.no} is not built yet; its tests run when it is reported or lands`);
  else if (!chk.only || namesCheck(check, names)) ctx.out(`nothing runs now: ${namedWaitText(g)}`);
  else {
    const { run } = checkGroup(ctx, g, where);
    const [v] = groupVerdicts(ctx, g, run);
    ctx.out(`R${run.no} ${where.where === 'batch' ? `in the checkout of ${nb.label(nb.batchOf(now))}` : 'on the target'}: ${v.text}`);
  }
  const last = ctx.board();
  if (now.kind === 'requirement') ctx.out(`requirement ${card.no}: ${last.column(last.cards.get(card.id))} · ${requirementText(last, last.cards.get(card.id))}`);
}

// probe <requirement> --test … --criterion <n> --in C<n>: the tests of a criterion a change on its way adds or rewords, for one the code meets already and no card names
function probeAhead(ctx, req, names, usage) {
  const a = ctx.args;
  const b = ctx.board();
  const ch = ctx.resolve(String(a.get('in') ?? '').trim(), ['change']);
  const label = `C${ch.no}`;
  const none = 'nothing is recorded';
  const p = ch.travels && !ch.dropped && !ch.inForce && !ch.applied ? partOn(ch, req) : null;
  if (p?.what === 'new') throw new Refusal(`${label} brings requirement ${req.no} as it reads: its tests are named on the requirement itself; ${none}`, ctx.retry('', { drop: ['in'] }));
  if (p?.what !== 'edit') throw new Refusal(`${label} is no change on its way to the text of ${ofCard(req)}; ${none}`, ctx.cmd(`show ${label}`));
  if (!names.length) throw new UsageError('--in names the tests of a criterion a change brings: --test "<test name>"', usage);
  const { criteria } = leaves(partBase(req, p) ?? textOf(req), p.set);
  const fresh = newCriteria(b, ch).filter((x) => x.req.id === req.id && x.c.by === 'run').map((x) => criteria.indexOf(x.c));
  const index = a.has('criterion') ? Number(a.get('criterion')) - 1 : fresh.length === 1 ? fresh[0] : -1;
  const said = fresh.map((i) => `${i + 1}. ${cut(criteria[i].text, 60)}`).join('; ');
  if (!fresh.includes(index)) throw new Refusal(fresh.length ? `--criterion names a [run] criterion ${label} adds or rewords, by its number in the text it leaves: ${said}; ${none}` : `${label} adds or rewords no [run] criterion of requirement ${req.no}; ${none}`, fresh.length ? ctx.retry(`--criterion ${fresh[0] + 1}`, { drop: ['criterion'] }) : ctx.cmd(`show ${label}`));
  const at = `[run] ${index + 1} of requirement ${req.no}, as ${label} leaves it`;
  const { check, chk } = checkNamed(ctx, criteria[index], at, usage, names);
  const same = namedBeforeChange(b, req, criteria, index).tests.filter((t) => names.includes(t));
  if (same.length) needsWhy(ctx, quotedNames(same), req, index);
  else refuseDropped(ctx, ['why'], 'replacing the tests of a criterion, or retiring a probe');
  ctx.append([{ do: 'criterion.tests', card: req.id, criterion: index, change: ch.id, check, tests: names, ...(same.length ? { why: a.get('why') } : {}) }]);
  ctx.out(`${at}, is proven by ${names.length > 1 ? 'the tests' : 'the test'} ${quotedNames(names)} of ${check}`);
  const where = namedPlace(ctx, req);
  if (where && chk.only && !namesCheck(check, names)) {
    const g = { check, names, items: [{ card: req, index, tests: names, every: false }] };
    const { run } = checkGroup(ctx, g, where);
    ctx.out(`R${run.no} on the target: ${groupVerdicts(ctx, g, run)[0].text}`);
  } else ctx.out(`nothing runs now: the next whole run of ${check} on the target says how ${names.length > 1 ? 'they go' : 'it goes'}`);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  ctx.out(`${label} ${now.inForce ? `in force now: ${forceText(nb, now)}` : travelState(nb, now)}`);
  if (now.inForce) rewriteLines(nb, now, 'force').forEach((l) => ctx.out(l));
}

// where the named tests of a card run when they are named: a requirement and a finished card on the target, a card in an open batch in its checkout
function namedPlace(ctx, card) {
  const b = ctx.board();
  const repo = card.repo ?? null;
  if (card.kind !== 'requirement' && !(card.landed || card.done)) {
    const bt = b.inOpenBatch(card) ? b.batchOf(card) : null;
    return bt?.worktree && fs.existsSync(bt.worktree) ? { cwd: bt.worktree, where: 'batch', batch: bt.id, repo } : null;
  }
  let cwd;
  try {
    cwd = ctx.targetCheckout(repo);
  } catch {
    return null;
  }
  return { cwd, where: 'target', repo };
}

function probeAt(ctx, card, cmd, at) {
  const b = ctx.board();
  const retry = `${ctx.m} probe ${card.no} ${quote(cmd)} --at <a commit without the fix>`;
  if (!at) throw new UsageError('--at needs a commit', retry);
  const repoDir = ctx.repoDir(card.repo ?? null, { quiet: true });
  if (!repoDir) throw new Refusal(`no checkout of ${card.repo ?? 'the repository'} of card ${card.no} here: the probe cannot be run at ${at}`, card.repo ? ctx.cmd(`repo add ${card.repo} <its folder>`) : retry);
  const commit = revParse(repoDir, at);
  if (!commit) throw new Refusal(`${at} is no commit in ${repoDir}`, retry);
  const wt = worktreePath(ctx, repoDir, `${b.loop}-probe-${card.no}`);
  if (fs.existsSync(wt)) throw new Refusal(`${wt} exists already`, `do: remove ${wt}, then ${retry}`);
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  git(repoDir, ['worktree', 'add', '-q', '--detach', wt, commit]);
  let r;
  try {
    r = registerProbe(ctx, card, cmd, { cwd: wt, at: commit });
  } finally {
    removeWorktree(ctx, repoDir, wt);
  }
  if (r.passes) throw new Refusal(`the probe passes at ${at} too (R${r.run.no}): it shows nothing there`, retry);
  if (r.unrun) throw new Refusal(`the probe shows nothing at ${at} (R${r.run.no}): ${unrunText(r.run)}; nothing is recorded`, retry);
  ctx.out(`P${r.probe.no} guards card ${card.no}: red at ${at} (R${r.run.no}, exit ${r.run.exit})`);
  for (const line of runWaitingProbes(ctx, (c) => c.id === card.id)) ctx.out(line);
}

function probeRetire(ctx) {
  const a = ctx.args;
  const p = ctx.resolve(a.pos[1] ?? '', ['probe']);
  ctx.requireConsole('retiring a probe');
  if (p.retired) throw new Refusal(`P${p.no} is retired already`, ctx.cmd('list probes'));
  ctx.append([{ do: 'probe.retire', probe: p.id, why: a.get('why') }]);
  ctx.out(`P${p.no} retired: it guards nothing now`);
}

export function cmdExhibit(ctx) {
  const a = ctx.args;
  const [cardText, file] = a.pos;
  if (!cardText || !file) throw new UsageError('exhibit needs a card and a file', `${ctx.m} exhibit <card> <file> --caption "…"`);
  const card = parseCards(ctx, [cardText], { what: 'card' })[0];
  const rel = addExhibit(ctx, card, path.resolve(ctx.cwd, file), a.get('caption'));
  ctx.out(`exhibit ${rel} attached to card ${card.no}`);
}

export function addExhibit(ctx, card, src, caption, extra = {}) {
  if (!fs.existsSync(src)) throw new Refusal(`no file ${src}`, ctx.retry());
  const dir = ensureDir(ctx.local('exhibits', String(card.no)));
  const digest = sha256File(src);
  const base = path.basename(src);
  const ext = path.extname(base);
  let name = base;
  const taken = (n) => fs.existsSync(path.join(dir, n)) && sha256File(path.join(dir, n)) !== digest;
  for (let len = 6; taken(name); len += 6) name = `${base.slice(0, base.length - ext.length)}-${digest.slice(0, len)}${ext}`;
  fs.copyFileSync(src, path.join(dir, name));
  const rel = `${card.no}/${name}`;
  const b = ctx.board();
  const ob = b.inOpenBatch(card) ? b.batchOf(card) : null;
  ctx.append([{ do: 'exhibit', card: card.id, file: rel, caption: caption ?? undefined, batch: ob?.id, sha: digest, bytes: fs.statSync(src).size, ...extra }]);
  return rel;
}

const SCOPE_WORDS = ['lead', 'all', 'worker', 'reviewer', 'once'];

export function parseScopes(ctx, list) {
  const out = [];
  for (const s of list) {
    for (const part of String(s).split(/\s+/).filter(Boolean)) {
      if (SCOPE_WORDS.includes(part)) out.push(part);
      else if (/^area:.+/.test(part)) out.push(part);
      else if (/^tag:.+/.test(part)) out.push('tag:' + tagArg(ctx, part.slice(4)));
      else if (/^ref:.+/.test(part)) out.push('ref:' + refsArg(ctx, [part.slice(4)])[0]);
      else if (/^card:.+/.test(part)) out.push('card:' + parseCards(ctx, [part.slice(5)]).map((c) => c.id).join(','));
      else {
        const fix = part.startsWith('role:') && SCOPE_WORDS.includes(part.slice(5)) ? part.slice(5) : null;
        const msg = `scope ${part} means nothing: use lead, all, worker, reviewer, once, area:<a>, tag:<t> or card:<cards>`;
        if (!fix) throw new Refusal(msg, ctx.retry());
        const map = { scope: (v) => v.split(/\s+/).filter(Boolean).map((p) => (p === part ? fix : p)).join(' ') };
        throw new Refusal(msg, ctx.retry('', { map }));
      }
    }
  }
  return out;
}

export function reachText(b, d) {
  const r = b.decisionReach(d);
  if (r.once) return 'reaches nobody (recorded once)';
  const day = b.endDate(d);
  if (day && !d.ended && !b.decisionInForce(d)) return `reaches nobody (ended at the start of ${day})`;
  const roles = r.roles.includes('all') ? 'every brief' : r.roles.map((x) => (x === 'lead' ? 'the lead' : x + 's')).join(' and ');
  const one = (f) => (f.startsWith('card:') ? `card ${b.cardsOf(f.slice(5).split(',')).map((c) => c.no).join(' ')} or a card that came from it` : f.startsWith('tag:') ? `tag ${f.slice(4)} or a tag under it` : f.startsWith('area:') ? `area ${f.slice(5)} or an area under it` : f.startsWith('ref:') ? `the reference ${f.slice(4)}` : f.replace(':', ' '));
  // A card holds a tag and sits in an area; it is never said to hold another card, so each ground of a rule that meets on one card says what the card is.
  const verb = { card: 'that is', tag: 'holding', area: 'in', ref: 'with' };
  const onOneCard = d.meets && r.filters.length > 1;
  const filters = b.clauses(d).map((cl) => {
    const text = cl.map(one).join(', or ');
    return onOneCard ? `${verb[cl[0].slice(0, cl[0].indexOf(':'))] ?? 'holding'} ${text}` : text;
  }).join(' and ');
  return `reaches ${roles}${filters ? ` ${onOneCard ? 'with a card' : 'holding'} ${filters}` : ''}${d.boundary ? ', printed first' : ''}${day ? `, until ${day}` : ''}`;
}

function scopeChoices(b) {
  const live = [...b.cards.values()].filter((c) => c.mark !== 'dropped');
  const areas = [...new Set(live.map((c) => c.area).filter(Boolean))].sort();
  const tags = b.seriesTags().filter((t) => !b.tagInClosedBranch(t));
  const tree = openTagTree(b, tags);
  const shown = tree.length > 12 ? [...tree.slice(0, 12), `and ${tree.length - 12} more`] : tree;
  const some = (list) => (list.length > 8 ? `${list.slice(0, 8).join(', ')} and ${list.length - 8} more` : list.join(', '));
  return [
    'card:<cards> (the cards it is about and every card that came from them)',
    `area:<a>${areas.length ? ` (here: ${some(areas)})` : ''}`,
    tags.length ? 'tag:<t> (a rule on a tag reaches the cards under it too; the open tags as a tree:)' : 'tag:<t> (no tag is open yet)',
    ...shown.map((l) => `  ${l}`),
    'lead, worker or reviewer (whom it reaches)',
    'all (everywhere, every brief: say it outright with --scope all)',
    'once (recorded, reaches nobody)',
  ];
}

function openTagTree(b, tags) {
  const open = new Set(tags);
  const seen = new Set();
  const walk = (tag, depth) => {
    seen.add(tag);
    return [`${'  '.repeat(depth)}${tag}`, ...b.tagChildren(tag).filter((c) => open.has(c) && !seen.has(c)).flatMap((c) => walk(c, depth + 1))];
  };
  return tags.filter((t) => !open.has(b.tagParent(t))).flatMap((t) => (seen.has(t) ? [] : walk(t, 0)));
}

function overlapLines(b, d) {
  const list = b.overlapping(d);
  if (!list.length) return [];
  return ['in force over the same ground:', ...list.map((x) => `- ${cut(decisionLine(b, x).replace(/\s+/g, ' '), 200)}`)];
}

export function heldUnder(ctx, ids, why) {
  const b = ctx.board();
  const batches = [...new Map(ids.flatMap((id) => b.reachedUnder(id)).map((x) => [x.id, x])).values()].sort(compareNos);
  const events = [];
  const lines = [];
  const cards = (x) => b.cardsOf(x.active.length ? x.active : x.cards).map((c) => c.no).join(' ');
  for (const x of batches) {
    if (x.state === 'landed') lines.push(`B${x.no} (cards ${cards(x)}) was built under it and has landed: file what must be undone (${ctx.cmd(`${changesProduct(b) ? 'add --under <requirement>.<n>' : 'add … --kind defect'} --from B${x.no}`)})`);
    else if (x.state === 'open' || x.state === 'reported') {
      const at = standsAt(x);
      events.push({ do: 'batch.fail', batch: x.id, kind: 'ruling', detail: why, commit: at ?? undefined });
      lines.push(`B${x.no} (cards ${cards(x)}) was built under it: held, back to its worker`);
    } else if (x.state === 'back') lines.push(`B${x.no} (cards ${cards(x)}) was built under it and is back already: its brief carries what holds now`);
  }
  return { events, lines };
}

function untilDate(ctx, day) {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day) throw new Refusal(`--until ${day} is no date of the calendar; nothing is recorded`, ctx.retry('--until <YYYY-MM-DD>', { drop: ['until'] }));
  if (day <= localDay()) throw new Refusal(`--until ${day}: a decision stops at the start of its date, so this one would never be in force; give a later date than ${localDay()}; nothing is recorded`, ctx.retry('--until <YYYY-MM-DD>', { drop: ['until'] }));
  return `date:${day}`;
}

function overArg(ctx, { scope, boundary, replaces }) {
  const b = ctx.board();
  const list = ctx.args.all('over').flatMap((x) => splitTokens([x])).map((x) => ctx.resolve(x, ['decision']));
  if (!list.length) return [];
  const none = 'nothing is recorded';
  if (boundary) throw new Refusal(`a boundary holds over every rule already: --over is for a rule; ${none}`, ctx.retry('', { drop: ['over'] }));
  const probe = { id: '', n: Infinity, scope, boundary: false, meets: 'card' };
  for (const x of list) {
    if (replaces.some((r) => r.id === x.id)) throw new Refusal(`D${x.no} is replaced by this decision, so it holds over nothing: give it once, as --replaces or --over; ${none}`, ctx.retry('', { drop: ['over'] }));
    if (!b.decisionInForce(x)) throw new Refusal(`D${x.no} is not in force, so nothing gives way to this rule; ${none}`, ctx.cmd('list decisions'));
    if (x.boundary) throw new Refusal(`D${x.no} is a boundary, and a boundary always holds; no rule is recorded over it; ${none}`, ctx.retry('', { drop: ['over'] }));
    if (!b.meet(probe, x)) throw new Refusal(`D${x.no} reaches no card in a brief this rule reaches (D${x.no} ${reachText(b, x)}), so it never stands beside it: --over names a rule it meets; ${none}`, ctx.retry('', { drop: ['over'] }));
  }
  return list;
}

export function cmdDecide(ctx) {
  const a = ctx.args;
  const text = a.pos.join(' ');
  if (!text) throw new UsageError('decide needs the text', `${ctx.m} decide "<text>" --scope worker --words "<the owner's exact words>"`);
  const b = ctx.board();
  const replaces = a.all('replaces').flatMap((x) => splitTokens([x])).map((x) => ctx.resolve(x, ['decision']));
  const part = a.has('in') ? inChange(ctx) : null;
  // without the owner's words a rule is never recorded: a new one is refused, and a replacement only waits for his yes
  const asProposal = !ctx.isOwner && !part && !ctx.applying && replaces.length > 0;
  if (!ctx.isOwner && !part && !asProposal) ctx.requireOwner('rule', 'a rule of the board');
  let accepts = a.get('accepts');
  if (accepts) {
    for (const p of accepts.split(/\s+/)) {
      if (!/^(kind|area|tag|by|class|ref):.+/.test(p) && !['from:remark', 'from:review'].includes(p)) throw new Refusal(`selector ${p} means nothing: use kind:, area:, tag:, by:, class:, ref:, from:remark or from:review`, ctx.retry());
    }
    accepts = accepts.split(/\s+/).map((p) => (p.startsWith('tag:') ? 'tag:' + tagArg(ctx, p.slice(4)) : p)).join(' ');
  }
  const scope = a.has('scope') ? parseScopes(ctx, a.all('scope')) : [];
  if (!scope.length) throw new Refusal(`a rule says what it is about: give --scope, as many as it needs. Scopes:\n${scopeChoices(b).map((l) => `  ${l}`).join('\n')}\nnothing is recorded`, ctx.retry('--scope card:<cards>', { drop: ['scope'] }));
  for (const f of scope.filter((x) => x.startsWith('tag:'))) {
    const tag = f.slice(4);
    const closed = b.closedAbove(tag);
    if (closed) throw new Refusal(`${closed === tag ? `the tag ${tag} is closed` : `the tag ${tag} stands under ${closed}, which is closed`}: a rule scoped to it would reach nobody, since the rules of ${closed} have ended; nothing is recorded`, 'use an open tag, an area or card:<cards> instead');
  }
  const kept = replaces.length === 1 && !scope.includes('once') && b.decisionInForce(replaces[0]) ? replaces[0] : null;
  accepts ??= kept?.accepts ?? undefined;
  let until = kept?.until ?? undefined;
  if (a.has('until')) {
    const u = a.get('until');
    const p = parseLabel(u);
    if (/^\d{4}-\d{2}-\d{2}$/.test(u)) until = untilDate(ctx, u);
    else until = p && p.kind === 'card' && (!p.alias || b.find('card', p.no)) ? ctx.resolve(u, ['card']).id : 'tag:' + tagArg(ctx, u);
    if (until.startsWith('tag:')) {
      const closed = b.closedAbove(until.slice(4));
      if (closed) throw new Refusal(`${closed === until.slice(4) ? `the tag ${closed} is closed` : `the tag ${until.slice(4)} stands under ${closed}, which is closed`}: a rule that lasts until it would end at once and reach nobody, since the rules of ${closed} have ended; nothing is recorded`, 'use an open tag, a date or a card instead');
    }
  }
  const over = overArg(ctx, { scope, boundary: a.bool('boundary'), replaces });
  if (part) refuseReplacedInPart(ctx, part, replaces);
  else refuseReplaced(ctx, replaces, asProposal ? { held: true, yes: false } : {});
  if (asProposal) {
    proposeChange(ctx, { what: 'rule', rules: replaces.map((x) => x.id), scope, argv: replayArgv(ctx), summary: `replace ${replaces.map((x) => 'D' + x.no).join(' ')} with "${cut(text, 100)}"` });
    return;
  }
  const ev = { do: 'decision', no: NEXT, text, scope, replaces: replaces.map((x) => x.id), over: over.length ? over.map((x) => x.id) : undefined, accepts: accepts ?? undefined, until, boundary: a.bool('boundary') || undefined, meets: 'card' };
  if (part) {
    addPart(ctx, part, (prev) => ({ what: 'rule', decision: prev[0].id }), [{ ...ev, change: part.id }]);
    return;
  }
  const [d] = ctx.append([ev]);
  const nb = ctx.board();
  const nd = nb.decisions.get(d.id);
  ctx.outRecorded(`D${d.no} recorded: ${reachText(nb, nd)}${replaces.length ? ` · replaces ${replaces.map((x) => 'D' + x.no).join(' ')}` : ''}${over.length ? ` · holds over ${over.map((x) => 'D' + x.no).join(' ')} where they contradict each other` : ''}`);
  overlapLines(nb, nd).forEach((l) => ctx.out(l));
}

export function cmdOverturn(ctx) {
  const a = ctx.args;
  const [label, ...rest] = a.pos;
  if (!label) throw new UsageError('overturn needs the decision', `${ctx.m} overturn <D> --words "…" ["<what holds instead>"]`);
  const old = ctx.resolve(label, ['decision']);
  const b = ctx.board();
  if (!ctx.isOwner && !ctx.isSession) ctx.requireOwner('rule', `overturning D${old.no}`);
  if (a.has('in')) {
    const ch = inChange(ctx);
    refuseReplacedInPart(ctx, ch, [old]);
    const instead = rest.join(' ').trim();
    addPart(ctx, ch, (prev) => ({ what: 'rule', decision: prev[0].id }), [{ do: 'decision', no: NEXT, text: instead || endingText(old), scope: old.scope, replaces: [old.id], until: old.until ?? undefined, boundary: (instead && old.boundary) || undefined, overturns: old.id, about: old.about ?? old.answers ?? undefined, meets: old.meets ?? undefined, change: ch.id }]);
    return;
  }
  if (old.ended || ctx.isOwner) refuseReplaced(ctx, [old]);
  if (!b.decisionInForce(old)) throw new Refusal(`D${old.no} is not in force: ${b.endDate(old) ? `it ended at the start of ${b.endDate(old)}` : old.imported ? 'the issue it waited for is closed' : 'what it waited for is done'}`, ctx.cmd('list decisions'));
  if (!ctx.isOwner) {
    const instead = rest.join(' ').trim();
    proposeChange(ctx, { what: 'rule', rules: [old.id], argv: replayArgv(ctx), summary: `overturn D${old.no}${instead ? `, with "${cut(instead, 100)}" in its place` : ''}` });
    return;
  }
  const instead = rest.join(' ').trim();
  const text = instead || endingText(old);
  const held = heldUnder(ctx, [old.id], `D${old.no}, which it was built under, was overturned`);
  const [d] = ctx.append([{ do: 'decision', no: NEXT, text, scope: old.scope, replaces: [old.id], until: old.until ?? undefined, boundary: (instead && old.boundary) || undefined, overturns: old.id, about: old.about ?? old.answers ?? undefined, meets: old.meets ?? undefined }, ...held.events]);
  const nb = ctx.board();
  const nd = nb.decisions.get(d.id);
  ctx.outRecorded(instead ? `D${old.no} overturned: D${d.no} in its place, ${reachText(nb, nd)}` : `D${old.no} overturned: nothing takes its place; D${d.no} records it and holds no rule`);
  held.lines.forEach((l) => ctx.out(l));
  if (instead) overlapLines(nb, nd).forEach((l) => ctx.out(l));
}

export function askedTo(q) {
  return q.to === 'outside' ? `someone outside (${q.who})` : `the ${q.to}`;
}

function lookArg(ctx, list) {
  const out = [];
  for (const raw of list) {
    const t = String(raw).trim();
    if (/^https?:\/\/\S+$/i.test(t)) { out.push(t); continue; }
    if (t === PLAN_CHANGES_LOOK) { out.push(t); continue; }
    const plan = t.match(PLAN_LOOK);
    if (plan) {
      const tag = tagArg(ctx, plan[1]);
      if (!hasSeries(ctx.board(), tag)) throw new Refusal(`there is no tag ${plan[1]} with a plan to look at: --look plan:<tag> names a tag on the board; nothing is recorded`, ctx.cmd('list tags'));
      out.push(`plan:${tag}`);
      continue;
    }
    const slash = t.indexOf('/');
    if (slash > 0 && /^#?[\w-]+$/.test(t.slice(0, slash))) {
      const [card] = parseCards(ctx, [t.slice(0, slash)], { what: 'card' });
      const file = `${card.no}/${t.slice(slash + 1)}`;
      if (card.exhibits.some((e) => e.file === file)) { out.push(file); continue; }
      throw new Refusal(`card ${card.no} has no exhibit ${t.slice(slash + 1)}${card.exhibits.length ? `: it has ${card.exhibits.map((e) => e.file).join(', ')}` : ''}; nothing is recorded`, ctx.cmd(`show ${card.no}`));
    }
    throw new Refusal(`--look takes an exhibit of a card (<card>/<file>, as show lists it), an http or https address, plan:<tag> (a tag's branch on the wall) or plan-changes (the changes on the board), not ${t}; nothing is recorded`, ctx.retry('', { drop: ['look'] }));
  }
  return out;
}

function partsRefusal(ctx, parts, problem, extra, form = false) {
  const sample = ownerSample(ctx.board());
  const next = parts.file ? `do: change that in ${parts.file === '-' ? 'the question you give' : parts.file}, then ${ctx.retry()}` : askCommand(ctx, parts, extra);
  return new Refusal(`the owner reads a question to him, and ${problem.part} does not stand: ${problem.problem}. ${PARTS_HOW[0].toUpperCase()}${PARTS_HOW.slice(1)}; each part is written ${QUESTION_HOW.slice(3)}${sample ? `. His words: "${sample}"` : ''}${form ? `. The form of the file, every part but "text" being one to leave out where it does not apply: ${FILE_FORM}` : ''}; nothing is recorded`, next);
}

// The one reading of a question, from a file, from standard input and from the options alike: its parts and every fault of them. A part
// given in the file is not given as an option too. Nothing here throws, so that no fault hides another and `ask` refuses once.
function readAsked(ctx) {
  const a = ctx.args;
  const piped = a.pos.length === 1 && a.pos[0] === '-';
  const from = a.has('file') ? a.get('file') : piped ? '-' : null;
  const faults = [];
  const flagged = {
    text: piped ? '' : a.pos.join(' ').trim(), context: a.get('context')?.trim(),
    options: a.all('option').map((o) => String(o).trim()).filter(Boolean).map(splitOption),
    recommend: a.get('recommend'), because: a.get('because')?.trim(), looks: a.all('look'),
  };
  let parts = flagged;
  let unreadable = false;
  if (from !== null) {
    let filed = null;
    let text = '';
    try {
      const got = readJsonInput(ctx, null);
      text = got.text;
      filed = readQuestion(got.data, { now: clockMs() });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      faults.push({ part: 'the file', problem: e.message });
    }
    unreadable = !filed?.parts;
    faults.push(...(filed?.faults ?? []));
    const twice = fieldGivenTwice(text);
    if (twice) faults.push({ part: `"${twice}"`, problem: 'it is given twice' });
    if (filed?.parts) {
      const p = filed.parts;
      for (const [part, flag, inFile] of [['the question', flagged.text, p.text], ['the context', a.has('context'), p.context], ['the number of options', a.has('option'), p.options.length], ['the recommendation', a.has('recommend'), p.recommend], ['the reason', a.has('because'), p.because], ['what there is to look at', a.has('look'), p.look.length]]) if (flag && inFile) faults.push({ part, problem: 'it is in the file and on the command line' });
      parts = {
        text: p.text ?? flagged.text, context: p.context ?? flagged.context, options: p.options.length ? p.options : flagged.options,
        recommend: p.recommend ?? flagged.recommend, because: p.because ?? flagged.because, looks: p.look.length ? p.look : flagged.looks, asked: p.asked,
      };
    }
  }
  const look = [];
  const unseen = [];
  for (const raw of parts.looks) {
    try {
      look.push(...lookArg(ctx, [raw]));
    } catch (e) {
      if (!(e instanceof Refusal) && !(e instanceof UsageError)) throw e;
      const problem = e.message.replace(/; nothing is recorded$/, '');
      unseen.push({ part: 'what there is to look at', problem: from === null ? problem : problem.replace(/^--look takes/, 'a thing to look at is') });
    }
  }
  return { ...parts, look, unseen, faults: [...faults, ...unseen], from, unreadable };
}

export function cmdAsk(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const old = a.has('instead') ? rewordable(ctx, a.get('instead')) : null;
  const input = old ? takenOver(ctx, old, readAsked(ctx)) : readAsked(ctx);
  const kept = old ? waitsKept(ctx) : { cards: false, how: false };
  const filed = input.from !== null;
  const text = input.text;
  // a remark a person left on his pull request is his to answer, whoever files it
  const agent = a.has('remark') || old ? null : ctx.agentHere();
  const to = a.get('to') ?? (agent ? 'lead' : 'owner');
  if (!['owner', 'lead', 'outside'].includes(to)) throw new Refusal(`--to is owner, lead or outside, got ${to}`, ctx.retry());
  if (agent && to === 'owner') throw new Refusal(`a question to the owner is the lead's to ask: this call comes from ${agent}, an agent of this board, so its question goes to the lead, who asks him when it is his; nothing is recorded`, ctx.retry('', { drop: ['to'] }));
  const strict = to === 'owner' && !ctx.isOwner;
  if (!text && to !== 'owner' && !filed) throw new UsageError('ask needs the question', `${ctx.m} ask "<question>" --default "<what happens meanwhile>"`);
  const who = a.get('who')?.trim() || undefined;
  if (to === 'outside') {
    if (!who) throw new Refusal('a question to someone outside names who: --who "<who>"', ctx.retry('--who "<who>"', { drop: ['who'] }));
  } else if (a.has('who')) throw new Refusal(`--who goes with --to outside: this question is to the ${to}`, ctx.retry('', { drop: ['who'] }));
  const tokens = a.has('blocks') ? splitTokens(a.all('blocks')) : [];
  const isTag = (t) => /^#?tag:/i.test(t);
  const isRef = (t) => t.includes(':') && !isTag(t);
  const refs = refsArg(ctx, tokens.filter(isRef));
  const cardTokens = tokens.filter((t) => !t.includes(':'));
  const blocks = kept.cards ? b.cardsOf(old.blocks) : cardTokens.length || (a.has('blocks') && !tokens.length) ? parseCards(ctx, cardTokens) : [];
  // a tag among them stays a tag, so a card filed under it later waits too
  const blockTags = kept.cards ? [...old.tags] : [...new Set(tokens.filter(isTag).map((t) => tagArg(ctx, t.replace(/^#?tag:/i, ''))))];
  if (kept.cards) refs.push(...old.refs);
  const ofTags = blockTags.length ? parseCards(ctx, blockTags.map((t) => `tag:${t}`)) : [];
  // a question over one card whose work is already in is about that card, such as one that asks for his tick
  const card = kept.cards ? (old.card ? b.cards.get(old.card) : null) : blocks.length === 1 && !refs.length && !blockTags.length && (blocks[0].landed || blocks[0].done) ? blocks[0] : null;
  const tag = a.has('tag') ? tagArg(ctx, a.get('tag')) : old?.series ?? null;
  if (tag && !b.series.has(tag)) throw new Refusal(`there is no tag ${a.get('tag')} with criteria: --tag names the tag whose tick the question is about; nothing is recorded`, ctx.cmd('list tags'));
  if (to !== 'owner' && input.unseen.length) lookArg(ctx, input.looks);
  const look = input.look;
  if (filed && to !== 'owner') throw new Refusal(`a question file holds the parts of a question to the owner: this question is to the ${to === 'outside' ? 'someone outside' : to}; nothing is recorded`, ctx.retry('', { drop: ['file'] }));
  if (a.has('scope') && to !== 'owner') throw new Refusal(`--scope names where the rule made of the owner's answer will hold: this question is to the ${to}`, ctx.retry('', { drop: ['scope'] }));
  const scope = a.has('scope') ? askedScope(ctx, b, a.all('scope')) : old?.scope ?? null;
  const heldKept = kept.how ? [...b.cardsOf(old.blocks).map((c) => c.no), ...old.refs, ...old.tags.map((t) => `tag:${t}`)].join(',') : '';
  const meanwhileOld = kept.how ? meanwhileKept(ctx, old, input.options) : null;
  const parts = {
    text, context: input.context, options: input.options, recommend: input.recommend, because: input.because, asked: input.asked,
    meanwhile: a.has('meanwhile') ? a.get('meanwhile') : meanwhileOld,
    held: a.has('blocks') ? tokens.join(',') : meanwhileOld == null && heldKept ? heldKept : null, nothing: a.bool('nothing-waits') || (kept.how && old.waits === 'nothing'), look, actSpecs: a.all('act').map(String),
    tag, allowed: a.get('allowed-by')?.trim() || (meanwhileOld != null ? old.allowed : undefined),
    ...(filed ? { file: input.from } : {}),
  };
  // what is wrong with the parts themselves is told before anything is read from the board about them
  const asked = { found: input.faults, strict, unreadable: input.unreadable };
  if (to === 'owner' && partsProblem(parts, { ...asked, waits: false })) throw partsRefusal(ctx, parts, partsProblem(parts, asked), [], filed);
  if (parts.actSpecs.length && to !== 'owner') throw new Refusal(`--act lets the owner's pick do an act of his: this question is to the ${to}`, ctx.retry('', { drop: ['act'] }));
  const notBeforeRaw = a.has('not-before') ? String(a.get('not-before')).trim() : null;
  if (notBeforeRaw != null && to !== 'owner') throw new Refusal(`--not-before keeps a question from the owner until later: this question is to the ${to}`, ctx.retry('', { drop: ['not-before'] }));
  const notBefore = notBeforeRaw != null ? parseUntil(ctx, notBeforeRaw, 'not-before') : undefined;
  const extra = [
    ...(notBeforeRaw != null ? ['--not-before', quote(notBeforeRaw)] : []),
    ...(scope ? a.all('scope').flatMap((s) => ['--scope', quote(s)]) : []),
    ...(tag ? ['--tag', tag] : []), ...(a.has('remark') ? ['--remark', quote(a.get('remark'))] : []), ...(a.has('from') ? ['--from', quote(a.get('from'))] : []),
  ];
  const goesOn = parts.meanwhile != null;
  parts.acts = parts.actSpecs.length ? parseActs(ctx, parts.actSpecs, parts.options.length, parts.options.map((o) => o.choice), goesOn ? [] : [...blocks, ...ofTags].map((c) => c.id)) : old ? keptActs(old, parts.options) : undefined;
  const about = card?.id ?? null;
  const draft = { text, context: parts.context, options: parts.options.map((o) => o.choice), leads: parts.options.map((o) => o.leads), recommend: parts.recommend ?? undefined, because: parts.because, card: about, blocks: blocks.map((c) => c.id), refs: [...refs], series: tag, tags: [...blockTags], scope, acts: parts.acts ?? [], waits: goesOn ? 'option' : undefined, to };
  parts.named = refuseUnnamed(ctx, b, parts, draft, extra);
  if (strict) {
    if (a.has('default')) throw new Refusal('a question to the owner says what happens meanwhile with --blocks, --nothing-waits or --meanwhile <n>, not with --default; nothing is recorded', askCommand(ctx, parts, extra));
    const problem = partsProblem(parts);
    if (problem) throw partsRefusal(ctx, parts, problem, extra);
  } else if (parts.meanwhile != null) {
    const m = Number(parts.meanwhile);
    if (!Number.isInteger(m) || m < 1 || m > parts.options.length) throw new Refusal(`--meanwhile names the option the work goes on with: give one from 1 to ${parts.options.length}${parts.options.length ? '' : ' (there is no --option)'}`, ctx.retry());
    if (a.has('default')) throw new Refusal('--meanwhile and --default both say what happens meanwhile: give one', ctx.retry('', { drop: ['default'] }));
  }
  if (parts.meanwhile != null && !parts.allowed) throw new Refusal(`work goes on while a question is open only when a sentence of the owner lets such work go on: --meanwhile needs it in --allowed-by, word for word. Without one, give the cards the question is about with --blocks, and they wait; nothing is recorded`, ctx.retry('--allowed-by "<the owner\'s sentence that lets such work go on>"', { drop: ['allowed-by'] }));
  if (parts.meanwhile == null && a.has('allowed-by')) throw new Refusal('--allowed-by goes with --meanwhile <n>, the option the work goes on with; nothing is recorded', ctx.retry('', { drop: ['allowed-by'] }));
  if (to === 'outside' && !goesOn && !a.get('default')?.trim() && !parts.named && !parts.nothing) throw new Refusal('a question to someone outside that holds no card needs a default: what happens meanwhile', ctx.retry('--default "<what happens meanwhile>"', { drop: ['default'] }));
  let remark = old?.remark ?? null;
  if (a.has('remark')) {
    if (to !== 'owner') throw new Refusal(`a remark on a pull request is the owner's to answer: it goes --to owner, not to the ${to}`, ctx.retry('', { drop: ['to'] }));
    remark = remarkOn(ctx, a.get('remark'), a.has('from') ? ctx.resolve(a.get('from'), ['batch']).id : null);
    const open = b.questionsOpen().find((x) => x.remark?.batch === remark.batch);
    if (open) throw new Refusal(`the pull request of ${b.label(remark.batch)} already waits on the owner's answer to Q${open.no}: one question to him per pull request; the remark waits until he answers, and a later visit files it then; nothing is recorded`, ctx.cmd(`show Q${open.no}`));
  } else if (a.has('from')) throw new Refusal('--from goes with --remark: it names the batch whose pull request holds the remark', ctx.retry('', { drop: ['from'] }));
  const ev = partsEvent(parts);
  const fallback = ev.default ?? a.get('default') ?? (kept.how ? old.default ?? undefined : undefined);
  const finished = !goesOn && !!aboutFinished(b, draft);
  const over = !goesOn && a.has('blocks') ? aboutFinished(b, draft, { landed: false }) : null;
  if (over) throw finishedHoldRefusal(ctx, draft, who, over);
  if (notBefore && !goesOn) refuseSelfWait(ctx, notBefore, cardsHeld(b, draft).map((c) => c.id), 'the question');
  if (to === 'owner' && !scope && namesNothing(b, draft)) throw new Refusal(`a question to the owner that holds no card says with --scope whom and what his answer will hold for, since the answer becomes a rule. Scopes:\n${scopeChoices(b).map((l) => `  ${l}`).join('\n')}\nnothing is recorded`, ctx.retry('--scope <scope>', { drop: ['scope'] }));
  const reading = strict ? readDraft(ctx, draft) : null;
  const read = reading?.read ? about ?? blocks[0]?.id ?? `asker:${ctx.who.by}` : null;
  const refused = read ? strangerStreak(b, read) : 0;
  if (read && reading.unclear.length && refused < STRANGER_TRIES - 1) {
    recordDraft(ctx, reading, { task: 'stranger', on: read, unclear: reading.unclear });
    throw strangerRefusal(ctx, b, { parts, extra, unclear: reading.unclear, refused, read });
  }
  const unclear = read && reading.unclear.length ? reading.unclear : null;
  const carried = old ? { lead: old.lead ?? undefined, review: old.review ?? undefined, about: old.about ?? undefined, detail: old.detail ?? undefined } : {};
  const words = old ? unreadWords(b, old) : null;
  const [q] = ctx.append([{ do: 'question', no: NEXT, ...ev, default: fallback, blocks: draft.blocks, refs: draft.refs.length ? draft.refs : undefined, tags: draft.tags.length ? draft.tags : undefined, finished: finished || undefined, scope: scope ?? undefined, to, who, card: about ?? undefined, tag: tag ?? undefined, ...(remark ? { remark } : {}), not_before: notBefore, ...carried, ...(read ? { read, refused: refused || undefined, unclear: unclear ?? undefined } : {}) }, ...(old ? [endOf(old, words)] : [])], undefined, old ? { check: stillWaiting(ctx, old, words) } : undefined);
  const nb = ctx.board();
  const hold = holdText(nb, nb.questions.get(q.id), { goesOn, finished });
  ctx.out(`Q${q.no} asked to ${askedTo(q)}${old ? ` in place of Q${old.no}` : ''}${words ? `, whose words “${cut(words.words, 200)}” are read as a question back` : ''}: ${hold}${notBefore ? ` · not shown to him ${untilText(nb, notBefore)}` : ''}`);
  if (unclear) ctx.out(`filed marked as hard to follow: the decision model read ${unclear.join(', ')} as not understandable to a person who has read nothing, for the ${ordinal(STRANGER_TRIES)} time${read.startsWith('asker:') ? '' : ` on card ${nb.cards.get(read)?.no}`}; the owner sees the mark`);
  if (reading) recordDraft(ctx, reading, { task: 'stranger', on: q.id });
  return q;
}

function askedScope(ctx, b, list) {
  const scope = parseScopes(ctx, list);
  if (!scope.length) throw new Refusal(`--scope names whom and what the answer will hold for, and it is empty. Scopes:\n${scopeChoices(b).map((l) => `  ${l}`).join('\n')}\nnothing is recorded`, ctx.retry('--scope <scope>', { drop: ['scope'] }));
  const dead = scope.filter((f) => f.startsWith('tag:')).map((f) => f.slice(4)).find((t) => b.tagInClosedBranch(t));
  if (dead) throw new Refusal(`the tag ${dead} is closed or stands under a closed one: a rule scoped to it would reach nobody; nothing is recorded`, ctx.retry('--scope <an open tag, an area or card:<cards>>', { drop: ['scope'] }));
  return scope;
}

// Whether the parts of the question name cards, references or tags, which then wait. What it only shows him, only says in words or only names as the
// reach of the answer is named too, but whoever asks says with --blocks that it waits; finished work has nothing to wait, so its --scope is enough.
function refuseUnnamed(ctx, b, parts, draft, extra) {
  const things = thingsText(b, thingsOf(b, draft));
  const reachOnly = things.length > 0 && !thingsText(b, thingsOf(b, { ...draft, scope: null })).length;
  const settled = !reachOnly || !!aboutFinished(b, draft);
  const goesOn = parts.meanwhile != null;
  // only the owner is asked about a card named in words alone; to the lead or outside such words name nothing unless --nothing-waits denies it
  const words = parts.nothing || goesOn || draft.to === 'owner' ? parts : { options: [], look: parts.look };
  const said = things.length ? null : saidOrShown(b, words);
  const named = said ? thingsText(b, said) : things;
  const blocks = `--blocks ${reachOnly ? scopeTokens(b, thingsOf(b, draft)) : '<cards or references>'}`;
  const held = things.length > 0 && settled;
  if (parts.nothing && named.length) throw new Refusal(`--nothing-waits is for a question about no card, and this one names ${named.join(' and ')}: the cards it is about wait for the answer, so ${held ? '' : 'give them with --blocks and '}leave --nothing-waits out; nothing is recorded`, ctx.retry(held ? '' : blocks, { drop: ['nothing-waits'] }));
  if (!parts.nothing && !goesOn && !held && named.length) throw new Refusal(`the question names ${named.join(' and ')} and does not say what happens meanwhile: give what it is about with --blocks, and those cards wait, or the owner's sentence that lets the work go on, --meanwhile <n> --allowed-by "<his sentence>"; nothing is recorded`, draft.to === 'owner' && !ctx.isOwner ? askCommand(ctx, { ...parts, held: blocks.replace('--blocks ', '') }, extra) : ctx.retry(blocks));
  // work that goes on goes on over what the words name too, so that an answer finds it
  if (said) {
    draft.blocks.push(...said.cards);
    draft.refs.push(...said.refs);
    draft.tags.push(...said.tags);
  }
  return things.length > 0;
}

const scopeTokens = (b, t) => [...b.cardsOf([...t.cards]).map((c) => c.no), ...t.refs, ...[...t.tags].map((x) => `tag:${x}`)].join(',') || '<cards or references>';

// Work that is finished cannot wait, so --blocks is refused for it; a question to the owner about it names it as what his answer will hold for.
function finishedHoldRefusal(ctx, draft, who, cards) {
  const named = `${cards.length > 1 ? 'cards' : 'card'} ${cards.map((c) => c.no).join(' ')}`;
  const scope = `--scope card:${cards.map((c) => c.no).join(',')}`;
  const [how, flag] = draft.to === 'owner' ? [`without --blocks, with what it is about in ${scope}`, scope]
    : draft.to === 'outside' && !ctx.args.has('default') ? ['without --blocks, with a default', '--default "<what happens meanwhile>"'] : ['without --blocks', ''];
  return new Refusal(`the question would hold only finished work (${named}), and nothing of it can wait for ${askedTo({ to: draft.to, who })}: ask it ${how}; nothing is recorded`, ctx.retry(flag, { drop: ['blocks', ...(draft.to === 'owner' ? ['scope'] : [])] }));
}

function holdText(b, q, { goesOn, finished }) {
  if (goesOn) return `holds nothing; meanwhile: ${q.default} · the owner's sentence that lets it: "${q.allowed}"`;
  const nos = (cards) => `card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')}`;
  const { refs, tags } = aboutOf(b, q);
  const held = cardsHeld(b, q);
  if (finished && !held.some((c) => !c.landed && !c.done && c.mark !== 'dropped')) return 'holds nothing: what it is about was finished before it was asked';
  if (refs.size) return `holds ${[...refs].join(' ')} (${held.length ? nos(held) : 'no card yet'})`;
  if (held.length) return `holds ${nos(held)}`;
  if (tags.size) return `holds the cards of the tag ${[...tags].join(' ')}`;
  return `holds nothing${q.default ? `; meanwhile: ${q.default}` : ''}`;
}

const STRANGER_TRIES = 3;
const ordinal = (n) => ['first', 'second', 'third', 'fourth', 'fifth'][n - 1] ?? `${n}th`;

function strangerRefusal(ctx, b, { parts, extra, unclear, refused, read }) {
  const whose = read.startsWith('asker:') ? 'your questions to him that name no card' : `card ${b.cards.get(read)?.no}`;
  const them = unclear.length > 1 ? 'them' : 'it';
  return new Refusal(`the decision model read ${unclear.join(', ')} of this question to the owner as not understandable to a person who has read nothing of the project: say in ${them} what each thing is, why it has to be decided now and what each option gives him or costs him, so that the question alone is enough. This is refusal ${refused + 1} of ${STRANGER_TRIES - 1} for ${whose}: the ${ordinal(STRANGER_TRIES)} reading like this files the question marked as hard to follow for him; only the decision model's reading is recorded`, askCommand(ctx, parts, extra));
}

export function cmdLater(ctx) {
  const a = ctx.args;
  const [target, ...more] = a.pos;
  if (!target || more.length) throw new UsageError('later needs one item that waits on the owner', `${ctx.m} later <Q|B|card|X> --words "…"`);
  const back = a.has('back');
  if (back && a.has('until')) throw new UsageError('later takes --back or --until, not both', `${ctx.m} later ${target} --back --words "…"`);
  ctx.requireOwner('answer', back ? 'bringing an item back' : 'putting an item off');
  if (back) return bringBack(ctx, target);
  const until = a.has('until') ? parseUntil(ctx, a.get('until'), 'until') : { day: tomorrow() };
  const item = laterTarget(ctx, target);
  const b = ctx.board();
  if (item.question) refuseSelfWait(ctx, until, cardsHeld(b, item.question).map((c) => c.id), `Q${item.question.no}`);
  const own = waitingFor(b, until);
  const stuck = own.find((c) => item.cards.includes(c.id));
  if (stuck) throw new Refusal(`${item.name} waits on you about card ${stuck.no} itself${until.tag ? `, which is in ${until.tag}` : ''}, so it would never come back; nothing is recorded`, ctx.retry('--until <YYYY-MM-DD, another card or tag>', { drop: ['until'] }));
  const behindIt = own.find((c) => behind(b, c, item.cards));
  if (behindIt) throw new Refusal(`${item.name} waits on you about a card that card ${behindIt.no} waits for${until.tag ? `, and card ${behindIt.no} is in ${until.tag}` : ''}, so it would never come back; nothing is recorded`, ctx.retry('--until <YYYY-MM-DD, another card or tag>', { drop: ['until'] }));
  ctx.append([{ do: 'later', items: item.keys, until }]);
  ctx.out(`${item.name} put off ${untilText(ctx.board(), until)}: it leaves your list until then`);
}

function bringBack(ctx, target) {
  const item = laterTarget(ctx, target, 'to bring back');
  const b = ctx.board();
  if (!item.keys.some((k) => b.laterOf(k))) throw new Refusal(`${item.name} is not put off; nothing is recorded`, ctx.cmd('owner'));
  ctx.append([{ do: 'later', items: item.keys, until: { day: localDay() }, back: true }]);
  ctx.out(`${item.name} is back on your list`);
}

function pickArg(ctx, q, raw, { none = false, max = q.options.length } = {}) {
  if (none && /^none$/i.test(raw)) return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Refusal(`--pick names the option picked: ${max ? `give one from 1 to ${max}${none ? ', or none' : ''}` : `Q${q.no} has no options${none ? ', so give none' : ''}`}`, ctx.retry('', { drop: ['pick'] }));
  return n;
}

function tryAct(ctx, q, pick) {
  const act = pick ? q.acts[pick - 1] : null;
  if (!act) return { act: null };
  const b = ctx.board();
  const doing = actDoing(b, act);
  const named = act.do === 'accept' ? act.cards.filter((id) => !b.cards.get(id)?.accepted).length : null;
  const before = ctx.draft?.length;
  try {
    const lines = runOptionAct(ctx, act, ctx.who.words);
    return { act, lines, done: named == null ? actText(b, act) : `${actText(b, act)}: ${named} of the ${act.cards.length} it named let in${named < act.cards.length ? `, ${act.cards.length - named} accepted already` : ''}`, doing };
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    if (ctx.draft) {
      ctx.draft.length = before;
      ctx.invalidate();
    }
    return { act, refused: cut(e.message, 200), doing };
  }
}

function settlePick(ctx, q, raw) {
  const left = leftToDo(ctx.board(), q);
  if (/^none$/i.test(raw) && !left.includes('act') && left.some((x) => x === 'tick' || x === 'undo')) {
    ctx.requireConsole(`saying that nothing is left to do about the answer to Q${q.no}`);
    ctx.append([{ do: 'answer.act', question: q.id, nothing: true }]);
    ctx.out(`Q${q.no}: nothing is left to do about the answer`);
    return;
  }
  ctx.requireOwner('answer', `the act on the answer to Q${q.no}`);
  if (!['open', 'refused'].includes(q.answer.act)) throw new Refusal(`Q${q.no} is answered${q.answer.pick ? ` with option ${q.answer.pick}` : ''} and has no act left to do: "${cut(q.answer.text, 80)}"`, ctx.cmd(`show Q${q.no}`));
  const pick = pickArg(ctx, q, raw, { none: true });
  if (!pick) {
    ctx.append([{ do: 'answer.act', question: q.id }]);
    ctx.out(`Q${q.no}: no act of its options is done; the answer stands as recorded`);
    return;
  }
  if (!q.acts[pick - 1]) throw new Refusal(`option ${pick} of Q${q.no} carries no act: give the option whose act his answer asks for, or none`, ctx.retry('', { drop: ['pick'] }));
  const held = alreadyHeld(ctx.board(), q.acts[pick - 1]);
  if (held) {
    const text = actText(ctx.board(), q.acts[pick - 1]);
    ctx.append([{ do: 'answer.act', question: q.id, pick }]);
    ctx.out(`Q${q.no}: option ${pick} “${cut(q.options[pick - 1], 200)}” ${text}: ${held}`);
    return;
  }
  const r = tryAct(ctx, q, pick);
  if (r.refused) throw new Refusal(`${r.doing} was not done: ${r.refused}`, ctx.cmd(`show Q${q.no}`));
  ctx.append([{ do: 'answer.act', question: q.id, pick }]);
  ctx.out(`Q${q.no}: option ${pick} “${cut(q.options[pick - 1], 200)}” ${r.done}`);
  r.lines.forEach((l) => ctx.out(l));
}

function againstLines(ctx, q, against, held) {
  const b = ctx.board();
  const file = changesProduct(b) ? 'add --under <requirement>.<n>' : 'add … --kind defect';
  const [since] = against.map((w) => b.originOf(w.question).at).sort();
  ctx.out(`the default was in force since ${since}: file what must be undone (${ctx.cmd(`${file} --from Q${q.no}`)})`);
  held.lines.forEach((l) => ctx.out(l));
}

function refuseDoubtToOwner(ctx, q, pointed) {
  const b = ctx.board();
  const x = [...b.entries.values()].find((y) => y.kind === 'doubt' && y.outcome?.question === q.id);
  const flagged = x ? b.reviews.get(x.review)?.verdict?.flags?.[x.entry - 1]?.ref : null;
  if (!flagged) return;
  const label = b.label(flagged);
  throw new Refusal(`Q${q.no} asks about the doubted change ${label}, which the lead settles and never hands to the owner as Q${pointed.no}; nothing is recorded`,
    `do: settle it within the owner's rules: answer that the change is kept, which keeps what exists (${ctx.cmd(`answer Q${q.no} "keep the change: <why, one line>"`)}), or file the card that restores what ${label} removed and answer with it; where his rules do not settle which, ask him a question of its own`);
}

// the open question to the owner that a lead's answer passes to: one he answered already is no question to wait on
function ownerQuestionPointedAt(ctx, q, text) {
  const m = /^asked the owner:?\s*Q(\d+)\.?$/i.exec(String(text).trim());
  if (!m) return null;
  const b = ctx.board();
  const to = namedOn(b, `Q${m[1]}`)?.thing;
  if (to?.to === 'owner' && b.awaitsAnswer(to)) {
    refuseUnread(ctx, to);
    return to;
  }
  const why = !to ? `there is no Q${m[1]}` : to.to !== 'owner' ? `Q${to.no} is asked to ${askedTo(to)}` : to.answer ? `Q${to.no} is answered: "${cut(to.answer.text, 80)}"` : `Q${to.no} is withdrawn: ${b.withdrawnOf(to).why}`;
  throw new Refusal(`Q${q.no} is passed only to an open question to the owner, and ${why}; nothing is recorded`, ctx.cmd(answerArgs(b, q, { text: to?.to === 'owner' && to.answer ? to.answer.text : '<your answer>' })));
}

function passOn(ctx, q, pointed, { text, scope, who }) {
  const b = ctx.board();
  refuseDoubtToOwner(ctx, q, pointed);
  const off = b.laterOf(`q:${pointed.id}`);
  const held = cardsHeld(b, q);
  if (off) refuseSelfWait(ctx, off.until, held.map((c) => c.id), `Q${pointed.no}, put off ${untilText(b, off.until)}, would hide what Q${q.no} asks: Q${q.no}`, ctx.cmd(`later Q${pointed.no} --back --words "<the owner's exact words>"`));
  const [went] = wentOnWith(b, q);
  const same = went ? sameArg(ctx, q, pointed, went) : undefined;
  if (!went && ctx.args.has('same-as')) throw new Refusal(`no work went on under Q${q.no}, so no option of Q${pointed.no} is the one it went on with; nothing is recorded`, ctx.retry('', { drop: ['same-as'] }));
  ctx.append([{ do: 'answer', question: q.id, text, scope, who, points: pointed.id, same: same || undefined }]);
  const nos = held.map((c) => c.no);
  ctx.outRecorded(`Q${q.no} answered: asked the owner as Q${pointed.no}${nos.length ? `, so card${nos.length > 1 ? 's' : ''} ${nos.join(' ')} wait${nos.length > 1 ? '' : 's'} on Q${pointed.no} until he answers` : ''}`);
  if (went) ctx.out(`the work goes on until he answers: ${choiceOf(q, went)} = ${same ? `option ${same} “${cut(pointed.options[same - 1], 80)}” of “${cut(pointed.text, 80)}” (Q${pointed.no}); any other pick of his sends it back` : `no option of “${cut(pointed.text, 80)}” (Q${pointed.no}); whatever he picks sends it back`}`);
}

const choiceOf = (q, went) => `${went.own && q.options.length ? `option ${went.own} ` : ''}“${cut(went.text, 80)}” of “${cut(q.text, 80)}” (Q${q.no})`;

// which option of the owner's question is the choice the work went on with, as whoever passes the question on says it; 0 for none of them
function sameArg(ctx, q, pointed, went) {
  const max = pointed.options.length;
  const raw = ctx.args.has('same-as') ? String(ctx.args.get('same-as')).trim() : null;
  if (raw && /^none$/i.test(raw)) return 0;
  const n = Number(raw);
  if (raw && Number.isInteger(n) && n >= 1 && n <= max) return n;
  const offered = max ? `offers ${pointed.options.map((o, i) => `${i + 1} “${cut(o, 80)}”`).join(', ')}` : 'offers no options';
  throw new Refusal(`work went on with ${choiceOf(q, went)}, and “${cut(pointed.text, 80)}” (Q${pointed.no}) ${offered}: say which of them means the same, or none, in --same-as, since the same word can mean the opposite there; his pick of that one keeps the work, and any other answer sends it back; nothing is recorded`, ctx.retry(max ? '--same-as <n>|none' : '--same-as none', { drop: ['same-as'] }));
}

export function cmdWithdraw(ctx) {
  const a = ctx.args;
  const [qText, ...rest] = a.pos;
  const usage = ctx.cmd('withdraw <Q> --why "<why nothing needs his answer>" --words "<the owner\'s exact words>"');
  if (!qText) throw new UsageError('withdraw needs the question to withdraw', usage);
  if (rest.length) throw new UsageError('withdraw takes one question', usage);
  const q = ctx.resolve(qText, ['question']);
  if (!['lead', 'console'].includes(ctx.who.caller) || ctx.agentHere()) throw new Refusal(`the console withdraws a question, and this call comes from ${ctx.agentHere() ?? ctx.who.caller}; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  if (q.answer?.rewritten) throw askedAnew(ctx, q);
  if (q.answer) throw new Refusal(`Q${q.no} is answered already: "${cut(q.answer.text, 80)}"`, ctx.cmd(`show Q${q.no}`));
  const withdrawn = ctx.board().withdrawnOf(q);
  if (withdrawn) throw new Refusal(`Q${q.no} is withdrawn already: ${withdrawn.why}`, ctx.cmd(`show Q${q.no}`));
  if (q.to !== 'owner') throw new Refusal(`Q${q.no} is asked to the ${q.to}: only a question to the owner is withdrawn here; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  refuseUnread(ctx, q);
  ctx.requireOwner('answer', `withdrawing Q${q.no}`);
  if (!hasWords(a.get('why'))) throw new UsageError('--why needs the reason the question leaves his list', ctx.retry('--why "<why nothing needs his answer>"', { drop: ['why'] }));
  const why = a.get('why').trim();
  ctx.append([{ do: 'withdraw', question: q.id, why }], undefined, { check: stillOpen(ctx, q) });
  ctx.out(`Q${q.no} withdrawn: ${why}`);
}

// an answer the lead's own thread records is in its hands already
const fromLead = (ctx) => !!ctx.env.T3CODE_THREAD_ID && ctx.env.T3CODE_THREAD_ID === leadThread(ctx);

// --read, how his words read: { option: n } or { rule: true }; a thing whose act cannot be taken back is never read out of words
function readArg(ctx, q) {
  const raw = String(ctx.args.get('read')).trim();
  if (q.to === 'outside') throw new Refusal(`--read says how the owner's own words read: Q${q.no} is asked to ${askedTo(q)}; nothing is recorded`, ctx.retry('', { drop: ['read'] }));
  const max = q.options.length || (q.default ? 1 : 0);
  if (/^anew$/i.test(raw)) throw new Refusal(`a question is asked anew with its new wording, and his words are read by that; nothing is recorded`, ctx.cmd(`ask "<what he is asked now>" --instead Q${q.no}${ctx.args.has('at') ? ` --at ${ctx.args.get('at')}` : ''}`));
  const rule = /^rule$/i.test(raw);
  const n = Number(raw);
  if (!rule && (!Number.isInteger(n) || n < 1 || n > max)) throw new Refusal(`--read says how his words read: ${q.options.length ? `as one of the options, 1 to ${max}, or ` : max ? 'as the default, 1, or ' : ''}as a rule in his exact words, rule; nothing is recorded`, ctx.retry('', { drop: ['read'] }));
  if (!rule && ctx.args.has('pick')) throw new Refusal('--read <n> names the option already: leave --pick out; nothing is recorded', ctx.retry('', { drop: ['pick'] }));
  return rule ? { rule } : { option: n };
}

// the lead reads words of his that are on the record
function readsWords(ctx, q, how, rest) {
  ctx.requireConsole(`recording how his words on Q${q.no} read`);
  const words = wordsToRead(ctx, q);
  if (rest.length) throw new Refusal(`his words on Q${q.no} are on the record already, and the reading takes them from there; nothing is recorded`, readingCmd(ctx, q, words));
  refuseReading(ctx, q, how.option ?? 'rule', { pick: words.pick, words });
  ctx.actWith(words);
  return words;
}

// what he said in a chat goes on the record as he said it, and no reading of it is guessed
function keepWords(ctx, q) {
  refuseDropped(ctx, ['scope', 'same-as'], 'an answer that is read, with --read rule');
  const e = recordWords(ctx, q, { take: fromLead(ctx) ? undefined : true, check: stillOpen(ctx, q) });
  const b = ctx.board();
  const waits = cardsHeld(b, q).filter((c) => c.mark !== 'dropped' && !b.isDone(c)).map((c) => c.no);
  ctx.out(`Q${q.no}: his words are on the record and nobody has said how they read: "${e.words}" · no rule and no act${waits.length ? ` · card${waits.length > 1 ? 's' : ''} ${waits.join(' ')} go${waits.length > 1 ? '' : 'es'} on waiting` : ''}`);
  ctx.next(readingCmd(ctx, q, unreadWords(b, b.questions.get(q.id))));
}

function readLine(ctx, q, { his, rule, option, picked, rules }) {
  const undone = !option && picked != null && q.acts[q.options.indexOf(picked)] ? `; what the option “${cut(picked, 80)}” does was not done` : '';
  return `his words "${cut(his, 200)}" are read as ${option ? `option ${option} “${cut(q.options[option - 1], 80)}”` : !rule ? `the default “${cut(picked, 80)}”` : `a rule in his exact words, ${rules.join(' and ')}`}${undone}`;
}

export function cmdAnswer(ctx) {
  const a = ctx.args;
  const [qText, ...rest] = a.pos;
  if (!qText) throw new UsageError('answer needs the question and the answer', `${ctx.m} answer <Q> "<answer>"`);
  const q = ctx.resolve(qText, ['question']);
  const pickRaw = a.has('pick') ? String(a.get('pick')).trim() : null;
  if (q.answer?.rewritten) throw askedAnew(ctx, q);
  const how = a.has('read') ? readArg(ctx, q) : null;
  const spoken = how && (a.has('at') || unreadWords(ctx.board(), q)) ? readsWords(ctx, q, how, rest) : null;
  if (!how) {
    refuseUnread(ctx, q);
    refuseDropped(ctx, ['at'], 'a reading of his words, with --read');
  }
  if (q.answer && !how && pickRaw != null && !rest.length) {
    refuseDropped(ctx, ['who', 'scope', 'same-as'], 'the answer of a question still open');
    return settlePick(ctx, q, pickRaw);
  }
  if (q.answer) throw new Refusal(`Q${q.no} is answered already: "${cut(q.answer.text, 80)}"`, ctx.cmd(`decide "<text>" --scope … --words "<the owner's exact words>"`));
  const withdrawn = ctx.board().withdrawnOf(q);
  if (withdrawn) throw new Refusal(`Q${q.no} is withdrawn: ${withdrawn.why}, so there is nothing to answer${!withdrawn.final ? '; it comes back when a card it holds is reopened' : ''}`, ctx.cmd(`show Q${q.no}`));
  if (how && !spoken) refuseReading(ctx, q, how.option ?? 'rule');
  if ((q.to === 'owner' || how) && !spoken) ctx.requireOwner('answer', `the answer to Q${q.no}`);
  const went = wentOnWith(ctx.board(), q);
  if (pickRaw != null && q.to !== 'owner' && !went.length) throw new Refusal(`--pick is the owner's pick of an option: Q${q.no} is asked to the ${q.to}`, ctx.retry('', { drop: ['pick'] }));
  const his = ctx.isOwner && q.to !== 'outside' ? ctx.who.words : null;
  const who = a.get('who')?.trim() || undefined;
  if (q.to !== 'outside' && a.has('who')) throw new Refusal(`--who goes with an answer from outside: Q${q.no} is asked to the ${q.to}`, ctx.retry('', { drop: ['who'] }));
  if (his && how?.rule && rest.length && rest.join(' ').trim() !== his.trim()) throw new Refusal(`the rule is made in his exact words, and "${cut(rest.join(' '), 80)}" is not what he said: leave it out; nothing is recorded`, `${ctx.m} answer Q${q.no} --read rule --words "…"`);
  if (his && !how && pickRaw == null && rest.length && !(q.to === 'lead' && ownerQuestionPointedAt(ctx, q, rest.join(' ')))) return keepWords(ctx, q);
  const pick = how?.option ?? (pickRaw == null ? spoken?.pick ?? null : !went.length && !how ? pickArg(ctx, q, pickRaw) : pickArg(ctx, q, pickRaw, { none: true, max: q.options.length || (q.default ? 1 : 0) }));
  if (spoken?.pick && pick !== spoken.pick && !how.option) throw new Refusal(`he picked option ${spoken.pick} of Q${q.no} beside his words, and --pick ${pickRaw} says he picked otherwise: leave --pick out; nothing is recorded`, ctx.retry('', { drop: ['pick'] }));
  const picked = pick ? q.options[pick - 1] ?? q.default : null;
  if (his && pickRaw != null && !pick && !how?.rule) throw new Refusal(`his words name none of the options of Q${q.no}, so say how they read: as a rule in his exact words with --read rule, or as a question back, asked anew with ${ctx.m} ask --instead Q${q.no}; nothing is recorded`, ctx.retry('--read rule'));
  const text = rest.join(' ') || (how?.rule ? his : picked ?? '');
  if (!text) throw new UsageError('answer needs the question and the answer', `${ctx.m} answer <Q> "<answer>"`);
  if (q.to === 'outside' && !who) throw new Refusal(`Q${q.no} is asked to someone outside: say who gave the answer`, ctx.retry('--who "<who gave it>"', { drop: ['who'] }));
  const heldBefore = cardsHeld(ctx.board(), q).map((c) => c.id);
  const about = cardsAbout(ctx.board(), q).map((c) => c.id);
  const rules = ctx.isOwner;
  if (!rules && a.has('scope')) throw new Refusal(`--scope names where a rule of the owner's holds, and this answer is not his: it reaches the cards Q${q.no} holds and records no rule`, ctx.retry('', { drop: ['scope'] }));
  const scopes = !rules ? [] : a.has('scope') ? [parseScopes(ctx, a.all('scope'))] : ruleGrounds(ctx.board(), q);
  const scope = rules ? [...new Set(scopes.flat())] : undefined;
  const pointed = q.to === 'lead' ? ownerQuestionPointedAt(ctx, q, text) : null;
  if (pointed) return passOn(ctx, q, pointed, { text, scope, who });
  if (a.has('same-as')) throw new Refusal('--same-as goes with passing a question on, "asked the owner: Q<m>"; nothing is recorded', ctx.retry('', { drop: ['same-as'] }));
  if (went.length && pick == null) throw new Refusal(`the work went on while Q${q.no} was open, with ${went.map((w) => `"${cut(w.text, 80)}"${w.option ? ` (option ${w.option})` : ''}`).join(' and ')}: the answer names the option picked${!q.options.length && q.default ? ' (1 is that default)' : ''}, or none of them, in --pick; nothing is recorded`, ctx.retry('--pick <n>|none', { drop: ['pick'] }));
  const against = went.filter((w) => w.option !== pick);
  const held = against.length ? heldUnder(ctx, against.map((w) => w.question.id), `Q${q.no} was answered against the default it was built under`) : { events: [], lines: [] };
  const from = who ?? ctx.saidBy?.person;
  // the act of the option is written after the answer; what is written as one leaves no moment between them
  const option = !how?.rule && pick && q.options[pick - 1] != null ? pick : null;
  const acting = !ctx.draft && !!(option && q.acts[option - 1]);
  const read = his && (spoken || !ctx.saidBy) ? (how?.rule ? 'rule' : pick || undefined) : undefined;
  // what a lead says his recorded words go with is not what he picked, so it stands in no rule of his
  const ruling = how?.rule ? `${picked != null && (!spoken || spoken.pick) ? `${picked}, and in his words: ` : ''}${his}` : text;
  const written = ctx.append([
    { do: 'answer', question: q.id, text, scope, who, pick: option ?? undefined, acting: acting || undefined, undo: against.length > 0 || undefined, said: ctx.saidBy ?? undefined, read, of: spoken?.id, ...(ctx.isOwner && !fromLead(ctx) ? { take: true } : {}) },
    ...scopes.map((s) => ({ do: 'decision', no: NEXT, text: `${q.text} Answer${from ? ` from ${from}` : ''}: ${ruling}`, scope: s, answers: q.id, meets: 'card' })),
    ...held.events,
  ], undefined, { check: spoken ? stillUnread(ctx, q, spoken) : stillOpen(ctx, q) });
  const made = written.slice(1, 1 + scopes.length);
  const r = tryAct(ctx, ctx.board().questions.get(q.id), option);
  if (r.refused || acting) ctx.append([{ do: 'answer.act', question: q.id, pick: option, refused: r.refused }]);
  const freed = ctx.board().cardsOf(heldBefore).filter((c) => c.mark !== 'dropped' && !ctx.board().isDone(c) && !ctx.board().blockers(c).length).map((c) => c.no);
  const reached = ctx.board().cardsOf(about).map((c) => c.no);
  const acted = r.refused ? ` · not done: ${r.doing}, because ${r.refused}` : r.act ? ` · option ${pick} ${r.done}` : '';
  ctx.outRecorded(`Q${q.no} answered${who ? ` by ${who}` : ''}${option ? ` with option ${option}` : ''}: “${cut(option ? q.options[option - 1] : text, 200)}” · ${made.length ? `recorded as ${made.map((d) => `D${d.no}`).join(' and ')}` : reached.length ? `no rule: the next brief of card${reached.length > 1 ? 's' : ''} ${reached.join(' ')} prints it` : 'no rule'}${freed.length ? ` · cards ${freed.join(' ')} free` : ''}${acted}`);
  if (read) ctx.out(readLine(ctx, q, { his, rule: !!how?.rule, option, picked, rules: made.map((d) => `D${d.no}`) }));
  if (r.refused) ctx.out(`the answer stands; ${leftToDo(ctx.board(), ctx.board().questions.get(q.id) ?? q).includes('act') ? `what it asked for is left for the console: ${ctx.cmd('next')}` : 'what it asked for holds already'}`);
  if (q.to === 'lead') freedAgainLine(ctx, q, freed);
  (r.lines ?? []).forEach((l) => ctx.out(l));
  if (against.length) againstLines(ctx, q, against, held);
  // the act of the option may have ended what the rule was for, and a rule that has gone with it stands beside no other
  const nb = ctx.board();
  for (const d of made.filter((x) => !x.scope.includes('once') && nb.decisions.has(x.id))) overlapLines(nb, nb.decisions.get(d.id)).forEach((l) => ctx.out(l));
}

function freedAgainLine(ctx, q, freed) {
  const b = ctx.board();
  const again = b.cardsOf(q.blocks).filter((c) => freed.includes(c.no) && c.accepted && !b.isDone(c)
    && [...b.questions.values()].some((x) => x.id !== q.id && x.answer?.by === 'lead' && x.blocks.includes(c.id)));
  if (!again.length) return;
  const nos = again.map((c) => c.no).join(' ');
  const one = again.length === 1;
  ctx.out(`card${one ? '' : 's'} ${nos} stopped before, and a ruling freed ${one ? 'it' : 'them'} then too: ${one ? 'it goes' : 'they go'} on in work again. A ruling keeps no card out of work. When ${one ? 'it waits' : 'they wait'} for another card, record that wait: ${ctx.cmd(`edit ${again[0].no} --after <card>`)}.`);
}

export function cmdDone(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const cards = parseCards(ctx, a.pos);
  for (const c of cards) {
    if (c.kind === 'requirement') throw new Refusal(`card ${c.no} is a requirement: it is delivered once each of its own criteria is proven on the target, an [owner] criterion by the owner's tick`, ctx.cmd(`show ${c.no}`));
    if (b.inOpenBatch(c) && workGone(ctx, b.batchOf(c))) throw new Refusal(`card ${c.no} is in B${b.batchOf(c).no}, which can no longer report it: ${workGoneText(b.batchOf(c))}; cancel the batch, and its cards go back to Ready, where this one can be done`, workGoneMove(ctx, b.batchOf(c)));
    if (b.inOpenBatch(c)) throw new Refusal(`card ${c.no} is in B${b.batchOf(c).no}: it is done by its report`, ctx.cmd(`report B${b.batchOf(c).no}`));
    refuseUnread(ctx, c);
    if (c.for === 'owner') ctx.requireOwner('tick', `closing card ${c.no}, the owner's own task`);
    if (bareMatter(c)) ctx.requireConsole(`closing card ${c.no}, a matter with no criterion`);
    refuseUnsent(ctx, c);
    if (!c.accepted && b.column(c) === 'ideas') throw new Refusal(`card ${c.no} waits in ${b.column(c)}: only accepted cards are worked`, ctx.cmd(`accept ${c.no} --words "…"`));
    if (c.mark === 'dropped') throw new Refusal(`card ${c.no} is dropped`, ctx.cmd(`reopen ${c.no}`));
  }
  const take = cards.filter((c) => c.for === 'owner' && !c.accepted).map((c) => c.id);
  const note = a.get('note') ?? ctx.who.words ?? undefined;
  const frees = freeing(ctx, cards, note);
  const freed = holdersOf(ctx, frees);
  ctx.append([...frees, ...(take.length ? [{ do: 'card.accept', cards: take }] : []), { do: 'card.done', cards: cards.map((c) => c.id), note }], undefined, { check: sameHolders(ctx, cards) });
  freedLines(ctx, freed).forEach((l) => ctx.out(l));
  const listed = listStranded(ctx, cards.flatMap((c) => b.findingsOn(c.id)), 'its card was closed with no batch');
  for (const c of cards) ctx.out(cardLine(ctx, ctx.board().cards.get(c.id)));
  listed.forEach((l) => ctx.out(l));
}

// work on a card that no batch holds, such as requirement work a console's thread does: it shows in work by its carrier until done --note closes it
export function cmdCarry(ctx) {
  const a = ctx.args;
  const usage = `${ctx.m} carry <card> --carrier "<thread or agent>" --progress <path>`;
  const b = ctx.board();
  const [label] = a.pos;
  if (!label) throw new UsageError('carry needs the card that is carried', usage);
  const c = ctx.resolve(label, ['card']);
  if (a.bool('off')) {
    if (!c.carried) throw new Refusal(`card ${c.no} is carried by nobody; nothing is recorded`, ctx.cmd(`show ${c.no}`));
    if (!hasWords(a.get('why'))) throw new UsageError(`taking card ${c.no} from ${c.carried.carrier} needs --why "…"`, ctx.retry('--why "…"'));
    const frees = freeing(ctx, [c], a.get('why'));
    const freed = holdersOf(ctx, frees);
    ctx.append(frees.length ? frees : [{ do: 'card.carry', card: c.id, off: true, why: a.get('why') }], undefined, { check: sameHolders(ctx, [c]) });
    freedLines(ctx, freed).forEach((l) => ctx.out(l));
    ctx.out(`card ${c.no} is carried by nobody now: ${b.column(ctx.board().cards.get(c.id))} again`);
    return;
  }
  if (notWorked(b, c)) throw new Refusal(notWorked(b, c), ctx.cmd(`show ${c.no}`));
  if (b.inOpenBatch(c)) throw new Refusal(`card ${c.no} is in B${b.batchOf(c).no}, whose worker carries it; nothing is recorded`, ctx.cmd(`show B${b.batchOf(c).no}`));
  const elsewhere = elsewhereText(ctx, c);
  if (elsewhere) throw new Refusal(`${elsewhere}: nobody here carries it; nothing is recorded`, ctx.cmd('next'));
  const col = b.column(c);
  if (!c.carried && col !== 'ready') throw new Refusal(`card ${c.no} is ${col}: only a card in Ready is taken into work; nothing is recorded`, ctx.cmd(`show ${c.no}`));
  // carry puts product work into work like a hand-out, so it asks the door too
  if (!c.carried) refuseBlocked(ctx, c, b.dispatchBlockers(c).filter((x) => ['reached', 'unbacked', 'requirement', 'stale', 'pruned', 'readagain'].includes(x.kind)));
  const carrier = String(a.get('carrier') ?? '').trim();
  if (!carrier) throw new UsageError(`carry ${c.no} needs who carries it: --carrier "<thread or agent>"`, ctx.retry('--carrier "<thread or agent>"'));
  const raw = a.get('progress');
  if (raw == null || raw === true || !String(raw).trim()) throw new UsageError(`carry ${c.no} needs the file its progress is written to: --progress <path>`, ctx.retry('--progress <path>'));
  const progress = path.resolve(ctx.cwd, String(raw).trim());
  const seen = b.n;
  ctx.append([{ do: 'card.carry', card: c.id, carrier, progress, ...takerHere(ctx) }], undefined, {
    check: (now) => {
      const held = now.cards.has(c.id) ? elsewhereText(ctx, now.cards.get(c.id), now) : null;
      if (held) throw new Refusal(`${held}: nobody here carries it; nothing is recorded`, ctx.cmd('next'));
      const late = now.takenSince(seen, [c.id]).find((x) => x.batch);
      if (late) throw new Refusal(`card ${c.no} was given to B${late.batch} while this carry was being recorded, and its worker carries it; nothing is recorded`, ctx.cmd(`show B${late.batch}`));
    },
  });
  const now = ctx.board().cards.get(c.id);
  ctx.out(`card ${c.no} is in work, ${carriedText(now)}: nobody else is sent to it, and ${ctx.m} done ${c.no} --note "…" closes it`);
}

export function cmdSee(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const cards = parseCards(ctx, a.pos);
  const who = ctx.who.by;
  for (const c of cards) {
    if (b.workersOf(c).includes(who)) throw new Refusal(`${who} worked card ${c.no}: someone else looks`, 'do: leave it to someone who did not work it');
    if (c.kind === 'requirement') {
      const built = b.ledTo(c).filter((x) => x.mark !== 'dropped' && b.buildersOf(x).includes(who));
      if (built.length) throw new Refusal(`${who} built card ${built.map((x) => x.no).join(' ')} of requirement ${c.no}: someone else looks`, 'do: leave it to someone who built no card of it');
    }
    if (c.done && c.done.by === who) throw new Refusal(`${who} declared card ${c.no} done: someone else looks`, 'do: leave it to someone who did not declare it');
  }
  const req = cards.find((c) => c.kind === 'requirement');
  ctx.append([{ do: 'card.see', cards: cards.map((c) => c.id), note: a.get('note'), commit: req ? targetCommit(ctx, req.repo ?? null) : undefined }]);
  for (const c of cards) ctx.out(cardLine(ctx, ctx.board().cards.get(c.id)));
}

const isCardSet = (t) => /,/.test(String(t ?? '')) || /^\s*\d+-\d+\s*$/.test(String(t ?? ''));

// One sentence of the owner ticks a whole set: one act in the record, naming every card it covered.
function tickSet(ctx) {
  const a = ctx.args;
  const select = a.has('select') ? a.get('select') : null;
  if (select != null && a.pos.length) throw new UsageError('tick takes cards or --select, not both', `${ctx.m} tick --select "<selector>" --words "…"   or   ${ctx.m} tick <card>,<card>… --words "…"`);
  if (select == null && a.pos.length > 1) throw new UsageError('a set of cards is ticked whole: no criterion number goes with it', `${ctx.m} tick <card>,<card>… --words "…"`);
  ctx.requireOwner('tick', 'a tick');
  const b = ctx.board();
  const picked = select != null ? selectCards(ctx, select) : { selector: null, cards: parseCards(ctx, [a.pos[0]]) };
  const cards = picked.selector ? picked.cards.filter((c) => !b.prunedBy(c).length && c.criteria.some((x) => x.by === 'owner')) : picked.cards;
  if (!cards.length) throw new Refusal(`nothing the selector "${picked.selector}" reaches waits for a tick: no requirement and no card there has an [owner] criterion; nothing is recorded`, ctx.cmd('requirements'));
  const problems = [];
  for (const c of cards) {
    if (c.for === 'owner' && !c.done && !c.landed) problems.push(`${c.no} is your own task: tick it on its own (${ctx.m} tick ${c.no} --words "…")`);
    else if (c.kind === 'requirement' && !c.accepted) problems.push(`requirement ${c.no} waits in ${b.column(c)}: the owner agrees it first`);
    else if (c.kind === 'requirement' && changedSinceAgreed(c)) problems.push(`requirement ${c.no} changed since agreed: agree it again first`);
    else if (!c.criteria.some((x) => x.by === 'owner')) problems.push(`${ofCard(c)} has no [owner] criterion, which is all a tick meets`);
  }
  if (problems.length) {
    const agreeing = !!picked.selector && !picked.selector.split(' ').includes('state:agreed') && cards.some((c) => c.kind === 'requirement' && !agreedRequirement(c));
    throw new Refusal(`the set cannot be ticked as one act: ${problems.join('; ')}${agreeing ? '; add state:agreed to the selector to tick only the requirements the owner agreed and list the rest' : ''}; nothing is recorded`, agreeing ? ctx.cmd(`tick --select "${picked.selector} state:agreed" --words "…"`) : ctx.cmd(`accept ${cards.filter((c) => !c.accepted).map((c) => c.no).join(',') || '<cards>'} --words "…"`));
  }
  const commits = {};
  const byRepo = new Map();
  for (const c of cards.filter((x) => x.kind === 'requirement')) {
    const repo = c.repo ?? null;
    if (!byRepo.has(repo)) byRepo.set(repo, targetCommit(ctx, repo));
    if (byRepo.get(repo)) commits[c.id] = byRepo.get(repo);
  }
  ctx.append([{ do: 'tick', cards: cards.map((c) => c.id), index: null, select: picked.selector ?? undefined, commits: Object.keys(commits).length ? commits : undefined }]);
  const nb = ctx.board();
  ctx.out(`ticked as one act of yours, ${plural(cards.length, 'card')}${picked.selector ? ` of the selector "${picked.selector}"` : ''}: ${cards.map((c) => c.no).join(' ')}`);
  for (const c of cards) ctx.out(`  ${cardLine(ctx, nb.cards.get(c.id))}`);
  if (picked.selector && picked.selector.split(' ').includes('state:agreed')) {
    const rest = picked.selector.split(' ').filter((p) => p !== 'state:agreed').join(' ');
    const left = [...b.cards.values()].filter((c) => c.mark !== 'dropped' && c.kind === 'requirement' && !agreedRequirement(c) && !b.prunedBy(c).length && (!rest || b.acceptsMatch(rest, c, c.by))).sort(compareNos);
    for (const c of left) ctx.out(`left out, not agreed: requirement ${c.no} ${c.accepted ? 'changed since agreed: agree it again first' : `waits in ${b.column(c)}: the owner agrees it first`}`);
  }
}

export function cmdTick(ctx) {
  const a = ctx.args;
  const [target, n] = a.pos;
  if (a.has('select') || isCardSet(target)) return tickSet(ctx);
  if (!target) throw new UsageError('tick needs a card or a tag', `${ctx.m} tick <card> --words "…"`);
  const b = ctx.board();
  ctx.requireOwner('tick', 'a tick');
  const idx = n != null ? Number(n) - 1 : null;
  const p = parseLabel(target);
  if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
    const card = ctx.resolve(target, ['card']);
    const owners = card.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'owner');
    if (card.for === 'owner' && !card.done && !card.landed && idx == null) {
      if (card.mark === 'dropped') throw new Refusal(`card ${card.no} is dropped`, ctx.cmd(`reopen ${card.no} --why "…" --words "…"`));
      refuseUnread(ctx, card);
      refuseUnsent(ctx, card);
      ctx.append([...(card.accepted ? [] : [{ do: 'card.accept', cards: [card.id] }]), ...(owners.length ? [{ do: 'tick', card: card.id, index: null }] : []), { do: 'card.done', cards: [card.id], note: ctx.who.words }]);
      ctx.out(`ticked: ${cardLine(ctx, ctx.board().cards.get(card.id))}`);
      return;
    }
    if (idx != null && card.criteria[idx]?.by !== 'owner') throw new Refusal(`criterion ${n} of card ${card.no} is not an [owner] criterion`, ctx.cmd(`show ${card.no}`));
    if (card.kind === 'requirement' && idx == null) {
      if (!card.accepted) throw new Refusal(`requirement ${card.no} waits in ${b.column(card)}: the owner agrees it first`, ctx.cmd(`accept ${card.no} --words "…"`));
      if (changedSinceAgreed(card)) throw new Refusal(`requirement ${card.no} changed since agreed: agree it again first`, ctx.cmd(`accept ${card.no} --words "…"`));
    }
    if (idx == null && !owners.length) throw new Refusal(`${ofCard(card)} has no [owner] criterion${card.kind === 'requirement' ? ': a tick meets only those, and a requirement is delivered once each of its own criteria is proven on the target' : ''}`, ctx.cmd(`show ${card.no}`));
    ctx.append([{ do: 'tick', card: card.id, index: idx, commit: card.kind === 'requirement' ? targetCommit(ctx, card.repo ?? null) : undefined }]);
    ctx.out(`ticked: ${cardLine(ctx, ctx.board().cards.get(card.id))}`);
    return;
  }
  const tag = tagArg(ctx, target);
  const s = b.series.get(tag);
  if (!s) throw new Refusal(`there is no card ${target} and no tag ${target} with criteria of its own`, ctx.cmd('tag'));
  ctx.append([{ do: 'tick', tag, index: idx }]);
  ctx.out(`ticked tag ${tag}`);
}

export function cmdReturn(ctx) {
  const a = ctx.args;
  const card = parseCards(ctx, [a.pos[0] ?? ''], { what: 'card' })[0];
  ctx.requireOwner('tick', 'returning a card');
  const b = ctx.board();
  if (card.kind === 'requirement') {
    if (b.column(card) !== 'delivered') throw new Refusal(`requirement ${card.no} is not delivered: nothing to return`, ctx.cmd(`show ${card.no}`));
  } else if (!card.landed && !card.done) throw new Refusal(`card ${card.no} is not landed or done: nothing to return`, ctx.cmd(`edit ${card.no} --c "…"`));
  refuseClosedCard(ctx, card, 'be returned');
  ctx.append([
    { do: 'card.return', card: card.id, why: ctx.who.words },
    { do: 'decision', no: NEXT, text: ctx.who.words, scope: [`card:${card.id}`], meets: 'card' },
  ]);
  if (card.kind === 'requirement') ctx.out(`${card.no} not delivered: back in agreed, with your words as a rule for it; your ticks on it are taken back, and its own criteria are proven again · ${requirementText(ctx.board(), ctx.board().cards.get(card.id))}`);
  else ctx.out(`${card.no} back in Ready at the top, with your words as a rule for it`);
}

export function cmdRenumber(ctx) {
  if (ctx.args.bool('take')) return takeNumbers(ctx);
  const lines = renumber(ctx);
  const handed = handNumbers(ctx);
  const given = giveNumbers(ctx);
  if (lines.length) ctx.out(`renumbered: ${lines.join(', ')}`);
  if (handed) ctx.out(handedText(handed));
  if (given.length) ctx.out(`numbered: ${given.join(', ')}`);
  if (!lines.length && !given.length) ctx.out(numbersHere(ctx) || !unnumbered(ctx.board()).length ? 'no duplicate numbers' : `no duplicate numbers; ${waitingText(ctx.board())} get their numbers ${waitText(ctx.board().numbering)}`);
}

function takeNumbers(ctx) {
  ctx.requireConsole('taking the numbering');
  const who = ctx.board().numbering;
  if (!who) throw new Refusal('the record is local: its numbers come from this clone already', ctx.cmd('renumber'));
  const here = machineName(ctx.env);
  if (who.writer === writerId(ctx.root)) throw new Refusal(`this clone gives the numbers already (${who.machine ?? here})`, ctx.cmd('renumber'));
  ctx.append([{ do: 'numbers.take', machine: here, from: who.machine ?? undefined }]);
  ctx.out(`numbering taken by ${here}${who.machine ? ` from ${who.machine}` : ''}: cards filed here get numbers at once, and labels filed elsewhere get theirs here`);
  const given = giveNumbers(ctx);
  if (given.length) ctx.out(`numbered: ${given.join(', ')}`);
}

export function handedText(machine) {
  return `numbering handed to ${machine}: what is filed here from now on takes a label until ${machine} numbers it`;
}

function waitText(who) {
  return who?.pending ? `on ${who.pending.machine} once ${who.machine ?? 'the clone that drove the board'} has seen the board move and hands the numbering over at its next sync; if it will not sync again, the session that leads the board takes the numbering here: minions renumber --take` : 'from the clone that drives the board';
}

export function unnumbered(b) {
  return Object.values(NUMBERED).flatMap((k) => [...b[k.map].values()].filter((x) => typeof x.no === 'string')).sort((x, y) => x.n - y.n);
}

function waitingText(b) {
  const waiting = unnumbered(b);
  const cards = waiting.filter((x) => x.kind_ === 'card');
  const rest = waiting.filter((x) => x.kind_ !== 'card');
  return [cards.length ? `cards ${cards.map((c) => c.no).join(' ')}` : null, rest.length ? rest.map((x) => b.label(x)).join(' ') : null].filter(Boolean).join(' and ');
}

export function renumber(ctx, { cards = true } = {}) {
  const b = ctx.board();
  const dups = b.dups.filter((x) => cards || x.kind_ !== 'card');
  if (!dups.length) return [];
  const max = {};
  for (const k of Object.keys(b.nos)) max[k] = Math.max(0, ...[...b.nos[k].keys()].filter((x) => typeof x === 'number'));
  const evs = [];
  const lines = [];
  for (const ent of dups) {
    const k = ent.kind_;
    max[k] += 1;
    evs.push({ do: 'renumber', target: ent.id, no: max[k] });
    lines.push(`${b.label(ent)} → ${b.label({ kind_: k, no: max[k] })}`);
  }
  ctx.append(evs);
  return lines;
}

export function numbersHere(ctx) {
  const who = ctx.board().numbering;
  return !who || who.writer === writerId(ctx.root);
}

export function handNumbers(ctx) {
  // there every number is given on the newest state, whichever machine asks for it
  if (isPresent(ctx.root)) return null;
  const who = ctx.board().numbering;
  if (!who?.pending || who.writer !== writerId(ctx.root)) return null;
  ctx.append([{ do: 'numbers.hand', engine: who.pending.engine, to: who.pending.machine }]);
  return who.pending.machine;
}

export function markClone(ctx) {
  const b = ctx.board();
  const writer = writerId(ctx.root);
  const machine = machineName(ctx.env);
  if (b.numbering?.writer === writer || b.closed) return;
  if (b.machinesOf.get(writer)?.all.has(machine)) return;
  ctx.append([{ do: 'clone', machine }]);
}

export function giveNumbers(ctx) {
  if (!numbersHere(ctx)) return [];
  const b = ctx.board();
  const waiting = unnumbered(b);
  if (!waiting.length) return [];
  const evs = ctx.append(waiting.map((c) => ({ do: 'number', target: c.id, no: NEXT })));
  return evs.map((e, i) => `${b.label(waiting[i])} → ${b.label({ kind_: waiting[i].kind_, no: e.no })}`);
}

export function cmdFine(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('fine needs the batch or the probe', `${ctx.m} fine B<n>`);
  const ent = ctx.resolve(t, ['batch', 'probe']);
  ctx.requireConsole(`marking the protection change of ${ctx.board().label(ent)} as fine`);
  const b = ctx.board();
  if (ent.kind_ === 'batch' && b.isOpenBatch(ent)) {
    if (!b.markersWaiting(ent)) throw new Refusal(`${b.label(ent)} has no protection change${ent.markersFine ? ': its conflict markers are marked fine already' : ''}`, ctx.cmd('health'));
    ctx.append([{ do: 'fine', ref: ent.id }]);
    ctx.out(`${b.label(ent)}: the conflict markers in ${ent.lastBack.detail} are fine; the next landing of ${b.label(ent)} takes them as they are`);
    return;
  }
  if (!ent.landed?.protect?.length) throw new Refusal(`${b.label(ent)} has no protection change`, ctx.cmd('health'));
  if (b.fine.has(ent.id)) throw new Refusal(`${b.label(ent)} is marked fine already`, ctx.cmd('health'));
  ctx.append([{ do: 'fine', ref: ent.id }]);
  ctx.out(`${b.label(ent)}: the protection change is fine; the flag clears`);
}
