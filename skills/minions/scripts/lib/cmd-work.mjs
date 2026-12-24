import { agentLogPath, goneText, logOf } from './logs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { dispatch, dispatchLines, report, land, landHere, revert, closedRevert, takeover, cancel, adopt, waitsForCheckout, remadeCopy, recordPr, closedPr, tidyFinished, catchUpOf, catchUpText } from './batches.mjs';
import { freedLines, freeing, holdersOf, sameHolders } from './freeing.mjs';
import { leftovers } from './leftovers.mjs';
import { openReview, openFindingReview, openDebtReview, verdict, checkCode, reviewCode, findingArg, endFindingEvents } from './reviews.mjs';
import { brief, visitBrief } from './briefs.mjs';
import { recordSeen, lookPr, wakePr } from './care.mjs';
import { runCommand, whereOf, runLine, haltRuns } from './runs.mjs';
import { testLines, testsJson } from './outcomes.mjs';
import { filedLines } from './backing.mjs';
import { parseCards, readJsonInput, removeInbox, refuseDropped } from './input.mjs';
import { notAgreed } from './bring.mjs';
import { askedTo } from './cmd-board.mjs';
import { liveAgent } from './moves.mjs';
import { PEOPLE } from './ownfolder.mjs';
import { entryLabel } from './flags.mjs';
import { git, topLevel, commonDir, worktreeList, gitVersion, readRootPointer, writeAgentMark } from './git.mjs';
import { writerId, localDir, damagedLines } from './store.mjs';
import { stats } from './health.mjs';
import { printStats } from './views.mjs';
import { Refusal, UsageError, cut, short, pidAlive, readJson, readText, samePath, hasWords, runLabel } from './util.mjs';
import { runLogFile } from './carried.mjs';
import { stopAgentTree, reconcileAgents, runnerOf, lingeringThreadOf, continuedRun, startedElsewhere, machineOfAgent, markPaused, askToStop, agentThread, resumeStopped, isT3Runner } from './runners.mjs';
import { readMessages, printMessage } from './agentlog.mjs';
import { NEXT } from './store.mjs';
import { splitId } from './ids.mjs';
import { limitIn, knownLimits, creditOut, creditLine } from './credit.mjs';
import { twoCarriers, twoCarriersText, agreedRequirement } from './state.mjs';

export function cmdKeep(ctx) {
  const batch = ctx.resolve(ctx.args.pos[0] ?? '', ['batch']);
  ctx.requireConsole(`keeping the branch of B${batch.no}`);
  if (batch.landed?.result !== 'show' || !batch.landed.kept) throw new Refusal(`B${batch.no} keeps no branch: only a batch whose result is show does`, ctx.cmd(`show B${batch.no}`));
  if (batch.sweep) throw new Refusal(`the branch ${batch.landed.kept} of B${batch.no} was removed already, when its cards were done or dropped`, ctx.cmd(`show B${batch.no}`));
  if (batch.kept) throw new Refusal(`B${batch.no} keeps its branch already`, ctx.cmd(`show B${batch.no}`));
  ctx.append([{ do: 'batch.keep', batch: batch.id }]);
  ctx.out(`B${batch.no}: the branch ${batch.landed.kept} stays when its cards are done or dropped`);
}

function batchArg(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which batch?', ctx.retry('B<n>'));
  return ctx.resolve(t, ['batch']);
}

export function cmdDispatch(ctx) {
  const a = ctx.args;
  const cards = parseCards(ctx, a.pos);
  const r = dispatch(ctx, cards, { worker: a.get('worker'), model: a.get('model'), here: a.bool('here'), bring: a.bool('bring') || undefined, force: a.bool('force'), carrier: a.get('carrier') });
  dispatchLines(ctx, r.batch).forEach((l) => ctx.out(l));
  r.lines.forEach((l) => ctx.out(l));
  return { batch: `B${r.batch.no}`, worktree: r.batch.worktree, branch: r.batch.branch };
}

// An agent in another program's session has nothing of the engine's environment, and its own checkout is on no record.
// Its prompt tells it apart from a person who reads the same brief: --raised, or the code of a reviewer the engine runs there.
function noteAgentCheckout(ctx, ent, code) {
  const b = ctx.board();
  const reviewer = code != null && liveAgent(b, ent.id) && runnerOf(b, 'reviewer')?.session === 'remote';
  if (ctx.args.bool('raised') || reviewer) writeAgentMark(ctx.cwd, ctx.root, b.label(ent));
}

export function cmdBrief(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which brief?', ctx.retry('B<n>'));
  let ent = ctx.resolve(t, ['batch', 'review']);
  const code = ent.kind_ === 'review' ? reviewCode(ctx) : null;
  if (code != null) checkCode(ctx, ent, code, 'the brief');
  noteAgentCheckout(ctx, ent, code);
  let adopted = null;
  if (ent.kind_ === 'batch' && waitsForCheckout(ent)) {
    if (!ctx.board().isOpenBatch(ent)) throw new Refusal(`B${ent.no} is ${ent.state} and never had a checkout`, ctx.cmd(`show B${ent.no}`));
    const r = adopt(ctx, ent);
    r.lines.forEach((l) => ctx.out(l));
    ent = r.batch;
    adopted = r.lines.length ? { worktree: ent.worktree, branch: ent.branch } : null;
  }
  const remade = ent.kind_ === 'batch' ? remadeCopy(ctx, ent, { not: 'cannot be briefed', again: ctx.retry() }) : null;
  if (remade) ctx.out(remade);
  if (ent.kind_ === 'batch' && ent.bring && ent.worktree && !adopted) {
    const top = topLevel(ctx.cwd);
    if (top && !samePath(top, ent.worktree) && samePath(commonDir(top), commonDir(ent.worktree))) ctx.out(`B${ent.no} lives in ${ent.worktree}, on branch ${ent.branch}: this checkout is not taken; work there`);
  }
  const text = brief(ctx, ent, { code: ctx.args.get('code') ?? null, fromEnv: code != null && !ctx.args.has('code') });
  if (ctx.json) return { label: ctx.board().label(ent), brief: text, adopted, remade };
  ctx.out(text);
}

