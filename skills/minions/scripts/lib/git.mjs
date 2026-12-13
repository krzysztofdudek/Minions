import { spawnSync } from './spawns.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realpath, samePath, short, stopGroup, processCache } from './util.mjs';
import { realMs } from './clock.mjs';

const BOUNDED = fileURLToPath(new URL('./bounded.mjs', import.meta.url));
// bounded.mjs is run, not imported: this is the exit code it gives a call it stopped
const BOUNDED_TIMED_OUT = 124;

// opening /dev/tty works only for a process with a controlling terminal
function hasTerminal() {
  try {
    fs.closeSync(fs.openSync('/dev/tty', 'r'));
    return true;
  } catch {
    return false;
  }
}

export function git(cwd, args, { allowFail = false, input, raw = false, env, timeout } = {}) {
  let full;
  if (env) {
    full = { ...process.env, ...env };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete full[k];
  }
  const windows = !!timeout && process.platform === 'win32';
  const bounded = !!timeout && !windows;
  // a new session has no terminal, where ssh and git ask for a password, a passphrase or a host key
  const onTerminal = bounded && hasTerminal();
  const group = bounded && !onTerminal;
  // Windows has no process groups: what git started can be found only through git while it still runs
  const wrapped = onTerminal || windows;
  const opts = { cwd, encoding: 'utf8', input, env: full, maxBuffer: 64 * 1024 * 1024 };
  // by default git quotes a path with letters outside ASCII, and the quoted form matches no folder or pathspec
  const argv = ['-c', 'core.quotePath=false', ...args];
  const r = wrapped
    ? spawnSync(process.execPath, [BOUNDED, String(timeout), ...argv], opts)
    : spawnSync('git', argv, { ...opts, timeout, detached: group });
  if (movesPlaces(args)) forgetPlaces();
  const timedOut = wrapped ? r.status === BOUNDED_TIMED_OUT : r.error?.code === 'ETIMEDOUT';
  // git leaves its transport (ssh, a remote helper, a credential helper) running when it is killed
  if (timedOut && group && r.pid) stopGroup(r.pid);
  const res = { ok: r.status === 0, code: r.status, out: raw ? r.stdout ?? '' : (r.stdout ?? '').replace(/\n$/, ''), err: timedOut ? `no answer within ${Math.round(timeout / 1000)} s` : (r.stderr ?? '').trim(), timedOut };
  if (!res.ok && !allowFail) {
    const e = new Error(`git ${args.join(' ')} failed in ${cwd}: ${res.err || res.out}`);
    e.git = res;
    throw e;
  }
  return res;
}

export function remoteGit(b, cwd, args, opts = {}) {
  const secs = b.config.get('remote.timeout');
  return git(cwd, args, { ...opts, allowFail: true, timeout: secs > 0 ? secs * 1000 : undefined });
}

const places = new Map();
// another process can add or remove a checkout at any moment: an answer is kept only while one command works
const PLACE_LIFE = 2000;

export function forgetPlaces() {
  places.clear();
}

function movesPlaces(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' || args[i] === '-C') i++;
    else if (!args[i].startsWith('-')) return ['init', 'clone', 'submodule'].includes(args[i]) || (args[i] === 'worktree' && args[i + 1] !== 'list');
  }
  return false;
}

export function place(dir) {
  const key = path.resolve(dir);
  const kept = places.get(key);
  if (kept && realMs() - kept.at < PLACE_LIFE) return kept.place;
  // --show-toplevel last: in a git folder or a bare repository it fails after the other two are printed
  const r = git(dir, ['rev-parse', '--absolute-git-dir', '--git-common-dir', '--show-toplevel'], { allowFail: true });
  const [gd, cd, top] = r.out.split('\n');
  const found = gd && cd ? { gitDir: gd, commonDir: realpath(path.resolve(dir, cd)), top: r.ok && top ? realpath(top) : null } : null;
  // git did not start, as in a folder not made yet: nothing is known about it
  if (r.code !== null) places.set(key, { place: found, at: realMs() });
  return found;
}

