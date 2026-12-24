import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from './spawns.mjs';
import { carriedFiles, spentFiles, sharedFile, holdsFile } from './carried.mjs';
import { git as plainGit, remoteGit as plainRemoteGit, topLevel, revParse, isAncestor } from './git.mjs';
import { PLAIN_C, atTheDoor, codeRepository, gist, pickRemote, quoted } from './carrier.mjs';
import { isPresent, presentKeeper } from './trial.mjs';
import { keptIn, writerId, sharedEventsDir, ownEventNames, joinEvents, joinTexts, linesOf, takeShared, sharedLoop, localDir, loopFile, askFirst, lookThere, takeHeard, withRecordLock } from './store.mjs';
import { asideLines, renumberedText } from './heard.mjs';
import { REC } from './root.mjs';
import { SCRIPT } from './context.mjs';
import { renumber, giveNumbers, handNumbers, handedText, markClone } from './cmd-board.mjs';
import { tidyLandedElsewhere } from './batches.mjs';
import { obeyBoardStop } from './halting.mjs';
import { machineName } from './machine.mjs';
import { carriesRecord } from './ownfolder.mjs';
import { Refusal, readJson, writeJson, nowIso, plural, short, ensureDir, dirLock, randomBase36, sleepSync, processCache } from './util.mjs';
import { realMs } from './clock.mjs';
import { noteWriter } from './copies.mjs';

const TRIES = 5;
// a page gives up on an answer after 30 seconds, so the tool has to say before that what became of it
const SAY_WAITS = 20_000;
const LOCK_WAIT_MS = 10 * 60 * 1000;
const git = (cwd, args, opts = {}) => plainGit(cwd, args, { ...opts, env: PLAIN_C });
const WITHIN = 'MINIONS_SYNC_WITHIN';
const BACKSTOP_MS = 15000;

function remoteGit(b, cwd, args, deadline, more = {}) {
  const env = { ...PLAIN_C, ...more };
  if (!deadline) return plainRemoteGit(b, cwd, args, { env });
  const left = deadline.at - realMs();
  if (left <= 0) throw new Stop(deadline.why);
  const secs = b.config.get('remote.timeout');
  const own = secs > 0 ? secs * 1000 : Infinity;
  const r = plainGit(cwd, args, { env, allowFail: true, timeout: Math.min(own, left) });
  if (r.timedOut && left < own) throw new Stop(deadline.why);
  return r;
}

function deadlineOf(env, start = realMs()) {
  const secs = Number(env[WITHIN]);
  return secs > 0 ? { at: start + secs * 1000, why: stoppedWhy(secs) } : null;
}

// a sync the owner or the console starts ends within sync.timeout too, however many calls to the remote it makes and however long each may wait
function ownDeadline(secs, start = realMs()) {
  return secs > 0 ? { at: start + secs * 1000, why: stoppedWhy(secs) } : null;
}

const stoppedWhy = (secs) => `the sync gave no answer within ${secs} s and was stopped`;

export function isSharedRecord(root) {
  try {
    return fs.readFileSync(path.join(root, REC, '.gitignore'), 'utf8').split(/\r?\n/).includes('local/');
  } catch {
    return false;
  }
}

// nobody reads what a sync run this way prints
export const BACKGROUND = 'MINIONS_BACKGROUND';

export function syncInBackground(root, env = process.env, { limit = 0 } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    let cut = false;
    const secs = Math.max(1, Math.round(limit / 1000));
    const group = process.platform !== 'win32';
    try {
      child = spawn(process.execPath, [SCRIPT, 'sync', '--root', root], { cwd: root, env: { ...env, GIT_TERMINAL_PROMPT: '0', [BACKGROUND]: '1', ...(limit > 0 ? { [WITHIN]: String(secs) } : {}) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: group });
    } catch (e) {
      resolve({ code: null, out: e.message });
      return;
    }
    const timer = limit > 0 ? setTimeout(() => {
      cut = true;
      try {
        if (group) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {}
    }, secs * 1000 + BACKSTOP_MS) : null;
    const done = (r) => {
      if (timer) clearTimeout(timer);
      if (cut) markUnsynced(root, stoppedWhy(secs));
      resolve({ ...r, cut });
    };
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', (e) => done({ code: null, out: e.message }));
    child.on('close', (code) => done({ code, out }));
  });
}

function markUnsynced(root, why) {
  const file = localDir(root, 'sync.json');
  const prev = readJson(file, {});
  const at = nowIso();
  writeJson(file, { at, since: prev.since ?? at, seen: seenAt(prev), why, file: null });
}

