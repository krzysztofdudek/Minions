import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { finishedCheckouts } from './batches.mjs';
import { containersOf, devImageRefs, devImagesOf, notedDevBoxes, removeDevContainers, removeImages } from './containers.mjs';
import { worktreeList } from './git.mjs';
import { killTree, STARTER } from './runs.mjs';
import { endedRunProcesses } from './marks.mjs';
import { sweepT3Checkouts } from './t3checkouts.mjs';
import { staleWatchCopies } from './t3flow.mjs';
import { insidePath, pidAlive, plural, readJson, realpath, processCache, samePath, sleepSync, writeJson } from './util.mjs';
import { localDir } from './store.mjs';
import { realMs } from './clock.mjs';

// the folders the tool, its probes and its test suites make in the system's temporary folder
const TEMP_FOLDER = /^minions-(test|tests|probe|runner|remote|suite|soak|demo-test)-/;
// a folder touched within this time may belong to work that is still setting up, whatever process holds it
const TEMP_QUIET_MS = 60 * 60 * 1000;
// where the processes cannot be seen, a process may sit in a folder without touching it, so only a long quiet over the whole folder tells it is left over
const TEMP_UNSEEN_QUIET_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 10 * 60 * 1000;
const LEFT_GRACE_MS = 5000;
const T3_EVERY_MS = 60 * 60 * 1000;

function tempDir(env) {
  const v = process.platform === 'win32' ? env.TEMP ?? env.TMP : env.TMPDIR;
  return v || os.tmpdir();
}

function procEntries() {
  try {
    const pids = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n));
    return pids.includes(String(process.pid)) ? pids : null;
  } catch {
    return null;
  }
}

function procRead(pid, name) {
  try {
    return fs.readFileSync(`/proc/${pid}/${name}`, 'utf8').split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function procLink(pid, name) {
  try {
    return fs.readlinkSync(`/proc/${pid}/${name}`);
  } catch {
    return null;
  }
}

// only Linux tells which folders a process holds; null where the processes cannot be seen
function foldersInUse() {
  const pids = procEntries();
  if (!pids) return null;
  const held = [];
  for (const pid of pids) {
    const cwd = procLink(pid, 'cwd');
    if (cwd) held.push(cwd);
    let fds = [];
    try {
      fds = fs.readdirSync(`/proc/${pid}/fd`);
    } catch {}
    for (const fd of fds) {
      const to = procLink(pid, `fd/${fd}`);
      if (to && to.startsWith('/')) held.push(to);
    }
    const env = procRead(pid, 'environ') ?? [];
    for (const v of env) if (/^(TMPDIR|TMP|TEMP)=/.test(v)) held.push(v.slice(v.indexOf('=') + 1));
  }
  return held;
}

const inside = (p, dir) => p === dir || p.startsWith(dir + path.sep);

// a process writing deep inside a folder does not move the folder's own time, only the times of what it writes
function touchedSince(dir, since) {
  const todo = [dir];
  while (todo.length) {
    const d = todo.pop();
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const x of entries) {
      const p = path.join(d, x.name);
      try {
        if (fs.lstatSync(p).mtimeMs >= since) return true;
      } catch {
        continue;
      }
      if (x.isDirectory()) todo.push(p);
    }
  }
  return false;
}

export function tempLeftovers(env, now = realMs()) {
  const base = tempDir(env);
  let names;
  try {
    names = fs.readdirSync(base);
  } catch {
    return [];
  }
  const candidates = [];
  for (const name of names) {
    if (!TEMP_FOLDER.test(name)) continue;
    const dir = path.join(base, name);
    let st;
    try {
      st = fs.lstatSync(dir);
    } catch {
      continue;
    }
    if (!st.isDirectory() || now - st.mtimeMs < TEMP_QUIET_MS) continue;
    candidates.push({ dir: realpath(dir), at: st.mtimeMs });
  }
  if (!candidates.length) return [];
  const own = [process.cwd(), base].map((p) => realpath(p));
  const mine = candidates.filter(({ dir }) => !own.some((p) => inside(p, dir)));
  const held = foldersInUse();
  if (!held) {
    const since = now - TEMP_UNSEEN_QUIET_MS;
    return mine.filter(({ dir, at }) => at < since && !touchedSince(dir, since)).map(({ dir }) => dir);
  }
  return mine.filter(({ dir }) => !held.some((p) => inside(p, dir))).map(({ dir }) => dir);
}

function removeFolder(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return !fs.existsSync(dir);
  } catch {
    return false;
  }
}

