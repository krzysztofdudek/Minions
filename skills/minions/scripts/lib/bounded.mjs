// git with a time limit that stays in the caller's session, so what it starts can still ask on the terminal
// With --alone it is in a session of its own, where nothing can ask, and ends what it started also when its caller is gone
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { pidAlive, sleepSync } from './util.mjs';
import { realMs } from './clock.mjs';

// git.mjs reads this exit code as a call stopped at its limit
const TIMED_OUT = 124;

function parents() {
  if (process.platform === 'linux') {
    return fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).flatMap((n) => {
      try {
        const stat = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
        return [[Number(n), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])]];
      } catch {
        return [];
      }
    });
  }
  const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
  return (r.stdout ?? '').split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((p) => p.length === 2 && p[0] !== r.pid);
}

function descendants(root) {
  const all = parents();
  const found = [root];
  for (let i = 0; i < found.length; i++) for (const [pid, parent] of all) if (parent === found[i]) found.push(pid);
  return found.slice(1);
}

function signal(pids, name) {
  for (const pid of pids) {
    try {
      process.kill(pid, name);
    } catch {}
  }
}

function gone(pids, ms) {
  const end = realMs() + ms;
  while (pids.some((pid) => pidAlive(pid))) {
    if (realMs() > end) return false;
    sleepSync(20);
  }
  return true;
}

// SIGTERM first: ssh asking for a passphrase turns the terminal's echo back on only when it can catch the signal
function stopStarted() {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true });
    return;
  }
  const first = descendants(process.pid);
  signal(first, 'SIGTERM');
  gone(first.filter((pid) => pid !== child.pid), 500);
  const rest = [...new Set([...first, ...descendants(process.pid)])];
  signal(rest, 'SIGKILL');
  // git is this process's own child: it stays a zombie until the event loop runs, so it is not waited for
  gone(rest.filter((pid) => pid !== child.pid), 10000);
}

const [ms, ...args] = process.argv.slice(2);
const alone = args[0] === '--alone';
if (alone) args.shift();
const caller = process.ppid;
const child = spawn('git', args, { stdio: 'inherit' });
const timer = setTimeout(() => {
  stopStarted();
  process.exit(TIMED_OUT);
}, Number(ms));
// a caller that is killed cannot say so: its child is handed to another parent, and on Windows only its number is free
if (alone) {
  setInterval(() => {
    if (process.ppid === caller && pidAlive(caller)) return;
    stopStarted();
    process.exit(TIMED_OUT);
  }, 100);
}
child.on('error', (e) => {
  process.stderr.write(e.message);
  process.exit(127);
});
child.on('exit', (code) => {
  clearTimeout(timer);
  process.exit(code ?? 128);
});