export class Stop extends Error {
  constructor(why, file = null) {
    super(why);
    this.file = file;
  }
}

const recordLine = (loop) => `minions-record/${loop}`;

// the last moment this computer really saw the shared record: a sync that failed keeps the moment of the one before it that did not
const seenAt = (s) => (s?.since ? s.seen : s?.at) ?? null;

export const lastSeen = (ctx) => seenAt(readJson(ctx.local('sync.json'), null));

export function syncState(ctx) {
  const s = readJson(ctx.local('sync.json'), null);
  return s && s.since ? { since: s.since, why: s.why, file: s.file ?? null, at: s.at } : null;
}

export function unsyncedLine(ctx) {
  const s = syncState(ctx);
  return s ? `record unsynced since ${s.since}: ${s.why}` : null;
}

const SHARE = 'share --words "<the owner\'s exact words>"';

export function localText(ctx) {
  const home = codeHome(ctx);
  if (home) return `the record is local: it is kept on this machine alone, so no other machine sees this board and it is lost with this folder · it stays local, because it sits in ${home}, and a repository the board works on never carries its record`;
  return `the record is local: it is kept on this machine alone, so no other machine sees this board and it is lost with this folder · to share it, keeping every card and number: ${ctx.cmd(SHARE)}`;
}

// What the record's standing on this machine is: local, never synced, or with record commits the remote does not hold.
// The moves are the tool's arguments, or a command of its own under raw.
function recordStanding(ctx) {
  const b = ctx.board();
  // A record an earlier version started reads as it did, so it shows no standing line.
  if (!b.init?.standing) return null;
  if (b.mode !== 'shared') {
    const home = codeHome(ctx);
    if (home) return { kind: 'local', ahead: 0, text: `local, on this machine alone: it sits in ${home}, which never carries its record`, moves: [] };
    return { kind: 'local', ahead: 0, text: 'local, on this machine alone: no other machine sees this board', moves: [SHARE] };
  }
  const loop = b.loop ?? sharedLoop(ctx.root);
  const top = loop ? topLevel(ctx.root) : null;
  if (!top) return { kind: 'loose', ahead: 0, text: 'shared, but its folder is in no git repository, so nothing carries it', moves: ['sync'] };
  const remote = pickRemote(top);
  if (!remote) return { kind: 'loose', ahead: 0, text: `shared, but ${top} has no remote to carry it`, moves: [], raw: `git -C ${quoted(top)} remote add origin <address>` };
  if (isPresent(ctx.root)) return standingThere(ctx, remote);
  const line = recordLine(loop);
  const mine = revParse(top, `refs/${line}`);
  const theirs = revParse(top, `refs/remotes/${remote}/${line}`);
  const push = b.config.get('sync.push') ? [] : ['set sync.push true --words "<the owner\'s exact words>"'];
  if (!mine) return { kind: 'unsynced', ahead: 0, text: `shared, never synced on this machine: ${remote} holds nothing of what was written here`, moves: ['sync', ...push] };
  const ahead = theirs ? count(top, `${theirs}..${mine}`) : count(top, mine);
  if (!ahead) return { kind: 'shared', ahead: 0, text: `shared through ${remote}: no record commit waits to be pushed`, moves: ['sync'] };
  return { kind: 'unpushed', ahead, text: `shared, with ${plural(ahead, 'record commit')} not pushed to ${remote}: other machines do not see ${ahead === 1 ? 'it' : 'them'}`, moves: push.length ? push : ['sync'] };
}

function standingThere(ctx, remote) {
  const waits = presentKeeper(ctx.root).waiting(ctx.root);
  if (!waits) return { kind: 'shared', ahead: 0, text: `shared through ${remote}: every act is there`, moves: ['sync'] };
  return { kind: 'unpushed', ahead: waits, text: `shared, with ${plural(waits, 'act')} that ${waits === 1 ? 'waits' : 'wait'} on this machine for ${remote}: other machines do not see ${waits === 1 ? 'it' : 'them'}`, moves: ['sync'] };
}

const movesText = (s, as) => s.raw ?? s.moves.map(as).join(', then ');

export function recordHealth(ctx) {
  const s = recordStanding(ctx);
  if (!s) return null;
  const level = s.kind === 'shared' ? 'ok' : s.kind === 'local' ? 'plain' : 'warn';
  const still = !s.raw && !s.moves.length;
  return { value: s.ahead, kind: s.kind, level, label: 'record', text: s.text, move: s.kind === 'shared' || still ? null : movesText(s, (m) => `minions ${m}`), detail: '', cmd: still ? ctx.cmd('health record') : movesText(s, (m) => ctx.cmd(m)) };
}