const parentOf = (pid) => {
  const stat = procRead(pid, 'stat')?.[0] ?? '';
  return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) || null;
};

// the wrapper of a check that still runs stops its command itself, giving it the time to end what it started
const underWrapper = (pid, found) => {
  let p = parentOf(pid);
  while (p && found.has(p)) p = parentOf(p);
  return !!p && pidAlive(p) && (procRead(p, 'cmdline') ?? []).some((a) => a === '_exec' || a === '_exec-many');
};

// told to stop first, so a command can end what it started where no process of this machine shows it, as a dev container's processes
function stopLeft(pids) {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {}
  }
  const end = realMs() + LEFT_GRACE_MS;
  while (pids.some((p) => pidAlive(p)) && realMs() < end) sleepSync(100);
  for (const pid of pids) if (pidAlive(pid)) killTree(pid);
}

// a check's command whose starter is gone, found by what it inherited; only Linux shows another process's environment
export function processLeftovers(root) {
  if (process.platform !== 'linux') return [];
  const found = orphanedCommands(root);
  const pids = new Set(found.map((p) => p.pid));
  return found.filter((p) => !underWrapper(p.pid, pids));
}

function orphanedCommands(root) {
  const out = [];
  const suffix = `@${root}`;
  for (const pid of procEntries() ?? []) {
    if (Number(pid) === process.pid) continue;
    const env = procRead(pid, 'environ');
    const v = env?.find((x) => x.startsWith(`${STARTER}=`));
    if (!v) continue;
    const value = v.slice(STARTER.length + 1);
    if (!value.endsWith(suffix)) continue;
    const starter = Number(value.slice(0, -suffix.length));
    if (!starter || pidAlive(starter)) continue;
    const stat = procRead(pid, 'stat')?.[0] ?? '';
    if (/\) [ZX] /.test(stat)) continue;
    out.push({ pid: Number(pid), starter, cmd: (procRead(pid, 'cmdline') ?? []).join(' ') });
  }
  return out;
}

// the folders this board's checkouts live in: a dev container started for a folder there that is gone is left over
function checkoutParents(ctx) {
  const b = ctx.board();
  const dirs = new Set();
  const add = (p) => {
    if (p) dirs.add(path.dirname(realpath(p)));
  };
  for (const x of b.batches.values()) if (!x.here) add(x.worktree);
  for (const r of b.reviews.values()) add(r.worktree);
  for (const a of b.agents.values()) add(a.checkout?.path);
  const repos = new Set([null, ...[...b.batches.values()].map((x) => x.repo ?? null)]);
  for (const repo of repos) {
    const dir = ctx.repoDir(repo, { quiet: true });
    if (dir) for (const w of worktreeList(dir).slice(1)) add(w.path);
  }
  return dirs;
}

// a stopped run leaves its containers in its batch's folder, and they go once no agent runs in that folder any more
function idleCheckoutFolders(ctx) {
  const b = ctx.board();
  const open = b.openBatches();
  const folders = [];
  for (const x of b.batches.values()) {
    if (x.here || !x.worktree) continue;
    const repoDir = ctx.repoDir(x.repo ?? null, { quiet: true });
    if (repoDir && samePath(repoDir, x.worktree)) continue;
    if (open.some((y) => y.id !== x.id && y.worktree && samePath(y.worktree, x.worktree))) continue;
    if ([...b.agents.values()].some((a) => a.ref === x.id && a.state === 'running')) continue;
    folders.push(x.worktree);
  }
  return folders;
}

// the folders the tool brought a dev container up for that are gone now
function goneDevBoxes(ctx) {
  return notedDevBoxes(ctx.root).filter((x) => !fs.existsSync(x.folder));
}

export function containerLeftovers(ctx) {
  const parents = checkoutParents(ctx);
  const noted = new Set(goneDevBoxes(ctx).map((x) => x.folder));
  if (!parents.size && !noted.size) return [];
  const idle = idleCheckoutFolders(ctx);
  const out = [];
  for (const c of containersOf()) {
    if (c.folder) {
      if (fs.existsSync(c.folder) || !(parents.has(path.dirname(c.folder)) || noted.has(c.folder))) continue;
      out.push({ id: c.id, folder: c.folder, gone: true, dev: true });
      continue;
    }
    const gone = c.binds.find((s) => !fs.existsSync(s) && parents.has(realpath(path.dirname(s))));
    if (gone) {
      out.push({ id: c.id, folder: gone, gone: true, dev: false });
      continue;
    }
    const idleIn = idle.find((f) => c.binds.some((s) => insidePath(s, f)));
    if (idleIn) out.push({ id: c.id, folder: idleIn, gone: false, dev: false });
  }
  return out;
}

