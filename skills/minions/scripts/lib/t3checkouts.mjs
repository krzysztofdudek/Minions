import fs from 'node:fs';
import path from 'node:path';
import { git, worktreeList, dirtyFiles } from './git.mjs';
import { devContainersOf, removeDevContainers, removeDevImages } from './containers.mjs';
import { threadInfo, threadAlive } from './t3flow.mjs';
import { threadEnd, startedElsewhere } from './runners.mjs';
import { realpath, plural } from './util.mjs';
import { realMs } from './clock.mjs';

// T3 names the checkout it makes for a thread t3-<id>-<id>; only such a checkout is T3's to remove
const T3_CHECKOUT = /^t3-[0-9a-f]+-[0-9a-f]+$/;
// the thread's reply is the last object of an agent's log, so the end of the log is all that is read
const TAIL = 64 * 1024;

function logTail(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const from = Math.max(0, size - TAIL);
    const buf = Buffer.alloc(size - from);
    fs.readSync(fd, buf, 0, buf.length, from);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

// a final outcome is written into the agent's log, so a later look at the board does not ask T3 about it again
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

// Removes the checkout T3 made for an agent's thread, with its branch and its dev container, once the thread has ended and nothing in the
// checkout exists nowhere else. A checkout a batch or a review names is theirs: they remove it when they end. Only the states none and removed
// are final; the others are looked at again on the next look.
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
  // the commits reachable from the checkout's HEAD that no other ref holds: its own branch is left out, every other ref is named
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

// the checkout of an agent that has just ended, as one line for the people who read the engine's report; null when there is nothing to say
export function endedCheckout(ctx, a) {
  // a visit's checkout is the visit's own, and dropVisitCheckout removes it
  if (a.checkout) return null;
  const text = logTail(ctx.local('agents', `A${a.first}.log`));
  if (finalHere(text)) return null;
  const thread = threadEnd('t3-json', text)?.thread ?? null;
  if (!thread) return null;
  const r = dropT3Checkout(ctx, a, thread);
  writeFinal(ctx, a, r);
  return lineOf(a, r);
}

// Every finished agent of this machine whose checkout T3 may still hold: when a board is started here, these are removed as the agent's own end would have removed them.
export function sweepT3Checkouts(ctx) {
  const b = ctx.board();
  let removed = 0;
  let stays = 0;
  for (const a of b.agents.values()) {
    if (a.state === 'running' || a.checkout || startedElsewhere(ctx, a)) continue;
    const text = logTail(ctx.local('agents', `A${a.first}.log`));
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