export function cmdShare(ctx) {
  ctx.requireOwner('share');
  const b = ctx.board();
  if (b.mode === 'shared') throw new Refusal('the record is shared already; nothing is written', ctx.cmd('sync'));
  if (!b.init) throw new Refusal(`the record at ${ctx.rec} holds no start of a board; nothing is written`, ctx.cmd('next'));
  const top = topLevel(ctx.root);
  if (!top) throw new Refusal(`the record at ${ctx.rec} is in no git repository, and a shared record travels through the repository its folder is in; nothing is written`, `do: move the board's folder into a repository the board does not work on, such as a workspace, then ${ctx.cmd(SHARE)}`);
  const worked = codeRepository(ctx.root, top);
  if (worked) throw new Refusal(`the record sits in ${top}, ${worked}, and a repository the board works on never carries its record; nothing is written`, `do: keep the board local, or move its folder into a repository the board does not work on, such as a workspace, then ${ctx.cmd(SHARE)}`);
  const remote = pickRemote(top);
  if (!remote) throw new Refusal(`${top} has no remote to carry the record through; nothing is written`, `do: git -C ${quoted(top)} remote add origin <address>, then ${ctx.cmd(SHARE)}`);
  const loop = b.loop ?? randomBase36(6);
  ctx.append([{ do: 'share', loop }]);
  const itself = isPresent(ctx.root);
  fs.writeFileSync(path.join(ctx.rec, '.gitignore'), `local/\n/${keptIn(ctx.root)}/\n`);
  fs.writeFileSync(loopFile(ctx.root), loop + '\n');
  const nb = ctx.board();
  const counts = Object.entries({ card: nb.cards.size, batch: nb.batches.size, decision: nb.decisions.size }).map(([k, v]) => plural(v, k, k === 'batch' ? 'batches' : undefined)).join(', ');
  ctx.out(`record at ${ctx.rec} is shared now · loop ${loop} · it keeps all ${plural(nb.actCount, 'event')} and every number (${counts})`);
  if (itself) {
    ctx.out(sendsItself(ctx, top, lookThere(ctx.root)));
    if (ctx.json) return { loop, remote, line: lineThere(ctx), events: nb.actCount };
    return ctx.next(`commit ${ctx.rec} in ${top} and push it, so that another clone of ${top} finds the board`);
  }
  ctx.out(`it travels through ${top} on the line ${recordLine(loop)} of ${remote}: commit ${ctx.rec} there once, allow the push (${ctx.cmd('set sync.push true --words "…"')}) and run ${ctx.cmd('sync')}`);
  if (ctx.json) return { loop, remote, line: recordLine(loop), events: nb.actCount };
  ctx.next(ctx.cmd('sync'));
}

// where a shared record travels: the repository that carries it, its remote and the board's line there; a refusal says what is missing
function carrierOf(ctx) {
  const b = ctx.board();
  const loop = b.loop ?? sharedLoop(ctx.root);
  if (b.init ? b.mode !== 'shared' : !loop) throw new Refusal('the record is local: only a shared record travels through git', `do: share it, keeping every card and number: ${ctx.cmd(SHARE)}`);
  const top = topLevel(ctx.root);
  if (!top) throw new Refusal(`the record at ${ctx.rec} is in no git repository`, `do: put its folder in a repository, then ${ctx.cmd('sync')}`);
  if (!loop) throw new Refusal(`the record at ${ctx.rec} holds no start of a board`, `do: pull the commit that holds its folder, then ${ctx.cmd('sync')}`);
  if (isPresent(ctx.root) && !sharedLoop(ctx.root)) fs.writeFileSync(loopFile(ctx.root), loop + '\n');
  const worked = codeRepository(ctx.root, top);
  if (worked) throw new Refusal(`the record is not synced: it sits in ${top}, ${worked}, and a repository the board works on never carries its record`, `do: start the shared board in a folder of a repository the board does not work on, such as a workspace, and point it at the code with ${ctx.cmd('repo add <name> <folder>')}`);
  const remote = pickRemote(top);
  if (!remote) throw new Refusal(`${top} has no remote to carry the record through`, `do: git -C ${quoted(top)} remote add origin <address>, then ${ctx.cmd('sync')}`);
  if (!isPresent(ctx.root) && !carriesRecord(top, ctx.rec)) throw new Refusal(`the record is not synced: ${top} holds no commit of the record folder ${ctx.rec}, so it may be a repository the board works on, and a repository the board works on never carries its record`, `do: if ${top} is a workspace and no code repository, commit ${ctx.rec} there once, then ${ctx.cmd('sync')}; otherwise start the shared board in a workspace and point it at the code with ${ctx.cmd('repo add <name> <folder>')}`);
  return { top, remote, line: isPresent(ctx.root) ? lineThere(ctx) : recordLine(loop), loop };
}

