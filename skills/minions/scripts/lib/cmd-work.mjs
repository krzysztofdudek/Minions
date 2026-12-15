import fs from 'node:fs';
import path from 'node:path';
import { dispatch, dispatchLines, report, land, landHere, revert, closedRevert, takeover, cancel, adopt, waitsForCheckout, recordPr, closedPr, tidyFinished, catchUpOf, catchUpText } from './batches.mjs';
import { leftovers } from './leftovers.mjs';
import { gatesAfter } from './gates.mjs';
import { openReview, openDebtReview, verdict, checkCode, reviewCode } from './reviews.mjs';
import { brief, visitBrief, leadSituation } from './briefs.mjs';
import { recordSeen, lookPr, wakePr } from './care.mjs';
import { runCommand, whereOf, runLine } from './runs.mjs';
import { testLines, testsJson } from './outcomes.mjs';
import { parseCards, readJsonInput, removeInbox } from './input.mjs';
import { driftEntries } from './drift.mjs';
import { askedTo } from './cmd-board.mjs';
import { liveAgent } from './moves.mjs';
import { waitingThing, thingLabel, thingAsk, settles, unsettled } from './settle.mjs';
import { callOfMark, holds, stuckWaits } from './calls.mjs';
import { escalates, toShape } from './engine.mjs';
import { git, topLevel, commonDir, worktreeList, gitVersion, readRootPointer, writeAgentMark } from './git.mjs';
import { writerId, localDir, damagedLines } from './store.mjs';
import { stats } from './health.mjs';
import { printStats } from './views.mjs';
import { Refusal, UsageError, cut, short, plural, pidAlive, readJson, readText, samePath } from './util.mjs';
import { runLogFile } from './carried.mjs';
import { mentions, mayStay, unheldWaits, waitIds } from './waits.mjs';
import { stopAgentTree, reconcileAgents, runnerOf, lingeringThreadOf, continuedRun, startedElsewhere, machineOfAgent, markPaused, askToStop, agentThread, resumeStopped, isT3Runner } from './runners.mjs';
import { readMessages, printMessage } from './agentlog.mjs';
import { NEXT } from './store.mjs';
import { splitId } from './ids.mjs';
import { limitIn, knownLimits, creditOut, creditLine } from './credit.mjs';
import { ciRunBrings } from './pushes.mjs';
import { fold, waitCards, twoCarriers, twoCarriersText } from './state.mjs';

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
  let ent = ctx.resolve(t, ['batch', 'review', 'lead']);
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
  if (ent.kind_ === 'batch' && ent.bring && ent.worktree && !adopted) {
    const top = topLevel(ctx.cwd);
    if (top && !samePath(top, ent.worktree) && samePath(commonDir(top), commonDir(ent.worktree))) ctx.out(`B${ent.no} lives in ${ent.worktree}, on branch ${ent.branch}: this checkout is not taken; work there`);
  }
  const text = brief(ctx, ent, { code: ctx.args.get('code') ?? null, fromEnv: code != null && !ctx.args.has('code') });
  if (ctx.json) return { label: ctx.board().label(ent), brief: text, adopted };
  ctx.out(text);
}

const ROLE_OF = { batch: 'worker', review: 'reviewer', lead: 'lead' };

