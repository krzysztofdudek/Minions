import fs from 'node:fs';
import path from 'node:path';
import { spawn } from './spawns.mjs';
import { git as plainGit, remoteGit as plainRemoteGit, topLevel } from './git.mjs';
import { PLAIN_C, atTheDoor, codeRepository, gist, pickRemote, quoted } from './carrier.mjs';
import { appendActs, localDir, askFirst, lookThere, takeHeard, withRecordLock } from './store.mjs';
import { branchOf, waitingOn } from './record/door.mjs';
import { asideLines, renumberedText } from './heard.mjs';
import { REC, loopFile, sharedLoop } from './root.mjs';
import { SCRIPT } from './context.mjs';
import { obeyBoardStop } from './halting.mjs';
import { Refusal, readJson, writeJson, nowIso, plural, dirLock, randomBase36 } from './util.mjs';
import { realMs } from './clock.mjs';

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
  writeJson(file, { at, since: prev.since ?? at, seen: seenAt(prev), why });
}

export class Stop extends Error {}

// the last moment this computer really saw the shared record: a sync that failed keeps the moment of the one before it that did not
const seenAt = (s) => (s?.since ? s.seen : s?.at) ?? null;

export const lastSeen = (ctx) => seenAt(readJson(ctx.local('sync.json'), null));

export function syncState(ctx) {
  const s = readJson(ctx.local('sync.json'), null);
  return s && s.since ? { since: s.since, why: s.why, at: s.at } : null;
}

export function unsyncedLine(ctx) {
  const s = syncState(ctx);
  return s ? `record unsynced since ${s.since}: ${s.why}` : null;
}

// what git leaves out of the folder of a shared board: all but the loop file and these lists
export const SHARED_IGNORES = 'local/\n/record/\n';
const SHARE = 'share --words "<the owner\'s exact words>"';

export function localText(ctx) {
  const home = codeHome(ctx);
  if (home) return `the record is local: it is kept on this machine alone, so no other machine sees this board and it is lost with this folder · it stays local, because it sits in ${home}, and a repository the board works on never carries its record`;
  return `the record is local: it is kept on this machine alone, so no other machine sees this board and it is lost with this folder · to share it, keeping every card and number: ${ctx.cmd(SHARE)}`;
}

// What the record's standing on this machine is: local, or shared with the acts the remote does not hold. The moves are the tool's arguments, or a command of its own under raw.
function recordStanding(ctx) {
  const b = ctx.board();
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
  const waits = waitingOn(ctx.root);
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
  fs.writeFileSync(path.join(ctx.rec, '.gitignore'), SHARED_IGNORES);
  fs.writeFileSync(loopFile(ctx.root), loop + '\n');
  const nb = ctx.board();
  const counts = Object.entries({ card: nb.cards.size, batch: nb.batches.size, decision: nb.decisions.size }).map(([k, v]) => plural(v, k, k === 'batch' ? 'batches' : undefined)).join(', ');
  ctx.out(`record at ${ctx.rec} is shared now · loop ${loop} · it keeps all ${plural(nb.actCount, 'event')} and every number (${counts})`);
  ctx.out(sendsItself(ctx, top, lookThere(ctx.root)));
  if (ctx.json) return { loop, remote, line: branchOf(ctx.root), events: nb.actCount };
  return ctx.next(`commit ${ctx.rec} in ${top} and push it, so that another clone of ${top} finds the board`);
}