export function underSyncLock(ctx, act) {
  const deadline = deadlineOf(ctx.env) ?? ownDeadline(ctx.board().config.get('sync.timeout'));
  const release = dirLock(localDir(ctx.root, 'sync.lock'), { waitMs: deadline ? Math.max(0, Math.min(LOCK_WAIT_MS, deadline.at - realMs())) : LOCK_WAIT_MS, staleMs: null, pidCheck: true });
  try {
    return act(deadline);
  } finally {
    release();
  }
}

export function cmdSync(ctx) {
  const { top, remote, loop } = carrierOf(ctx);
  const said = underSyncLock(ctx, (deadline) => (isPresent(ctx.root) ? syncThere(ctx, top, remote, deadline) : syncLocked(ctx, top, remote, loop, deadline)));
  ctx.invalidate();
  for (const line of obeyBoardStop(ctx)) ctx.out(line);
  return said;
}

// A board of the new form is a repository of its own, whose branch on the remote every act goes to when it is made: sharing the board is the leave for that.
const lineThere = (ctx) => presentKeeper(ctx.root).branch(ctx.root);

// what a board that was just shared says of the first time its record is sent
export function sendsItself(ctx, top, said) {
  const line = lineThere(ctx);
  const sent = said?.tip && !said.away ? `it is on the branch ${line} of ${said.remote} now` : `it waits on this machine for the branch ${line}: ${whyThere(said)}`;
  return `${sent}, and every act goes there when it is made, through ${top}: the owner's words that shared the board are the leave for that`;
}

const whyThere = (said) => said.away ?? said.hostRefused ?? said.byHand ?? said.gaveUp ?? said.words ?? 'the branch there was moved back or written anew';

const AWAY_REST = 60000;
const lookedFirst = processCache();
// Whoever goes by what stands now looks first at the place where the machines of a shared board of the new form meet: after a break of any length the record here may
// name what others have ended since. Nothing happens on any other board, or when this process looked less than `every` ago; a place that is away is left alone longer.
export function lookFirst(root, every) {
  if (!isPresent(root) || !isSharedRecord(root)) return;
  const last = lookedFirst.get(root);
  if (last && realMs() - last.at < (last.away ? Math.max(every, AWAY_REST) : every)) return;
  let away;
  try {
    away = !!lookThere(root)?.away;
  } catch (e) {
    markUnsynced(root, e.git ? `git failed: ${gist(e.git.err || e.git.out)}` : e.message);
    away = true;
  }
  lookedFirst.set(root, { at: realMs(), away });
}

function syncThere(ctx, top, remote, deadline) {
  const waited = presentKeeper(ctx.root).waiting(ctx.root);
  const within = deadline && Math.max(1000, deadline.at - realMs());
  let said;
  try {
    said = lookThere(ctx.root, within ? { longest: within, limit: within } : undefined);
  } catch (e) {
    if (e instanceof Refusal) throw e;
    const why = e.git ? `git failed: ${gist(e.git.err || e.git.out)}` : e.message;
    markUnsynced(ctx.root, why);
    throw new Refusal(`sync stopped: ${why}`, `do: settle what git says, then ${ctx.cmd('sync')}`);
  }
  takeHeard(ctx.root);
  ctx.invalidate();
  if (said.tip === undefined || said.away) {
    const waits = waited ? `; ${plural(waited, 'act')} ${waited === 1 ? 'waits' : 'wait'} on this machine` : '';
    if (said.away && deadline && realMs() >= deadline.at) {
      markUnsynced(ctx.root, deadline.why);
      throw new Refusal(`sync stopped: ${deadline.why}; the working copy of ${top} is untouched${waits}`, `do: see that ${remote} answers, then ${ctx.cmd('sync')}`);
    }
    throw new Refusal(`sync stopped: ${whyThere(said)}${waits}`, `do: settle what stands in the way, then ${ctx.cmd('sync')}`);
  }
  if (said.tip === null) throw new Refusal(`sync stopped: ${remote} holds no ${lineThere(ctx)} yet: the clone that started the board has to send it`, `do: run ${ctx.m} sync there, then ${ctx.cmd('sync')} here`);
  const aside = said.aside ?? [];
  const took = said.took();
  const sent = waited - aside.reduce((sum, { lines }) => sum + lines.length, 0);
  const tidied = tidyLandedElsewhere(ctx);
  const parts = [took ? `took in ${plural(took, 'act')} from ${remote}` : `nothing new from ${remote}`, sent ? `sent ${plural(sent, 'act')}` : 'nothing waited here'];
  ctx.out(`sync: ${parts.join(' · ')}`);
  if (said.madeAgain) ctx.out(`the branch ${lineThere(ctx)} was gone from ${remote} and is made again from the newest state this machine had seen`);
  if (said.renumbered.length) ctx.out(`renumbered: ${renumberedText(said.renumbered)}`);
  if (aside.length) for (const l of asideLines(ctx)) ctx.out(l);
  for (const l of tidied) ctx.out(l);
  if (ctx.json) return { line: lineThere(ctx), took, sent, renumbered: said.renumbered, aside: aside.map(({ lines, why }) => ({ acts: lines.map(({ act }) => act), why })), tidied, tip: said.tip };
}