export function cmdEnded(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which batch, review or lead call?', ctx.retry('B<n> --said "<what its platform printed last>"'));
  const ent = ctx.resolve(t, ['batch', 'review', 'lead']);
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

export function cmdCancel(ctx) {
  const batch = batchArg(ctx);
  cancel(ctx, batch, ctx.args.get('why')).forEach((l) => ctx.out(l));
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
  const cwd = topLevel(ctx.cwd) ?? ctx.cwd;
  const w = whereOf(ctx, cwd);
  const r = runCommand(ctx, {
    check: name, cmd, cwd, where: w.where, batch: w.batch, review: w.review, timeout: chk?.timeout ?? 1800, exclusive: chk?.exclusive,
    retries: a.bool('detach') ? 0 : chk?.retries ?? 0, detach: a.bool('detach'), notCovered: a.get('not-covered'), only: only.length ? only : undefined,
  });
  const nb = ctx.board();
  const run = nb.runs.get(r.id);
  if (a.bool('detach')) {
    ctx.out(`R${run.no} ${name} started in the background (pid ${run.pid}): ${ctx.m} runs`);
    return { run: `R${run.no}`, state: 'running' };
  }
  ctx.out(runLine(nb, run));
  if (run.asked) ctx.out(`asked for: ${run.asked.join('; ')}`);
  if (run.tests || chk?.outcomes) testLines(run).forEach((l) => ctx.out(l));
  const told = w.batch ? nb.batches.get(w.batch) : null;
  const catchUp = told ? catchUpOf(ctx, told) : null;
  if (catchUp) ctx.out(`B${told.no} ${catchUpText(ctx, told, catchUp)}`);
  if (r.flakyCard) ctx.out(r.flakyCard);
  if (run.exit !== 0) {
    ctx.exitCode = 1;
    if (run.tail) ctx.out(run.tail);
    ctx.out(`full output: ${ctx.m} log R${run.no}`);
  }
  return { run: `R${run.no}`, exit: run.exit, commit: run.commit, dirty: run.dirty, flaky: run.flaky, ...testsJson(run) };
}

// a check that reads the CI result runs on the CI after a landing: an agent's run of it executes nothing here and reports what was read last
function ciResult(ctx, b, name) {
  const last = [...b.runs.values()].filter((r) => r.check === name && r.state !== 'running' && !r.probe).at(-1) ?? null;
  const ci = b.cis.get('') ?? null;
  const ciLine = ci ? `the CI on ${ci.branch} at ${short(ci.commit)} is ${ci.state}${ci.said ? `: ${cut(ci.said, 160)}` : ''}` : null;
  ctx.out(`${name} reads the result of the CI, which runs it after a landing: nothing runs on this machine`);
  ctx.out(last ? `last result: ${runLine(b, last)}` : `last result: none yet`);
  if (ciLine) ctx.out(ciLine);
  if (last && last.exit !== 0 && last.exit != null) ctx.out(`its output: ${ctx.m} log R${last.no}`);
  return { run: null, executed: false, last: last ? { run: `R${last.no}`, exit: last.exit, commit: last.commit } : null, ci: ci ? { branch: ci.branch, commit: ci.commit, state: ci.state } : null };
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
  const file = ent.kind_ === 'run' ? runLogFile(ctx.root, ent) ?? ctx.local('runs', `R${ent.first}.log`) : ctx.local('agents', `A${ent.first}.log`);
  let text;
  try {
    text = readText(file);
  } catch {
    throw new Refusal(`no log for ${ctx.board().label(ent)} on this machine`, ctx.cmd(`show ${ctx.board().label(ent)}`));
  }
  const narrow = (list, textOf) => {
    let out = list;
    if (a.has('grep')) {
      const re = new RegExp(a.get('grep'));
      out = out.filter((x) => re.test(textOf(x)));
    }
    return a.has('tail') ? out.slice(-Number(a.get('tail'))) : out;
  };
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
  if (r.landed) gatesAfter(ctx, batch.repo ?? null).forEach((l) => ctx.out(l));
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
  if (a.bool('debt')) lines = openDebtReview(ctx, { area: a.get('area'), repo: a.get('repo'), reviewer: a.get('reviewer'), model: a.get('model') });
  else lines = openReview(ctx, batchArg(ctx), { reviewer: a.get('reviewer'), model: a.get('model') });
  lines.forEach((l) => ctx.out(l));
}

export function cmdVerdict(ctx) {
  const t = ctx.args.pos[0];
  if (!t) throw new UsageError('which review?', ctx.retry('V<n>'));
  const review = ctx.resolve(t, ['review']);
  const code = reviewCode(ctx);
  checkCode(ctx, review, code);
  const { data, inbox } = readJsonInput(ctx, `V${review.first}`);
  const r = verdict(ctx, review, data ?? {}, code);
  removeInbox(inbox);
  r.lines.forEach((l) => ctx.out(l));
}

function filedForAnswer(ctx, t) {
  if (!t.answer || !ctx.args.has('made')) return null;
  let card;
  try {
    card = ctx.resolve(ctx.args.get('made'), ['card']);
  } catch {
    return null;
  }
  return ctx.board().events.some((e) => e.n > t.answer.answer.n && e.do !== 'lead.close' && mentions(e, card.id)) ? card : null;
}

// the answer to the close of a call whose thing moved repeats the brief's sentence, so the tool says the same thing in both places
function movedWords(text) {
  return text.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase());
}

