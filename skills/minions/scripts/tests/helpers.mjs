import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import { findCommand } from '../lib/args.mjs';
import { cli, prepareAll } from '../lib/cli.mjs';
import { COMMANDS } from '../lib/commands.mjs';
import { boardState, ownerState } from './state.mjs';
import { addCards } from '../lib/cmd-board.mjs';
import { takeBrings } from '../lib/bring.mjs';
import { forgetProcessCaches, pidAlive, stopGroup } from '../lib/util.mjs';
import { forgetAnswers } from '../lib/git.mjs';
import { killTree } from '../lib/runs.mjs';
import { stopsFile } from '../lib/runners.mjs';
import { testClock } from '../lib/clock.mjs';
import { simulatedDocker, withoutSimulatedDocker } from './sim/docker/docker.mjs';
import { everyActWritten } from './Every act written kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.resolve(HERE, '..', 'minions.mjs');
export const TOOL = `node ${SCRIPT.split(path.sep).join('/')}`;
export const BIN = path.resolve(HERE, '..', '..', '..', '..', 'bin');

// a probe's command is POSIX shell text: on Windows there is no /bin/sh, so it runs under the bash the CI steps use
export const POSIX_SHELL = process.platform === 'win32' ? 'bash' : '/bin/sh';
// a path as a probe's command sees it: forward slashes, which a POSIX shell takes unchanged on Windows too
export const shellPath = (p) => p.split(path.sep).join('/');
// bash runs a file without an extension only when it is marked executable, which Node's mode does not do on Windows
export function markRunnable(file) {
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o755);
    return;
  }
  const r = spawnSync(POSIX_SHELL, ['-c', `chmod +x "${shellPath(file)}"`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`chmod +x failed: ${r.stderr}`);
}

// scripts/test.sh asks the tool for the folders its dev container must hold, from the skills folder beside it: a test folder that runs it gets that folder
export function linkTool(dir) {
  const link = path.join(dir, 'skills');
  if (!fs.existsSync(link)) fs.symlinkSync(path.resolve(HERE, '..', '..', '..'), link, 'dir');
}

export const skillPart = (name) => fs.readFileSync(path.resolve(HERE, '..', '..', 'references', `${name}.md`), 'utf8');

export function readSpec() {
  const docs = path.resolve(HERE, '..', '..', '..', '..', 'docs');
  const index = fs.readFileSync(path.join(docs, 'spec.md'), 'utf8');
  const parts = [...index.matchAll(/^- \[[^\]]+\]\((Specification\/[^)]+)\)$/gm)].map((m) => fs.readFileSync(path.join(docs, decodeURIComponent(m[1])), 'utf8'));
  return [index, ...parts].join('\n');
}

// how long a test waits for an event before it calls it missing: a busy machine runs a whole agent round in tens of seconds
export const PATIENCE = 180000;

// MINIONS_TEST_PROCESSES=1 starts the tool as a process for every command: the check full and CI set it
export const PROCESSES = !!process.env.MINIONS_TEST_PROCESSES;
const KEEPS_RUNNING = new Set(['hub', 'hook', '_exec']);
// also with processes: older() and olderAdd() run the tool inside the test
await prepareAll();

function setEnv(next) {
  for (const k of Object.keys(process.env)) if (!(k in next)) delete process.env[k];
  for (const [k, v] of Object.entries(next)) process.env[k] = v;
}

function capture(stream) {
  const was = stream.write;
  const got = { text: '', restore: () => (stream.write = was) };
  stream.write = (chunk, enc, cb) => {
    got.text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(typeof enc === 'string' ? enc : 'utf8');
    const done = typeof enc === 'function' ? enc : cb;
    if (done) done();
    return true;
  };
  return got;
}

export function runInside(args, { cwd, env, input }) {
  const was = { cwd: process.cwd(), env: { ...process.env } };
  try {
    process.chdir(cwd);
  } catch {
    return null;
  }
  setEnv(env);
  forgetProcessCaches();
  const out = capture(process.stdout);
  const err = capture(process.stderr);
  let code;
  try {
    code = cli(args, { cwd: process.cwd(), env: process.env, stdin: () => input ?? '' });
  } finally {
    out.restore();
    err.restore();
    // a process that ends takes its memory with it, and the test may call the tool's functions next in this one
    forgetProcessCaches();
    setEnv(was.env);
    process.chdir(was.cwd);
  }
  if (typeof code?.then === 'function') throw new Error(`minions ${args.join(' ')} keeps running: start it as a process`);
  return { code, out: out.text, err: err.text, all: out.text + err.text };
}

export function startsProcess(args) {
  const { name } = findCommand(args);
  // the engine's loop keeps running, while one pass of it ends by itself
  if (name === '_engine' && !args.includes('--once')) return true;
  // the lines of a requirement are read by several git processes at once, and their answer is waited for
  return PROCESSES || KEEPS_RUNNING.has(name) || (name === 'impact' && args.includes('--lines'));
}

