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

// Answers about refs, checkouts and ancestry are kept for one command. A call that may move one of them forgets every kept answer
// before it runs, and another process can move a branch or add a checkout at any moment, so a kept answer also lapses after KEPT_LIFE.
const kept = processCache();
const KEPT_LIFE = 2000;
// reads that name refs, checkouts or ancestry: their answers are kept
const KEPT_READS = new Set(['rev-parse', 'merge-base', 'for-each-ref', 'show-ref', 'rev-list']);
// reads of the files of a checkout or of objects: they move no ref, HEAD or checkout
const READS = new Set(['status', 'diff', 'log', 'show', 'ls-files', 'ls-tree', 'cat-file', 'merge-tree', 'check-ignore', 'version', 'cherry', 'blame', 'grep']);

// opening /dev/tty works only for a process with a controlling terminal
function hasTerminal() {
  try {
    fs.closeSync(fs.openSync('/dev/tty', 'r'));
    return true;
  } catch {
    return false;
  }
}

// a count, not a flag: a caller compares it before and after a read to tell whether the answer it built is whole
let deadline = null;

export function deadlineOf(ms) {
  return { end: realMs() + ms, missed: 0 };
}

export function underDeadline(dl, fn) {
  const outer = deadline;
  deadline = dl;
  try {
    return fn();
  } finally {
    deadline = outer;
  }
}

function limitOf(asked) {
  if (!deadline) return asked;
  const left = deadline.end - realMs();
  if (left <= 0) return 0;
  return asked ? Math.min(asked, left) : left;
}

function failureOf(cwd, args, res) {
  const e = new Error(`git ${args.join(' ')} failed in ${cwd}: ${res.err || res.out}`);
  e.git = res;
  return e;
}

// silent: with a timeout, nothing git starts can ask on the terminal
export function git(cwd, args, { allowFail = false, input, raw = false, env, timeout: asked, silent = false, alone = false } = {}) {
  const kind = callKind(args);
  const timeout = limitOf(asked);
  const key = kind === 'keep' && !input && !env && !timeout && !raw ? `${cwd}\0${args.join('\0')}` : null;
  const hit = key ? kept.get(key) : undefined;
  if (hit && realMs() - hit.at < KEPT_LIFE) return hit.res;
  if (timeout === 0) {
    deadline.missed += 1;
    const none = { ok: false, code: null, out: '', err: 'no answer in time', timedOut: true };
    if (!allowFail) throw failureOf(cwd, args, none);
    return none;
  }
  if (kind === 'write') forgetAnswers();
  let full;
  if (env) {
    full = { ...process.env, ...env };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete full[k];
  }
  const windows = !!timeout && process.platform === 'win32';
  const bounded = !!timeout && !windows;
  // a new session has no terminal, where ssh and git ask for a password, a passphrase or a host key
  const onTerminal = bounded && !silent && !alone && hasTerminal();
  const group = bounded && !onTerminal && !alone;
  // Windows has no process groups: what git started can be found only through git while it still runs
  const wrapped = onTerminal || windows || (alone && !!timeout);
  const opts = { cwd, encoding: 'utf8', input, env: full, maxBuffer: 64 * 1024 * 1024 };
  // by default git quotes a path with letters outside ASCII, and the quoted form matches no folder or pathspec
  const argv = ['-c', 'core.quotePath=false', ...args];
  const r = wrapped
    ? spawnSync(process.execPath, [BOUNDED, String(timeout), ...(alone ? ['--alone'] : []), ...argv], { ...opts, detached: alone && process.platform !== 'win32' })
    : spawnSync('git', argv, { ...opts, timeout, detached: group });
  const timedOut = wrapped ? r.status === BOUNDED_TIMED_OUT : r.error?.code === 'ETIMEDOUT';
  if (timedOut && deadline) deadline.missed += 1;
  // git leaves its transport (ssh, a remote helper, a credential helper) running when it is killed
  if (timedOut && group && r.pid) stopGroup(r.pid);
  const res = { ok: r.status === 0, code: r.status, out: raw ? r.stdout ?? '' : (r.stdout ?? '').replace(/\n$/, ''), err: timedOut ? `no answer within ${Math.round(timeout / 1000)} s` : (r.stderr ?? '').trim(), timedOut };
  if (key && res.code !== null && !timedOut && (res.ok || allowFail)) kept.set(key, { at: realMs(), res });
  if (!res.ok && !allowFail) throw failureOf(cwd, args, res);
  return res;
}

export function remoteGit(b, cwd, args, opts = {}) {
  const secs = b.config.get('remote.timeout');
  return git(cwd, args, { ...opts, allowFail: true, timeout: secs > 0 ? secs * 1000 : undefined });
}