export function cmdLead(ctx) {
  const lead = ctx.resolve(ctx.args.pos[0] ?? '', ['lead']);
  if (lead.state !== 'open') throw new Refusal(`L${lead.no} is closed already`, ctx.cmd(`show L${lead.no}`));
  const note = ctx.args.get('note');
  if (ctx.args.has('waits')) {
    const with_ = ['made', 'left', 'card', 'asked'].filter((k) => ctx.args.has(k));
    if (with_.length) throw new Refusal(`--waits closes a call that decided nothing; --${with_[0]} names what it decided: give one of them; nothing is recorded`, ctx.retry('', { drop: with_ }));
    if (!note) throw new UsageError('lead --waits needs --note: what it waits for, in one line', ctx.retry('--note "<what it waits for, in one line>"'));
    ctx.append([{ do: 'lead.close', lead: lead.id, note, outcome: { waits: true } }]);
    ctx.out(`L${lead.no} closed: it waits for the lead, and no other call is raised on it until something new comes · ${cut(note, 120)}`);
    return;
  }
  if (ctx.args.has('made') && ['drift', 'doubt'].includes(lead.situation)) throw new Refusal(`L${lead.no} is a lead call on a ${lead.situation === 'drift' ? 'drift entry' : 'doubted protection change'}: it names what became of it with ${lead.situation === 'drift' ? '--left, --card <n> or --asked <Q>' : '--keep, --card <n> or --asked <Q>'}, not --made; nothing is recorded`, ctx.retry('', { drop: ['made'] }));
  const given = ['left', 'card', 'asked', 'keep'].filter((k) => ctx.args.has(k));
  if (lead.situation === 'doubt' && (given.includes('left') || given.length > 1)) throw new Refusal(`a lead call on a doubted protection change closes with one of --keep, --card <n> or --asked <Q>; nothing is recorded`, ctx.retry('--keep', { drop: given }));
  if (lead.situation !== 'doubt' && given.includes('keep')) throw new Refusal(`--keep goes with a lead call on a doubted protection change; L${lead.no} is ${lead.situation}`, ctx.retry('', { drop: ['keep'] }));
  if (!['drift', 'doubt'].includes(lead.situation) && given.length) throw new Refusal(`--${given[0]} goes with a lead call on a drift entry; L${lead.no} is ${lead.situation}`, ctx.retry('', { drop: given }));
  if (!note) throw new UsageError('lead needs --note', ctx.retry('--note "<what you decided and why>"'));
  if (lead.situation === 'doubt') {
    if (!given.length) throw new Refusal(`L${lead.no} is a doubted protection change: it closes with --keep, which keeps the change, --card <n>, the card it filed that restores what protected, or --asked <Q>, the question it asked the lead; nothing is recorded`, ctx.retry('--keep'));
    const flagged = ctx.board().reviews.get(lead.ref)?.verdict?.flags?.[lead.entry - 1]?.ref;
    if (given[0] === 'keep') {
      ctx.append([{ do: 'lead.close', lead: lead.id, note, outcome: { kept: true } }]);
      ctx.out(`L${lead.no} closed: the change ${flagged ? `in ${ctx.board().label(flagged)} ` : ''}stays, and the flag clears for what the reviewer doubted · ${cut(note, 120)}`);
      return;
    }
    if (given[0] === 'card') {
      const card = ctx.resolve(ctx.args.get('card'), ['card']);
      if (!(card.n > lead.n)) throw new Refusal(`card ${card.no} was filed before L${lead.no} opened: close with the card you filed that restores what protected; nothing is recorded`, ctx.retry('--card <n>', { drop: ['card'] }));
      ctx.append([{ do: 'lead.close', lead: lead.id, note, outcome: { card: card.id } }]);
      ctx.out(`L${lead.no} closed: card ${card.no} restores what ${flagged ? ctx.board().label(flagged) : 'the change'} removed, and the flag clears for what the reviewer doubted · ${cut(note, 120)}`);
      return;
    }
    const q = askedArg(ctx);
    if (q.to === 'owner') throw new Refusal(`Q${q.no} is asked to the owner, and a doubted protection change is settled by the call or the lead, never by him: close with --keep, or with --card <n>, the card you filed that restores it; nothing is recorded`, ctx.retry('--keep', { drop: ['asked'] }));
    ctx.append([{ do: 'lead.close', lead: lead.id, note, outcome: { question: q.id } }]);
    ctx.out(`L${lead.no} closed: asked ${askedTo(q)} as Q${q.no}; the flag stays open until the lead answers · ${cut(note, 120)}`);
    return;
  }
  if (lead.situation === 'tick') {
    const t = waitingThing(ctx, lead);
    if (t && !filedForAnswer(ctx, t)) throw new Refusal(`L${lead.no} waits for the owner's tick on ${thingLabel(ctx.board(), t)}, which the lead puts to him${t.answer ? ': file a card for what he says is missing and close with --made <card>, or close' : ': close'} it as waiting for the lead; nothing is recorded`, ctx.cmd(`lead L${lead.no} --waits --note "<what the owner is to answer, and what he looks at>"`));
  }
  if (lead.situation !== 'drift') {
    const b = ctx.board();
    const made = ctx.args.has('made') ? madeRecord(ctx, lead, ctx.args.get('made')) : null;
    refuseUnmoved(ctx, lead, made);
    // no outcome, as the engine closes it: calls.mjs reads a close with no outcome as a move, which restarts the count of attempts
    const heldBy = !!made && unchangedHere(b, lead, made);
    const situation = made ? null : leadSituation(ctx, lead);
    const moved = situation?.gone === true;
    const close = { do: 'lead.close', lead: lead.id, note };
    if (heldBy) close.outcome = { holds: made.id };
    else if (made) close.outcome = { made: made.id, ...(leavesWithOwner(b, lead, made) ? { product: true } : {}) };
    else if (!moved) close.outcome = { failed: true };
    ctx.append([close]);
    if (heldBy) ctx.out(`L${lead.no} closed: card ${made.no} holds the outcome · ${cut(note, 120)}`);
    else if (made) ctx.out(`L${lead.no} closed: made ${made.kind_ === 'card' ? `a change to card ${made.no}` : ctx.board().label(made)} · ${cut(note, 120)}`);
    else if (moved) ctx.out(`L${lead.no} closed: ${movedWords(situation.text)} · ${cut(note, 120)}`);
    else ctx.out(`L${lead.no} closed: no record named, a failed call · ${cut(note, 120)}`);
    return;
  }
  if (given.length !== 1) throw new Refusal(`a lead call on a drift entry closes with what became of it: give one of --left, --card <n> or --asked <Q>; nothing is recorded`, ctx.retry('--left|--card <n>|--asked <Q>', { drop: given }));
  const b = ctx.board();
  const review = b.reviews.get(lead.ref);
  const entry = driftEntries(review)[lead.entry - 1];
  const close = (outcome) => ({ do: 'lead.close', lead: lead.id, note, outcome });
  let became;
  if (given[0] === 'left') {
    const [d] = ctx.append([
      { do: 'decision', no: NEXT, text: `Drift seen by ${b.label(review)}, left as it is: ${entry.question} Why: ${note}`, scope: ['once'], about: review.id },
      (written) => close({ left: written[0].id }),
    ]);
    became = `left as it is, recorded as D${d.no}`;
  } else if (given[0] === 'card') {
    const card = ctx.resolve(ctx.args.get('card'), ['card']);
    ctx.append([close({ card: card.id })]);
    became = `filed as card ${card.no}`;
  } else {
    const q = askedArg(ctx);
    ctx.append([close({ question: q.id })]);
    became = `asked ${askedTo(q)} as Q${q.no}`;
  }
  ctx.out(`L${lead.no} closed: ${became} · ${cut(note, 120)}`);
}