const ROLE_OF = { batch: 'worker', review: 'reviewer' };

export function cmdEnded(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which batch or review?', ctx.retry('B<n> --said "<what its platform printed last>"'));
  const ent = ctx.resolve(t, ['batch', 'review']);
  const said = ctx.args.get('said');
  if (!said) throw new UsageError('ended needs --said', ctx.retry('--said "<what its platform printed last>"'));
  const b = ctx.board();
  const lbl = b.label(ent.id);
  const hit = limitIn(said, knownLimits(b));
  if (!hit) {
    ctx.out(`that is not what a platform prints when credit or a usage limit ran out: nothing recorded on ${lbl}`);
    ctx.next(ent.kind_ === 'batch' ? ctx.cmd(`takeover ${lbl} --why "…"`) : ctx.cmd(`show ${lbl}`));
    return { limit: null };
  }
  ctx.append([{ do: 'agent.start', no: NEXT, role: ROLE_OF[ent.kind_], ref: ent.id, runner: 'session', pid: null, attempt: 1 }, (written) => ({ do: 'agent.end', agent: written[0].id, state: 'limit', exit: null, secs: 0, limit: hit })]);
  const nb = ctx.board();
  const line = creditLine(nb, creditOut(nb));
  ctx.out(line);
  ctx.out(`it counts as no attempt on ${lbl}: raise no new agent until the next try is due, then hand ${lbl} out again`);
  return { limit: hit, credit: line };
}

export function cmdTakeover(ctx) {
  const batch = batchArg(ctx);
  const lines = takeover(ctx, batch, { worker: ctx.args.get('worker'), model: ctx.args.get('model'), why: ctx.args.get('why'), hand: ctx.args.bool('hand'), carrier: ctx.args.get('carrier') });
  lines.forEach((l) => ctx.out(l));
}

// a batch by its number, or by a card it holds: a batch of another machine has no number here
export function cmdCancel(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which batch?', ctx.retry('B<n>'));
  const why = ctx.args.get('why');
  const b = ctx.board();
  const ent = ctx.resolve(t, ['batch', 'card']);
  if (ent.kind_ === 'batch') return cancel(ctx, ent, why).forEach((l) => ctx.out(l));
  if (b.inOpenBatch(ent)) return cancel(ctx, b.batchOf(ent), why).forEach((l) => ctx.out(l));
  const events = freeing(ctx, [ent], why);
  if (!events.length) throw new Refusal(`card ${ent.no} is in no open batch: there is nothing to cancel`, ctx.cmd(ent.carried ? `carry ${ent.no} --off --why "…"` : `show ${ent.no}`));
  const was = holdersOf(ctx, events);
  ctx.append(events, undefined, { check: sameHolders(ctx, [ent]) });
  freedLines(ctx, was).forEach((l) => ctx.out(l));
}

export function cmdTidy(ctx) {
  if (ctx.args.has('check')) {
    const r = leftovers(ctx, { dry: true });
    [...r.lines, ...r.kept, r.line].forEach((l) => ctx.out(l));
    if (r.found) ctx.exitCode = 1;
    return;
  }
  tidyFinished(ctx, { dry: ctx.args.has('dry') }).forEach((l) => ctx.out(l));
}

// The checkouts a board works in: each repository it names (repo add), and its record's folder when it names none, or when an open card names no repository and so is worked in that folder
function boardCheckouts(ctx, b) {
  const product = b.product ? ctx.repoDir(b.product, { quiet: true }) : null;
  const named = [...new Set([...Object.values(readJson(ctx.local('repos.json'), {})), ...(product ? [product] : [])])];
  const record = ctx.repoDir(null, { quiet: true });
  const worked = [...b.cards.values()].some((c) => !c.repo && c.kind !== 'idea' && c.kind !== 'requirement' && c.mark !== 'dropped' && !c.landed && !c.done);
  return [...named, ...(record && (!named.length || worked) ? [record] : [])];
}

