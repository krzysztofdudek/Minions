import fs from 'node:fs';
import path from 'node:path';
import { git, worktreeList, dirtyFiles } from './git.mjs';
import { devContainersOf, removeDevContainers, removeDevImages } from './containers.mjs';
import { threadInfo, threadAlive } from './t3flow.mjs';
import { threadEnd, startedElsewhere } from './runners.mjs';
import { realpath, plural } from './util.mjs';
import { realMs } from './clock.mjs';

// T3 names the checkout of each thread t3-<id>-<id>; only a checkout of that name is T3's to remove
const T3_CHECKOUT = /^t3-[0-9a-f]+-[0-9a-f]+$/;
// a T3 agent's log is a few short lines that end with its thread; a longer log belongs to another runner
const LOG_LIMIT = 256 * 1024;

function logText(file) {
  try {
    if (fs.statSync(file).size > LOG_LIMIT) return '';
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function finalHere(text) {
  return text.split('\n').some((l) => l.includes('"minions":"checkout"') && /"state":"(removed|none)"/.test(l));
}

function writeFinal(ctx, a, r) {
  if (r.state !== 'removed' && r.state !== 'none') return;
  const line = `${JSON.stringify({ minions: 'checkout', agent: `A${a.first}`, state: r.state, ...(r.dir ? { path: r.dir } : {}), at: new Date(realMs()).toISOString() })}\n`;
  try {
    fs.appendFileSync(ctx.local('agents', `A${a.first}.log`), line);
  } catch {}
}

// a checkout that a batch or a review names is theirs: they remove it when they end
export function dropT3Checkout(ctx, a, threadId) {
  const b = ctx.board();
  const ent = b.batches.get(a.ref) ?? b.reviews.get(a.ref) ?? b.leads.get(a.ref) ?? null;
  const repoDir = ctx.repoDir(ent?.repo ?? null, { quiet: true });
  if (!repoDir) return { state: 'unknown' };
  const info = threadInfo({ ...process.env, ...ctx.env }, threadId);
  if (info.state === 'gone') return { state: 'none' };
  if (info.state !== 'found') return { state: 'unknown' };
  if (threadAlive(info.thread)) return { state: 'alive' };
  const wt = info.thread.worktreePath;
  if (!wt || !T3_CHECKOUT.test(path.basename(wt)) || !fs.existsSync(wt)) return { state: 'none' };
  const list = worktreeList(repoDir);
  if (!list.length) return { state: 'unknown' };
  const dir = realpath(wt);
  // the first entry is the repository's own checkout, which is never removed here
  const linked = list.slice(1).find((w) => w.path === dir);
  if (!linked) return { state: 'none' };
  const branch = linked.branch ?? null;
  if ([...b.batches.values(), ...b.reviews.values()].some((x) => (x.worktree && realpath(x.worktree) === dir) || (branch && x.branch === branch))) return { state: 'none' };
  if (ctx.inside(dir)) return { state: 'busy' };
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
  if (branch) git(repoDir, ['branch', '-D', branch], { allowFail: true });
  return { state: 'removed', dir, branch, containers: containers.length };
}

function lineOf(a, r) {
  if (r.state === 'removed') return `the T3 checkout ${r.dir} of A${a.no} is removed${r.branch ? ` with its branch ${r.branch}` : ''}${r.containers ? ' and its dev container' : ''}`;
  if (r.state === 'stays') return `the T3 checkout ${r.dir} of A${a.no} stays: ${r.reason}`;
  return null;
}

export function endedCheckout(ctx, a) {
  // a visit's checkout is the visit's own, and dropVisitCheckout removes it
  if (a.checkout) return null;
  const text = logText(ctx.local('agents', `A${a.first}.log`));
  if (finalHere(text)) return null;
  const thread = threadEnd('t3-json', text)?.thread ?? null;
  if (!thread) return null;
  const r = dropT3Checkout(ctx, a, thread);
  writeFinal(ctx, a, r);
  return lineOf(a, r);
}

export function sweepT3Checkouts(ctx) {
  const b = ctx.board();
  let removed = 0;
  let stays = 0;
  for (const a of b.agents.values()) {
    if (a.state === 'running' || a.checkout || startedElsewhere(ctx, a)) continue;
    const text = logText(ctx.local('agents', `A${a.first}.log`));
    if (finalHere(text)) continue;
    const thread = threadEnd('t3-json', text)?.thread ?? null;
    if (!thread) continue;
    const r = dropT3Checkout(ctx, a, thread);
    writeFinal(ctx, a, r);
    if (r.state === 'removed') removed++;
    if (r.state === 'stays') stays++;
  }
  return { removed, stays };
}
