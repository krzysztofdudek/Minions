import { agentLogPath, agentText } from './logs.mjs';
import { dropBranch, staysText } from './branches.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { git, worktreeList, dirtyFiles } from './git.mjs';
import { devContainersOf, removeDevContainers, removeDevImages } from './containers.mjs';
import { threadInfo, threadAlive, runThreadInfo, usesWorkflows } from './t3flow.mjs';
import { threadEnd, startedElsewhere } from './runners.mjs';
import { realpath, plural } from './util.mjs';
import { realMs } from './clock.mjs';

// T3 names the checkout of each thread t3-<id>-<id>; only a checkout of that name is T3's to remove
const T3_CHECKOUT = /^t3-[0-9a-f]+-[0-9a-f]+$/;
// a T3 agent's log is a few short lines that end with its thread; a longer log belongs to another runner
const LOG_LIMIT = 256 * 1024;

function finalHere(text) {
  return text.split('\n').some((l) => l.includes('"minions":"checkout"') && /"state":"(removed|none)"/.test(l));
}

function lines(text) {
  return text.split('\n').flatMap((l) => {
    try {
      const o = JSON.parse(l);
      return o && typeof o === 'object' ? [o] : [];
    } catch {
      return [];
    }
  });
}

// the checkout the sweep last saw the agent's thread work in, kept for when T3 no longer has the thread
function seenHere(text) {
  return lines(text).filter((o) => o.minions === 'checkout' && typeof o.path === 'string').pop()?.path ?? null;
}

// the run the T3 workflow waiter printed first: an agent stopped before its run ended has no thread in its log, only this
function runHere(text) {
  return lines(text).find((o) => typeof o.runId === 'string' && o.runId && !o.minions)?.runId ?? null;
}

function writeLine(ctx, a, o) {
  const line = `${JSON.stringify({ minions: 'checkout', agent: `A${a.first}`, ...o, at: new Date(realMs()).toISOString() })}\n`;
  try {
    fs.appendFileSync(agentLogPath(ctx.root, a), line);
  } catch {}
}

// a removal or a checkout that is no more is final; a checkout that stays is noted with its path, for when T3 no longer has its thread
function writeOutcome(ctx, a, r, text) {
  if (r.state === 'removed' || r.state === 'none') writeLine(ctx, a, { state: r.state, ...(r.dir ? { path: r.dir } : {}) });
  else if (r.dir && r.dir !== seenHere(text)) writeLine(ctx, a, { state: 'seen', path: r.dir });
}

// the thread of an ended agent: the one its log names, else the one of the run it was stopped in
function threadOf(ctx, a, text) {
  const named = threadEnd('t3-json', text)?.thread ?? null;
  if (named) return { state: 'found', thread: named };
  const run = usesWorkflows(a.runner) ? runHere(text) : null;
  if (!run) return null;
  return runThreadInfo({ ...process.env, ...ctx.env }, run);
}

function dropEnded(ctx, a, text) {
  const via = threadOf(ctx, a, text);
  if (!via) return null;
  const seen = seenHere(text);
  if (via.state === 'found') return dropT3Checkout(ctx, a, via.thread, seen);
  if (via.state === 'gone' || via.state === 'none') return seen ? dropCheckout(ctx, a, seen) : { state: 'none' };
  return { state: 'unknown' };
}

function dropT3Checkout(ctx, a, threadId, seen = null) {
  const info = threadInfo({ ...process.env, ...ctx.env }, threadId);
  // T3 no longer has the thread, so nothing works in the checkout the sweep last saw it in
  if (info.state === 'gone') return seen ? dropCheckout(ctx, a, seen) : { state: 'none' };
  if (info.state !== 'found') return { state: 'unknown' };
  const wt = info.thread.worktreePath;
  if (threadAlive(info.thread)) return { state: 'alive', dir: wt && fs.existsSync(wt) ? realpath(wt) : null };
  return dropCheckout(ctx, a, wt);
}