// the devcontainer CLI names an image vsc-<folder name>-<sha256 of the folder path>, with the folder name lowercased and other characters dropped: a folder with capitals in its name is found through the record only
function goneImageFolders(parents) {
  const folders = new Set();
  if (!parents.size) return folders;
  for (const ref of devImageRefs()) {
    const m = /^vsc-(.+)-([0-9a-f]{64})(?:-[a-z]+)?:/.exec(ref);
    if (!m) continue;
    for (const parent of parents) {
      const folder = path.join(parent, m[1]);
      if (!fs.existsSync(folder) && createHash('sha256').update(folder).digest('hex') === m[2]) folders.add(folder);
    }
  }
  return folders;
}

function goneCheckoutFolders(ctx) {
  const b = ctx.board();
  const gone = new Set();
  const add = (p) => {
    if (p && !fs.existsSync(p)) gone.add(p);
  };
  for (const x of b.batches.values()) if (!x.here) add(x.worktree);
  for (const r of b.reviews.values()) add(r.worktree);
  for (const a of b.agents.values()) add(a.checkout?.path);
  for (const folder of goneImageFolders(checkoutParents(ctx))) gone.add(folder);
  for (const x of goneDevBoxes(ctx)) gone.add(x.folder);
  return [...gone];
}

// A dev image built before the tool noted its folders is tied to ended work by its folder's name alone: an agent names a folder it makes
// for a batch or a review after its label (b851-red-ec12bee). Such an image of an ended batch or review is left over; docker keeps one a container uses
function endedLabelImages(ctx) {
  const b = ctx.board();
  const openBatches = new Set(b.openBatches().map((x) => x.no));
  const openReviews = new Set(b.openReviews().map((x) => x.no));
  const ended = (kind, no) => (kind === 'b'
    ? [...b.batches.values()].some((x) => x.no === no) && !openBatches.has(no)
    : [...b.reviews.values()].some((x) => x.no === no) && !openReviews.has(no));
  return devImageRefs().filter((ref) => {
    const m = /^vsc-([bv])(\d+)-.+-[0-9a-f]{64}(?:-[a-z]+)?:/.exec(ref);
    return !!m && ended(m[1], Number(m[2]));
  });
}

// a noted folder that is gone and holds nothing in docker any more is no longer noted
function forgetGoneDevBoxes(ctx) {
  const gone = goneDevBoxes(ctx);
  if (!gone.length) return;
  const held = new Set(containersOf().map((c) => c.folder).filter(Boolean));
  for (const x of gone) {
    if (held.has(x.folder) || devImagesOf([x.folder]).length) continue;
    fs.rmSync(x.file, { force: true });
  }
}

function countsLine(c, { dry = false } = {}) {
  const parts = [
    c.checkouts && plural(c.checkouts, 'checkout'),
    c.branches && plural(c.branches, 'branch', 'branches'),
    c.containers && plural(c.containers, 'container'),
    c.images && plural(c.images, 'image'),
    c.folders && plural(c.folders, 'test folder'),
    c.copies && plural(c.copies, 'copy of T3 lists', 'copies of T3 lists'),
    c.processes && plural(c.processes, 'process', 'processes'),
  ].filter(Boolean);
  const kept = c.kept ? ` · kept ${plural(c.kept, 'checkout')} with work in it` : '';
  return `leftovers of ended work: ${parts.length ? `${dry ? 'found' : 'removed'} ${parts.join(', ')}` : dry ? 'found none' : 'nothing to remove'}${kept}`;
}