// a call asks the lead, who asks the owner when it is his; a question the owner was asked serves as well
function askedArg(ctx) {
  const q = ctx.resolve(ctx.args.get('asked'), ['question']);
  if (q.to === 'outside') throw new Refusal(`Q${q.no} is to ${askedTo(q)}, not to the lead or the owner; nothing is recorded`, ctx.retry('--asked <Q>', { drop: ['asked'] }));
  return q;
}

// a lead on a wait that names an open question to the owner about one of its cards says it is about the product: it stays his
function leavesWithOwner(b, lead, made) {
  return lead.situation === 'wait' && lead.key?.startsWith('unheld:') && made?.kind_ === 'question' && made.to === 'owner' && !made.answer && waitCards(lead).some((id) => made.blocks.includes(id) || made.card === id);
}

// a card whose full run is the only thing it waits for is brought by the CI run of the commit that holds its landing, in progress or done: any other open item keeps the call waiting
function fullRunBrought(ctx, b, w) {
  if (!b.config.check('full')?.ci) return false;
  const cards = waitIds(w).map((id) => b.cards.get(id)).filter(Boolean);
  const brought = cards.some((c) => !!c.landed?.commit && ciRunBrings(ctx, c.repo ?? null, c.landed.commit));
  return brought && cards.every((c) => {
    const st = b.cardStatus(c);
    const open = st.items.filter((x) => !x.ok);
    return st.reviewOk && open.length > 0 && open.every((x) => x.type === 'criterion' && x.c.by === 'run' && x.detail?.check === 'full');
  });
}