// where a shared record travels: the repository that carries it, its remote and the board's line there; a refusal says what is missing
function carrierOf(ctx) {
  const b = ctx.board();
  const loop = b.loop ?? sharedLoop(ctx.root);
  if (b.init ? b.mode !== 'shared' : !loop) throw new Refusal('the record is local: only a shared record travels through git', `do: share it, keeping every card and number: ${ctx.cmd(SHARE)}`);
  const top = topLevel(ctx.root);
  if (!top) throw new Refusal(`the record at ${ctx.rec} is in no git repository`, `do: put its folder in a repository, then ${ctx.cmd('sync')}`);
  if (!loop) throw new Refusal(`the record at ${ctx.rec} holds no start of a board`, `do: pull the commit that holds its folder, then ${ctx.cmd('sync')}`);
  if (!sharedLoop(ctx.root)) fs.writeFileSync(loopFile(ctx.root), loop + '\n');
  const worked = codeRepository(ctx.root, top);
  if (worked) throw new Refusal(`the record is not synced: it sits in ${top}, ${worked}, and a repository the board works on never carries its record`, `do: start the shared board in a folder of a repository the board does not work on, such as a workspace, and point it at the code with ${ctx.cmd('repo add <name> <folder>')}`);
  const remote = pickRemote(top);
  if (!remote) throw new Refusal(`${top} has no remote to carry the record through`, `do: git -C ${quoted(top)} remote add origin <address>, then ${ctx.cmd('sync')}`);
  return { top, remote };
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
  const { top, remote } = carrierOf(ctx);
  const said = underSyncLock(ctx, (deadline) => syncThere(ctx, top, remote, deadline));
  ctx.invalidate();
  for (const line of obeyBoardStop(ctx)) ctx.out(line);
  return said;
}

// what a board that was just shared says of the first time its record is sent
export function sendsItself(ctx, top, said) {
  const line = branchOf(ctx.root);
  const sent = said?.tip && !said.away ? `it is on the branch ${line} of ${said.remote} now` : `it waits on this machine for the branch ${line}: ${whyThere(said)}`;
  return `${sent}, and every act goes there when it is made, through ${top}: the owner's words that shared the board are the leave for that`;
}

const whyThere = (said) => said.away ?? said.hostRefused ?? said.byHand ?? said.gaveUp ?? said.words ?? 'the branch there was moved back or written anew';

function syncThere(ctx, top, remote, deadline) {
  const waited = waitingOn(ctx.root);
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
  if (said.tip === null) throw new Refusal(`sync stopped: ${remote} holds no ${branchOf(ctx.root)} yet: the clone that started the board has to send it`, `do: run ${ctx.m} sync there, then ${ctx.cmd('sync')} here`);
  const aside = said.aside ?? [];
  const took = said.took();
  const sent = waited - aside.reduce((sum, { lines }) => sum + lines.length, 0);
  const parts = [took ? `took in ${plural(took, 'act')} from ${remote}` : `nothing new from ${remote}`, sent ? `sent ${plural(sent, 'act')}` : 'nothing waited here'];
  ctx.out(`sync: ${parts.join(' · ')}`);
  if (said.madeAgain) ctx.out(`the branch ${branchOf(ctx.root)} was gone from ${remote} and is made again from the newest state this machine had seen`);
  if (said.renumbered.length) ctx.out(`renumbered: ${renumberedText(said.renumbered)}`);
  if (aside.length) for (const l of asideLines(ctx)) ctx.out(l);
  if (ctx.json) return { line: branchOf(ctx.root), took, sent, renumbered: said.renumbered, aside: aside.map(({ lines, why }) => ({ acts: lines.map(({ act }) => act), why })), tip: said.tip };
}

// One act that is to stand on the shared record whole or not at all: it is made on the newest state at the remote and handed over there before this clone writes a
// word of it, and when another clone was first, it is made anew on what that one wrote. `draft` gives the entries, none when nothing is to be written.
// `began` is called before the first try to hand it over. Returns { came }: 'written', 'nothing', or, with why, 'away', 'stopped' and 'unsure'.
export function writeAtRemote(ctx, draft, { began = () => {} } = {}) {
  carrierOf(ctx);
  const once = { once: true, onNewest: true, longest: SAY_WAITS, limit: SAY_WAITS };
  try {
    askFirst(ctx.root, { ...once, fresh: true });
    const written = withRecordLock(ctx.root, () => appendActs(ctx.root, ctx.env, () => {
      ctx.invalidate();
      const events = draft();
      if (events.length) began();
      return events;
    }, once));
    ctx.invalidate();
    if (!written.length) return { came: 'nothing' };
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

function codeHome(ctx) {
  const top = topLevel(ctx.root);
  if (!top) return null;
  const worked = codeRepository(ctx.root, top);
  return worked ? `${top}, ${worked}` : null;
}