// a checkout that an open batch or review names is theirs: they remove it when they end
function dropCheckout(ctx, a, wt) {
  const b = ctx.board();
  const ent = b.batches.get(a.ref) ?? b.reviews.get(a.ref) ?? b.leads.get(a.ref) ?? null;
  const repoDir = ctx.repoDir(ent?.repo ?? null, { quiet: true });
  if (!repoDir) return { state: 'unknown' };
  if (!wt || !T3_CHECKOUT.test(path.basename(wt)) || !fs.existsSync(wt)) return { state: 'none' };
  const list = worktreeList(repoDir);
  if (!list.length) return { state: 'unknown' };
  const dir = realpath(wt);
  // the first entry is the repository's own checkout, which is never removed here
  const linked = list.slice(1).find((w) => w.path === dir);
  if (!linked) return { state: 'none' };
  const branch = linked.branch ?? null;
  if ([...b.openBatches(), ...[...b.batches.values()].filter((x) => b.isFreed(x)), ...b.openReviews()].some((x) => (x.worktree && realpath(x.worktree) === dir) || (branch && x.branch === branch))) return { state: 'held', dir };
  if (ctx.inside(dir)) return { state: 'busy', dir };
  const dirty = dirtyFiles(dir);
  if (dirty.length) return { state: 'stays', dir, reason: `it holds uncommitted changes in ${plural(dirty.length, 'file')}` };
  const head = git(dir, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true }).out;
  if (!head) return { state: 'unknown' };
  // git's --exclude does not apply to --all here, so every other ref is passed by name; the checkout's own branch is left out
  const refs = git(repoDir, ['for-each-ref', '--format=^%(refname)'], { allowFail: true });
  if (!refs.ok) return { state: 'unknown' };
  const others = refs.out.split('\n').filter((x) => x && x !== (branch ? `^refs/heads/${branch}` : null));
  const nowhere = git(repoDir, ['rev-list', '--count', '--stdin'], { input: [head, ...others].join('\n') + '\n', allowFail: true });
  if (!nowhere.ok) return { state: 'stays', dir, reason: 'its commits could not be read' };
  if (Number(nowhere.out) > 0) return { state: 'stays', dir, reason: `it holds ${plural(Number(nowhere.out), 'commit')} that ${Number(nowhere.out) === 1 ? 'exists' : 'exist'} nowhere else` };
  const containers = devContainersOf(wt);
  const r = git(repoDir, ['worktree', 'remove', dir], { allowFail: true });
  if (!r.ok) return { state: 'stays', dir, reason: (r.err || r.out).split('\n')[0] };
  removeDevContainers(containers);
  removeDevImages([wt]);
  const dropped = dropBranch(repoDir, branch, { loop: b.loop, name: `A${a.no}-checkout` });
  return { state: 'removed', dir, branch: dropped.state === 'removed' ? branch : null, stays: staysText(dropped), containers: containers.length };
}

function lineOf(a, r) {
  if (r.state === 'removed') return `the T3 checkout ${r.dir} of A${a.no} is removed${r.branch ? ` with its branch ${r.branch}` : ''}${r.containers ? ' and its dev container' : ''}${r.stays ? `; ${r.stays}` : ''}`;
  if (r.state === 'stays') return `the T3 checkout ${r.dir} of A${a.no} stays: ${r.reason}`;
  return null;
}

export function endedCheckout(ctx, a) {
  // a visit's checkout is the visit's own, and dropVisitCheckout removes it
  if (a.checkout) return null;
  const text = agentText(ctx.root, a, LOG_LIMIT);
  if (finalHere(text)) return null;
  const r = dropEnded(ctx, a, text);
  if (!r) return null;
  writeOutcome(ctx, a, r, text);
  return lineOf(a, r);
}

export function sweepT3Checkouts(ctx) {
  const b = ctx.board();
  let removed = 0;
  let stays = 0;
  for (const a of b.agents.values()) {
    if (a.state === 'running' || a.checkout || startedElsewhere(ctx, a)) continue;
    const text = agentText(ctx.root, a, LOG_LIMIT);
    if (!text || finalHere(text)) continue;
    const r = dropEnded(ctx, a, text);
    if (!r) continue;
    writeOutcome(ctx, a, r, text);
    if (r.state === 'removed') removed++;
    if (r.state === 'stays') stays++;
  }
  return { removed, stays };
}