export function cmdRun(ctx) {
  const a = ctx.args;
  const name = a.pos[0];
  if (!name) throw new UsageError('which check?', `${ctx.m} run fast`);
  const b = ctx.board();
  const chk = b.config.check(name);
  if (chk && a.has('cmd')) throw new Refusal(`${name} is a configured check: a run under its name runs its own command`, ctx.retry('', { drop: ['cmd'] }));
  const only = a.all('test').map(String).filter((t) => t.trim());
  if (a.has('test') && !only.length) throw new UsageError('--test names a test', `${ctx.m} run ${name} --test "<the test's name>"`);
  if (only.length && !chk) throw new Refusal(`there is no check named ${name}: only a configured check runs chosen tests`, `do: run a configured check, or name in what you hand in, as waiting on the lead, that the lead configures ${name} with a command for chosen tests (checks.${name}.only)`);
  if (only.length && !chk.only) throw new Refusal(`check ${name} names no command that runs chosen tests`, `do: run the whole check (${ctx.cmd(`run ${name}`)}), or name in what you hand in, as waiting on the lead, that the lead sets checks.${name}.only to a command with {tests} where the names go`);
  if (chk?.ci && !ctx.isSession) return ciResult(ctx, b, name);
  const cmd = only.length ? chk.only : a.get('cmd') ?? chk?.cmd;
  if (!cmd) throw new Refusal(`there is no check named ${name}`, `do: run a command of your own under another name (${ctx.cmd(`run <a name> --cmd "<command>"`)}), or name in what you hand in, as waiting on the lead, that the lead configures ${name}`);
  const here = topLevel(ctx.cwd);
  const common = here && commonDir(here);
  const own = boardCheckouts(ctx, b);
  if (common && own.length && !own.some((dir) => fs.existsSync(dir) && commonDir(dir) === common)) {
    throw new Refusal(`${name} is started from ${here}, which is no repository the board works in: a run there would record that repository's commit as the board's state`, `do: run ${name} from a checkout of ${own.join(' or ')}: ${ctx.cmd(`run ${name}`)}`);
  }
  const cwd = topLevel(ctx.cwd) ?? ctx.cwd;
  const w = whereOf(ctx, cwd);
  const r = runCommand(ctx, {
    check: name, cmd, cwd, where: w.where, batch: w.batch, review: w.review, timeout: chk?.timeout ?? 1800,
    retries: a.bool('detach') ? 0 : chk?.retries ?? 0, detach: a.bool('detach'), notCovered: a.get('not-covered'), only: only.length ? only : undefined,
  });
  const nb = ctx.board();
  const run = nb.runs.get(r.id);
  if (a.bool('detach')) {
    ctx.out(`R${run.no} ${name} started in the background (pid ${run.pid}): ${ctx.m} runs`);
    return { run: `R${run.no}`, state: 'running' };
  }
  ctx.out(runLine(nb, run));
  if (chk && w.where === 'other') ctx.out(`R${run.no} proves nothing: ${cwd} is no batch's checkout, no review's and not the checkout of the target${ctx.targetCheckoutIfAny(null) ? ` (${ctx.targetCheckoutIfAny(null)})` : `, which cannot be told here: no checkout of ${nb.branchOf(null)} of ${nb.product ?? 'the repository of this record'} is known`}`);
  if (run.asked) ctx.out(`asked for: ${run.asked.join('; ')}`);
  if (run.tests || chk?.outcomes) testLines(run).forEach((l) => ctx.out(l));
  const told = w.batch ? nb.batches.get(w.batch) : null;
  const catchUp = told ? catchUpOf(ctx, told) : null;
  if (catchUp) ctx.out(`B${told.no} ${catchUpText(ctx, told, catchUp)}`);
  if (r.flakyCard) ctx.out(r.flakyCard);
  filedLines(ctx, name, r.filing).forEach((l) => ctx.out(l));
  if (run.exit !== 0) {
    ctx.exitCode = 1;
    if (run.tail) ctx.out(run.tail);
    ctx.out(`full output: ${ctx.m} log R${run.no}`);
  }
  return { run: `R${run.no}`, exit: run.exit, commit: run.commit, dirty: run.dirty, flaky: run.flaky, ...testsJson(run) };
}

// a check that reads the CI result runs on the CI after a landing: an agent's run of it executes nothing here and reports what was read last
function ciResult(ctx, b, name) {
  const last = b.lasts.ran.get(name) ?? null;
  const ci = b.cis.get('') ?? null;
  const ciLine = ci ? `the CI on ${ci.branch} at ${short(ci.commit)} is ${ci.state}${ci.said ? `: ${cut(ci.said, 160)}` : ''}` : null;
  ctx.out(`${name} reads the result of the CI, which runs it after a landing: nothing runs on this machine`);
  ctx.out(last ? `last result: ${runLine(b, last)}` : `last result: none yet`);
  if (ciLine) ctx.out(ciLine);
  if (last && last.exit !== 0 && last.exit != null && last.no != null) ctx.out(`its output: ${ctx.m} log R${last.no}`);
  return { run: null, executed: false, last: last ? { run: runLabel(last), exit: last.exit, commit: last.commit } : null, ci: ci ? { branch: ci.branch, commit: ci.commit, state: ci.state } : null };
}

export function cmdRuns(ctx) {
  const b = ctx.board();
  const all = [...b.runs.values()];
  const running = all.filter((r) => r.state === 'running');
  const last = all.filter((r) => r.state !== 'running').slice(-10);
  if (ctx.json) return { running: running.map((r) => `R${r.no}`), last: last.map((r) => ({ run: `R${r.no}`, check: r.check, exit: r.exit, commit: r.commit })) };
  if (running.length) {
    ctx.out('running:');
    running.forEach((r) => ctx.out(`  ${runLine(b, r)}`));
  }
  ctx.out(last.length ? 'last:' : 'no runs yet');
  last.forEach((r) => ctx.out(`  ${runLine(b, r)}`));
}

