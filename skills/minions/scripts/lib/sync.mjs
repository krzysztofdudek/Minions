import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from './spawns.mjs';
import { carriedFiles, spentFiles, sharedFile, holdsFile } from './carried.mjs';
import { git as plainGit, remoteGit as plainRemoteGit, topLevel, currentBranch, revParse, isAncestor, commonDir } from './git.mjs';
import { isPresent } from './trial.mjs';
import { writerId, sharedEventsDir, ownEventNames, joinEvents, joinTexts, linesOf, takeShared, sharedLoop, localDir, loopFile } from './store.mjs';
import { REC } from './root.mjs';
import { SCRIPT } from './context.mjs';
import { renumber, giveNumbers, handNumbers, handedText, markClone } from './cmd-board.mjs';
import { tidyLandedElsewhere } from './batches.mjs';
import { Refusal, readJson, writeJson, nowIso, plural, short, ensureDir, dirLock, samePath, randomBase36, sleepSync } from './util.mjs';
import { realMs } from './clock.mjs';
import { noteWriter } from './copies.mjs';

const TRIES = 5;
const LOCK_WAIT_MS = 10 * 60 * 1000;
const PLAIN_C = { LC_ALL: 'C', LANG: 'C', LANGUAGE: undefined };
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

export function deadlineOf(env, start = realMs()) {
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

class Stop extends Error {
  constructor(why, file = null) {
    super(why);
    this.file = file;
  }
}

export const recordLine = (loop) => `minions-record/${loop}`;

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
export function recordStanding(ctx) {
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
  const line = recordLine(loop);
  const mine = revParse(top, `refs/${line}`);
  const theirs = revParse(top, `refs/remotes/${remote}/${line}`);
  const push = b.config.get('sync.push') ? [] : ['set sync.push true --words "<the owner\'s exact words>"'];
  if (!mine) return { kind: 'unsynced', ahead: 0, text: `shared, never synced on this machine: ${remote} holds nothing of what was written here`, moves: ['sync', ...push] };
  const ahead = theirs ? count(top, `${theirs}..${mine}`) : count(top, mine);
  if (!ahead) return { kind: 'shared', ahead: 0, text: `shared through ${remote}: no record commit waits to be pushed`, moves: ['sync'] };
  return { kind: 'unpushed', ahead, text: `shared, with ${plural(ahead, 'record commit')} not pushed to ${remote}: other machines do not see ${ahead === 1 ? 'it' : 'them'}`, moves: push.length ? push : ['sync'] };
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
  const worked = workedOn(ctx, top) ?? ownTop(ctx, top);
  if (worked) throw new Refusal(`the record sits in ${top}, ${worked}, and a repository the board works on never carries its record; nothing is written`, `do: keep the board local, or move its folder into a repository the board does not work on, such as a workspace, then ${ctx.cmd(SHARE)}`);
  const remote = pickRemote(top);
  if (!remote) throw new Refusal(`${top} has no remote to carry the record through; nothing is written`, `do: git -C ${quoted(top)} remote add origin <address>, then ${ctx.cmd(SHARE)}`);
  const loop = b.loop ?? randomBase36(6);
  ctx.append([{ do: 'share', loop }]);
  fs.writeFileSync(path.join(ctx.rec, '.gitignore'), 'local/\n/events/\n');
  fs.writeFileSync(loopFile(ctx.root), loop + '\n');
  const nb = ctx.board();
  const counts = Object.entries({ card: nb.cards.size, batch: nb.batches.size, decision: nb.decisions.size }).map(([k, v]) => plural(v, k, k === 'batch' ? 'batches' : undefined)).join(', ');
  ctx.out(`record at ${ctx.rec} is shared now · loop ${loop} · it keeps all ${plural(nb.actCount, 'event')} and every number (${counts})`);
  ctx.out(`it travels through ${top} on the line ${recordLine(loop)} of ${remote}: commit ${ctx.rec} there once, allow the push (${ctx.cmd('set sync.push true --words "…"')}) and run ${ctx.cmd('sync')}`);
  if (ctx.json) return { loop, remote, line: recordLine(loop), events: nb.actCount };
  ctx.next(ctx.cmd('sync'));
}

// where a shared record travels: the repository that carries it, its remote and the board's line there; a refusal says what is missing
function carrierOf(ctx) {
  if (isPresent(ctx.root)) throw new Refusal('this board tries the new form of the record, and nothing carries such a record to another machine yet; nothing is synced', ctx.cmd('next'));
  const b = ctx.board();
  const loop = b.loop ?? sharedLoop(ctx.root);
  if (b.init ? b.mode !== 'shared' : !loop) throw new Refusal('the record is local: only a shared record travels through git', `do: share it, keeping every card and number: ${ctx.cmd(SHARE)}`);
  const top = topLevel(ctx.root);
  if (!top) throw new Refusal(`the record at ${ctx.rec} is in no git repository`, `do: put its folder in a repository, then ${ctx.cmd('sync')}`);
  if (!loop) throw new Refusal(`the record at ${ctx.rec} holds no start of a board`, `do: pull the commit that holds its folder, then ${ctx.cmd('sync')}`);
  const worked = workedOn(ctx, top) ?? ownTop(ctx, top);
  if (worked) throw new Refusal(`the record is not synced: it sits in ${top}, ${worked}, and a repository the board works on never carries its record`, `do: start the shared board in a folder of a repository the board does not work on, such as a workspace, and point it at the code with ${ctx.cmd('repo add <name> <folder>')}`);
  const remote = pickRemote(top);
  if (!remote) throw new Refusal(`${top} has no remote to carry the record through`, `do: git -C ${quoted(top)} remote add origin <address>, then ${ctx.cmd('sync')}`);
  if (!carriesRecord(top, ctx.rec)) throw new Refusal(`the record is not synced: ${top} holds no commit of the record folder ${ctx.rec}, so it may be a repository the board works on, and a repository the board works on never carries its record`, `do: if ${top} is a workspace and no code repository, commit ${ctx.rec} there once, then ${ctx.cmd('sync')}; otherwise start the shared board in a workspace and point it at the code with ${ctx.cmd('repo add <name> <folder>')}`);
  return { top, remote, line: recordLine(loop), loop };
}

function underSyncLock(ctx, act) {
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
  return underSyncLock(ctx, (deadline) => syncLocked(ctx, top, remote, loop, deadline));
}

// brings the remote's line into this repository; what the clone holds of the record is not touched
function bringLine(ctx, top, remote, line, deadline) {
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
function handOver(ctx, top, remote, line, from, tip, deadline) {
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
  if (look.ok && there !== from) return { came: 'late', why };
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
  return underSyncLock(ctx, (deadline) => {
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
  });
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

// why the repository that holds the record is one the board works on: a repository registered to the board
function workedOn(ctx, top) {
  const own = commonDir(top);
  if (!own) return null;
  const repos = readJson(ctx.local('repos.json'), {});
  for (const [name, dir] of Object.entries(repos)) {
    const c = typeof dir === 'string' && fs.existsSync(dir) ? commonDir(dir) : null;
    if (c && samePath(c, own)) return `the repository ${name} the board works on`;
  }
  return null;
}

function ownTop(ctx, top) {
  return samePath(ctx.root, top) ? 'the repository the board\'s cards land in when they name none' : null;
}

function codeHome(ctx) {
  const top = topLevel(ctx.root);
  if (!top) return null;
  const worked = workedOn(ctx, top) ?? ownTop(ctx, top);
  return worked ? `${top}, ${worked}` : null;
}

// A workspace commits the record folder when it starts a shared board; a code repository never does, even when the board's batches land in it.
function carriesRecord(top, rec) {
  return !!git(top, ['ls-files', '--', rec], { allowFail: true }).out;
}

// deliver.remote names a remote of the code repository, which the workspace holding the record may lack, so the record never reads it
function pickRemote(top) {
  const branch = currentBranch(top);
  const up = branch ? git(top, ['config', '--get', `branch.${branch}.remote`], { allowFail: true }).out : '';
  if (up && up !== '.') return up;
  const all = git(top, ['remote'], { allowFail: true }).out.split('\n').filter(Boolean);
  return all.includes('origin') ? 'origin' : all.length === 1 ? all[0] : null;
}

function count(top, range) {
  return Number(git(top, ['rev-list', '--count', range], { allowFail: true }).out || 0);
}

function gist(text) {
  const ls = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return ls.find((l) => /^(fatal|error):/.test(l)) ?? ls.pop() ?? 'no answer';
}

// a host that lets nothing in says why on the line before git's own, which reads the same for every reason
function atTheDoor(text) {
  const ls = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const own = ls.findIndex((l) => l.startsWith('fatal:'));
  return own > 0 ? `${ls[own - 1]} · ${ls[own]}` : gist(text);
}

function quoted(p) {
  return /\s/.test(p) ? `"${p}"` : p;
}