// An act that `draft` makes on the newest state of such a board, whole at the place or nowhere; it answers as writeAtRemote does
function writeThere(ctx, draft, began) {
  const keeper = presentKeeper(ctx.root);
  const once = { once: true, onNewest: true, longest: SAY_WAITS, limit: SAY_WAITS };
  try {
    askFirst(ctx.root, { ...once, fresh: true });
    const written = withRecordLock(ctx.root, () => keeper.append(ctx.root, machineName(ctx.env), () => {
      ctx.invalidate();
      const events = draft();
      if (events.length) began();
      return events;
    }, once));
    ctx.invalidate();
    if (!written.length) return { came: 'nothing' };
    noteWriter(ctx.root);
    ctx.wrote = true;
    return { came: 'written' };
  } catch (e) {
    ctx.invalidate();
    if (!['away', 'stopped', 'unsure'].includes(e.came)) throw e;
    return { came: e.came, why: e.why };
  }
}

// brings the remote's line into this repository; what the clone holds of the record is not touched
export function bringLine(ctx, top, remote, line, deadline) {
  const theirs = `refs/remotes/${remote}/${line}`;
  const has = remoteGit(ctx.board(), top, ['ls-remote', '--exit-code', remote, `refs/heads/${line}`], deadline);
  if (has.code === 2) git(top, ['update-ref', '-d', theirs], { allowFail: true });
  else if (!has.ok) throw new Stop(`fetching ${line} from ${remote} failed: ${gist(has.err)}`);
  else {
    const f = remoteGit(ctx.board(), top, ['fetch', '-q', '--no-write-fetch-head', remote, `+refs/heads/${line}:${theirs}`], deadline);
    if (!f.ok) throw new Stop(`fetching ${line} from ${remote} failed: ${gist(f.err)}`);
  }
}