export function cmdLog(ctx) {
  const a = ctx.args;
  const ent = ctx.resolve(a.pos[0] ?? '', ['run', 'agent']);
  const file = ent.kind_ === 'run' ? runLogFile(ctx.root, ent) : agentLogPath(ctx.root, ent);
  const at = logOf(ctx, ent, `${ent.kind_ === 'run' ? 'R' : 'A'}${ent.first}.log`);
  let text;
  try {
    if (!at.gone) text = readText(file);
  } catch {}
  if (text === undefined) {
    throw new Refusal(`no log for ${ctx.board().label(ent)} on this machine${at.gone ? `: ${goneText(at.days)}` : at.there ? `: it is on ${at.there} until ${at.goes}` : ''}`, ctx.cmd(`show ${ctx.board().label(ent)}`));
  }
  const narrow = (list, textOf) => {
    let out = list;
    if (a.has('grep')) {
      const re = new RegExp(a.get('grep'));
      out = out.filter((x) => re.test(textOf(x)));
    }
    return a.has('tail') ? out.slice(-Number(a.get('tail'))) : out;
  };
  if (ent.kind_ !== 'agent') refuseDropped(ctx, ['raw', 'all'], 'the log of an agent');
  if (a.bool('raw')) refuseDropped(ctx, ['all'], 'the log of an agent read as messages');
  if (ent.kind_ === 'agent' && !a.bool('raw')) {
    const reader = ctx.board().config.get(`runner.${ent.role}.output`) ?? 'text';
    const later = continuedRun(ctx, ent);
    const items = narrow([...readMessages(reader, text).items.filter((m) => a.bool('all') || !m.service), ...(later ? [later] : [])], (m) => printMessage(m).join('\n'));
    if (ctx.json) return { label: ctx.board().label(ent), items };
    items.forEach((m) => printMessage(m).forEach((l) => ctx.out(l)));
    return;
  }
  const lines = narrow(text.replace(/\n$/, '').split('\n'), (l) => l);
  if (ctx.json) return { label: ctx.board().label(ent), lines, ...(ent.kind_ === 'run' ? testsJson(ent) : {}) };
  lines.forEach((l) => ctx.out(l));
  if (ent.kind_ === 'run') testLines(ent).forEach((l) => ctx.out(`minions: ${l.trim()}`));
}

export function cmdReport(ctx) {
  const a = ctx.args;
  const batch = batchArg(ctx);
  let data;
  let inbox = null;
  if (a.has('done')) {
    if (a.get('done') !== 'all') throw new Refusal('the short form is --done all', ctx.retry('--done all', { drop: ['done'] }));
    data = { cards: {} };
    for (const c of ctx.board().cardsOf(batch.active)) data.cards[c.no] = { state: 'done', proof: a.get('note') };
  } else {
    ({ data, inbox } = readJsonInput(ctx, `B${batch.first}`));
  }
  const r = report(ctx, batch, data ?? {});
  removeInbox(inbox);
  r.lines.forEach((l) => ctx.out(l));
  ctx.said = r.lines[r.lines.length - 1];
}

export function cmdLand(ctx) {
  const a = ctx.args;
  if (a.bool('here')) {
    const cards = parseCards(ctx, a.pos);
    const r = landHere(ctx, cards, { since: a.get('since') });
    r.lines.forEach((l) => ctx.out(l));
    return;
  }
  const batch = batchArg(ctx);
  const r = land(ctx, batch, { auto: false, named: a.get('commit') ?? null });
  r.lines.forEach((l) => ctx.out(l));
  if (r.busy) ctx.exitCode = 1;
}

export function cmdPr(ctx) {
  const a = ctx.args;
  const batch = batchArg(ctx);
  if (a.bool('seen')) {
    const yes = a.get('mergeable');
    recordSeen(ctx, batch, { gates: a.get('gates'), remarks: a.all('remark'), mergeable: yes == null ? null : String(yes).toLowerCase(), note: a.get('note') }).forEach((l) => ctx.out(l));
    return;
  }
  if (a.bool('look')) {
    lookPr(ctx, batch).forEach((l) => ctx.out(l));
    return;
  }
  if (a.bool('wake')) {
    wakePr(ctx, batch, a.get('why')).forEach((l) => ctx.out(l));
    return;
  }
  if (a.bool('closed')) {
    const why = a.get('why');
    if (!why) throw new UsageError('why was it closed?', `${ctx.m} pr B${batch.no} --closed --why "…"`);
    closedPr(ctx, batch, why).forEach((l) => ctx.out(l));
    return;
  }
  recordPr(ctx, batch, a.pos[1], a.get('base') ?? null).forEach((l) => ctx.out(l));
}

function noteVisitCheckout(ctx, batch) {
  const b = ctx.board();
  const key = ctx.args.get('key');
  const agent = key ? [...b.agents.values()].find((a) => a.ref === batch.id && a.role === 'visit' && a.state === 'running' && a.key === key && !a.checkout) : null;
  const top = topLevel(ctx.cwd);
  const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (!agent || !top || !repoDir || !batch.worktree || samePath(top, batch.worktree)) return;
  if (!samePath(commonDir(top) ?? '', commonDir(repoDir) ?? '') || samePath(top, worktreeList(repoDir)[0]?.path ?? repoDir)) return;
  if ([...b.batches.values()].some((x) => x.worktree && samePath(x.worktree, top))) return;
  const branch = git(top, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true }).out || null;
  ctx.append([{ do: 'visit.checkout', agent: agent.id, batch: batch.id, path: top, branch: branch ?? undefined }]);
}

export function cmdVisit(ctx) {
  const batch = batchArg(ctx);
  const b = ctx.board();
  if (!b.prWaits(batch)) throw new Refusal(`B${batch.no} is ${batch.state}${batch.state === 'reported' ? ' and not green at its reported tip' : ''}: only a batch that waits for its pull request is visited`, ctx.cmd(`show B${batch.no}`));
  noteVisitCheckout(ctx, batch);
  const text = visitBrief(ctx, batch);
  if (ctx.json) return { label: `B${batch.no}`, brief: text };
  ctx.out(text);
}