export function topLevel(dir) {
  return place(dir)?.top ?? null;
}

export function gitDir(dir) {
  return place(dir)?.gitDir ?? null;
}

export function commonDir(dir) {
  return place(dir)?.commonDir ?? null;
}

export function mainCheckout(dir) {
  const c = commonDir(dir);
  if (!c) return null;
  const list = worktreeList(dir);
  return list.length ? list[0].path : path.dirname(c);
}

export function head(dir) {
  const r = git(dir, ['rev-parse', 'HEAD'], { allowFail: true });
  return r.ok ? r.out : null;
}

export function revParse(dir, ref) {
  const r = git(dir, ['rev-parse', '--verify', '-q', ref + '^{commit}'], { allowFail: true });
  return r.ok ? r.out : null;
}

export function currentBranch(dir) {
  const r = git(dir, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true });
  return r.ok ? r.out : null;
}

export function worktreeList(dir) {
  const r = git(dir, ['worktree', 'list', '--porcelain'], { allowFail: true });
  if (!r.ok) return [];
  const out = [];
  let cur = null;
  for (const line of r.out.split('\n')) {
    if (line.startsWith('worktree ')) {
      cur = { path: realpath(line.slice(9)) };
      out.push(cur);
    } else if (cur && line.startsWith('HEAD ')) cur.head = line.slice(5);
    else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).replace(/^refs\/heads\//, '');
    else if (cur && line === 'detached') cur.detached = true;
    else if (cur && line === 'bare') cur.bare = true;
  }
  return out;
}

export function checkoutOf(dir, branch) {
  return worktreeList(dir).find((w) => w.branch === branch)?.path ?? null;
}

export function dirtyFiles(dir, exclude = [], { tracked = false } = {}) {
  const args = ['status', '--porcelain', tracked ? '--untracked-files=no' : '--untracked-files=all', '--', '.'];
  for (const e of exclude) {
    const rel = path.relative(dir, e);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) args.push(`:(exclude)${rel.split(path.sep).join('/')}`);
  }
  const r = git(dir, args, { allowFail: true });
  if (!r.ok || !r.out) return [];
  return r.out.split('\n').map((l) => l.slice(3)).filter(Boolean);
}

export function uncommittedPaths(dir) {
  const r = git(dir, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all'], { allowFail: true });
  if (!r.ok || !r.out) return [];
  const entries = r.out.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    out.push(entries[i].slice(3));
    if (/[RC]/.test(entries[i].slice(0, 2))) i++;
  }
  return out;
}

const ancestry = processCache();
export function isAncestor(dir, a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const key = `${dir}\0${a}\0${b}`;
  if (!ancestry.has(key)) ancestry.set(key, git(dir, ['merge-base', '--is-ancestor', a, b], { allowFail: true }).code === 0);
  return ancestry.get(key);
}

const FULL_HASH = /^[0-9a-f]{40,64}$/;
const commits = processCache();
export function commitInfo(dir, ref) {
  const key = FULL_HASH.test(ref) ? `${dir}\0${ref}` : null;
  if (key && commits.has(key)) return commits.get(key);
  const r = git(dir, ['log', '-1', '--format=%H%x00%P%x00%ct%x00%B', ref], { allowFail: true });
  if (!r.ok) return null;
  const [hash, parents, ct, body] = r.out.split('\0');
  const trailers = {};
  for (const line of (body ?? '').split('\n')) {
    const m = line.match(/^(Minions-[A-Za-z]+):\s*(.+)$/);
    if (m) trailers[m[1]] = m[2].trim();
  }
  const info = { hash, parents: parents ? parents.split(' ') : [], time: Number(ct), body, trailers };
  if (key) commits.set(key, info);
  return info;
}

