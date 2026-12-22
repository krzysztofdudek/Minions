import fs from 'node:fs';
import { pidAlive, randomBase36 } from './util.mjs';

// Every process a probe or a check starts inherits this variable. Its value is the run's mark: the process that started the run (its pid and
// start time, in the pid namespace it runs in) and the board it runs for. A detached process keeps the variable, so it is found by the mark
// after it left the group of the command that started it.
export const RUN_MARK = 'MINIONS_RUN';
const PREFIX = `${RUN_MARK}=`;
const MARK = /^([^.@]+)\.(\d+)\.([^.@]+)\.[a-z0-9]+@([\s\S]*)$/;

// a shell function that adds to the processes it is given all that descend from them: one started with an environment of its own (sudo, env -i)
// has lost the variable that ties it to its run, and is found through its parent only while that parent lives
export const FAMILY = `family() { grep -H ^PPid: /proc/[0-9]*/status 2>/dev/null | awk -F '[/:\\t]+' -v given="$*" 'BEGIN { n = split(given, g, " "); for (i = 1; i <= n; i++) run[g[i]] = 1 } { parent[$3] = $6 } END { do { more = 0; for (p in parent) if (!(p in run) && (parent[p] in run)) { run[p] = 1; more = 1 } } while (more); for (p in run) print p }'; }`;

function statOf(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: fields[0], group: Number(fields[2]), start: fields[19] };
  } catch {
    return null;
  }
}

function namespaceOf(pid) {
  try {
    return fs.readlinkSync(`/proc/${pid}/ns/pid`).match(/\[(\d+)\]/)?.[1] ?? null;
  } catch {
    return null;
  }
}

// called by the process that starts the command: that process is the one the mark names
export function runMarkFor(root) {
  const start = statOf(process.pid)?.start ?? 'none';
  return `${namespaceOf(process.pid) ?? 'none'}.${process.pid}.${start}.${randomBase36(12)}@${root}`;
}

// the processes whose environment carries a run mark, with the mark; nothing where the processes cannot be read
function inheritors() {
  let names;
  try {
    names = fs.readdirSync('/proc');
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let env;
    try {
      env = fs.readFileSync(`/proc/${name}/environ`, 'utf8').split('\0');
    } catch {
      continue;
    }
    const v = env.find((x) => x.startsWith(PREFIX));
    if (v) out.push({ pid: Number(name), mark: v.slice(PREFIX.length) });
  }
  return out;
}

export function markedPids(mark) {
  if (!mark) return [];
  return inheritors().filter((x) => x.mark === mark).map((x) => x.pid);
}

// a process still in the group the signal was sent to is left out: a second SIGTERM kills a script whose trap reset itself to end its work
export function signalMarked(mark, signal, sentToGroup = null) {
  for (const pid of markedPids(mark)) {
    if (sentToGroup && statOf(pid)?.group === sentToGroup) continue;
    try {
      process.kill(pid, signal);
    } catch {}
  }
}

// the process that started a run is gone when it has ended, became a zombie, or its pid was taken by another process since
function runGoes(pid, start) {
  const s = statOf(pid);
  return !!s && s.start === start && s.state !== 'Z' && s.state !== 'X';
}

// two machines can have the same number for their pid namespace, and none has the same boot
function bootOf() {
  try {
    return fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() || null;
  } catch {
    return null;
  }
}

// names a process so that it is told later from another one that has its number; null where the processes cannot be read
export function ownerOf(pid) {
  const parts = [namespaceOf(pid), pid, statOf(pid)?.start, bootOf()];
  return parts.every(Boolean) ? parts.join('.') : null;
}

// true or false only when it is certain; null for an owner that cannot be seen from here: of another machine, boot or pid namespace, or one whose entry cannot be read
export function ownerLives(owner) {
  const [ns, pid, start, boot] = String(owner).split('.');
  if (!boot || ns !== namespaceOf(process.pid) || boot !== bootOf()) return null;
  const s = statOf(pid);
  if (!s) return pidAlive(Number(pid)) ? null : false;
  return s.start === start && s.state !== 'Z' && s.state !== 'X';
}

function cmdOf(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
  } catch {
    return '';
  }
}

// processes a run started whose run is gone: only those of this pid namespace and this board, and never the process that asks
export function endedRunProcesses(root) {
  const ns = namespaceOf(process.pid);
  if (!ns) return [];
  const out = [];
  for (const { pid, mark } of inheritors()) {
    if (pid === process.pid) continue;
    const m = mark.match(MARK);
    if (!m || m[1] !== ns || m[4] !== root || runGoes(m[2], m[3])) continue;
    out.push({ pid, cmd: cmdOf(pid) });
  }
  return out;
}