export function cmdRevert(ctx) {
  const batch = batchArg(ctx);
  if (ctx.args.bool('closed')) {
    const why = ctx.args.get('why');
    if (!why) throw new UsageError('why was it closed?', `${ctx.m} revert B${batch.no} --closed --why "…"`);
    closedRevert(ctx, batch, why).forEach((l) => ctx.out(l));
    return;
  }
  revert(ctx, batch, ctx.args.get('why'), { named: ctx.args.get('commit') ?? null, message: ctx.args.get('message') ?? null }).forEach((l) => ctx.out(l));
}

export function cmdReview(ctx) {
  const a = ctx.args;
  let lines;
  if (a.bool('debt')) lines = openDebtReview(ctx, { area: a.get('area'), repo: a.get('repo') ?? ctx.board().product, reviewer: a.get('reviewer'), model: a.get('model') });
  else if (a.has('finding')) lines = openFindingReview(ctx, batchArg(ctx), a.get('finding'), { why: a.get('why'), reviewer: a.get('reviewer'), model: a.get('model') });
  else lines = openReview(ctx, batchArg(ctx), { reviewer: a.get('reviewer'), model: a.get('model') });
  lines.forEach((l) => ctx.out(l));
}

export function cmdVerdict(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which review?', ctx.retry('V<n>'));
  const review = ctx.resolve(t, ['review']);
  const code = reviewCode(ctx);
  checkCode(ctx, review, code);
  const { data, inbox, text } = readJsonInput(ctx, `V${review.first}`);
  const r = verdict(ctx, review, data, code, text);
  removeInbox(inbox);
  r.lines.forEach((l) => ctx.out(l));
}

// a drift entry or a doubt of a review's verdict, settled by the session that leads the board: no agent is raised for one
function entryArg(ctx, kind) {
  const [rawReview, rawEntry] = ctx.args.pos;
  const usage = kind === 'drift' ? 'drift V<n> <entry> --criterion <requirement>.<n>|--card <n>|--asked <Q>|--words "<his exact words>" --note "<why, one line>"' : 'doubt V<n> <entry> --keep|--card <n> --note "<why, one line>"';
  if (!rawReview || !rawEntry) throw new UsageError(`${kind} needs the review and the number of its ${kind === 'drift' ? 'drift entry' : 'doubt'}`, ctx.cmd(usage));
  const review = ctx.resolve(rawReview, ['review']);
  const b = ctx.board();
  const x = b.reviewEntry(review.id, kind, Number(rawEntry));
  const open = b.reviewEntries(review.id, kind).filter((y) => y.state === 'open');
  if (!x) throw new Refusal(`V${review.no} has no ${kind === 'drift' ? 'drift entry' : 'doubt'} ${rawEntry}${open.length ? `: open ones are ${open.map((y) => y.entry).join(' ')}` : ''}; nothing is recorded`, ctx.cmd(`show V${review.no}`));
  if (x.state !== 'open') throw new Refusal(`${entryLabel(b, x)} is settled already${x.note ? `: ${cut(x.note, 120)}` : ''}; nothing is recorded`, ctx.cmd(`show V${review.no}`));
  return { review, x, usage };
}

// what the lead does with a drift entry or a doubt is its own, and the owner is asked only when it is his: the question it put to him
function askedArg(ctx) {
  const q = ctx.resolve(ctx.args.get('asked'), ['question']);
  if (q.to !== 'owner') throw new Refusal(`Q${q.no} is to ${askedTo(q)}: --asked names a question you put to the owner; nothing is recorded`, ctx.retry('--asked <Q>', { drop: ['asked'] }));
  return q;
}

// the agreed criterion that asks for work a reviewer took for more than was ordered
function criterionArg(ctx) {
  const raw = String(ctx.args.get('criterion') ?? '').trim();
  const m = /^(\d+)\.(\d+)$/.exec(raw);
  const fix = () => ctx.retry('--criterion <requirement>.<n>', { drop: ['criterion'] });
  if (!m) throw new UsageError('--criterion names the agreed criterion that asks for the work: <requirement>.<n>, such as 12.3', fix());
  const b = ctx.board();
  const req = b.find('card', Number(m[1]));
  const n = Number(m[2]);
  if (!req || req.kind !== 'requirement') throw new Refusal(`there is no requirement ${m[1]}; nothing is recorded`, ctx.cmd('requirements'));
  const why = notAgreed(b, req) ?? (req.mark ? `is ${req.mark}` : agreedRequirement(req) ? null : 'is not agreed');
  if (why) throw new Refusal(`requirement ${req.no} ${why}: only an agreed criterion asks for work; nothing is recorded`, ctx.cmd(`show ${req.no}`));
  if (!req.criteria[n - 1]) throw new Refusal(`requirement ${req.no} has criteria 1 to ${req.criteria.length}, got ${n}; nothing is recorded`, ctx.cmd(`show ${req.no}`));
  return { req, n };
}