function callKind(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += args[i] === '-c' || args[i] === '-C' ? 2 : 1;
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === 'worktree') return rest[0] === 'list' ? 'keep' : 'write';
  if (sub === 'remote') return rest[0] === 'get-url' ? 'keep' : 'write';
  if (sub === 'symbolic-ref') return rest.filter((a) => !a.startsWith('-')).length === 1 ? 'keep' : 'write';
  if (KEPT_READS.has(sub)) return 'keep';
  return READS.has(sub) ? 'read' : 'write';
}

export function forgetAnswers() {
  kept.clear();
}

// What git goes by before it looks at the folder, and what makes the folder of a repository another one than its files stand in.
const NAMES_ANOTHER = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM'];
const STANDS_ELSEWHERE = /^\s*(?:bare\s*=\s*true|worktree\s*=|worktreeConfig\s*=\s*true)/im;

// Where the repository around a folder is, or null for none, as the files say it, with no start of git: every command asks it, most of them of two folders.
// undefined: only git can tell, as of a folder inside a repository's own, or it refuses, as it does with the repository of another user.
function placeInFiles(dir) {
  if (NAMES_ANOTHER.some((name) => process.env[name])) return undefined;
  try {
    for (let at = fs.realpathSync(dir), up; ; at = up) {
      const link = path.join(at, '.git');
      const kind = fs.lstatSync(link, { throwIfNoEntry: false });
      if (kind) {
        if (process.getuid && kind.uid !== process.getuid()) return undefined;
        const own = kind.isDirectory() ? link : fs.realpathSync(path.resolve(at, fs.readFileSync(link, 'utf8').match(/^gitdir: (.+)/)[1].trim()));
        const common = fs.realpathSync(commonOf(own));
        const told = fs.existsSync(path.join(own, 'HEAD')) && fs.existsSync(path.join(common, 'objects')) && !STANDS_ELSEWHERE.test(fs.readFileSync(path.join(common, 'config'), 'utf8'));
        return told ? { gitDir: own, commonDir: common, top: at } : undefined;
      }
      if (fs.existsSync(path.join(at, 'HEAD'))) return undefined;
      up = path.dirname(at);
      if (up === at) return null;
      // git goes no further up than the disk the folder is on
      if (fs.statSync(up).dev !== fs.statSync(at).dev) return null;
    }
  } catch {
    return undefined;
  }
}