// what --made accepts as holding the thing, and nothing else: a question or a batch written since the call opened, or an open card one of its cards waits on
function holdHow(ctx, lead) {
  const b = ctx.board();
  const waiting = waitCards(lead).map((id) => b.cards.get(id)).filter(Boolean);
  const ids = waiting.map((c) => c.id);
  const on = [...new Map(waiting.flatMap((c) => b.openWaits(c)).filter((c) => holds(b, c, ids)).map((c) => [c.id, c])).values()];
  const since = 'Or close with --made <Q|B|card>: a question you asked or a batch you started since it opened, that holds it';
  if (on.length) return `${since}, or card ${on.map((c) => c.no).join(' or ')}, which ${waiting.length > 1 ? 'they wait' : 'it waits'} on`;
  if (!waiting.length) return since;
  return `${since}; when another open card holds it, make ${waiting.length > 1 ? 'the card' : 'it'} wait on that card, ${ctx.cmd(`edit ${waiting[0].no} --after <that card>`)}, then close with --made <that card>`;
}

// a call closes once its thing moved or something named holds it: an open question to the owner, or another open batch or card
function refuseUnmoved(ctx, lead, made) {
  const b = ctx.board();
  const held = (ids) => leavesWithOwner(b, lead, made) || holds(b, made, ids) || b.questionsOpen().some((q) => q.lead === lead.id);
  const refuse = (what, move) => {
    throw new Refusal(`L${lead.no} cannot close yet: ${what}; nothing is recorded`, move);
  };
  const moves = () => `. What would move it: ${leadSituation(ctx, lead).moves.join(' | ')}. ${holdHow(ctx, lead)}`;
  if (lead.situation === 'stuck') {
    const q = b.questions.get(lead.ref);
    if (stuckWaits(b, q)) refuse(`Q${q.no}, the question it was raised for, is open, and its worker waits for the answer`, ctx.cmd(`answer Q${q.no} "…"`));
  } else if (lead.situation === 'wait') {
    const w = unheldWaits(ctx).find((x) => x.key === lead.key);
    if (w && !mayStay(w) && !held(waitIds(w)) && !fullRunBrought(ctx, b, w)) refuse(`${w.what}, as when it was raised${moves()}`, w.move);
  } else if (lead.situation === 'escalated') {
    const x = b.batches.get(lead.ref);
    if (escalates(b, x) && !x.takeovers.some((t) => t.n > lead.n) && !held([x.id, ...x.cards])) refuse(`B${x.no} stands where it was${moves()}`, ctx.cmd(`takeover B${x.no} --why "…"`));
  } else if (lead.situation === 'shape') {
    const cards = toShape(b).filter((c) => c.n < lead.n);
    if (cards.length && !held(cards.map((c) => c.id))) refuse(`card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')} still ${cards.length > 1 ? 'have' : 'has'} no criterion${moves()}`, ctx.cmd(`edit ${cards[0].no} --c "…"`));
  } else if (settles(lead.situation) && lead.situation !== 'tick') {
    const t = unsettled(ctx, lead, made);
    if (t) refuse(`${t.line}${moves()}`, t.kind === 'stalled' ? ctx.cmd(t.review.kind === 'batch' ? `review ${b.label(t.review.batch)}` : 'review --debt') : thingAsk(ctx, t));
  }
}

const MADE_KINDS = ['decision', 'question', 'card', 'batch', 'review'];

function blocksWait(b, lead, ent) {
  return waitCards(lead).some((id) => b.cards.has(id) && b.openWaits(b.cards.get(id)).some((a) => a.id === ent.id));
}