function settleEntry(ctx, kind) {
  ctx.requireConsole(`settling a ${kind === 'drift' ? 'drift entry' : 'doubt'} of a review`);
  const { review, x, usage } = entryArg(ctx, kind);
  const b = ctx.board();
  const ways = kind === 'drift' ? ['criterion', 'card', 'asked', 'words'] : ['keep', 'card'];
  const given = ['criterion', 'keep', 'card', 'asked', ...(kind === 'drift' ? ['words'] : [])].filter((k) => ctx.args.has(k));
  if (kind === 'doubt' && given.includes('asked')) throw new Refusal(`a doubted change to what protects is settled by the session that leads the board and never handed to the owner: settle ${entryLabel(b, x)} with --keep, which keeps the change, or --card <n>, the card you filed that restores what it removed; nothing is recorded`, ctx.retry('--keep', { drop: ['asked'] }));
  if (given.length !== 1 || !ways.includes(given[0])) throw new Refusal(`a ${kind === 'drift' ? 'drift entry' : 'doubt'} is settled with one of ${ways.map((w) => `--${w}`).join(', ')}; nothing is recorded`, ctx.cmd(usage));
  const note = ctx.args.get('note')?.trim();
  if (!note) throw new UsageError(`${kind} needs --note: what you decided and why, in one line`, ctx.retry('--note "<why, one line>"'));
  const settle = (outcome) => ({ do: 'review.settle', review: review.id, kind, entry: x.entry, note, outcome });
  const name = entryLabel(b, x);
  let became;
  if (given[0] === 'criterion') {
    const { req, n } = criterionArg(ctx);
    ctx.append([settle({ criterion: { ref: req.id, n } })]);
    became = `asked for by ${req.no}.${n}`;
  } else if (given[0] === 'words') {
    const words = ctx.args.get('words');
    ctx.append([settle({ words })]);
    became = `kept by his words: "${cut(words, 80)}"`;
  } else if (given[0] === 'keep') {
    ctx.append([settle({ kept: true })]);
    const flagged = review.verdict?.flags?.[x.entry - 1]?.ref;
    became = `the change ${flagged ? `in ${b.label(flagged)} ` : ''}stays, and the flag clears for what the reviewer doubted`;
  } else if (given[0] === 'card') {
    const card = ctx.resolve(ctx.args.get('card'), ['card']);
    if (!(card.n > review.verdict.n)) throw new Refusal(`card ${card.no} was filed before ${b.label(review)} gave its verdict: name the card you filed for it; nothing is recorded`, ctx.retry('--card <n>', { drop: ['card'] }));
    ctx.append([settle({ card: card.id })]);
    became = kind === 'drift' ? `filed as card ${card.no}` : `card ${card.no} restores what the change removed, and the flag clears for what the reviewer doubted`;
  } else {
    const q = askedArg(ctx);
    ctx.append([settle({ question: q.id })]);
    became = `asked the owner as Q${q.no}`;
  }
  if (ctx.json) return { entry: name, became, note };
  ctx.out(`${name} settled: ${became} · ${cut(note, 120)}`);
}

// a confirmed finding that is itself wrong, or wanted no more, ended by whoever leads the board
export function cmdFinding(ctx) {
  ctx.requireConsole('ending a finding of a review');
  const usage = 'finding V<n>.<n> --end --note "<why, one line>" [--words "<his exact words>"]';
  const label = ctx.args.pos[0];
  if (!label || !ctx.args.bool('end')) throw new UsageError(label ? 'finding takes --end, which ends it' : 'which finding?', ctx.cmd(usage));
  const { key } = findingArg(ctx, label);
  const note = ctx.args.get('note')?.trim();
  if (!note || !hasWords(note)) throw new UsageError('finding --end needs --note: why it holds the work no more, in one line', ctx.retry('--note "<why, one line>"', { drop: ['note'] }));
  const b = ctx.board();
  const f = b.reviews.get(key.slice(0, key.lastIndexOf(':'))).verdict.findings[Number(key.slice(key.lastIndexOf(':') + 1))];
  const his = b.ownersWords(f);
  const words = ctx.args.get('words')?.trim() || null;
  if (his && !words) {
    const what = his.decision ? `the owner's words in ${b.label(his.decision)}` : `${his.criterion ? `criterion ${his.criterion} of ` : ''}${his.card.kind === 'requirement' ? 'requirement' : 'card'} ${his.card.no}, which the owner agreed`;
    throw new Refusal(`${b.findingLabel(key)} says the work breaks ${what}: it ends only with his words, or by a review of the finding; nothing is recorded`, `do: ask him, then ${ctx.retry('--words "<his exact words>"', { drop: ['words'] })}, or open a review of it: ${ctx.cmd(`review <B> --finding ${b.findingLabel(key)} --why "…"`)}`);
  }
  const on = b.openBatches().filter((x) => b.standingFindings(x).some((y) => y.key === key));
  ctx.append(endFindingEvents(ctx, key, { how: 'lead', why: note, words: words ?? undefined }));
  const name = b.findingLabel(key);
  if (ctx.json) return { finding: name, ended: true, note, batches: on.map((x) => `B${x.no}`) };
  ctx.out(`${name} ended: ${cut(note, 120)}${on.length ? ` · it holds ${on.map((x) => `B${x.no}`).join(' ')} no more${on.some((x) => x.state === 'back') ? ', whose worker reports again' : ''}` : ''}`);
}

export function cmdDrift(ctx) {
  return settleEntry(ctx, 'drift');
}

export function cmdDoubt(ctx) {
  return settleEntry(ctx, 'doubt');
}

