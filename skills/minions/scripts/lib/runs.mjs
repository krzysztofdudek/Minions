import { logPath, newLog, sweepLogs } from './logs.mjs';
import { failingLines } from './failures.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, runToEnd } from './spawns.mjs';
import { fileURLToPath } from 'node:url';
import { SCRIPT } from './context.mjs';
import { NEXT, writerId } from './store.mjs';
import { git, head, dirtyFiles, topLevel, commonDir, depthOf, isAncestor } from './git.mjs';
import { LockHeld, adoptLock, dirLock, lockHolder, ownerOnlyDir, groupAlive, pidAlive, stopGroup, randomBase36, readJson, tailLines, writeJson, short, secs, samePath, readText, sha256File, shq } from './util.mjs';
import { imageTagsOf, lockImageTags, removeImages } from './containers.mjs';
import { endRunIn, enterBox } from './shared-box.mjs';
import { launchSpec } from './runners.mjs';
import { splitId } from './ids.mjs';
import { gapDuring } from './rounds.mjs';
import { clockMs, realMs } from './clock.mjs';
import { resolvedCriterion } from './cmd-board.mjs';
import { reserveCheckCopy, makeCheckCopy, endCheckCopy } from './batches.mjs';
import { takeSuite, inSuite, suiteEnv } from './suites.mjs';
import { FAMILY, RUN_MARK, endedRunProcesses, runMarkFor, markedPids, signalMarked } from './marks.mjs';
import { readerOf, readOutcomes, fillTests, CUT_OFF, couldNotStart } from './outcomes.mjs';

export { CUT_OFF };

const UNCAUGHT_HOOK = fileURLToPath(new URL('./uncaught.cjs', import.meta.url));