function syncLocked(ctx, top, remote, loop, deadline) {
  const line = recordLine(loop);
  const mine = `refs/${line}`;
  const theirs = `refs/remotes/${remote}/${line}`;
  const writer = writerId(ctx.root);
  const prev = readJson(ctx.local('sync.json'), {});
  let committed = 0;
  let took = 0;
  let renumbered = [];
  let numbered = [];
  let tidied = [];
  let handed = null;
  let waiting = null;
  let pushed = false;
  try {
    for (let tries = 1; ; tries++) {
      bringLine(ctx, top, remote, line, deadline);
      const R = revParse(top, theirs);
      const L = revParse(top, mine);
      if (!R && !L && !ctx.board().init) throw new Stop(`${remote} holds no ${line} yet: the clone that started the board has to push it`);
      if (R && R !== L && !(L && isAncestor(top, R, L))) took += count(top, L ? `${L}..${R}` : R);
      if (advance(ctx, top, mine, [L, R], writer)) committed++;
      materialize(ctx, top, mine, writer);
      ctx.invalidate();
      markClone(ctx);
      ctx.invalidate();
      tidied = tidied.concat(tidyLandedElsewhere(ctx));
      const re = renumber(ctx, { cards: false });
      const hand = handNumbers(ctx);
      const given = giveNumbers(ctx);
      if (hand) handed = hand;
      if (re.length || given.length || hand) {
        renumbered = renumbered.concat(re);
        numbered = numbered.concat(given);
      }
      ctx.invalidate();
      if (advance(ctx, top, mine, [revParse(top, mine)], writer, { prune: true })) committed++;
      const ahead = R ? count(top, `${R}..${mine}`) : revParse(top, mine) ? count(top, mine) : 0;
      if (!ahead) break;
      ctx.invalidate();
      if (!ctx.board().config.get('sync.push')) {
        waiting = `${plural(ahead, 'record commit')} on ${line} wait${ahead === 1 ? 's' : ''} to be pushed to ${remote}: pushing the record is the owner's (${ctx.cmd('set sync.push true --words "…"')})`;
        break;
      }
      const p = remoteGit(ctx.board(), top, ['push', '--porcelain', remote, `${mine}:refs/heads/${line}`], deadline);
      if (p.ok) {
        git(top, ['update-ref', theirs, revParse(top, mine)]);
        pushed = true;
        break;
      }
      const now = remoteGit(ctx.board(), top, ['ls-remote', remote, `refs/heads/${line}`], deadline);
      const lost = now.ok && (now.out.split(/\s/)[0] || null) !== R;
      if (!lost) throw new Stop(`pushing ${line} to ${remote} failed: ${gist(p.err || p.out)}`);
      if (tries >= TRIES) throw new Stop(`another clone pushed ${line} first ${TRIES} times in a row`);
    }
  } catch (caught) {
    const e = caught instanceof Stop ? caught : new Stop(caught?.git ? `git failed: ${gist(caught.git.err || caught.git.out)}` : String(caught?.message ?? caught));
    const at = nowIso();
    writeJson(ctx.local('sync.json'), { at, since: prev.since ?? at, seen: seenAt(prev), why: e.message, file: e.file ?? null });
    if (!(caught instanceof Stop) && !caught?.git) throw caught;
    const late = !!deadline && e.message === deadline.why;
    throw new Refusal(`sync stopped: ${e.message}; the working copy of ${top} is untouched`, e.file ? `do: say which clone writes ${e.file}: two clones of the record share one writer id; then ${ctx.cmd('sync')}` : late ? `do: see that ${remote} answers (git -C ${quoted(top)} ls-remote ${remote}), then ${ctx.cmd('sync')}` : `do: settle what git says, then ${ctx.cmd('sync')}`);
  }

  writeJson(ctx.local('sync.json'), { at: nowIso() });
  const tip = short(revParse(top, mine));
  const parts = [committed ? `record committed on ${line} at ${tip}` : 'nothing new in the record'];
  parts.push(took ? `took in ${plural(took, 'commit')} from ${remote}` : `nothing new from ${remote}`);
  if (pushed) parts.push(`pushed to ${remote}`);
  else if (!waiting) parts.push(`in step with ${remote}`);
  ctx.out(`sync: ${parts.join(' · ')}`);
  if (renumbered.length) ctx.out(`renumbered: ${renumbered.join(', ')}`);
  if (handed) ctx.out(handedText(handed));
  if (numbered.length) ctx.out(`numbered: ${numbered.join(', ')}`);
  for (const l of tidied) ctx.out(l);
  if (waiting) ctx.out(waiting);
  else if (git(ctx.rec, ['ls-files', '--', 'events'], { allowFail: true }).out) ctx.out(trackedEventsText(ctx, loop));
  if (ctx.json) return { line, committed, took, pushed, waiting, renumbered, numbered, handed, tidied, tip };
}

// Hands the commit over on top of the tip `from` and tells what became of it: 'taken', 'late' when another clone was first, 'refused' when the remote said no
// or lets this clone read and not push, 'away' when nothing was sent and the remote gave no answer, or 'unsure' when it was sent and nobody knows. What git
// says in words differs between hosts, so the tip there tells.
export function handOver(ctx, top, remote, line, from, tip, deadline) {
  const trace = ctx.local('handed-over.trace');
  const ask = (args, env) => {
    try {
      return remoteGit(ctx.board(), top, args, deadline, env);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      return { ok: false, out: '', err: e.message, timedOut: true };
    }
  };
  fs.rmSync(trace, { force: true });
  const p = ask(['push', '--porcelain', remote, `${tip}:refs/heads/${line}`], { GIT_TRACE2_EVENT: trace });
  // git starts this program to send what it has, once the remote let it in
  const sent = fs.existsSync(trace) && fs.readFileSync(trace, 'utf8').includes('pack-objects');
  fs.rmSync(trace, { force: true });
  if (p.ok) return { came: 'taken' };
  const why = `pushing ${line} to ${remote} failed: ${sent ? gist(p.err || p.out) : atTheDoor(p.err || p.out)}`;
  const look = ask(['ls-remote', remote, `refs/heads/${line}`]);
  const there = look.out.split(/\s/)[0] || null;
  if (look.ok && there === tip) return { came: 'taken' };
  if (look.ok && there !== from) return { came: 'late', why, there };
  // a line that starts with ! is the remote's own answer, unless git says there that none came
  if (look.ok && !p.timedOut && (!sent || /^!\t(?!.*\t\[remote failure\])/m.test(p.out))) return { came: 'refused', why };
  return { came: sent ? 'unsure' : 'away', why };
}