// Finds what ended work left on this machine; without dry, removes it. Work still running stays, and so does a cancelled batch's copy holding work found nowhere else while one of its cards is open.
export function leftovers(ctx, { dry = false, t3 = false } = {}) {
  const c = { checkouts: 0, branches: 0, containers: 0, images: 0, folders: 0, processes: 0, copies: 0, kept: 0 };
  const lines = [];
  const kept = [];
  const fin = finishedCheckouts(ctx, { dry, sweep: true });
  c.checkouts += fin.checkouts;
  c.branches += fin.branches;
  lines.push(...fin.lines.filter((l) => !fin.kept.includes(l)));
  kept.push(...fin.kept);
  if (t3 && !dry) {
    const s = sweepT3Checkouts(ctx);
    c.checkouts += s.removed;
    if (s.removed) lines.push(`removed ${plural(s.removed, 'T3 checkout')} that finished agents left`);
    if (s.stays) kept.push(`${plural(s.stays, 'T3 checkout')} of finished agents ${s.stays === 1 ? 'stays' : 'stay'}: uncommitted changes or commits that exist nowhere else`);
  }
  const containers = containerLeftovers(ctx);
  if (containers.length && !dry) removeDevContainers(containers.map((x) => x.id));
  const still = containers.length && !dry ? new Set(containerLeftovers(ctx).map((x) => x.id)) : new Set();
  for (const x of containers) {
    const what = `the ${x.dev ? 'dev container' : 'container'} ${x.id} of ${x.folder}, ${x.gone ? 'which is gone' : 'which no run works in now'}`;
    if (still.has(x.id)) {
      lines.push(`${what}, stays: docker could not remove it`);
      continue;
    }
    c.containers += 1;
    lines.push(`${dry ? 'would remove' : 'removed'} ${what}`);
  }
  // an image stays while a container uses it, so the images of the gone checkouts go after the containers
  const gone = goneCheckoutFolders(ctx);
  const images = [...new Set([...(gone.length ? devImagesOf(gone) : []), ...endedLabelImages(ctx)])];
  if (images.length && !dry) removeImages(images);
  const imagesStay = images.length && !dry ? new Set(devImageRefs()) : new Set();
  for (const ref of images) {
    if (imagesStay.has(ref)) {
      lines.push(`the image ${ref}, of a checkout that is gone, stays: docker could not remove it`);
      continue;
    }
    c.images += 1;
    lines.push(`${dry ? 'would remove' : 'removed'} the image ${ref}, of a checkout that is gone`);
  }
  if (!dry) forgetGoneDevBoxes(ctx);
  for (const dir of tempLeftovers(ctx.env)) {
    if (!dry && !removeFolder(dir)) {
      lines.push(`the test folder ${dir} stays: it could not be removed`);
      continue;
    }
    c.folders += 1;
    lines.push(`${dry ? 'would remove' : 'removed'} the test folder ${dir}`);
  }
  const copies = staleWatchCopies(ctx.root);
  if (!dry) for (const f of copies) fs.rmSync(f, { force: true });
  c.copies = copies.length;
  if (copies.length) lines.push(`${dry ? 'would remove' : 'removed'} ${plural(copies.length, 'copy of T3 lists', 'copies of T3 lists')} that ended watchers left`);
  const ended = endedRunProcesses(ctx.root);
  const orphans = processLeftovers(ctx.root).filter((p) => !ended.some((x) => x.pid === p.pid));
  if (!dry) stopLeft([...ended, ...orphans].map((p) => p.pid));
  for (const p of ended) {
    c.processes += 1;
    lines.push(`${dry ? 'would stop' : 'stopped'} process ${p.pid}, whose run has ended: ${p.cmd.slice(0, 160)}`);
  }
  for (const p of orphans) {
    c.processes += 1;
    lines.push(`${dry ? 'would stop' : 'stopped'} process ${p.pid}, whose starter ${p.starter} is gone: ${p.cmd.slice(0, 160)}`);
  }
  c.kept = kept.length;
  const found = c.checkouts + c.branches + c.containers + c.images + c.folders + c.processes + c.copies;
  return { counts: c, found, lines, kept, line: countsLine(c, { dry }) };
}

const lastSweep = processCache();
let t3Since = null;

// what the sweep last said about the checkouts it keeps, kept on this machine: a restarted engine repeats it only when the set changes
const saidFile = (root) => localDir(root, 'sweep.json');

function keptSaidOf(root) {
  const said = readJson(saidFile(root), null);
  return typeof said?.kept === 'string' ? said.kept : null;
}

// The engine's pass: the first one of an engine process and then one every ten minutes; T3's checkouts once an hour, as T3 is asked about each agent.
export function sweepDue(root, now = realMs()) {
  const last = lastSweep.get(root);
  return last == null || now - last >= SWEEP_EVERY_MS;
}

export function engineSweep(ctx, now = realMs()) {
  if (!sweepDue(ctx.root, now)) return [];
  lastSweep.set(ctx.root, now);
  t3Since ??= now;
  const t3 = now - t3Since >= T3_EVERY_MS;
  if (t3) t3Since = now;
  const r = leftovers(ctx, { t3 });
  const said = [];
  if (r.found) said.push(r.line);
  const keptKey = r.kept.join('\n');
  const was = keptSaidOf(ctx.root);
  if (r.kept.length && was !== keptKey) {
    if (!r.found) said.push(r.line);
    said.push(...r.kept);
  }
  if (was !== keptKey) writeJson(saidFile(ctx.root), { kept: keptKey });
  return said;
}