// `of` is the program the wait is for, started through track(): once it has ended and the condition still does not hold, it never will
export async function until(what, cond, ms = PATIENCE, of = null, every = 50) {
  const end = Date.now() + ms;
  const said = () => (typeof what === 'function' ? what() : what);
  for (;;) {
    // read before the condition, so what the program did last is seen by it
    const ended = of?.ended;
    const v = await cond();
    if (v) return v;
    if (ended) throw new Error(`${said()}: the program it waits for ended with ${ended.signal ?? `code ${ended.code}`}, after it printed:\n${of.printed() || 'nothing'}`);
    if (Date.now() > end) throw new Error(`timed out: ${said()}`);
    await new Promise((r) => setTimeout(r, every));
  }
}

// a board that is still being built is answered with a notice at once: the state is asked again until the board is there
export function boardOf(ask, what = 'the board is built') {
  return until(what, async () => {
    const s = await ask();
    return s && !s.building ? s : null;
  });
}

// a file another process writes can be read while it is half written
export function jsonWhenWhole(file, what = `${file} written whole`) {
  return until(what, () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  });
}

// a stand-in that appends its pid creates the file before it writes the line: read empty, the pid is 0, which no process has
export function firstPid(file, what = `a pid written into ${file}`) {
  return until(what, () => {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {}
    const line = text.split('\n');
    return line.length > 1 ? Number(line[0]) || null : null;
  });
}

// a stand-in that appends its pids creates the file before it writes each line: wait until the lines are whole
export function pidsWhenWhole(file, what = `the pids written into ${file}`) {
  return until(what, () => {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {}
    const pids = text.split('\n').filter(Boolean).map(Number);
    return text.endsWith('\n') && pids.length ? pids : null;
  });
}

// a stand-in agent or check that must still run while the test acts waits for the test's go, not for a time
export function waitForGo(file) {
  return `await (async () => { const fs = await import('node:fs'); const end = Date.now() + ${PATIENCE}; while (!fs.existsSync(${JSON.stringify(file)}) && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); })();\n`;
}

export function tmpDir(prefix = 'minions-test-') {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// for a test whose subject needs paths with no space (the tool carries only those in a runner's prompt, and falls back to the system's temporary folder for an inbox), when the system's temporary folder holds one
function plainTmpDir(prefix = 'minions-test-') {
  for (let dir = fs.realpathSync.native(os.tmpdir()); ; dir = path.dirname(dir)) {
    if (!/\s/.test(dir)) {
      try {
        return fs.realpathSync.native(fs.mkdtempSync(path.join(dir, prefix)));
      } catch {}
    }
    if (path.dirname(dir) === dir) throw new Error(`no folder above ${os.tmpdir()} without a space takes a test folder`);
  }
}

// the checkout a batch or a review opened, read from the line that opened it: its path may hold spaces
function recordOfLead(e, fields) {
  const last = e.events().reduce((a, x) => (x.n > a.n ? x : a));
  const n = last.n + 1;
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), `${JSON.stringify({ id: `older.${n}`, n, at: last.at, by: 'lead', ...fields })}\n`);
}

const cardId = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === Number(no)).id;

// no command agrees a requirement for the session any more, but the records of older boards hold such agreements
export function agreedBySession(e, ...nos) {
  recordOfLead(e, { do: 'card.accept', cards: nos.map((no) => cardId(e, no)), session: true, tests: 'own' });
}

// no command records a rule without the owner's words any more, but the lead's answer to a question is a ruling of its own, and the records of older boards hold such rulings
export function ruledByLead(e, text, scopes, fields = {}) {
  const no = Math.max(0, ...e.events().filter((x) => x.do === 'decision').map((x) => x.no)) + 1;
  recordOfLead(e, { do: 'decision', no, text, scope: scopes.map((s) => (s.startsWith('card:') ? `card:${cardId(e, s.slice(5))}` : s)), replaces: [], meets: 'card', ...fields });
}

export function wtOf(out) {
  return out.match(/^[BV]\d+ open: .* · (.+)$/m)[1];
}