export function cmdClose(ctx) {
  ctx.requireOwner('close');
  const b = ctx.board();
  const open = b.openBatches();
  if (open.length) throw new Refusal(`${open.map((x) => `B${x.no}`).join(' ')} ${open.length > 1 ? 'are' : 'is'} open`, ctx.cmd(`cancel B${open[0].no} --why "…"`));
  if (b.mode === 'shared') {
    ctx.append([{ do: 'close', summary: ctx.args.get('summary') }]);
    ctx.out('the board is closed: every later write is refused');
    return;
  }
  refuseDropped(ctx, ['summary'], 'closing a shared board');
  printStats(ctx, stats(ctx));
  // the list of keys belongs to the repository, and a board made here later reads it again
  const keepsKeys = fs.existsSync(path.join(ctx.rec, PEOPLE));
  for (const name of fs.readdirSync(ctx.rec)) if (name !== PEOPLE) fs.rmSync(path.join(ctx.rec, name), { recursive: true, force: true });
  if (!keepsKeys) fs.rmSync(ctx.rec, { recursive: true, force: true });
  ctx.out(`closed: ${ctx.rec} removed${keepsKeys ? `, all but ${PEOPLE}, which is a file of the repository` : ''}`);
}

export function cmdDoctor(ctx) {
  const b = ctx.board();
  const lines = [];
  lines.push(`node ${process.versions.node}${Number(process.versions.node.split('.')[0]) < 20 ? ' (too old: 20 or newer)' : ''} · git ${gitVersion() ?? 'missing'}`);
  lines.push(`record ${ctx.rec} · ${b.mode} · writer ${writerId(ctx.root)} · loop ${b.loop}`);
  const repoDir = ctx.repoDir(b.product, { quiet: true });
  if (repoDir) {
    let tc = null;
    try { tc = ctx.targetCheckout(b.product); } catch {}
    lines.push(`target ${b.target} checked out at ${tc ?? 'nowhere'}`);
  } else lines.push('no git repository: plain folder');
  const lock = localDir(ctx.root, 'lock');
  if (fs.existsSync(lock)) lines.push(`stale record lock ${lock}`);
  for (const d of damagedLines(ctx.root)) lines.push(`a damaged line in ${d.file}, line ${d.line}: the fold skips it`);
  if (repoDir) {
    const branches = new Set([...b.batches.values()].map((x) => x.branch).filter(Boolean));
    for (const w of worktreeList(repoDir)) {
      const live = [...b.batches.values()].some((x) => b.isOpenBatch(x) && x.worktree && samePath(x.worktree, w.path))
        || [...b.reviews.values()].some((r) => !r.verdict && r.worktree && samePath(r.worktree, w.path));
      const ours = (w.branch && branches.has(w.branch) && w.branch !== b.branchOf(b.product)) || path.basename(w.path).startsWith(`${b.loop}-`) || (!samePath(w.path, repoDir) && samePath(readRootPointer(w.path) ?? '', ctx.root));
      if (ours && !live) lines.push(`worktree of no open batch: ${w.path}${w.branch ? ` (${w.branch})` : ''}`);
    }
  }
  for (const a of b.agents.values()) if (a.state === 'running' && !pidAlive(a.pid)) lines.push(`A${a.no} is recorded as running but its process is gone`);
  for (const r of b.runs.values()) if (r.state === 'running' && !pidAlive(r.pid)) lines.push(`R${r.no} is recorded as running but its process is gone`);
  for (const c of b.cards.values()) if (twoCarriers(b, c)) lines.push(`${twoCarriersText(b, c)}: one of them lets it go (${ctx.cmd(`carry ${c.no} --off --why "…"`)} or ${ctx.cmd(`cancel B${twoCarriers(b, c).batch.no} --why "…"`)})`);
  if (ctx.json) return { lines };
  lines.forEach((l) => ctx.out(l));
}

export function cmdStop(ctx) {
  if (!ctx.args.pos.length) return ctx.args.bool('soft') || !ctx.args.bool('hard') ? softStop(ctx) : hardStop(ctx);
  const a = ctx.resolve(ctx.args.pos[0] ?? '', ['agent']);
  ctx.requireConsole(`stopping A${a.no}`);
  if (a.state !== 'running') throw new Refusal(`A${a.no} is not running (${a.state})`, ctx.cmd(`show A${a.no}`));
  if (startedElsewhere(ctx, a)) {
    const where = machineOfAgent(ctx, a) ?? 'another machine';
    throw new Refusal(`A${a.no} runs on ${where}, so this machine cannot stop it`, `do: run ${ctx.cmd(`stop A${a.no}`)} on ${where}`);
  }
  if (lingeringThreadOf(ctx, a)) throw new Refusal(`A${a.no} is not stopped: its run in T3 has ended, but its thread still works, and Minions cannot stop a T3 thread`, `do: stop its thread in T3; A${a.no} ends when the thread does`);
  stopAgentTree(ctx, a, 'minions stop was run for it');
  reconcileAgents(ctx);
  const b = ctx.board();
  const ref = a.ref ? b.label(a.ref) : null;
  ctx.out(`A${a.no} stopped${ref ? `: ${ref} goes to its next attempt` : ''}`);
}

function agentWhere(b, a) {
  const x = b.batches.get(a.ref) ?? b.reviews.get(a.ref);
  return `${b.label(a)} (${a.role}${a.ref ? ` on ${b.label(a.ref)}` : ''}${x?.worktree ? `, in ${x.worktree}` : ''})`;
}