export function place(dir) {
  const told = placeInFiles(dir);
  if (told !== undefined) return told;
  // --show-toplevel last: in a git folder or a bare repository it fails after the other two are printed
  const r = git(dir, ['rev-parse', '--absolute-git-dir', '--git-common-dir', '--show-toplevel'], { allowFail: true });
  const [gd, cd, top] = r.out.split('\n');
  return gd && cd ? { gitDir: gd, commonDir: realpath(path.resolve(dir, cd)), top: r.ok && top ? realpath(top) : null } : null;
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

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HEADS = 'refs/heads/';
const BRANCH = /^refs\/heads(?:\/(?!\.)[^\s~^:/]+)+$/;

const fileOf = (...at) => fs.readFileSync(path.join(...at), 'utf8').trim();

// What HEAD and the branches say, read from the files of the repository with no start of git: nearly every command asks it. Each answers undefined for what
// only git can tell, as of a branch that is not there and of a repository that keeps its branches in tables.
function inFiles(dir, ask) {
  const at = placeInFiles(dir);
  try {
    return at ? ask(at) : undefined;
  } catch {
    return undefined;
  }
}

function commitOf(at, branch) {
  if (!BRANCH.test(branch)) return undefined;
  // git writes the list of packed branches before it takes the file of one away, so the file is looked at first
  const commit = fs.existsSync(path.join(at.commonDir, branch)) ? fileOf(at.commonDir, branch) : fileOf(at.commonDir, 'packed-refs').split('\n').find((line) => line.endsWith(` ${branch}`))?.split(' ')[0];
  return COMMIT.test(commit) ? commit : undefined;
}

// the commit HEAD is at, and the branch it is on, or none
function headOf(at) {
  const said = fileOf(at.gitDir, 'HEAD');
  if (COMMIT.test(said)) return { commit: said, branch: null };
  const branch = said.replace(/^ref: /, '');
  const commit = commitOf(at, branch);
  return commit && { commit, branch: branch.slice(HEADS.length) };
}

export function head(dir) {
  const told = inFiles(dir, headOf);
  if (told) return told.commit;
  const r = git(dir, ['rev-parse', 'HEAD'], { allowFail: true });
  return r.ok ? r.out : null;
}

export function revParse(dir, ref) {
  const told = inFiles(dir, (at) => commitOf(at, ref));
  if (told) return told;
  const r = git(dir, ['rev-parse', '--verify', '-q', ref + '^{commit}'], { allowFail: true });
  return r.ok ? r.out : null;
}

// the short name of the branch, null on none
export function currentBranch(dir) {
  const told = inFiles(dir, headOf);
  if (told) return told.branch;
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

const FULL_HASH = /^[0-9a-f]{40,64}$/;
// the ancestry of two commits never changes; a name for a commit moves, so only two commits are remembered for good
const ancestry = processCache();
export function isAncestor(dir, a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const key = FULL_HASH.test(a) && FULL_HASH.test(b) ? `${dir}\0${a}\0${b}` : null;
  if (key && ancestry.has(key)) return ancestry.get(key);
  const r = git(dir, ['merge-base', '--is-ancestor', a, b], { allowFail: true });
  if (key && (r.code === 0 || r.code === 1)) ancestry.set(key, r.code === 0);
  return r.code === 0;
}

// A board asks of hundreds of pairs of commits whether one holds the other, and a git process for each took seconds. The history behind
// a commit never changes, so it is read once, in one call, with what the branch given holds; a history longer than LONG_HISTORY is left to git.
const histories = processCache();
const LONG_HISTORY = 50000;
let step = 0;

function commitAt(dir, hash, branch) {
  if (!FULL_HASH.test(hash ?? '')) return null;
  let h = histories.get(dir);
  if (!h) histories.set(dir, h = { commits: new Map(), last: null, long: false });
  if (h.commits.has(hash) || h.long) return h.commits.get(hash) ?? null;
  const r = git(dir, ['rev-list', '--parents', `--max-count=${LONG_HISTORY + 1}`, hash, ...(branch ? [`--branches=${branch}`] : []), ...(h.last ? [`^${h.last}`] : [])], { allowFail: true });
  if (!r.ok) {
    h.last = null;
    return null;
  }
  const lines = r.out.split('\n').filter(Boolean);
  if (lines.length > LONG_HISTORY) {
    h.long = true;
    return null;
  }
  const at = (x) => h.commits.get(x) ?? h.commits.set(x, { hash: x, parents: [], seen: 0 }).get(x);
  for (const line of lines) {
    const [own, ...parents] = line.split(' ');
    at(own).parents = parents.map(at);
  }
  h.last = hash;
  return h.commits.get(hash) ?? null;
}

// goes through a commit and everything behind it that this step has not seen yet, until `stop` says so
function walkBack(from, mark, stop) {
  const next = [from];
  while (next.length) {
    const c = next.pop();
    if (c.seen === mark) continue;
    c.seen = mark;
    if (stop(c)) return true;
    next.push(...c.parents);
  }
  return false;
}

export function holdsCommit(dir, a, b, branch = null) {
  if (!a || !b) return false;
  if (a === b) return true;
  const key = `${dir}\0${a}\0${b}`;
  if (ancestry.has(key)) return ancestry.get(key);
  const from = FULL_HASH.test(a) ? commitAt(dir, b, branch) : null;
  if (!from) return isAncestor(dir, a, b);
  const holds = walkBack(from, ++step, (c) => c.hash === a);
  ancestry.set(key, holds);
  return holds;
}

// How many commits a commit holds, itself among them. A branch that only grows has more in each of its commits than in the one before, so of two commits of a
// target the one with the higher count holds the other. A shallow clone cannot count, and says so with null.
const depths = processCache();
// A shallow clone holds a file of that name. A checkout says in its files where its repository is; only a folder inside one has to ask git.
function isShallow(dir) {
  const link = path.join(dir, '.git');
  const kind = fs.statSync(link, { throwIfNoEntry: false });
  if (kind?.isDirectory()) return fs.existsSync(path.join(link, 'shallow'));
  const common = kind ? commonOf(path.resolve(dir, fs.readFileSync(link, 'utf8').replace(/^gitdir: /, '').trim())) : commonDir(dir);
  return !common || fs.existsSync(path.join(common, 'shallow'));
}

function commonOf(own) {
  const file = path.join(own, 'commondir');
  return fs.existsSync(file) ? path.resolve(own, fs.readFileSync(file, 'utf8').trim()) : own;
}

export function depthOf(dir, commit) {
  if (!dir || !commit) return null;
  // a commit holds the same commits in every folder
  if (depths.has(commit)) return depths.get(commit);
  const r = !isShallow(dir) ? git(dir, ['rev-list', '--count', commit], { allowFail: true }) : null;
  if (!r?.ok) return null;
  if (FULL_HASH.test(commit)) depths.set(commit, Number(r.out));
  return Number(r.out);
}

// whether one of these commits is in `to` and not in `from`; null when only git can say
export function anyBetween(dir, from, to, hashes, branch = null) {
  const top = commitAt(dir, to, branch);
  const base = top && commitAt(dir, from, branch);
  if (!base) return null;
  walkBack(base, ++step, () => false);
  return walkBack(top, step, (c) => hashes.has(c.hash));
}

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

export function dropKeptRef(dir, loop, name) {
  git(dir, ['update-ref', '-d', keepRef(loop, name)], { allowFail: true });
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