export function git(cwd, ...args) {
  forgetAnswers();
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

const own = tmpDir('minions-tests-');
process.once('exit', () => {
  const made = asksTheRealDocker ? [] : (docker?.made() ?? []);
  if (made.length) {
    process.exitCode = 1;
    process.stderr.write(`this test file made a container or an image (docker ${made[0]}) while it was told that there are none: call askTheRealDocker() after its imports\n`);
  }
  fs.rmSync(own, { recursive: true, force: true });
});
process.env.SUITE_STOPS ||= own;

// git in the tests and in every process they start reads no settings of the machine or the runner: identity, line endings and signing are the tests' own
const gitConfig = path.join(own, 'gitconfig');
// automatic maintenance runs in the background after a commit and changes .git while a test copies or removes it
fs.writeFileSync(gitConfig, '[user]\n\tname = Test\n\temail = test@example.com\n[core]\n\tautocrlf = false\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n');
process.env.GIT_CONFIG_GLOBAL = gitConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';

// the folders the tool and git fall back to when no variable of theirs is set lie in the tests' own folder, so no command a test starts reaches the settings of the user who runs the suite
function ownHome(dir) {
  return { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: path.join(dir, '.config'), APPDATA: path.join(dir, 'AppData', 'Roaming') };
}

Object.assign(process.env, ownHome(path.join(own, 'user')));
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.T3CODE_WORKFLOWS;

// a removed checkout is asked after in Docker, and in a test that is not about containers the answer is always none
const docker = simulatedDocker(path.join(own, 'docker'));
if (docker) process.env.PATH = [docker.dir, process.env.PATH].join(path.delimiter);
let asksTheRealDocker = false;

// a test file about containers calls this before its first test: it and every process it starts then ask the machine's own Docker
export function askTheRealDocker() {
  asksTheRealDocker = true;
  process.env.PATH = withoutSimulatedDocker();
}

let template = null;

function templateRepo() {
  if (template) return template;
  const dir = path.join(own, 'repo');
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), 'hello\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  template = dir;
  return dir;
}

// fs.cpSync of Node 22 on Windows loses a destination path with letters outside ASCII
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dest);
    else fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
  }
}

// a copy of one repository made per test file: on macOS and Windows every git start is slow
export function makeRepo(dir) {
  copyTree(templateRepo(), dir);
  return dir;
}

export function cloneRepo(from, to) {
  git(path.dirname(from), 'clone', '-q', '-c', 'core.autocrlf=false', from, to);
  return to;
}

export function commitFile(dir, file, text, msg = `change ${file}`) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
  return git(dir, 'rev-parse', 'HEAD');
}

export function node(code) {
  return `node -e "${code.replace(/"/g, '\\"')}"`;
}

// The content of a reading of the board, without what the instant of the reading moves: the instant itself, the seconds of
// work taken to the instant, and each window's start and end (a day or a week back from that instant), so two readings
// taken in different milliseconds compare equal.
export function readingOf(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  if (s.branches?.periods) for (const period of ['day', 'week']) delete s.branches.periods[period];
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  const instant = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v);
  const drop = (o) => {
    if (Array.isArray(o)) return o.forEach(drop);
    if (!o || typeof o !== 'object') return;
    const windowed = instant(o.from);
    for (const k of Object.keys(o)) {
      if (instant(o[k]) && (k === 'from' || (k === 'to' && windowed))) delete o[k];
      else drop(o[k]);
    }
  };
  drop(s);
  return s;
}

// Two readings of the board taken in different milliseconds differ in the start of each window they count back from their own instant
// ("in the last 24 hours", "in the last 7 days"), and the rule's cost counts its two windows back from its instant the same way, so a comparison leaves their starts and ends out too.
export function withoutWindowStarts(state) {
  const s = JSON.parse(JSON.stringify(state));
  for (const period of ['day', 'week']) {
    if (s.decidedWithout?.[period]) delete s.decidedWithout[period].from;
    if (s.branches?.periods) delete s.branches.periods[period];
  }
  return s;
}