function madeRecord(ctx, lead, token) {
  const ent = ctx.resolve(String(token ?? ''), MADE_KINDS);
  const b = ctx.board();
  const written = (ent.kind_ === 'question' && b.takeable(ent) && leavesWithOwner(b, lead, ent)) || b.events.some((e) => e.n > lead.n && e.do !== 'lead.close' && mentions(e, ent.id));
  const holdsWait = lead.situation === 'wait' && ent.kind_ === 'card' && holds(b, ent, waitCards(lead)) && blocksWait(b, lead, ent);
  if (!written && !holdsWait && !(ent.kind_ === 'card' && movedSince(b, lead, ent))) {
    throw new Refusal(`${b.label(ent)} was not written or changed since L${lead.no} opened: --made names the record this call made, a decision, a question, a card change, a landing or a review it gave a fresh reviewer; nothing is recorded`, ctx.retry('--made <D|Q|card|B|V>', { drop: ['made'] }));
  }
  return ent;
}

// a card this call changed is its change; any other card it names holds the outcome, whoever changed it. Only a write stamped with this call's agent counts as its change.
function unchangedHere(b, lead, ent) {
  if (ent.kind_ !== 'card') return false;
  return !b.events.some((e) => e.n > lead.n && e.do !== 'lead.close' && e.agent && mentions(e, ent.id) && callOfMark(b, e.agent) === lead.id);
}

// no record names a card whose probe turned green on its own, so the column it is in is what shows the move
function movedSince(b, lead, card) {
  const then = fold(b.events.filter((e) => e.n <= lead.n));
  const was = then.cards.get(card.id);
  return !!was && then.column(was) !== b.column(card);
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
  printStats(ctx, stats(ctx));
  fs.rmSync(ctx.rec, { recursive: true, force: true });
  ctx.out(`closed: ${ctx.rec} removed`);
}

export function cmdDoctor(ctx) {
  const b = ctx.board();
  const lines = [];
  lines.push(`node ${process.versions.node}${Number(process.versions.node.split('.')[0]) < 20 ? ' (too old: 20 or newer)' : ''} · git ${gitVersion() ?? 'missing'}`);
  lines.push(`record ${ctx.rec} · ${b.mode} · writer ${writerId(ctx.root)} · loop ${b.loop}`);
  const repoDir = ctx.repoDir(null, { quiet: true });
  if (repoDir) {
    let tc = null;
    try { tc = ctx.targetCheckout(null); } catch {}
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
      const ours = (w.branch && branches.has(w.branch) && w.branch !== b.branchOf(null)) || path.basename(w.path).startsWith(`${b.loop}-`) || (!samePath(w.path, repoDir) && samePath(readRootPointer(w.path) ?? '', ctx.root));
      if (ours && !live) lines.push(`worktree of no open batch: ${w.path}${w.branch ? ` (${w.branch})` : ''}`);
    }
  }
  const server = readJson(ctx.local('server.json'), null);
  if (server && !pidAlive(server.pid)) lines.push(`a server is recorded as running (pid ${server.pid}) but its process is gone`);
  for (const a of b.agents.values()) if (a.state === 'running' && !pidAlive(a.pid)) lines.push(`A${a.no} is recorded as running but its process is gone`);
  for (const r of b.runs.values()) if (r.state === 'running' && !pidAlive(r.pid)) lines.push(`R${r.no} is recorded as running but its process is gone`);
  for (const c of b.cards.values()) if (twoCarriers(b, c)) lines.push(`${twoCarriersText(b, c)}: one of them lets it go (${ctx.cmd(`carry ${c.no} --off --why "…"`)} or ${ctx.cmd(`cancel B${twoCarriers(b, c).batch.no} --why "…"`)})`);
  if (ctx.json) return { lines };
  lines.forEach((l) => ctx.out(l));
}

export function cmdStop(ctx) {
  if (!ctx.args.pos.length) return ctx.args.bool('hard') ? hardStop(ctx) : softStop(ctx);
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

export function cmdPause(ctx) {
  return ctx.args.bool('soft') ? softStop(ctx) : hardStop(ctx);
}

function agentWhere(b, a) {
  const x = b.batches.get(a.ref) ?? b.reviews.get(a.ref);
  return `${b.label(a)} (${a.role}${a.ref ? ` on ${b.label(a.ref)}` : ''}${x?.worktree ? `, in ${x.worktree}` : ''})`;
}

// The stop is written before any agent is asked or stopped, so the engine starts nothing in their place; each agent's checkout and work stay as they are.
// A soft stop asks each agent to end at its next safe point and lets it; its end then uses up no attempt.
function softStop(ctx) {
  ctx.requireConsole('stopping the board');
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
export function cmdResume(ctx) {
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