const REFUSALS = 3;

// One act that is to stand on the shared record whole or not at all. It is made on the newest record of the remote and handed over there before this clone writes
// a word of it; when another clone was first, it is made anew on what that one wrote. `draft` gives the entries, none when nothing is to be written.
// `began` is called before the first try to hand it over. Returns { came }: 'written', 'nothing', or, with why, 'away', 'stopped' and 'unsure'.
export function writeAtRemote(ctx, draft, { began = () => {} } = {}) {
  const { top, remote, line } = carrierOf(ctx);
  if (isPresent(ctx.root)) return writeThere(ctx, draft, began);
  // no act of this computer comes between the judging of the draft and its write
  return underSyncLock(ctx, (deadline) => withRecordLock(ctx.root, () => {
    const mine = `refs/${line}`;
    const theirs = `refs/remotes/${remote}/${line}`;
    const writer = writerId(ctx.root);
    let sent = null;
    let late = 0;
    let refusals = 0;
    const takeIn = (tips) => {
      advance(ctx, top, mine, tips, writer);
      materialize(ctx, top, mine, writer);
      noteWriter(ctx.root);
      writeJson(ctx.local('sync.json'), { at: nowIso() });
      ctx.wrote = true;
      ctx.invalidate();
      return { came: 'written' };
    };
    const failed = (e, came) => {
      if (!(e instanceof Stop) && !e?.git) throw e;
      return { came, why: e.git ? `git failed: ${gist(e.git.err || e.git.out)}` : e.message };
    };
    for (;;) {
      try {
        bringLine(ctx, top, remote, line, deadline);
      } catch (e) {
        return failed(e, sent ? 'unsure' : 'away');
      }
      const R = revParse(top, theirs);
      if (sent && isAncestor(top, sent, R)) return takeIn([sent, R]);
      sent = null;
      materialize(ctx, top, theirs, writer);
      const prev = readJson(ctx.local('sync.json'), {});
      writeJson(ctx.local('sync.json'), prev.since ? { ...prev, seen: nowIso() } : { at: nowIso() });
      ctx.invalidate();
      const events = draft();
      if (!events.length) return { came: 'nothing' };
      // the look after the last try: the push of that try may have gone in though the tip there was another clone's already
      if (late >= TRIES) return { came: 'away', why: `another clone pushed ${line} first ${TRIES} times in a row` };
      if (!ctx.board().config.get('sync.push')) return { came: 'stopped', why: `pushing the record of this board is not allowed: ${ctx.cmd('set sync.push true --words "…"')}` };
      let tip;
      try {
        ({ tip } = commitOf(ctx, top, [revParse(top, mine), R], writer, { draft: events }));
      } catch (e) {
        return failed(e, 'stopped');
      }
      began();
      const { came, why } = handOver(ctx, top, remote, line, R, tip, deadline);
      if (came === 'taken') {
        git(top, ['update-ref', theirs, tip]);
        return takeIn([tip]);
      }
      if (came === 'away' || came === 'unsure') return { came, why };
      if (came === 'late') {
        late += 1;
        sent = tip;
        continue;
      }
      // a remote says no also while the push of another clone holds the line
      refusals += 1;
      if (refusals >= REFUSALS) return { came: 'stopped', why };
      sleepSync(refusals * 1000);
    }
  }));
}

function trackedEventsText(ctx, loop) {
  return `the repository still tracks this record's events, so they show as modified after a sync · do, once: write ${loop} to ${path.join(ctx.rec, 'loop')}, put the lines local/ and /events/ into ${path.join(ctx.rec, '.gitignore')}, run git -C ${quoted(ctx.rec)} rm -r -q --cached events and commit the folder`;
}

function advance(ctx, top, ref, tips, writer, more) {
  const { tip, made } = commitOf(ctx, top, tips, writer, more);
  const old = revParse(top, ref);
  if (tip && tip !== old) git(top, ['update-ref', ref, tip, ...(old ? [old] : [])]);
  return made;
}