// a time zone in which it is now about noon, so a test that counts days does not see one end under it
export function midday(now = Date.now()) {
  const offset = 12 - new Date(now).getUTCHours();
  return { TZ: offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}` };
}

// The page and the commands must agree on "today". One zone for the whole run keeps every read on one local day, so a run across midnight cannot split them.
export function oneLocalDay(fn) {
  return async (t) => {
    const zone = process.env.TZ;
    Object.assign(process.env, midday());
    try {
      return await fn(t);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  };
}

function agentDirs(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return [...(path.basename(dir) === 'agents' ? [dir] : []), ...entries.filter((entry) => entry.isDirectory()).flatMap((entry) => agentDirs(path.join(dir, entry.name)))];
}

const readOr = (file, fallback) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
};

// an agent that is still starting has no pid file yet: only the record names the wrapper that is about to start it.
// A test may record a bystander's pid as an agent's, so only an agent the engine wrote a start file for counts.
function wrapperPids(agents) {
  const events = path.resolve(agents, '..', '..', 'events');
  if (!fs.existsSync(events)) return [];
  return fs.readdirSync(events).flatMap((f) => readOr(path.join(events, f), '').split(/\r?\n/)).flatMap((line) => {
    if (!line.includes('"agent.start"')) return [];
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return [];
    }
    const file = (end) => path.join(agents, `A${ev.no}${end}`);
    return ev.do === 'agent.start' && fs.existsSync(file('.json')) && !fs.existsSync(file('.result.json')) ? [ev.pid] : [];
  });
}

// an agent with a result has ended: on Windows its process number can go to another process soon after, so it is not stopped
function childPids(agents) {
  return fs.readdirSync(agents).filter((f) => /^A[a-z0-9-]+\.pid$/i.test(f) && !fs.existsSync(path.join(agents, f.replace(/\.pid$/i, '.result.json')))).map((f) => Number(readOr(path.join(agents, f), 0)));
}

// a detached agent the engine starts still writes into its board's folder after the command that started it has ended
function endAgents(base) {
  const dirs = agentDirs(base);
  for (const pids of [wrapperPids, childPids]) {
    for (const pid of dirs.flatMap(pids)) if (pidAlive(pid)) killTree(pid);
  }
}

// A test that fails or hangs may never reach its own stop, so each test file ends every server, hub and engine it started.
const liveChildren = new Set();
const alive = (child) => child.exitCode === null && child.signalCode === null;

export function track(child) {
  liveChildren.add(child);
  child.once('exit', () => liveChildren.delete(child));
  let printed = '';
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', (d) => { printed = (printed + d).slice(-4000); });
  child.printed = () => printed;
  // on close, not on exit: by then all it printed has arrived
  child.once('close', (code, signal) => { child.ended = { code, signal }; });
  return child;
}

async function endChildren() {
  const live = [...liveChildren].filter(alive);
  for (const child of live) {
    try { child.kill('SIGTERM'); } catch {}
  }
  for (let i = 0; i < 200 && live.some(alive); i++) await new Promise((r) => setTimeout(r, 50));
  for (const child of live) {
    if (alive(child)) { try { child.kill('SIGKILL'); } catch {} }
  }
}

if (process.env.NODE_TEST_CONTEXT) after(endChildren);

process.once('exit', () => {
  for (const child of liveChildren) {
    if (alive(child)) { try { child.kill('SIGKILL'); } catch {} }
  }
});

// every process started with a folder's environment inherits the folder's path under this name, so the folder's removal finds it in whatever group or
// session it put itself, and finds no process the folder did not start. Only Linux shows the environment of another process.
const STARTED_IN = 'SUITE_FOLDER';
const liveEnvs = new Set();

function killStarted(base) {
  if (process.platform !== 'linux') return [];
  const mark = `${STARTED_IN}=${base}`;
  const found = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map(Number).filter((pid) => pid !== process.pid && readOr(`/proc/${pid}/environ`, '').split('\0').includes(mark));
  for (const pid of found) {
    try { process.kill(pid, 'SIGKILL'); } catch {}
  }
  return found;
}

async function endStarted(base) {
  const end = Date.now() + PATIENCE;
  for (let left = killStarted(base); left.length; left = killStarted(base)) {
    if (Date.now() > end) throw new Error(`processes started in ${base} did not end: ${left.join(' ')}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// a signal's handler runs only when the event loop polls, which a row of synchronous tests never lets it do: two immediates cross one poll
const turn = () => new Promise((r) => setImmediate(() => setImmediate(r)));

// a test file told to stop reaches neither a test's finally nor after(): it ends what its folders started, then stops as it was told
for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const child of liveChildren) {
      if (alive(child)) { try { child.kill('SIGKILL'); } catch {} }
    }
    for (const e of liveEnvs) {
      endAgents(e.base);
      killStarted(e.base);
    }
    process.kill(process.pid, signal);
  });
}

// a command runs in a process group of its own: a kill stops only the command, and the group is where what it started and left running is found
const GROUPED = process.platform !== 'win32';

function groupMembers(pgid) {
  if (process.platform === 'linux') {
    const found = [];
    for (const n of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(n)) continue;
      let stat;
      try {
        stat = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
      } catch {
        continue;
      }
      const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (state === 'Z' || state === 'X' || Number(group) !== pgid) continue;
      let command = '';
      try {
        command = fs.readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
      } catch {}
      found.push({ pid: Number(n), command });
    }
    return found;
  }
  const r = spawnSync('ps', ['-axo', 'pid=,pgid=,command='], { encoding: 'utf8', timeout: 15000 });
  if (r.error) throw r.error;
  return r.stdout.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return m && Number(m[2]) === pgid ? [{ pid: Number(m[1]), command: m[3].trim() }] : [];
  });
}

function leftRunning(pgid) {
  if (!GROUPED || !pgid) return '';
  let members;
  try {
    members = groupMembers(pgid).filter((m) => m.pid !== pgid);
  } catch (err) {
    return `\nthe processes it started could not be listed: ${err.message.split('\n')[0]}`;
  }
  stopGroup(pgid);
  if (!members.length) return '\nnothing it started was still running';
  return `\nprocesses it started that were still running after the kill (pid, then command; now stopped):\n${members.map((m) => `${m.pid} ${m.command}`).join('\n')}`;
}