// node reads NODE_OPTIONS with a backslash inside quotes as an escape, so a Windows path is written with each one doubled
function withUncaughtHook(env, file) {
  const kept = env.NODE_OPTIONS ?? '';
  const hook = `--require "${UNCAUGHT_HOOK.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
  return { ...env, NODE_OPTIONS: kept ? `${kept} ${hook}` : hook, MINIONS_UNCAUGHT: file, MINIONS_UNCAUGHT_KEPT: kept };
}

// what the outermost Node process of a run said as it ended, the last one when several ran one after another; undefined when none did
function readUncaught(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  fs.rmSync(file, { force: true });
  const last = text.trim().split('\n').at(-1);
  return last ? last === 'uncaught' : undefined;
}

export function probesDir(root) {
  return path.join(root, '.minions', 'probes');
}

export function substitute(cmd, vars) {
  return String(cmd).replace(/(["']?)\{(probes|dir|root)\}((?:\\\s|[^\s"'])*)/g, (all, q, name, rest) => {
    const v = vars[name];
    if (v == null) return all;
    const token = v + rest;
    // a space the command escapes itself stays escaped: only the folder is quoted
    if (!q && /\\\s/.test(rest)) return /[\s\\]/.test(v) ? `"${v}"${rest}` : token;
    if (q || !/[\s\\]/.test(token)) return q + token;
    return `"${token}"`;
  });
}

// the project's code runs only in its dev container, so a path a probe names is the same inside and out: the board's folders are mounted
// at their own paths, and the folders of this machine are not passed on, since they do not exist there
const NOT_PASSED = /^MINIONS_(DIR|HOME|WORKTREES|REVIEW_CODE|ROOT|PROBES)$/;
// a Mac has no /proc: there ps shows each process's environment after its command only with -E (on a Mac -e lists every process instead)
const TAGGED = 'tagged() { if [ -d /proc/self ]; then for f in /proc/[0-9]*/environ; do grep -qazx "MINIONS_RUN=$1" "$f" 2>/dev/null && { p=${f#/proc/}; echo "${p%/environ}"; }; done; else ps -axEww 2>/dev/null | awk -v t="$1" \'index(" " $0 " ", " MINIONS_RUN=" t " ") { print $1 }\'; fi; }';
// a killed process can still run for a moment after the kill, so the run waits until each one it killed is gone or a zombie
const STATE = 'state() { if [ -d /proc/self ]; then awk \'/^State:/ { print substr($2, 1, 1) }\' "/proc/$1/status" 2>/dev/null; else ps -o stat= -p "$1" 2>/dev/null | tr -d \' \' | cut -c1; fi; }';
// no removal here: the run that started a probe removes the folder the probe made (endProbeRun), because a session's removal guard refuses a command as printed when it deletes
const REAP = `${FAMILY}; ${TAGGED}; ${STATE}; killed=; i=0; while :; do now=$(tagged "$1"); [ -z "$now" ] || [ ! -d /proc/self ] || now="$now $(family $now)"; for p in $killed; do s=$(state "$p"); if [ -n "$s" ] && [ "$s" != Z ]; then now="$now $p"; fi; done; [ -n "$now" ] || break; i=$((i+1)); [ "$i" -le 50 ] || break; for p in $now; do kill -9 "$p" 2>/dev/null; done; killed="$killed $now"; sleep 0.1; done`;

// a folder not made yet is resolved through the links of the folder above it, as the checkout is: on macOS the temporary folder lies under a link.
// The native form, as git prints a checkout's top: on Windows the JavaScript form keeps a short name (RUNNER~1), which git's own path does not have
function realFolder(p) {
  if (!p) return null;
  const abs = path.resolve(p);
  const unmade = [];
  let at = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(at), ...unmade);
    } catch {
      const up = path.dirname(at);
      if (up === at) return abs;
      unmade.unshift(path.basename(at));
      at = up;
    }
  }
}

function relativeTo(parent, child) {
  const rel = path.relative(parent, child);
  if (rel === '') return '';
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) ? null : rel;
}

export function probeBox(root, dir, probes = probesDir(root), { inside = fs.existsSync('/.dockerenv'), container = true } = {}) {
  if (!container || inside || !dir) return null;
  const top = realFolder(topLevel(dir));
  if (!top || !(fs.existsSync(path.join(top, '.devcontainer', 'devcontainer.json')) || fs.existsSync(path.join(top, '.devcontainer.json')))) return null;
  const folders = [...new Set([root, probes, commonDir(top)].filter(Boolean).map(realFolder))];
  const outside = folders.filter((f) => relativeTo(top, f) === null);
  const mounts = outside.filter((f) => !outside.some((g) => g !== f && relativeTo(g, f) !== null));
  return { top, root: realFolder(root), probes: realFolder(probes), dir: realFolder(dir), mounts };
}

// whether the board's probes run in the dev container of their checkout: `probes.container`, on unless the owner turned it off
export function probeContainer(ctx) {
  return !!ctx.board().config.get('probes.container');
}

// a probe that did not run for its dev container: it waits for the board's start, or the container could not be brought up
export function probeNotRun(run) {
  return run.check === 'probe' && !run.tampered && (!!run.waits || run.exit === CONTAINER_DOWN);
}

// a run that shows no result: stopped at its time limit, a check whose command could not start, or a probe its dev container kept from running
export function notRunOf(run) {
  return run.exit === CUT_OFF || couldNotStart(run) || probeNotRun(run);
}

// why such a run shows none, the last line of its output named when its command could not start
const CLEAN_FOLDER_NOTE = 'minions: this check ran in a clean folder of its own, made from the commit: what git does not track, such as installed packages, is not there. The command of the check has to bring what it needs: an install step, or the dev container.';
const NOT_FOUND = /command not found|: not found\b|is not recognized as|Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|No module named/i;

// a check that failed for want of something a working checkout holds and a clean folder does not
const lacksWhatItNeeds = (exit, output) => exit !== 0 && (CANNOT_FIND.includes(exit) || NOT_FOUND.test(output));
const CANNOT_FIND = [127, 9009];

// a folder the tool made for a run stands on a commit and on no branch
const ownFolder = (top) => !!top && !git(top, ['symbolic-ref', '-q', 'HEAD'], { allowFail: true }).ok;

export function notRunReason(run) {
  if (probeNotRun(run)) return containerNote(run);
  if (run.exit === CUT_OFF) return 'stopped at its time limit';
  const lines = String(run.tail ?? '').trim().split('\n').map((l) => l.trim());
  const said = lines.filter((l) => l !== CLEAN_FOLDER_NOTE).at(-1) ?? '';
  return `its command could not start${said ? `: ${said.slice(0, 200)}` : ''}${lines.includes(CLEAN_FOLDER_NOTE) ? '; it ran in a clean folder of its own, so its command has to bring what it needs: an install step, or the dev container' : ''}`;
}

// the line that says why a probe did not run for its dev container, or null for any other run
export function containerNote(run) {
  if (!probeNotRun(run)) return null;
  return run.waits ? CONTAINER_WAITS : CONTAINER_FAILED;
}

// the folders outside a checkout that its dev container must hold at their own paths, the ones that exist: the board's root and probes
// folders and a worktree's git folder. The tool makes a container again that lacks one only when no process of its user runs in it, so the test run that makes it holds them all
export function outsideFolders(root, dir) {
  const top = realFolder(topLevel(dir));
  if (!top) return [];
  const folders = [...new Set([root, root ? probesDir(root) : null, commonDir(top)].filter(Boolean).map(realFolder))];
  return folders.filter((f) => relativeTo(top, f) === null && fs.existsSync(f));
}

export function probeFolderOf(tag) {
  return `/tmp/minions-probe-${tag}`;
}

// the folders a probe names, as its dev container holds them: a folder of the checkout is named from `start`, where the container starts,
// and a folder outside it keeps its path, with forward slashes: a POSIX shell reads a backslash as an escape, and Windows takes the slash too
function containerFolders(box, start) {
  const at = (f) => {
    const rel = relativeTo(box.top, f);
    if (rel === null) return f.split(path.sep).join('/');
    return rel ? `${start}/${rel.split(path.sep).join('/')}` : start;
  };
  return { probes: at(box.probes), root: at(box.root), dir: at(box.dir) };
}

// the line a worker reads for a probe that passes in the dev container: no call to the container inside it, since a copy would make one again from inside.
// The checkout is named by $MINIONS_WS, which the line sets first from the shell's folder, as the tool's own run does: a move later in the line would change $PWD
export function commandInContainer(box, template) {
  const cmd = substitute(template, containerFolders(box, '$MINIONS_WS'));
  return cmd.includes('$MINIONS_WS') ? `export MINIONS_WS="$PWD"; ${cmd}` : cmd;
}

// the container outlives the command and serves others beside it, so the command gets a home folder of its own: what the image put into the
// home is copied there, and only a big folder is linked, since /tmp can lie in memory. git takes a checkout of another owner only when it is
// named to it, which the setup of a container does for the folder of its own, not for the path the checkout has here
const OWN_HOME = `h="$TMPDIR/home"; mkdir -p "$h"; for f in "\${HOME:-/nowhere}"/.[!.]* "\${HOME:-/nowhere}"/*; do [ -e "$f" ] || continue; if [ "$(du -sk "$f" 2>/dev/null | cut -f1)" -gt 5120 ]; then ln -s "$f" "$h/"; else cp -a "$f" "$h/" 2>/dev/null; fi; done; export HOME="$h"; git config --global --add safe.directory "$MINIONS_WS" 2>/dev/null`;
// what the command makes in the container's own Docker carries its tag, so that the end of the run finds it
const OWN_DOCKER = `if d=$(command -v docker); then mkdir -p "$TMPDIR/bin"; printf '%s\\n' '#!/bin/sh' 'case "\${1:-}" in run|create|build) what=$1; shift; set -- "$what" --label "suite-run=$MINIONS_RUN" "$@" ;; esac' "exec '$d' \\"\\$@\\"" > "$TMPDIR/bin/docker"; chmod +x "$TMPDIR/bin/docker"; export PATH="$TMPDIR/bin:$PATH"; fi`;

// box: probeBox's, with the container `id` and the checkout `here` in it
export function containerCommand(box, template, env = {}, timeout, tag = randomBase36(12)) {
  const folders = containerFolders(box, '$MINIONS_WS');
  const cmd = substitute(template, folders);
  const passed = Object.entries(env).filter(([k, v]) => /^MINIONS_/.test(k) && !NOT_PASSED.test(k) && v != null).map(([k, v]) => `--remote-env ${shq(`${k}=${v}`)} `).join('');
  const limit = timeout ? `timeout -k 10 ${timeout} ` : '';
  const inner = `cd ${shq(box.here)} || exit ${CONTAINER_DOWN}; export MINIONS_WS="$PWD"; export MINIONS_DIR="${folders.dir}" MINIONS_ROOT="${folders.root}" MINIONS_PROBES="${folders.probes}"; mkdir -p "$TMPDIR" && { ${OWN_HOME}; ${OWN_DOCKER}; cd "${folders.dir}"; } || exit ${CONTAINER_DOWN}; ${limit}sh -c "$1"; s=$?; case $s in 1) s=${RAN_RED};; ${RAN_RED}) s=${RAN_RED + 1};; esac; exit $s`;
  // the client of the container exits 1 when it could not run the command at all, as a command that shows its fault does: the command's own 1 comes back as another code
  // the processes a run starts carry its tag, and the run ends them in the container when it ends and when it is stopped: a stop reaches the client of the container, not the processes it started there.
  // The container serves other runs at the same moment, so only what carries the tag is ended
  const work = probeFolderOf(tag);
  const into = `devcontainer exec --container-id ${shq(box.id)}`;
  const reap = `${into} sh -c ${shq(REAP)} minions-reap ${shq(tag)} >/dev/null 2>&1`;
  const temp = [`TMPDIR=${work}`, `TMP=${work}`, `TEMP=${work}`].map((kv) => `--remote-env ${shq(kv)} `).join('');
  return `reap() { ${reap}; }; trap 'reap; exit 143' HUP INT TERM; ${into} --remote-env ${shq(`MINIONS_RUN=${tag}`)} ${temp}${passed}sh -c ${shq(inner)} minions-probe ${shq(cmd)}; s=$?; trap - HUP INT TERM; reap; case $s in 1) echo ${shq(CONTAINER_FAILED)} >&2; s=${CONTAINER_DOWN};; ${RAN_RED}) s=1;; esac; exit $s`;
}

// dev-container probes are not supported on Windows, where a Linux container cannot hold a Windows checkout at its own path.
// The refusal is a node command: cmd.exe, the system's shell there, does not end a command at a semicolon, so an echo and an exit would leave the exit code at 0 and the probe would count as passed
export const WINDOWS_REFUSAL = 'Dev-container probes are not supported on Windows: run this probe on Linux or macOS, or in a checkout with no dev container, where it runs on the machine itself';
export function windowsRefusal() {
  return `node -e "process.stderr.write('${WINDOWS_REFUSAL}\\n'); process.exitCode = 125"`;
}

export const CONTAINER_WAITS = "the dev container of this checkout waits for the board's start: nothing is built";
export const CONTAINER_FAILED = 'the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe';
// the code a probe ends with when its dev container could not be brought up or made again: sysexits' EX_UNAVAILABLE. Not 125, which the Windows refusal ends with, and a refusal is a red probe
export const CONTAINER_DOWN = 69;
const RAN_RED = 171;

// the command a probe runs, and what the run that started it ends once the probe has ended. Called by the process that runs the command:
// the dev container is noted as used by it. A probe whose dev container cannot be had does not run: exit 69
export async function probeRun(box, cmd, env = {}, timeout, { waits = false, gone } = {}) {
  if (process.platform === 'win32') return { cmd: windowsRefusal(), folder: null };
  if (waits) return { cmd: `echo ${shq(CONTAINER_WAITS)} >&2; exit 125`, folder: null };
  const tag = randomBase36(12);
  const failed = (why) => ({ cmd: `echo ${shq(CONTAINER_FAILED)} >&2; echo ${shq(why)} >&2; exit ${CONTAINER_DOWN}`, folder: null });
  let entered;
  try {
    entered = await enterBox({ dir: box.top, root: box.root, extra: box.mounts, pid: process.pid, run: tag, gone });
  } catch (e) {
    return failed(e.message);
  }
  if (!entered) return failed('the checkout has no settings of a dev container');
  return { cmd: containerCommand({ ...box, id: entered.id, here: entered.here }, cmd, env, timeout, tag), folder: { id: entered.id, tag, note: entered.note } };
}

// the run ends in the container what the probe left there, with its folder; the removal is the tool's own, not a command an agent types.
// The note goes last: while it stays, the next run ends what this one left
export function endProbeRun({ id, tag, note }) {
  const r = endRunIn(id, tag);
  if (r.error || r.status !== 0) throw new Error((r.error?.message || r.stderr || `exit ${r.status}`).trim());
  fs.rmSync(note, { force: true });
}

// the command of a probe that runs in a dev container. A check copy's folder exists only once the process that runs the probe made it,
// so the box is found there, for a copy and for a checkout alike
export async function boxedProbeRun(spec, dir, options = {}) {
  const box = probeBox(spec.root, dir, spec.probes, { container: spec.container !== false, inside: options.inside ?? spec.inside });
  return box ? probeRun(box, spec.cmd, spec.env, spec.timeout, { waits: !!spec.waits, gone: options.gone }) : null;
}

export function exclusiveLockDir(name) {
  return path.join(os.tmpdir(), `minions-exclusive-${name.replace(/[^A-Za-z0-9_-]/g, '_')}.lock`);
}

export function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore' });
    else {
      process.kill(-pid, 'SIGKILL');
      stopGroup(pid);
    }
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch {}
  }
}

// a command told to stop gets the time to end what it started where its process tree does not reach: a process started in a dev container
// goes on when the client that started it is killed. The shell that runs a check can end before the script it runs does, while the script's
// stop handler still runs, so the wait is for the whole group to be empty, not for the command to exit. What still runs after the grace is killed
const STOP_GRACE_MS = 30000;
const STOP_LOOK_MS = 200;

// whether any process of the group still runs: on Linux a zombie does not count, as the process table shows it; elsewhere it counts until
// its parent reaps it, which the grace bounds
function groupRuns(pgid) {
  if (process.platform === 'linux') return groupAlive(pgid);
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    return e.code !== 'ESRCH';
  }
}

// told to stop with SIGTERM: what still runs when the grace is over is killed, and the stop ends when nothing is left
function stopWhile(still, kill) {
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(late);
      clearInterval(look);
      done();
    };
    const late = setTimeout(() => {
      kill();
      finish();
    }, STOP_GRACE_MS);
    const look = setInterval(() => {
      if (!still()) finish();
    }, STOP_LOOK_MS);
  });
}

// a process that left the command's group (a detached one) keeps the run's mark, so it is stopped with the rest
function stopTree(child, mark) {
  if (process.platform === 'win32' || !child.pid) {
    killTree(child.pid);
    return Promise.resolve();
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    killTree(child.pid);
  }
  signalMarked(mark, 'SIGTERM', child.pid);
  return stopWhile(() => groupRuns(child.pid) || markedPids(mark).length > 0, () => {
    killTree(child.pid);
    signalMarked(mark, 'SIGKILL');
  });
}

// a command that ended on its own can leave what it started running: whatever still carries its mark ends with it
function endMarked(mark) {
  if (!markedPids(mark).length) return Promise.resolve();
  signalMarked(mark, 'SIGTERM');
  return stopWhile(() => markedPids(mark).length > 0, () => signalMarked(mark, 'SIGKILL'));
}

export function execSpecFile(arg, env = process.env) {
  if (!arg) return null;
  if (arg.endsWith('.json')) return arg;
  const m = String(arg).match(/^([RA])([a-z0-9-]+)$/i);
  if (!m || !env.MINIONS_ROOT) return null;
  return path.join(env.MINIONS_ROOT, '.minions', 'local', m[1].toUpperCase() === 'R' ? 'runs' : 'agents', `${m[1].toUpperCase()}${m[2]}.json`);
}

function takeExclusive(lock, check) {
  return dirLock(lock, {
    waitMs: null, staleMs: null, pidCheck: true,
    onWait: (holder) => process.stderr.write(`waiting for the exclusive lock of check ${check}${holder ? ` (held by pid ${holder})` : ''}\n`),
  });
}

// A wrapper started for a command that waits on it (a check, a sweep, a landing's check) ends its command when that command is
// gone, also when it was killed and could not clean up; a detached run and an agent's run carry no parent and outlive it on purpose.
const PARENT_LOOK_MS = 200;

// the builds and starts of dev containers that go now: a signal that ends this process ends them first, since each is a process group of its own
const begun = new Set();
const ENDING = ['SIGHUP', 'SIGINT', 'SIGTERM'];

function endWith(signal) {
  for (const end of begun) end();
  for (const s of ENDING) process.removeListener(s, endWith);
  process.kill(process.pid, signal);
}

// Runs a command that builds or starts a dev container, to its end, its limit, its silence, or the end of the one it works for. `of` is the
// lock it works under: its processes carry it, so that the next holder ends them when this process was killed outright (takeTurn)
export function startLimited(argv, { limitMs, silenceMs = null, gone, of }) {
  const mark = runMarkFor(of);
  const launch = launchSpec(argv, process.env);
  return new Promise((done) => {
    const child = spawn(launch.argv[0], launch.argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true, windowsVerbatimArguments: launch.verbatim, env: { ...process.env, [RUN_MARK]: mark } });
    let ended;
    let silence;
    const end = () => {
      killTree(child.pid);
      signalMarked(mark, 'SIGKILL');
    };
    const cut = (why) => {
      ended ??= why;
      end();
    };
    const sign = () => {
      if (silenceMs == null) return;
      clearTimeout(silence);
      silence = setTimeout(cut, silenceMs, 'silent');
    };
    const limit = setTimeout(cut, limitMs, 'limit');
    const look = setInterval(() => { if (gone?.()) cut('gone'); }, PARENT_LOOK_MS);
    if (!begun.size) for (const s of ENDING) process.on(s, endWith);
    begun.add(end);
    const finish = (result) => {
      clearTimeout(limit);
      clearTimeout(silence);
      clearInterval(look);
      if (begun.delete(end) && !begun.size) for (const s of ENDING) process.removeListener(s, endWith);
      done({ ended, ...result });
    };
    sign();
    child.stdout.on('data', sign);
    child.stderr.on('data', (data) => {
      sign();
      process.stderr.write(data);
    });
    child.on('error', (e) => finish({ status: null, error: e.message }));
    child.on('exit', (status) => {
      // devcontainer up leaves the docker client that started the container, which only passes on its output and holds these pipes: the
      // container runs on without it, and it ends by no other signal
      signalMarked(mark, 'SIGKILL');
      const late = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, 2000);
      child.on('close', () => {
        clearTimeout(late);
        finish({ status: ended ? null : status });
      });
    });
  });
}

// Takes a lock without stopping this process meanwhile: another run of it may be the one that holds the lock. The wait has an end
export async function takeTurn(lock, { waitMs, gone, onWait, late }) {
  const start = realMs();
  let told = false;
  for (;;) {
    try {
      const release = dirLock(lock, { waitMs: -1, staleMs: null, pidCheck: true });
      for (const { pid } of endedRunProcesses(lock)) killTree(pid);
      return release;
    } catch (e) {
      if (!(e instanceof LockHeld)) throw e;
    }
    const holder = lockHolder(lock);
    if (gone?.()) throw new Error('the one it was wanted for has ended');
    if (realMs() - start > waitMs) throw new Error(late(holder));
    if (!told) onWait(holder);
    told = true;
    await new Promise((r) => setTimeout(r, PARENT_LOOK_MS));
  }
}

function parentGone(parent) {
  return process.ppid !== parent || !pidAlive(parent);
}

function onParentGone(parent, fn) {
  if (!parent) return () => {};
  const t = setInterval(() => {
    if (!parentGone(parent)) return;
    clearInterval(t);
    fn();
  }, PARENT_LOOK_MS);
  t.unref();
  return () => clearInterval(t);
}

function removeFiles(files) {
  for (const f of files) if (f) fs.rmSync(f, { force: true });
}

// a probe a time limit stops cannot remove its own folder, so the run that started it does
async function removeTempFolder(dir) {
  for (let i = 0; ; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (i >= 40 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

export async function execMain(arg, parent = null) {
  const specFile = execSpecFile(arg);
  const spec = readJson(specFile, null);
  if (!spec) return 2;
  parent = spec.parent ?? parent;
  let orphaned = false;
  let release = null;
  if (spec.lock && spec.handover) {
    // the command that started this one holds the lock until this one ends: waiting for it here would never end
    release = adoptLock(spec.lock, spec.handover);
    if (!release) {
      fs.appendFileSync(spec.log, `minions: could not take over the exclusive lock of check ${spec.check} from the command that started it: the check did not run\n`);
      writeResult(spec.result, { exit: 127, signal: null, timedOut: false, secs: 0 });
      return 0;
    }
  } else if (spec.lock) {
    release = takeExclusive(spec.lock, spec.check);
  }
  let suiteFree = null;
  if (spec.suite && !inSuite(process.env)) {
    const say = (text) => {
      process.stderr.write(`${text}\n`);
      try { fs.appendFileSync(spec.log, `${text}\n`); } catch {}
    };
    suiteFree = await takeSuite(process.env, { ...spec.suite, log: spec.log }, { say, gone: () => !!parent && parentGone(parent) });
    if (!suiteFree) {
      if (release) release();
      removeFiles([spec.result, spec.log, spec.parent ? specFile : null]);
      return 0;
    }
  }
  const free = async () => {
    const leaving = suiteFree;
    suiteFree = null;
    if (release) release();
    if (leaving) await leaving();
  };
  const started = realMs();
  // a report file's time is the system's, not the tool's clock, which tests move
  const wallStarted = realMs();
  // the engine started this wrapper as the leader of its own group: an agent kept in that group can be stopped through the recorded pid even when the wrapper dies before it writes the agent's
  const inGroup = !!spec.group && process.platform !== 'win32';
  const fd = fs.openSync(spec.log, 'a');
  const watch = !Array.isArray(spec.argv) && spec.result ? `${spec.result}.node` : null;
  if (watch) fs.rmSync(watch, { force: true });
  // a check of a batch runs in a folder of its own, made here and ended here, so the run's checkout is never the batch's own
  let copy = null;
  if (spec.checkCopy) {
    try {
      copy = makeCheckCopy(spec.checkCopy);
    } catch (e) {
      fs.writeSync(fd, `minions: could not make the folder the check runs in: ${e.message}\n`);
      fs.closeSync(fd);
      await free();
      writeResult(spec.result, { exit: 127, signal: null, timedOut: false, secs: 0 });
      return 0;
    }
  }
  let probeFolder = null;
  if (spec.boxed) {
    const run = await boxedProbeRun(spec.boxed, copy ? copy.wt : spec.cwd, { gone: () => !!parent && parentGone(parent) });
    if (run) {
      spec.cmd = run.cmd;
      probeFolder = run.folder;
    }
  }
  const temp = spec.check === 'probe' ? fs.mkdtempSync(path.join(os.tmpdir(), 'minions-probe-')) : null;
  const mark = spec.check ? runMarkFor(spec.set?.MINIONS_ROOT ?? '') : null;
  const imageTags = spec.check === 'probe' ? imageTagsOf(spec.cmd) : [];
  const unlockImages = imageTags.length ? lockImageTags(imageTags) : () => {};
  const result = await new Promise((done) => {
    let timedOut = false;
    let child;
    let settled = false;
    const resolve = (v) => {
      if (!settled) {
        settled = true;
        done(v);
      }
    };
    try {
      const code = spec.code ? process.env.MINIONS_REVIEW_CODE : null;
      const fill = (s) => (code ? String(s).split(CODE_MARK).join(code) : s);
      const own = withAgentEnv(withoutCode(process.env), spec.suite ? { ...spec.set, ...suiteEnv(process.env) } : spec.set, spec.bin);
      if (parent && spec.set?.MINIONS_ROOT) own[STARTER] = `${parent}@${spec.set.MINIONS_ROOT}`;
      const scoped = temp ? { ...own, TMPDIR: temp, TMP: temp, TEMP: temp } : own;
      const marked = mark ? { ...scoped, [RUN_MARK]: mark } : scoped;
      const env = code ? { ...marked, MINIONS_REVIEW_CODE: code } : watch ? withUncaughtHook(marked, watch) : marked;
      const input = spec.input != null ? fill(spec.input) : null;
      const opts = { cwd: copy ? copy.wt : spec.cwd, env, stdio: [input != null ? 'pipe' : 'ignore', fd, fd], detached: process.platform !== 'win32' && !inGroup, windowsHide: true, windowsVerbatimArguments: !!spec.verbatim };
      child = Array.isArray(spec.argv) ? spawn(fill(spec.argv[0]), spec.argv.slice(1).map(fill), opts) : spawn(spec.cmd, { ...opts, shell: spec.shell || true });
      if (spec.pidFile) fs.writeFileSync(spec.pidFile, String(child.pid));
      if (input != null) {
        child.stdin.on('error', () => {});
        child.stdin.end(input);
      }
    } catch (e) {
      fs.writeSync(fd, `minions: could not start the command: ${e.message}\n`);
      resolve({ exit: 127 });
      return;
    }
    let stopping = null;
    const stop = () => {
      stopping ??= stopTree(child, mark);
    };
    const unwatch = onParentGone(parent, () => {
      orphaned = true;
      stop();
    });
    child.on('close', unwatch);
    const timer = spec.timeout ? setTimeout(() => {
      timedOut = true;
      if (inGroup) {
        fs.writeSync(fd, `\nminions: stopped after ${spec.timeout} s (timeout)\n`);
        writeResult(spec.result, { exit: 124, signal: null, timedOut, secs: (realMs() - started) / 1000 });
        stopGroup(process.pid);
      }
      stop();
    }, spec.timeout * 1000) : null;
    child.on('error', (e) => {
      fs.writeSync(fd, `minions: could not start the command: ${e.message}\n`);
      if (timer) clearTimeout(timer);
      if (child.pid == null) resolve({ exit: 127, signal: null, timedOut: false });
    });
    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      if (timedOut) fs.writeSync(fd, `\nminions: stopped after ${spec.timeout} s (timeout)\n`);
      const outcome = { exit: timedOut ? 124 : code ?? (signal ? 128 : 1), signal: signal ?? null, timedOut };
      // what the command started can still run after the command ended, so the result waits until its group and its marked processes are gone
      Promise.resolve(stopping).then(() => endMarked(mark)).then(() => resolve(outcome));
    });
  }).finally(() => {
    removeImages(imageTags);
    unlockImages();
  });
  if ((copy || spec.clean) && spec.check !== 'probe' && lacksWhatItNeeds(result.exit, readText(spec.log))) fs.writeSync(fd, `${CLEAN_FOLDER_NOTE}\n`);
  if (spec.outcomes) {
    try {
      const env = withAgentEnv(withoutCode(process.env), spec.set, spec.bin);
      Object.assign(result, readOutcomes(spec.outcomes, { cwd: copy ? copy.wt : spec.cwd, started: wallStarted, env, shell: spec.shell }));
    } catch (e) {
      result.testsNote = `no test outcomes: reading them failed: ${e.message}`;
    }
  }
  if (temp) await removeTempFolder(temp).catch((err) => fs.writeSync(fd, `minions: could not remove the temporary folder ${temp}: ${err.message}\n`));
  if (probeFolder) {
    try {
      endProbeRun(probeFolder);
    } catch (err) {
      fs.writeSync(fd, `minions: could not end what the probe left in its dev container, its folder ${probeFolderOf(probeFolder.tag)} among it: ${err.message}\n`);
    }
  }
  if (copy) {
    try {
      const stays = endCheckCopy(copy);
      if (stays.length) fs.writeSync(fd, `${stays.join('\n')}\n`);
    } catch (e) {
      fs.writeSync(fd, `minions: could not end the folder the check ran in: ${e.message}\n`);
    }
  }
  fs.closeSync(fd);
  result.secs = (realMs() - started) / 1000;
  if (watch) result.uncaught = readUncaught(watch);
  // a folder made at a commit ends on that commit, wherever the checkout it was asked from has moved to
  if (spec.checkCopy?.commit) result.commit = spec.checkCopy.commit;
  else if (spec.commitAtEnd) {
    const g = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: spec.cwd, encoding: 'utf8', windowsHide: true });
    result.commit = g.status === 0 ? g.stdout.trim() : null;
  }
  await free();
  if (orphaned || (parent && parentGone(parent))) {
    removeFiles([spec.result, spec.log, spec.parent ? specFile : null]);
    return 0;
  }
  writeResult(spec.result, result);
  return 0;
}

// a wrapper that outlives its record (the board was removed while its command ran) leaves nothing behind
function writeResult(file, result) {
  try {
    writeJson(file, result, { make: false });
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

export const CODE_MARK = 'MINIONSREVIEWCODE';

// what a check's command inherits: the process that waits on it and the record it runs for, so a command whose starter is gone is found and stopped
export const STARTER = 'MINIONS_STARTER';

export function withoutCode(env) {
  const out = { ...env };
  delete out.MINIONS_REVIEW_CODE;
  return out;
}

// Node on Windows passes a child the first of case-insensitive duplicates in sorted order
export function pathKey(env) {
  return Object.keys(env).filter((k) => k.toUpperCase() === 'PATH').sort()[0] ?? 'PATH';
}

export function withAgentEnv(base, set, bin) {
  const env = { ...base, ...set };
  const key = pathKey(env);
  env[key] = [bin, env[key]].filter(Boolean).join(path.delimiter);
  return env;
}

function runSet(ctx, dir) {
  return { MINIONS_DIR: dir, MINIONS_ROOT: ctx.root, MINIONS_PROBES: probesDir(ctx.root) };
}

function inherited(ctx) {
  return withoutCode({ ...process.env, ...ctx.env });
}

function batchWorktree(ctx, o, top) {
  if (!top || !o.batch) return false;
  const x = ctx.board().batches.get(o.batch);
  return !!x && !x.here && !!x.worktree && samePath(x.worktree, top);
}

// The folder of its own a check runs in, or null when it runs where it was started. A check on the target started in the checkout somebody works in
// runs on the commit that checkout stands on: nothing of the run lands there, and nothing uncommitted there is part of it.
function checkFolder(ctx, o, top, commit) {
  if (batchWorktree(ctx, o, top)) return reserveCheckCopy(ctx, top, `${o.batch}-${o.check}`);
  if (!commit || o.where !== 'target' || !ctx.board().config.check(o.check)) return null;
  const target = ctx.targetCheckoutIfAny(o.repo ?? null);
  return target && samePath(target, top) ? reserveCheckCopy(ctx, top, `target-${o.check}`, commit) : null;
}

// the process that runs the probe (execMain) finds or makes its dev container, from what it is given here
// `box` is the one already found for the checkout; a check copy has none yet
function boxedProbe(ctx, o, waits = false, box = null) {
  const env = Object.fromEntries(Object.entries(inherited(ctx)).filter(([k, v]) => /^MINIONS_/.test(k) && v != null));
  return { root: ctx.root, probes: o.probes ?? probesDir(ctx.root), cmd: o.cmd, env, timeout: o.timeout, waits, container: probeContainer(ctx), inside: box ? false : undefined };
}

// a check copy has no dev container of its own: the one it would start is the checkout's
function probeWaits(ctx, o, { top, box, copy }) {
  if (o.check !== 'probe' || !ctx.board().paused) return false;
  return !!box || (!!copy && !!probeBox(ctx.root, top, o.probes ?? probesDir(ctx.root), { container: probeContainer(ctx) }));
}

// a run of a configured check is a full suite and takes a place among the machine's suites; a landing's, a gate's or a release's check goes ahead of a worker's proof run
function suiteOf(ctx, o) {
  if (o.probe || o.check === 'probe') return undefined;
  const b = ctx.board();
  if (!b.config.check(o.check)) return undefined;
  const of = (o.group ?? (o.batch ? [o.batch] : [])).map((id) => b.label(id)).join(' ');
  const first = o.where === 'landing' || o.where === 'target';
  const what = o.where === 'landing' ? `the landing check ${o.check}${of ? ` of ${of}` : ''}`
    : o.where === 'target' ? `check ${o.check} on the target${of ? ` for the landing of ${of}` : ''}`
      : o.where === 'review' ? `check ${o.check} of a review`
        : `check ${o.check}${of ? ` of ${of}` : ''}`;
  return { what, board: path.basename(ctx.root), first };
}

function execOnce(ctx, { cmd, cwd, set, timeout, lock, check, log, checkCopy, clean, suite, boxed, outcomes }) {
  const token = randomBase36(10);
  const dir = ownerOnlyDir(ctx.local('runs'));
  const specFile = path.join(dir, `.x-${token}.json`);
  const resultFile = path.join(dir, `.x-${token}.result.json`);
  // the wait is told by this process, whose output reaches the person at the terminal and whoever runs the tool inside its own process; the wrapper then takes the lock over, since it and its check can outlive this process when it is killed
  const release = lock ? takeExclusive(lock, check) : null;
  try {
    writeJson(specFile, { cmd, cwd, set, shell: ctx.board().config.get('shell'), log, result: resultFile, timeout, check, lock: lock ?? undefined, handover: release?.token, parent: process.pid, checkCopy, clean, boxed, suite, outcomes }, { mode: 0o600 });
    ctx.beforeWait?.();
    runToEnd(process.execPath, [SCRIPT, '_exec', specFile], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true, env: inherited(ctx) });
  } finally {
    if (release) release();
  }
  const r = readJson(resultFile, { exit: 127, secs: 0 });
  fs.rmSync(specFile, { force: true });
  fs.rmSync(resultFile, { force: true });
  return r;
}

export function checkoutState(dir) {
  const top = topLevel(dir);
  return top ? { top, commit: head(top) } : { top: null, commit: null };
}

export function whereOf(ctx, dir) {
  const b = ctx.board();
  const top = topLevel(dir) ?? dir;
  for (const x of b.openBatches()) if (x.worktree && samePath(x.worktree, top)) return { where: 'batch', batch: x.id };
  for (const r of b.reviews.values()) if (!r.verdict && r.kind === 'debt' && r.worktree && samePath(r.worktree, top)) return { where: 'review', review: r.id };
  const target = ctx.targetCheckoutIfAny(null);
  if (target && samePath(target, top)) return { where: 'target' };
  return { where: 'other' };
}

// how a run's test outcomes are read: by the reader its check names, or not at all, with the line that says why; a probe is one act, not a suite, and reads none
function readerFor(ctx, o) {
  if (o.probe || o.check === 'probe') return undefined;
  const chk = ctx.board().config.check(o.check);
  if (!chk || (o.cmd !== chk.cmd && o.cmd !== chk.only)) return { note: `no test outcomes: ${o.check} is not run as a configured check, so nothing names how to read them` };
  const reader = readerOf(chk.outcomes);
  if (!reader) return { note: `no test outcomes: check ${o.check} names no way to read them (checks.${o.check}.outcomes)` };
  return !o.only && chk.only && reader.file ? { ...reader, beside: { whole: chk.cmd, chosen: chk.only } } : reader;
}

function commandOf(ctx, o, dir) {
  const cmd = substitute(o.cmd, { probes: o.probes ?? probesDir(ctx.root), dir, root: ctx.root });
  return o.only ? fillTests(cmd, o.only, ctx.board().config.get('shell')) : cmd;
}

const GAP_RERUNS = 2;

export function runCommand(ctx, o) {
  const cwd = o.cwd;
  const top = topLevel(cwd);
  const commit = top ? head(top) : null;
  // a folder of its own is made and ended by the process that runs the check (execMain)
  const copy = checkFolder(ctx, o, top, commit);
  const dirty = !copy?.commit && top ? dirtyFiles(top, [ctx.rec], { tracked: true }).length > 0 : false;
  const runDir = copy ? copy.wt : cwd;
  const box = o.check === 'probe' && !copy ? probeBox(ctx.root, runDir, o.probes ?? probesDir(ctx.root), { container: probeContainer(ctx) }) : null;
  const waits = probeWaits(ctx, o, { top, box, copy });
  const cmd = commandOf(ctx, o, runDir);
  const outcomes = readerFor(ctx, o);
  const boxed = o.check === 'probe' && (box || copy) ? boxedProbe(ctx, o, waits, box) : undefined;
  const runsDir = ownerOnlyDir(ctx.local('runs'));
  const tmpLog = path.join(runsDir, `.log-${randomBase36(10)}.log`);
  const lock = o.exclusive ? exclusiveLockDir(o.check) : null;
  const suite = suiteOf(ctx, o);
  const set = { ...runSet(ctx, runDir), ...o.set };

  if (o.detach) {
    const [ev] = ctx.append([(prev, nextNo) => {
      const no = nextNo('run');
      const log = newLog(ctx.root, `R${no}.log`);
      const specFile = path.join(runsDir, `R${no}.json`);
      writeJson(specFile, { cmd, cwd, set, shell: ctx.board().config.get('shell'), log, result: path.join(runsDir, `R${no}.result.json`), timeout: o.timeout, lock, check: o.check, commitAtEnd: !!top, started: clockMs(), limitRerun: !!o.limitRerun, checkCopy: copy ?? undefined, clean: ownFolder(top), boxed, suite, outcomes, only: o.only ?? undefined }, { mode: 0o600 });
      const child = spawn(process.execPath, [SCRIPT, '_exec', `R${no}`], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...inherited(ctx), MINIONS_ROOT: ctx.root } });
      child.unref();
      return {
        do: 'run', no: NEXT, check: o.check, cmd: o.cmd, repo: o.repo ?? null, where: o.where, batch: o.batch ?? undefined, group: o.group ?? undefined, review: o.review ?? undefined,
        probe: o.probe ?? undefined, commit, ...onLine(ctx, o, commit), dirty, state: 'running', pid: child.pid, expect: o.expect ?? 'pass', not_covered: o.notCovered ?? undefined, asked: o.only ?? undefined,
        ci_branch: o.ciBranch ?? undefined,
      };
    }]);
    return ev;
  }

  let r;
  let flaky = false;
  const attempts = 1 + (o.retries ?? 0);
  let sawRed = false;
  fs.writeFileSync(tmpLog, '');
  let cut = 0;
  let limitRerun = !!o.limitRerun;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) fs.appendFileSync(tmpLog, `\nminions: attempt ${i + 1} of ${attempts}\n`);
    const started = clockMs();
    r = execOnce(ctx, { cmd, cwd, set, timeout: o.timeout, lock, check: o.check, log: tmpLog, checkCopy: copy ?? undefined, clean: ownFolder(top), boxed, suite, outcomes });
    if (r.exit === 0) {
      if (sawRed) flaky = true;
      break;
    }
    if (cut < GAP_RERUNS && gapDuring(ctx, started, clockMs())) {
      cut++;
      i--;
      fs.appendFileSync(tmpLog, '\nminions: the engine made no round while this ran: run again, no attempt\n');
      continue;
    }
    if (r.exit === CUT_OFF && !limitRerun) {
      limitRerun = true;
      i--;
      fs.appendFileSync(tmpLog, '\nminions: cut off by its time limit: run once more\n');
      continue;
    }
    if (!couldNotStart({ check: o.check, exit: r.exit })) sawRed = true;
  }
  return recordDone(ctx, o, { commit, dirty, r, flaky, tmpLog, waits });
}

// what a program prints last after an error it did not catch: Node's version line, or a Python traceback that ends in the error; read only when no Node process of the run could tell it, as in a container the run's environment does not reach, or when the program is not Node
const UNCAUGHT_END = /(?:^|\n)Node\.js v\d+\.\d+\.\d+\s*$/;
const UNCAUGHT_PYTHON_END = /(?:^|\n)Traceback \(most recent call last\):\r?\n(?:[ \t][^\r\n]*\r?\n|\r?\n)*[^\s][^\r\n]*\s*$/;

function endsUncaught(output) {
  return UNCAUGHT_END.test(output) || UNCAUGHT_PYTHON_END.test(output);
}

// where the code of a run stands on the target, so that no reader has to ask git
function onLine(ctx, o, commit) {
  if (!commit || !['target', 'landing'].includes(o.where)) return {};
  const b = ctx.board();
  const revert = b.proofs.reverts.get(b.repoKey(o.repo));
  // the count of commits cannot tell a checkout that is behind and has commits of its own
  return { depth: depthOf(o.cwd, commit) ?? undefined, lacks: revert && !isAncestor(o.cwd, revert, commit) ? revert : undefined };
}

function recordDone(ctx, o, { commit, dirty, r, flaky = false, tmpLog, waits = false }) {
  const output = readText(tmpLog);
  const tail = tailLines(output);
  const log = sha256File(tmpLog);
  const uncaught = (r.uncaught ?? endsUncaught(output)) || undefined;
  const failing = r.exit === 0 ? undefined : failingLines(output);
  const [ev] = ctx.append([(prev, nextNo) => ({
    do: 'run', no: NEXT, check: o.check, cmd: o.cmd, repo: o.repo ?? null, where: o.where, batch: o.batch ?? undefined, group: o.group ?? undefined, review: o.review ?? undefined,
    probe: o.probe ?? undefined, commit, ...onLine(ctx, o, commit), dirty, state: 'done', exit: r.exit, secs: Math.round(r.secs * 10) / 10, tail,
    not_covered: o.notCovered ?? undefined, expect: o.expect ?? 'pass', flaky: flaky || undefined, tampered: o.tampered ?? undefined, uncaught, failing, log, waits: waits || undefined,
    asked: o.only ?? undefined, tests: r.tests ?? undefined, tests_note: r.testsNote ?? undefined, ci_branch: o.ciBranch ?? undefined,
  })]);
  fs.renameSync(tmpLog, newLog(ctx.root, `R${ev.no}.log`));
  if (flaky) ev.flakyCard = fileFlaky(ctx, o.check, ev);
  return ev;
}

// Runs commands that are expected to pass, up to `limit` at once, and records them in the order given, as runCommand would one after another: the first red is the last one recorded, and none is started after it. A job marked alone runs with no other.
export function runTogether(ctx, jobs, limit) {
  if (!jobs.length) return [];
  const runsDir = ownerOnlyDir(ctx.local('runs'));
  const token = randomBase36(10);
  const prepared = jobs.map(({ o, alone }, i) => {
    const top = topLevel(o.cwd);
    const commit = top ? head(top) : null;
    const copy = checkFolder(ctx, o, top, commit);
    const box = o.check === 'probe' && !copy ? probeBox(ctx.root, o.cwd, o.probes ?? probesDir(ctx.root), { container: probeContainer(ctx) }) : null;
    const waits = probeWaits(ctx, o, { top, box, copy });
    return {
      o, alone: !!alone, top, copy, waits, boxed: o.check === 'probe' && (box || copy) ? boxedProbe(ctx, o, waits, box) : undefined,
      commit,
      dirty: !copy?.commit && top ? dirtyFiles(top, [ctx.rec], { tracked: true }).length > 0 : false,
      log: path.join(runsDir, `.log-${token}-${i}.log`),
      file: path.join(runsDir, `.x-${token}-${i}.json`),
      result: path.join(runsDir, `.x-${token}-${i}.result.json`),
    };
  });
  const many = path.join(runsDir, `.x-${token}.json`);
  try {
    return together(ctx, prepared, limit, many);
  } finally {
    for (const x of prepared) for (const f of [x.file, x.result, x.log]) fs.rmSync(f, { force: true });
    fs.rmSync(many, { force: true });
  }
}

// the jobs of a group that work in a batch's checkout each run in a folder of their own, made and ended by the process that runs each job
function together(ctx, prepared, limit, many) {
  prepared.forEach((x) => {
    const dir = x.copy?.wt ?? x.o.cwd;
    const cmd = commandOf(ctx, x.o, dir);
    fs.writeFileSync(x.log, '');
    writeJson(x.file, { cmd, cwd: x.o.cwd, set: runSet(ctx, dir), shell: ctx.board().config.get('shell'), log: x.log, result: x.result, timeout: x.o.timeout, check: x.o.check, checkCopy: x.copy ?? undefined, clean: ownFolder(x.top), boxed: x.boxed, outcomes: readerFor(ctx, x.o) }, { mode: 0o600 });
  });
  writeJson(many, { limit: Math.max(1, limit), parent: process.pid, jobs: prepared.map((x) => ({ file: x.file, result: x.result, alone: x.alone })) }, { mode: 0o600 });
  ctx.beforeWait?.();
  const started = clockMs();
  runToEnd(process.execPath, [SCRIPT, '_exec-many', many], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true, env: inherited(ctx) });
  const ended = clockMs();
  const out = [];
  for (const x of prepared) {
    const r = readJson(x.result, null);
    // jobs start in order and none after a red, so a job before the first red without a result could not be started at all
    if (!r || (r.exit !== 0 && gapDuring(ctx, started, ended))) {
      out.push(runCommand(ctx, x.o));
      break;
    }
    if (r.exit === CUT_OFF) {
      out.push(runCommand(ctx, { ...x.o, limitRerun: true }));
      break;
    }
    out.push(recordDone(ctx, x.o, { commit: x.commit, dirty: x.dirty, r, tmpLog: x.log, waits: x.waits }));
    if (r.exit !== 0) break;
  }
  return out;
}

export async function execManyMain(arg) {
  const spec = readJson(arg, null);
  if (!spec) return 2;
  const jobs = spec.jobs ?? [];
  let next = 0;
  let running = 0;
  let alone = false;
  let red = false;
  let gone = false;
  let pump = () => {};
  const unwatch = onParentGone(spec.parent, () => {
    gone = true;
    pump();
  });
  await new Promise((done) => {
    pump = () => {
      while (!gone && !red && !alone && next < jobs.length && running < spec.limit && !(jobs[next].alone && running > 0)) {
        const job = jobs[next++];
        running++;
        if (job.alone) alone = true;
        execMain(job.file, spec.parent).catch(() => {}).then(() => {
          running--;
          if (job.alone) alone = false;
          if ((readJson(job.result, null)?.exit ?? 1) !== 0) red = true;
          pump();
        });
      }
      if (!running && (gone || red || next >= jobs.length)) done();
    };
    pump();
  });
  unwatch();
  if (gone || (spec.parent && parentGone(spec.parent))) removeFiles([arg, ...jobs.flatMap((j) => [j.file, j.result, readJson(j.file, null)?.log])]);
  return 0;
}

function fileFlaky(ctx, check, ev) {
  const b = ctx.board();
  const title = `check ${check} is flaky`;
  const open = [...b.cards.values()].some((c) => c.tags.includes('flaky') && c.title === title && !['done', 'dropped'].includes(b.column(c)));
  if (open) return null;
  const [c] = ctx.append([{ do: 'card.add', no: NEXT, title, plain: title, why: `R${ev.no} went red, then green on ${short(ev.commit)} with no change`, criteria: [resolvedCriterion(title)], class: 'standard', kind: 'defect', area: null, tags: b.filedTagsOf([], ['flaky']), after: [], caused_by: [], from: ev.id, repo: ev.repo ?? null, rank: b.maxRank() + 1 }]);
  return `filed card ${c.no}: ${title}`;
}

function removeOldStartFiles(dir, pattern, keep = new Set()) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (!pattern.test(name) || keep.has(name)) continue;
    const file = path.join(dir, name);
    if (!readJson(file, null)?.env) continue;
    try { fs.rmSync(file, { force: true }); } catch {}
  }
}

function runningAgentFiles(b, writer) {
  const running = [...b.agents.values()].filter((a) => a.state === 'running' && splitId(a.id)[0] === writer && pidAlive(a.pid));
  return new Set(running.map((a) => `A${a.first}.json`));
}

export function reconcileRuns(ctx) {
  removeOldStartFiles(ctx.local('runs'), /^(R[a-z0-9-]+|\.x-[a-z0-9]+)\.json$/);
  let b;
  try {
    b = ctx.board();
  } catch {
    return;
  }
  sweepLogs(ctx.root, b);
  const writer = writerId(ctx.root);
  removeOldStartFiles(ctx.local('agents'), /^A[a-z0-9-]+\.json$/, runningAgentFiles(b, writer));
  const ends = [];
  // the record keeps whole seconds: a run started in the second a gap ended would look cut by it
  const cutByGap = (r, spec, green) => !green && !!spec?.cwd && gapDuring(ctx, spec.started ?? Date.parse(r.at), clockMs());
  for (const r of b.runs.values()) {
    if (r.state !== 'running' || splitId(r.id)[0] !== writer) continue;
    const resultFile = ctx.local('runs', `R${r.first}.result.json`);
    const res = readJson(resultFile, null);
    const logFile = logPath(ctx.root, `R${r.first}.log`);
    const specFile = ctx.local('runs', `R${r.first}.json`);
    const spec = readJson(specFile, null);
    if (res) {
      let out = '';
      try { out = readText(logFile); } catch {}
      const gap = cutByGap(r, spec, res.exit === 0);
      // a run the time limit stopped runs once more, unless it is the run once more already
      const limit = !gap && res.exit === CUT_OFF && !spec?.limitRerun && !!spec?.cwd;
      ends.push({ r, spec, cut: gap || limit, files: [resultFile, specFile], ev: { do: 'run.end', run: r.id, state: gap ? 'gap' : limit ? 'cut' : 'done', exit: res.exit, secs: Math.round(res.secs * 10) / 10, tail: tailLines(out), failing: res.exit === 0 ? undefined : failingLines(out), commit: res.commit ?? undefined, log: fs.existsSync(logFile) ? sha256File(logFile) : undefined, tests: res.tests ?? undefined, tests_note: res.testsNote ?? undefined } });
    } else if (!pidAlive(r.pid)) {
      const cut = cutByGap(r, spec, false);
      ends.push({ r, spec, cut, files: [], ev: { do: 'run.end', run: r.id, state: cut ? 'gap' : 'lost', exit: null, secs: null, tail: '' } });
    }
  }
  if (!ends.length) return;
  // two commands that reconcile at once both see the run open: only the one that records its end starts it again
  const written = new Set(ctx.appendBuilt((events) => {
    const ended = new Set(events.filter((e) => e.do === 'run.end').map((e) => e.run));
    return ends.filter((x) => !ended.has(x.r.id)).map((x) => x.ev);
  }).map((e) => e.run));
  ctx.wrote ||= written.size > 0;
  const again = [];
  for (const x of ends) {
    if (!written.has(x.r.id)) continue;
    for (const f of x.files) fs.rmSync(f, { force: true });
    if (x.cut) again.push(x);
  }
  for (const { r, spec, ev } of again) {
    runCommand(ctx, {
      check: r.check, cmd: r.cmd, cwd: spec.cwd, repo: r.repo, where: r.where, batch: r.batch, review: r.review, probe: r.probe,
      expect: r.expect, timeout: spec.timeout, exclusive: !!spec.lock, notCovered: r.not_covered, detach: true, limitRerun: ev.state === 'cut', only: r.asked ?? undefined,
    });
  }
}

// the word a run's verdict is shown with: a run its time limit stopped or that could not start is not run
export function verdictWord(run) {
  return run.exit === 0 ? 'green' : notRunOf(run) ? 'not run' : 'RED';
}

export function runLine(b, r) {
  const name = r.probe ? `${b.label(r.probe)} probe` : r.check;
  const where = r.commit ? ` · ${short(r.commit)}` : '';
  const dirty = r.dirty ? ' · dirty' : '';
  if (r.state === 'running') return `R${r.no} ${name} running (pid ${r.pid})${where}`;
  if (r.state === 'gap') return `R${r.no} ${name} cut off by a gap in the engine's rounds: run again${where}`;
  if (r.state === 'cut') return `R${r.no} ${name} cut off by its time limit: run once more${where}`;
  if (r.state === 'lost') return `R${r.no} ${name} lost: its process ended without a result${where}`;
  if (r.tampered) return `R${r.no} ${name} TAMPERED: ${r.tampered} changed since registration${where}`;
  const flaky = r.flaky ? ' · flaky' : '';
  if (notRunOf(r)) return `R${r.no} ${name} not run: ${notRunReason(r)} · ${secs(r.secs)}${where}${dirty}`;
  return r.exit === 0 ? `R${r.no} ${name} green · ${secs(r.secs)}${where}${dirty}${flaky}` : `R${r.no} ${name} RED (exit ${r.exit}) · ${secs(r.secs)}${where}${dirty}`;
}