const chains = processCache();
export function firstParents(dir, from, to) {
  const key = FULL_HASH.test(from) && FULL_HASH.test(to) ? `${dir}\0${from}\0${to}` : null;
  if (key && chains.has(key)) return chains.get(key);
  const r = git(dir, ['rev-list', '--first-parent', `${from}..${to}`], { allowFail: true });
  if (!r.ok) return null;
  const list = r.out.split('\n').filter(Boolean);
  if (key) chains.set(key, list);
  return list;
}

// A repository the board works on keeps no name of the tool, the loop or a label: the record finds the reference again from the same loop and name.
export function keepRef(loop, name) {
  return `refs/keep/${crypto.createHash('sha256').update(`${loop}\0${name}`).digest('hex').slice(0, 16)}`;
}

// boards made before keepRef kept their commits under these names, and a batch open then may still hold one
export function dropKeptRef(dir, loop, name) {
  for (const ref of [keepRef(loop, name), `refs/minions/${loop}/${name}`]) git(dir, ['update-ref', '-d', ref], { allowFail: true });
}

// The git folder of a main checkout belongs to the repository: a pointer there would stay after the board is gone, so only a linked worktree's own folder takes one.
export function writeRootPointer(worktree, root) {
  const gd = gitDir(worktree);
  if (gd && !samePath(gd, commonDir(worktree))) fs.writeFileSync(path.join(gd, 'minions-root'), root + '\n');
}

export function readRootPointer(dir) {
  const gd = gitDir(dir);
  if (!gd) return null;
  try {
    const v = fs.readFileSync(path.join(gd, 'minions-root'), 'utf8').trim();
    return v || null;
  } catch {
    return null;
  }
}

// Marks a linked worktree as the checkout of an agent of the board at root. A main checkout is never marked: the owner and the console work there.
export function writeAgentMark(dir, root, label) {
  const gd = gitDir(dir);
  if (gd && !samePath(gd, commonDir(dir))) fs.writeFileSync(path.join(gd, 'minions-agent'), `${label}\n${root}\n`);
}

export function readAgentMark(dir) {
  const gd = gitDir(dir);
  if (!gd) return null;
  try {
    const [label, root] = fs.readFileSync(path.join(gd, 'minions-agent'), 'utf8').split(/\r?\n/);
    return label && root ? { label, root } : null;
  } catch {
    return null;
  }
}

export function numstat(dir, from, to) {
  const r = git(dir, ['diff', '--numstat', from, to], { allowFail: true });
  if (!r.ok || !r.out) return [];
  return r.out.split('\n').map((l) => {
    const [a, d, ...p] = l.split('\t');
    return { added: a === '-' ? 0 : Number(a), deleted: d === '-' ? 0 : Number(d), path: p.join('\t') };
  });
}

export function gitVersion() {
  const r = spawnSync('git', ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim().replace(/^git version /, '') : null;
}

export function mergeBase(dir, a, b) {
  const r = git(dir, ['merge-base', a, b], { allowFail: true });
  return r.ok && r.out ? r.out : null;
}

export function scopeFrom(dir, from, to, target) {
  const tip = dir && target ? revParse(dir, target.ref) : null;
  const met = tip && from && to ? mergeBase(dir, to, tip) : null;
  if (!met || met === to || isAncestor(dir, met, from)) return { from, merged: null };
  if (isAncestor(dir, from, met)) return { from: met, merged: met };
  const tree = git(dir, ['merge-tree', '--write-tree', from, met], { allowFail: true });
  const oid = [0, 1].includes(tree.code) ? tree.out.split('\n')[0].trim() : '';
  if (!/^[0-9a-f]{40,64}$/.test(oid)) return { from, merged: null };
  const c = git(dir, ['-c', 'user.name=minions', '-c', 'user.email=minions@localhost', 'commit-tree', oid, '-p', from, '-p', met, '-m', `the reviewed ${short(from)} with ${target.name} at ${short(met)} merged in, conflicts left as markers`], { allowFail: true });
  return c.ok ? { from: c.out, merged: met, made: true } : { from, merged: null };
}