export class Env {
  constructor({ git: withGit = true, name = 'repo', processes = false, env = {}, plain = false, traces = false } = {}) {
    this.processes = processes;
    this.traces = traces;
    this.base = plain ? plainTmpDir() : tmpDir();
    const tmp = path.join(this.base, 'tmp');
    if (plain) fs.mkdirSync(tmp);
    this.fixed = plain ? { TMPDIR: tmp, TMP: tmp, TEMP: tmp, ...env } : env;
    this.dir = path.join(this.base, name);
    if (withGit) makeRepo(this.dir);
    else fs.mkdirSync(this.dir, { recursive: true });
    this.wt = path.join(this.base, 'worktrees');
    liveEnvs.add(this);
  }
  env(extra = {}) {
    const PATH = [BIN, process.env.PATH].join(path.delimiter);
    const base = { ...process.env };
    // Windows names this variable Path in any case, so a second key for it would give a command two PATHs
    for (const k of Object.keys(base)) if (k.toUpperCase() === 'PATH') delete base[k];
    delete base.MINIONS_ROOT;
    delete base.MINIONS_DIR;
    delete base.MINIONS_BY;
    delete base.MINIONS_AGENT;
    delete base.MINIONS_REVIEW_CODE;
    delete base.MINIONS_SUITE;
    delete base.MINIONS_RESOURCE;
    delete base.MINIONS_HUB_KEY;
    // init takes the T3 thread of the session that runs it as the board's lead thread: a board of a test has none unless the test gives one
    delete base.T3CODE_THREAD_ID;
    const e = { ...base, PATH, MINIONS_WORKTREES: path.join(this.wt, '{name}'), MINIONS_HOME: path.join(this.base, 'home'), [STARTED_IN]: this.base, ...ownHome(path.join(this.base, 'user')), ...this.fixed, ...extra };
    for (const [k, v] of Object.entries(extra)) if (v === undefined) delete e[k];
    return e;
  }
  run(args, opts = {}) {
    const r = args[0] === 'add' && !this.traces ? this.olderAdd(args, opts) : this.runCommand(args, opts);
    // a board that init makes stands as one written before tracing began and before a board named its product, unless the test asks for a new one with traces: true
    const at = args.indexOf('--root');
    const dir = at >= 0 && args[at + 1] ? path.resolve(opts.cwd ?? this.dir, args[at + 1]) : (opts.cwd ?? this.dir);
    if (args[0] === 'init' && r.code === 0 && !this.traces && fs.existsSync(path.join(dir, '.minions', 'events'))) beforeTracing({ dir });
    return r;
  }
  runCommand(args, { cwd = this.dir, input, env = {}, processes = this.processes } = {}) {
    if (!processes && !startsProcess(args)) {
      const r = runInside(args, { cwd, env: this.env(env), input });
      if (r) return r;
    }
    // input over the size of the socket buffer that Node passes it through hung a whole test file on macOS with Node 20:
    // the command reads it from a file, as from a shell's redirect
    const file = input == null ? null : path.join(own, `input-${randomUUID()}`);
    let fd = null;
    if (file) {
      fs.writeFileSync(file, input);
      fd = fs.openSync(file, 'r');
    }
    let r;
    // a process of its own may move a ref or a checkout that this process kept an answer about
    forgetAnswers();
    try {
      r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', stdio: [fd ?? 'pipe', 'pipe', 'pipe'], env: this.env(env), timeout: PATIENCE, killSignal: 'SIGKILL', detached: GROUPED });
    } finally {
      forgetAnswers();
      if (fd != null) fs.closeSync(fd);
      if (file) fs.rmSync(file, { force: true });
    }
    if (r.error?.code === 'ETIMEDOUT') throw new Error(`minions ${args.join(' ')} did not end within ${PATIENCE / 1000} s and was killed\n${r.stdout ?? ''}${r.stderr ?? ''}${leftRunning(r.pid)}`);
    const res = { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
    res.all = res.out + res.err;
    return res;
  }
  ok(args, opts) {
    const r = this.run(args, opts);
    if (r.code !== 0) throw new Error(`minions ${args.join(' ')} exited ${r.code}\n${r.all}`);
    return r.out;
  }
  // a board written before the product setting decided what a board holds names none, and its cards change the repository it lies in: add as it was, always inside this process
  olderAdd(args, { cwd = this.dir, input, env = {} } = {}) {
    return this.addWith(takeBrings, args, { cwd, input, env });
  }
  addWith(shape, args, { cwd, input, env }) {
    const { run } = COMMANDS.add;
    COMMANDS.add.run = (ctx) => addCards(ctx, shape);
    try {
      return runInside(args, { cwd, env: this.env(env), input });
    } finally {
      COMMANDS.add.run = run;
    }
  }
  // no command gives a card that changes the product words of its own on a board that traces its work, but the records of older boards hold such cards
  // and the tool files some itself: add as it was, always inside this process
  older(args, { cwd = this.dir, input, env = {}, fails = false } = {}) {
    const r = this.addWith(undefined, args, { cwd, input, env });
    if (fails) return r;
    if (r.code !== 0) throw new Error(`minions ${args.join(' ')} exited ${r.code}\n${r.all}`);
    return r.out;
  }
  json(args, opts) {
    return JSON.parse(this.ok([...args, '--json'], opts));
  }
  state(opts = {}) {
    return boardState({ cwd: opts.cwd ?? this.dir, env: this.env(opts.env) });
  }
  // what the owner's list is made of; what another program reads of it is owner --json
  owner(opts = {}) {
    return ownerState({ cwd: opts.cwd ?? this.dir, env: this.env(opts.env), period: opts.period });
  }
  events() {
    const dir = path.join(this.dir, '.minions', 'events');
    // A writer appends under the record lock and this read takes none, so the last line can be cut short while it is written; a line that does not parse is skipped.
    const parse = (l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    };
    return fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean).flatMap(parse));
  }
  async cleanup() {
    testClock.reset();
    // read before the removal begins: a removal that fails has deleted part of the folder by then
    const left = leftBehind(this.dir);
    endAgents(this.base);
    await endStarted(this.base);
    // not rmSync's own maxRetries: on Node 22 it does not return while a process still writes into the folder
    for (let i = 0; ; i++) {
      try {
        fs.rmSync(this.base, { recursive: true, force: true });
        liveEnvs.delete(this);
        await turn();
        return;
      } catch (err) {
        if (i >= 80 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(err.code)) throw failing(err, left);
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
}

// every process a test file starts inherits this run key: test.sh names the run, and a plain run takes the number of the runner that started the file, which all its files share
process.env.SUITE_RUN ||= String(process.ppid);
// a busy machine must not hold the sweeps of the suite back: a test that wants a busy machine sets its own readings
// not a MINIONS_ name: the demo test drops those, and its board would then read the real load of the machine
process.env.SUITE_LOAD ||= '0';

export function withEnv(opts, fn) {
  return async (t) => {
    await turn();
    const started = Date.now();
    const e = new Env(opts);
    try {
      await fn(e, t);
      everyActWritten(e.base);
    } catch (err) {
      throw err?.explained ? err : failing(err, stopsText(started));
    } finally {
      await e.cleanup();
    }
  };
}

export function explainFailure(fn) {
  const explained = (err, e, started) => {
    let text;
    try {
      text = explanation(e);
    } catch (x) {
      text = `the explanation failed: ${x.message}`;
    }
    return failing(err, `${stopsText(started)}\n\n${text}`);
  };
  return (e, t) => {
    const started = Date.now();
    let r;
    try {
      r = fn(e, t);
    } catch (err) {
      throw explained(err, e, started);
    }
    return r && typeof r.then === 'function' ? r.catch((err) => { throw explained(err, e, started); }) : r;
  };
}

function failing(err, text) {
  const out = new Error(`${err?.message ?? err}\n\n${text}`, { cause: err });
  out.explained = true;
  return out;
}

function stopsText(started) {
  let text = '';
  try {
    text = fs.readFileSync(stopsFile(), 'utf8');
  } catch {}
  const lines = text.split('\n').filter((line) => {
    try {
      return Date.parse(JSON.parse(line).at) >= started;
    } catch {
      return false;
    }
  });
  return `--- minions stops made while this test ran\n${lines.length ? lines.join('\n') : 'none'}`;
}

// the last lines of each log that the runs and the agents of a test folder wrote
function runLogs(dir) {
  const local = path.join(dir, '.minions', 'local');
  const parts = [];
  let days = [];
  try {
    days = fs.readdirSync(path.join(local, 'log'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {}
  for (const [sub, of] of [['runs', /(^R|^\.log-).*\.log$/], ['agents', /^A.*\.log$/]]) {
    for (const folder of [path.join(local, sub), ...days.map((day) => path.join(local, 'log', day))]) {
      let names = [];
      try {
        names = fs.readdirSync(folder).filter((n) => of.test(n)).sort();
      } catch {}
      for (const n of names) {
        let text = '';
        try {
          text = fs.readFileSync(path.join(folder, n), 'utf8');
        } catch {}
        parts.push(`--- ${sub}/${n}\n${text.split('\n').slice(-300).join('\n')}`);
      }
    }
  }
  return parts;
}

function explanation(e) {
  const parts = runLogs(e.dir);
  const board = e.run(['next']);
  parts.push(`--- minions next\n${String(board.all ?? '')}`);
  parts.push(placesText(e));
  return `the logs of the runs and agents this test made, and the engine's state:\n${parts.join('\n')}`;
}

// read from the file, not from the engine's view: that view drops a holder whose process it finds gone, and a failure must show such a
// place with its process as not alive
function placesText(e) {
  let record;
  try {
    record = JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'suites.json'), 'utf8'));
  } catch {
    return '--- full test suites: no place taken or waited for';
  }
  const at = (ms) => (ms ? new Date(ms).toISOString() : 'not yet');
  const lines = ['--- full test suites: places taken and waited for'];
  for (const [kind, list] of [['running', record.running], ['waiting', record.waiting]]) {
    for (const h of list ?? []) {
      lines.push(`${kind}: ${h.what}${h.board ? ` on ${h.board}` : ''} (pid ${h.pid}, process alive: ${pidAlive(h.pid) ? 'yes' : 'no'}), waiting since ${at(h.since)}, took its place ${at(h.at)}${h.log ? `, its log: ${h.log}` : ''}`);
    }
  }
  if (lines.length === 1) lines.push('none');
  return lines.join('\n');
}

// the logs and the end of the record of a test folder, read before its removal begins
function leftBehind(dir) {
  const events = path.join(dir, '.minions', 'events');
  let record = '';
  try {
    record = fs.readdirSync(events).sort().flatMap((f) => fs.readFileSync(path.join(events, f), 'utf8').split(/\r?\n/).filter(Boolean)).slice(-100).join('\n');
  } catch {}
  return `the logs of the runs and agents this test made, and the end of its record, read before its folder was removed:\n${runLogs(dir).join('\n')}\n--- the record ends with\n${record}`;
}

export function script(env, name, code) {
  const file = path.join(env.base, 'scripts', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  return `node "${file}"`;
}

// the environment for a call that a check makes in somebody else's place, only to time it: without the mark of the run, whose board the tool would refuse to write
export const OTHERS_ENV = "Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'MINIONS_OF_RUN'))";

// a command that shows a fault, whole as text: the name says only what the script is
export function probeScript(env, name, code) {
  return inlineScript(code);
}

// a check then lists the results that results.txt of its folder holds, one on each line: passed, failed or skipped, then the name
export function listsResults(env, check = 'fast') {
  const read = script(env, 'results.mjs', "import fs from 'node:fs';\nif (fs.existsSync('results.txt')) process.stdout.write(fs.readFileSync('results.txt', 'utf8'));\n");
  env.ok(['set', `checks.${check}.outcomes`, `command ${read}`, '--words', 'its results are read from a file']);
}

// a command that carries its whole script, as a finding of a review gives it: no file of the board or of this machine, and no quote inside that a shell would read
export function inlineScript(code) {
  return `node -e "import('data:text/javascript;base64,${Buffer.from(code).toString('base64')}')"`;
}

export function codeOf(out) {
  return out.match(/--code ([a-z0-9]+)/)?.[1];
}

export async function stopByCommand(e, child, args, opts, ms = PATIENCE) {
  const closed = new Promise((r) => child.once('close', r));
  const r = e.run(args, opts);
  let killed = false;
  const late = setTimeout(() => {
    killed = true;
    child.kill('SIGKILL');
  }, ms);
  await closed;
  clearTimeout(late);
  if (killed) throw new Error(`${args.join(' ')} left its process running and the test had to kill it: ${r.all}`);
  if (r.code !== 0) throw new Error(`${args.join(' ')} exited ${r.code}: ${r.all}`);
  return r.out;
}

// the board as it stands while the hub drives it: a live process, this test's own, holds the engine's lock until the call it returns
export function heldByHub(dir) {
  const lock = path.join(dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n`);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: null, parent: process.pid }));
  return () => fs.rmSync(lock, { recursive: true });
}

export async function stopServer(e, child, ms) {
  if (child.exitCode != null || child.signalCode != null) return;
  await stopByCommand(e, child, ['hub', '--stop'], undefined, ms);
}

// A shared record started before its folder ignored events/: git still tracks its event files.
export function trackEvents(repo, recordDir) {
  const rec = path.join(recordDir, '.minions');
  fs.writeFileSync(path.join(rec, '.gitignore'), 'local/\n');
  fs.rmSync(path.join(rec, 'loop'));
  git(repo, 'add', '--', rec);
}

// a record written before tracing began: the tracing record of its init is taken out, so the board starts with no tree and no answer
export function beforeTracing(e) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').filter((line) => !line.includes('"do":"trace"')).join('\n'));
  }
}

export function parts({ meanwhile, blocks, tag, options, context = 'The work needs this settled to go on.', because = 'it keeps the work simple' } = {}) {
  const choices = options ?? [meanwhile ?? 'go on as planned', meanwhile === 'change course' ? 'go on as planned' : 'change course'];
  const flags = ['--context', context];
  for (const c of choices) flags.push('--option', `${c} => the work goes on that way`);
  flags.push('--recommend', '1', '--because', because);
  if (meanwhile != null) flags.push('--meanwhile', String(choices.indexOf(meanwhile) + 1), '--allowed-by', 'go on with what you recommend');
  if (blocks != null) flags.push('--blocks', String(blocks));
  else if (meanwhile != null) return flags;
  else if (tag != null) flags.push('--tag', tag);
  else flags.push('--nothing-waits');
  return flags;
}

// the image reference the devcontainer CLI gives a folder: vsc-<the folder's name>-<sha256 of its path>-uid
export function imageOf(folder) {
  return `vsc-${path.basename(folder)}-${createHash('sha256').update(folder).digest('hex')}-uid:latest`;
}

// stands in for docker; the tool finds it only with PATH set to the returned PATH. `containers` maps each id to the folder its dev container was made
// for, or to { binds } for a container with no label that mounts those folders. `images` maps each image reference to true
export function stubDocker(e, containers, images = {}) {
  const bin = path.join(e.base, 'docker-bin');
  const state = path.join(e.base, 'containers.json');
  const imagesState = path.join(e.base, 'images.json');
  const log = path.join(e.base, 'docker.log');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(state, JSON.stringify(containers));
  fs.writeFileSync(imagesState, JSON.stringify(images));
  fs.writeFileSync(path.join(bin, 'docker'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
const imgs = JSON.parse(fs.readFileSync(${JSON.stringify(imagesState)}, 'utf8'));
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
if (args[0] === 'ps') {
  const label = args.find((a) => a.startsWith('label=devcontainer.local_folder='))?.slice('label=devcontainer.local_folder='.length);
  for (const [id, v] of Object.entries(all)) {
    const dir = typeof v === 'string' ? v : '';
    if (label === undefined) console.log(args.some((a) => /^-[a-z]*q[a-z]*$/.test(a)) ? id : id + '\\t' + dir);
    else if (dir === label) console.log(id);
  }
}
if (args[0] === 'inspect' && args.some((a) => a.includes('json .Mounts'))) {
  for (const id of args.slice(args.findIndex((a) => a.includes('json .Mounts')) + 1)) {
    if (!(id in all)) continue;
    const dir = typeof all[id] === 'string' ? all[id] : null;
    const binds = dir ? [dir] : (all[id].binds ?? []);
    console.log([id, JSON.stringify(dir ? { 'devcontainer.local_folder': dir } : null), JSON.stringify(binds.map((s) => ({ Type: 'bind', Source: s, Destination: s })))].join('\\t'));
  }
}
if (args[0] === 'rm') {
  for (const id of args.slice(1).filter((a) => !a.startsWith('-'))) delete all[id];
  fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(all));
}
if (args[0] === 'images') for (const ref of Object.keys(imgs)) console.log(ref);
if (args[0] === 'build' && args.includes('-t')) {
  imgs[args[args.indexOf('-t') + 1]] = true;
  fs.writeFileSync(${JSON.stringify(imagesState)}, JSON.stringify(imgs));
}
if (args[0] === 'rmi') {
  for (const ref of args.slice(1)) delete imgs[ref];
  fs.writeFileSync(${JSON.stringify(imagesState)}, JSON.stringify(imgs));
}
`, { mode: 0o755 });
  // Windows finds a program by its extension, so the stub is also a script beside a .cmd that runs it with node
  if (process.platform === 'win32') {
    fs.copyFileSync(path.join(bin, 'docker'), path.join(bin, 'docker.js'));
    fs.writeFileSync(path.join(bin, 'docker.cmd'), `@"${process.execPath}" "%~dp0docker.js" %*\r\n`);
  }
  return {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    set: (next) => fs.writeFileSync(state, JSON.stringify(next)),
    left: () => JSON.parse(fs.readFileSync(state, 'utf8')),
    imagesLeft: () => JSON.parse(fs.readFileSync(imagesState, 'utf8')),
    calls: (verb) => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []).filter((c) => c.startsWith(`${verb} `)),
  };
}

// Moves every event recorded so far to the day before, so what is recorded next counts as changed since the start of today (spec 4.1).
export function yesterday(e) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const file = path.join(dir, f);
    const back = (l) => {
      if (!l.trim()) return l;
      const x = JSON.parse(l);
      x.at = new Date(Date.parse(x.at) - 86400000).toISOString().slice(0, 19) + 'Z';
      return JSON.stringify(x);
    };
    const was = fs.statSync(file).mtimeMs;
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').map(back).join('\n'));
    // the rewrite keeps the size; a new time tells a process that keeps the record it read that the file changed
    const at = new Date(Math.max(Date.now(), was + 1000));
    fs.utimesSync(file, at, at);
  }
}

// no agent files a requirement any more, so a finding's proposal stands only in an older record: this makes the added card <no> the one such a record holds
export function olderRecordCard(e, no, fields) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const file = path.join(dir, f);
    const text = fs.readFileSync(file, 'utf8');
    const next = text.split('\n').map((l) => {
      if (!l.trim()) return l;
      const x = JSON.parse(l);
      return x.do === 'card.add' && x.no === no ? JSON.stringify({ ...x, ...fields }) : l;
    }).join('\n');
    if (next === text) continue;
    const was = fs.statSync(file).mtimeMs;
    fs.writeFileSync(file, next);
    const at = new Date(Math.max(Date.now(), was + 1000));
    fs.utimesSync(file, at, at);
  }
}

// a report that hands in the cards of a batch, with the reason a fix of a defect shown by a command gives when no test can show it
export const NO_TEST = 'no test of the suite can show this fault';
export const handedIn = (cards, proof) => JSON.stringify({ cards: Object.fromEntries(cards.map((no) => [no, { state: 'done', proof, no_test: NO_TEST }])) });