// the commit that joins these tips with what this clone wrote, and with the entries of a draft; it stands on no line yet
function commitOf(ctx, top, tips, writer, { prune = false, draft = [] } = {}) {
  const heads = [...new Set(tips.filter(Boolean))];
  const parents = heads.length === 2 ? (isAncestor(top, heads[0], heads[1]) ? [heads[1]] : isAncestor(top, heads[1], heads[0]) ? [heads[0]] : heads) : heads;
  const files = joined(top, parents);
  // Not only this clone's file: a folder git once tracked holds other writers' files too, and untracking them must lose none.
  for (const name of ownEventNames(ctx.rec)) {
    const p = `events/${name}`;
    const there = files.has(p) ? blob(top, files.get(p)) : '';
    const text = joinEvents(there, ctx.rec, name);
    if (text === null) throw new Stop(`two clones wrote ${p} differently`, p);
    if (text !== there) files.set(p, git(top, ['hash-object', '-w', '--stdin'], { input: text }).out);
  }
  if (draft.length) {
    const p = `events/${writer}.jsonl`;
    files.set(p, git(top, ['hash-object', '-w', '--stdin'], { input: (files.has(p) ? blob(top, files.get(p)) : '') + linesOf(draft) }).out);
  }
  const spent = spentFiles(ctx.board());
  // Only a board folded after the other tips' events were taken in knows enough to take a file off the line.
  if (prune) for (const sha of spent) files.delete(`files/${sha}`);
  for (const { sha, file } of carriedFiles(ctx.root, ctx.board())) {
    const p = `files/${sha}`;
    if (spent.has(sha) || files.has(p) || !holdsFile(file, sha)) continue;
    files.set(p, git(top, ['hash-object', '-w', '--no-filters', '--', file]).out);
  }
  const tree = mkTree(top, files);
  let tip = parents.length === 1 && git(top, ['rev-parse', `${parents[0]}^{tree}`]).out === tree ? parents[0] : null;
  if (!tip && !parents.length && !files.size) return { tip: null, made: false };
  const made = !tip;
  if (made) tip = git(top, ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-F', '-'], { input: `${parents.length > 1 ? 'Join the record' : 'Record'} of ${writer}\n` }).out;
  return { tip, made };
}

function joined(top, tips) {
  const files = new Map();
  for (const tip of tips) {
    for (const row of git(top, ['ls-tree', '-r', tip]).out.split('\n').filter(Boolean)) {
      const [meta, p] = [row.slice(0, row.indexOf('\t')), row.slice(row.indexOf('\t') + 1)];
      const oid = meta.split(' ')[2];
      const had = files.get(p);
      if (!had || had === oid) {
        files.set(p, oid);
        continue;
      }
      const [a, b] = [blob(top, had), blob(top, oid)];
      if (b.startsWith(a)) files.set(p, oid);
      else if (!a.startsWith(b)) {
        // an act handed over whole may reach the remote after its clone wrote on without it: both hold entries of that one clone, and none under one id
        const text = p.startsWith('events/') ? joinTexts(a, b) : null;
        if (text === null) throw new Stop(`two clones wrote ${p} differently`, p);
        files.set(p, git(top, ['hash-object', '-w', '--stdin'], { input: text }).out);
      }
    }
  }
  return files;
}

function mkTree(top, files) {
  const root = {};
  for (const [p, oid] of files) {
    const parts = p.split('/');
    let node = root;
    for (const d of parts.slice(0, -1)) node = node[d] ??= {};
    node[parts[parts.length - 1]] = oid;
  }
  const write = (node) => {
    const rows = Object.entries(node).map(([name, v]) => (typeof v === 'string' ? `100644 blob ${v}\t${name}` : `040000 tree ${write(v)}\t${name}`));
    return git(top, ['mktree'], { input: rows.length ? rows.join('\n') + '\n' : '' }).out;
  };
  return write(root);
}

function materialize(ctx, top, ref, writer) {
  const tip = revParse(top, ref);
  if (!tip) return;
  ensureDir(sharedEventsDir(ctx.root));
  for (const [p, oid] of joined(top, [tip])) {
    const f = p.match(/^files\/([0-9a-f]{64})$/);
    if (f) {
      takeFile(top, oid, sharedFile(ctx.root, f[1]));
      continue;
    }
    const m = p.match(/^events\/([^/]+\.jsonl)$/);
    if (!m) continue;
    takeShared(ctx.root, m[1], blob(top, oid));
  }
}

function takeFile(top, oid, file) {
  if (fs.existsSync(file)) return;
  const r = spawnSync('git', ['cat-file', 'blob', oid], { cwd: top, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) return;
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, r.stdout);
  fs.renameSync(tmp, file);
}

function blob(top, oid) {
  return git(top, ['cat-file', 'blob', oid], { raw: true }).out;
}

function codeHome(ctx) {
  const top = topLevel(ctx.root);
  if (!top) return null;
  const worked = codeRepository(ctx.root, top);
  return worked ? `${top}, ${worked}` : null;
}

function count(top, range) {
  return Number(git(top, ['rev-list', '--count', range], { allowFail: true }).out || 0);
}