// The stop is written before any agent is asked or stopped, so the engine starts nothing in their place; each agent's checkout and work stay as they are.
// A soft stop asks each agent to end at its next safe point and lets it; its end then uses up no attempt.
function softStop(ctx) {
  ctx.requireConsole('stopping the board');
  haltRuns(ctx);
  const b = ctx.board();
  if (b.paused && !b.paused.soft) {
    ctx.out(`the board is already stopped at once: nothing starts until ${ctx.cmd('start')}`);
    return;
  }
  const running = [...b.agents.values()].filter((a) => a.state === 'running');
  if (!b.paused) ctx.append([{ do: 'pause', on: true, soft: true }]);
  const asked = [];
  const lines = [];
  for (const a of running) {
    const on = a.ref ? ` on ${b.label(a.ref)}` : '';
    if (startedElsewhere(ctx, a)) {
      lines.push(`${b.label(a)}${on} runs on ${machineOfAgent(ctx, a) ?? 'another machine'}: run ${ctx.cmd('stop --soft')} there to ask it`);
      continue;
    }
    const r = askToStop(ctx, a);
    asked.push(a);
    if (r.thread && !r.sent) lines.push(`${b.label(a)}${on}: T3 did not take the request for its thread ${r.thread}: ${cut(r.said ?? '', 160)}`);
    else if (!r.thread) lines.push(`${b.label(a)}${on} has no T3 thread to ask: the tool tells it when it next calls minions`);
  }
  reconcileAgents(ctx);
  const nb = ctx.board();
  const left = asked.filter((a) => nb.agents.get(a.id)?.state === 'running');
  ctx.out(`board ${left.length ? 'stopping' : 'stopped'}${b.paused ? ' (it was already)' : ''}: ${asked.length ? `asked ${asked.map((a) => agentWhere(nb, a)).join(', ')} to stop at its next safe point, commit what it has and end` : 'no agent of this machine was at work'}; nothing new starts until ${ctx.cmd('start')}`);
  if (left.length) ctx.out(`the board shows "stopping" until ${left.length === 1 ? 'it has' : 'they have'} ended, then "stopped"; their checkouts and work stay as they are, and the stop uses up no attempt; to stop them at once: ${ctx.cmd('stop --hard')}`);
  lines.forEach((l) => ctx.out(l));
}

// A hard stop stops every agent of this machine at once, its T3 run included; checkouts and work stay as they are, and no attempt is used up.
function hardStop(ctx) {
  ctx.requireConsole('stopping the board');
  haltRuns(ctx);
  const b = ctx.board();
  const running = [...b.agents.values()].filter((a) => a.state === 'running');
  if (!b.paused || b.paused.soft) ctx.append([{ do: 'pause', on: true }]);
  const lines = [];
  const stopped = [];
  for (const a of running) {
    const on = a.ref ? ` on ${b.label(a.ref)}` : '';
    if (startedElsewhere(ctx, a)) {
      lines.push(`${b.label(a)}${on} runs on ${machineOfAgent(ctx, a) ?? 'another machine'}: run ${ctx.cmd('stop --hard')} there to stop it`);
      continue;
    }
    // T3's command line can cancel a workflow run but not interrupt a thread: a thread that works on past its run, or a plain thread, is asked to stop as well
    const lingering = lingeringThreadOf(ctx, a);
    const plain = !lingering && isT3Runner(runnerOf(b, a.role)?.cmd ?? '') && !runnerOf(b, a.role)?.stop ? agentThread(ctx, a) : null;
    const asked = lingering || plain ? askToStop(ctx, a) : null;
    markPaused(ctx, a);
    stopAgentTree(ctx, a, 'the board was stopped');
    stopped.push(a);
    if (asked?.thread) lines.push(`${b.label(a)}${on}: T3's command line cannot interrupt its thread ${asked.thread}, so the thread was ${asked.sent ? 'asked to stop and ends its current turn by itself' : `not reached: ${cut(asked.said ?? '', 160)}`}`);
  }
  reconcileAgents(ctx);
  const nb = ctx.board();
  ctx.out(`board stopped${b.paused && !b.paused.soft ? ' (it was already)' : ''}: ${stopped.length ? `stopped ${stopped.map((a) => agentWhere(nb, a)).join(', ')}` : 'no agent of this machine was at work'}; nothing starts until ${ctx.cmd('start')}`);
  if (stopped.length) ctx.out('their checkouts and work stay as they are, and the stop uses up no attempt');
  lines.forEach((l) => ctx.out(l));
}

// Each agent a stop ended goes on in its own T3 thread, told that it was stopped; only one whose thread is gone is replaced, by a new agent that takes its work from its checkout.
export function cmdStart(ctx) {
  ctx.requireConsole('starting the board');
  const b = ctx.board();
  if (!b.paused) {
    ctx.out('the board is not stopped');
    return;
  }
  const writer = writerId(ctx.root);
  const stopped = [...b.agents.values()].filter((a) => a.state === 'paused' && a.endN > b.paused.n && splitId(a.id)[0] === writer);
  const latest = new Map();
  for (const a of stopped) if (!latest.has(a.ref ?? a.id) || latest.get(a.ref ?? a.id).n < a.n) latest.set(a.ref ?? a.id, a);
  const resumed = [];
  const replaced = [];
  for (const a of latest.values()) {
    const r = resumeStopped(ctx, a);
    if (r) resumed.push([a, r]);
    else if (a.ref) replaced.push(a);
  }
  ctx.append([...resumed.map(([, r]) => r), { do: 'pause', on: false }]);
  const nb = ctx.board();
  const parts = [];
  if (resumed.length) parts.push(`${resumed.map(([a, r]) => `${nb.label(a)} goes on in its T3 thread ${r.thread}`).join(', ')}`);
  if (replaced.length) parts.push(`${replaced.map((a) => nb.label(a.ref)).join(', ')} ${replaced.length === 1 ? 'goes on where its agent' : 'go on where their agents'} stopped, with a new agent`);
  ctx.out(`board started${parts.length ? `: ${parts.join('; ')}` : ''}${!replaced.length || nb.engine.on ? '' : `; the engine is off: ${ctx.cmd('engine on')} starts the new agents`}`);
}
