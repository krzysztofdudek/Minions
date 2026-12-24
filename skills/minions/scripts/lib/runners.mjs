import { agentLogPath, agentText, logPath } from './logs.mjs';
import { dropBranch, staysText } from './branches.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from './spawns.mjs';
import { SCRIPT, BIN } from './context.mjs';
import { forgetAnswers } from './git.mjs';
import { NEXT, writerId } from './store.mjs';
import { killTree, withoutCode, withAgentEnv, pathKey } from './runs.mjs';
import { PRESETS, REMOVED } from './presets.mjs';
import { readMessages, printMessage } from './agentlog.mjs';
import { setConfig } from './cmd-board.mjs';
import { ruleOfWords } from './flags.mjs';
import { limitInLog, limitOf } from './credit.mjs';
import { gapEndedAcross } from './rounds.mjs';
import { freshTarget, releaseBatchEnvironment } from './batches.mjs';
import { splitId } from './ids.mjs';
import { DIFFICULTIES, chooseAgent, choiceText } from './agents.mjs';
import { randomBase36, ownerOnlyDir, pidAlive, readJson, writeJson, readText, cut, cutTail, Refusal, UsageError, nowIso, processCache } from './util.mjs';
import { clockMs, realMs } from './clock.mjs';
import { devContainersOf, removeDevContainers, removeDevImages } from './containers.mjs';
import { freeAgentSeats } from './seats.mjs';
import { usesWorkflows, t3, workflowsOff, writeWorkflow, workflowsDir, TURN_ON, lingeringThread, threadNow, threadIdOfRun, threadUpdatedAt, watchSecsOf, runOrdinal, threadInfo, runThreadInfo } from './t3flow.mjs';
import { endedCheckout } from './t3checkouts.mjs';
import { turnMet } from './met.mjs';

const ROLES = ['worker', 'reviewer'];

function splitTemplate(tmpl) {
  const out = [];
  let cur = '';
  let inQuote = false;
  let has = false;
  for (const ch of String(tmpl)) {
    if (ch === '"') {
      inQuote = !inQuote;
      has = true;
    } else if (ch === ' ' && !inQuote) {
      if (has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has) out.push(cur);
  return out;
}

const PLACEHOLDERS = /\{(prompt|dir|root|model|provider|effort|options|log|repo|ref|title|agent|run)(?::([^{}]*))?\}/g;

export function buildArgv(tmpl, vars) {
  const parts = splitTemplate(tmpl);
  const out = [];
  const flagBefore = () => !!out.length && out[out.length - 1].startsWith('-') && !out[out.length - 1].includes('=');
  for (const part of parts) {
    if (part === '{options}') {
      const flag = flagBefore() ? out.pop() : null;
      for (const option of vars.options ?? []) out.push(...(flag ? [flag, option] : [option]));
      continue;
    }
    const empty = ['model', 'effort'].find((k) => part.includes(`{${k}}`) && !vars[k]);
    if (empty) {
      if (new RegExp(`^([\\w.-]+=)?\\{${empty}\\}$`).test(part) && flagBefore()) out.pop();
      continue;
    }
    out.push(part.replace(PLACEHOLDERS, (all, k, fallback) => (vars[k] || fallback || '')));
  }
  return out;
}

function agentEnv(root, name, base = process.env) {
  return withAgentEnv(withoutCode(base), { MINIONS_ROOT: root, MINIONS_BY: name }, BIN);
}


function resolveWindows(program, env) {
  if (path.isAbsolute(program) || program.includes('\\') || program.includes('/')) return program;
  const exts = String(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  // a name without an extension is never run as it stands: npm puts a shell script for sh beside its .cmd
  const tries = path.extname(program) ? ['', ...exts] : exts;
  for (const dir of String(env[pathKey(env)] ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of tries) {
      const f = path.join(dir, program + ext);
      try {
        if (fs.statSync(f).isFile()) return f;
      } catch {}
    }
  }
  return program;
}

function winQuote(a) {
  return '"' + String(a).replace(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, '$1$1') + '"';
}

export function launchSpec(argv, env, platform = process.platform) {
  if (platform !== 'win32' || !argv.length) return { argv, verbatim: false, viaCmd: false };
  const prog = resolveWindows(argv[0], env);
  if (/\.(cmd|bat)$/i.test(prog)) {
    const line = [prog, ...argv.slice(1)].map(winQuote).join(' ');
    return { argv: [env.ComSpec || 'cmd.exe', '/d', '/s', '/c', `"${line}"`], verbatim: true, viaCmd: true };
  }
  return { argv: [prog, ...argv.slice(1)], verbatim: false, viaCmd: false };
}

const CMD_UNSAFE = /["%^&|<>!\r\n]/;

function cmdUnsafe(role, tmpl, vars, keys) {
  if (CMD_UNSAFE.test(String(tmpl).replace(/"/g, ''))) return `runner.${role}.cmd`;
  const used = new Set([...String(tmpl).matchAll(PLACEHOLDERS)].map((m) => m[1]));
  for (const k of used) if (vars[k] != null && CMD_UNSAFE.test(String(vars[k]))) return keys[k] ?? `{${k}}`;
  return null;
}

export function promptInput(tmpl, prompt) {
  return /\{prompt\}/.test(String(tmpl)) ? undefined : prompt;
}

export function agentVars(choice) {
  return { model: choice?.model ?? '', provider: choice?.provider ?? '', effort: choice?.options.effort ?? '', options: Object.entries(choice?.options ?? {}).map(([k, v]) => `${k}=${v}`) };
}

export const SWITCH = 'runner preset t3-workflow --words "<the owner\'s exact words>"';

// the removed platform a runner command starts, by its program; null for T3 or a command the owner wrote himself
function removedPlatform(cmd) {
  const program = path.basename(splitTemplate(cmd)[0] ?? '').replace(/\.(exe|cmd|bat)$/i, '');
  return Object.keys(REMOVED).find((k) => REMOVED[k] === program) ?? null;
}

function removedText(role, gone) {
  return `the ${role} runner starts ${REMOVED[gone]}, and Minions runs agents only through T3 Code: no agent is started`;
}

function refuseRemoved(ctx, role, cmd) {
  const gone = removedPlatform(cmd);
  if (gone) throw new Refusal(removedText(role, gone), `do: ${ctx.m} ${SWITCH}`);
}

// what a board whose runner is one of a removed platform is told: the runner, and the command that switches the board to T3
export function removedRunnerLine(ctx) {
  const b = ctx.board();
  for (const role of ROLES) {
    const gone = removedPlatform(runnerOf(b, role)?.cmd ?? '');
    if (gone) return `${removedText(role, gone)} until the owner switches the board: ${ctx.m} ${SWITCH}`;
  }
  return null;
}

export function runnerOf(b, asked) {
  const role = asked === 'visit' ? 'worker' : asked;
  const cmd = b.config.get(`runner.${role}.cmd`);
  if (!cmd) return null;
  const runner = { cmd, output: b.config.get(`runner.${role}.output`) ?? 'text', timeout: b.config.get(`runner.${role}.timeout`) ?? 7200, session: b.config.get(`runner.${role}.session`) ?? 'local', stop: b.config.get(`runner.${role}.stop`) || null };
  return { ...runner, limit: limitOf(b.config, role, runner) };
}

// the thread a runner printed for an agent, and how its turn ended: the last object with a thread id in the agent's log
export function threadEnd(reader, text) {
  let found = null;
  for (const m of readMessages(reader, text).items) {
    let o;
    try {
      o = JSON.parse(m.raw);
    } catch {
      continue;
    }
    if (typeof o?.threadId === 'string' && o.threadId) found = { thread: o.threadId, status: typeof o.status === 'string' ? o.status : null, error: o.error ?? null };
  }
  return found;
}

// the run a runner printed for an agent that has not ended: an object with a run id whose last status for that run is not an end
const RUN_ENDS = new Set(['completed', 'paused', 'cancelled', 'stopped', 'skipped', 'failed', 'lost', 'refused']);

function openRun(reader, text) {
  const last = new Map();
  for (const m of readMessages(reader, text).items) {
    let o;
    try {
      o = JSON.parse(m.raw);
    } catch {
      continue;
    }
    if (typeof o?.runId === 'string' && o.runId) last.set(o.runId, typeof o.status === 'string' ? o.status : null);
  }
  return [...last].reverse().find(([, status]) => !RUN_ENDS.has(status))?.[0] ?? null;
}

// a runner whose agent lives on in another program after its command is killed names the command that stops it, with {run}
function stopRun(ctx, a) {
  const runner = runnerOf(ctx.board(), a.role);
  if (!runner?.stop) return null;
  const text = agentText(ctx.root, a);
  const run = openRun(runner.output, text);
  if (!run) return null;
  const argv = buildArgv(runner.stop, { run });
  const env = { ...process.env, ...ctx.env };
  const launch = launchSpec(argv, env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { env, encoding: 'utf8', timeout: 30000, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
  const ok = !r.error && r.status === 0;
  if (ok) fs.appendFileSync(agentLogPath(ctx.root, a), `${JSON.stringify({ runId: run, status: 'cancelled', error: 'stopped by Minions' })}\n`);
  return { run, ok };
}

// the last run a runner printed for an agent, whatever its log says of it: Minions' own cancel ends the run, never the thread the run started
function lastRun(reader, text) {
  let found = null;
  for (const m of readMessages(reader, text).items) {
    let o;
    try {
      o = JSON.parse(m.raw);
    } catch {
      continue;
    }
    if (typeof o?.runId === 'string' && o.runId) found = o.runId;
  }
  return found;
}

export function lingeringThreadOf(ctx, a) {
  const run = runOfAgent(ctx, a, lastRun);
  return run ? lingeringThread({ ...process.env, ...ctx.env }, run) : null;
}

// the T3 thread of a workflow agent as T3 shows it now, found through the run its log names as open; null for another runner, or when T3 says nothing
function threadOfAgent(ctx, a) {
  const run = openRunOf(ctx, a);
  if (!run) return null;
  const env = { ...process.env, ...ctx.env };
  const threadId = runThreadInfo(env, run).thread;
  return threadId ? threadNow(env, threadId) : null;
}

// the run a workflow agent's log names as open; null for an agent of another runner, or when the log names none
function openRunOf(ctx, a) {
  return runOfAgent(ctx, a, openRun);
}

function runOfAgent(ctx, a, pick) {
  const runner = runnerOf(ctx.board(), a.role);
  if (!runner || !usesWorkflows(runner.cmd)) return null;
  const text = agentText(ctx.root, a);
  return pick(runner.output, text) ?? null;
}

// T3's command line cannot stop a thread, so a workflow agent whose time limit is up while its thread still works stays at work until
// the thread ends: no next attempt starts in the checkout the thread still works in. T3 is asked again at most once per --every seconds
const outliving = processCache();
const OUTLIVES = 'minions: the time limit is up, but';

function outlivesLimit(ctx, a, runner) {
  if (!runner || !usesWorkflows(runner.cmd)) return false;
  const seen = outliving.get(a.id);
  const now = realMs();
  if (seen && now - seen < watchSecsOf(runner.cmd) * 1000) return true;
  let working = !!lingeringThreadOf(ctx, a);
  if (!working) {
    stopRun(ctx, a);
    working = !!lingeringThreadOf(ctx, a);
  }
  if (!working) {
    outliving.delete(a.id);
    return false;
  }
  outliving.set(a.id, now);
  const log = agentLogPath(ctx.root, a);
  let text = '';
  try {
    text = readText(log);
  } catch {}
  if (!text.includes(OUTLIVES)) {
    try {
      fs.appendFileSync(log, `${OUTLIVES} its thread in T3 still works, and Minions cannot stop a T3 thread: A${a.first} stays at work until the thread ends, and no other agent starts on its work meanwhile\n`);
    } catch {}
  }
  return true;
}

// when the thread of a workflow agent last changed, in ms: every run of the thread counts, the one the log names or one a lead's answer started since
export function threadChangedAt(ctx, a) {
  const run = openRunOf(ctx, a);
  if (!run) return null;
  const env = { ...process.env, ...ctx.env };
  const threadId = threadIdOfRun(env, run);
  const every = watchSecsOf(runnerOf(ctx.board(), a.role)?.cmd);
  const at = Date.parse((threadId && threadUpdatedAt(env, threadId, every)) ?? '');
  return Number.isFinite(at) ? at : null;
}

// the run a lead's answer started on the thread of a running workflow agent, when it is past the run the log names: its ordinal, the thread's status and the newest words of that run; null otherwise
export function continuedRun(ctx, a) {
  const found = a.state === 'running' ? threadOfAgent(ctx, a) : null;
  const latest = found?.thread?.latestRunId;
  const ordinal = runOrdinal(latest);
  if (!(ordinal > 1)) return null;
  const said = [...(found.messages ?? [])].reverse().find((m) => m?.runId === latest && m.role === 'assistant' && typeof m.text === 'string' && m.text.trim());
  return { line: null, kind: 'says', title: `run ${ordinal} · ${found.thread.status}`, text: said?.text ?? '', raw: '', service: false };
}

export function refuseWorkflowsOff(ctx, cmd, what) {
  if (!usesWorkflows(cmd)) return;
  const off = workflowsOff({ ...process.env, ...ctx.env });
  if (off) throw new Refusal(`${what}: T3 says "${off}"`, `do: ${TURN_ON}, then try again`);
}

export function agentPidFile(ctx, a) {
  return ctx.local('agents', `A${a.first}.pid`);
}

// a process number means something only on the machine that started the agent: another clone's agent is stopped there
export function startedElsewhere(ctx, a) {
  return splitId(a.id)[0] !== writerId(ctx.root);
}

export function machineOfAgent(ctx, a) {
  const writer = splitId(a.id)[0];
  return ctx.board().machineOf(writer);
}

// a process number is given out again on Windows, so a stop record names what runs under the number when the stop is made
export function whatRunsUnder(pid) {
  return runsUnder(pid).text;
}

function runsUnder(pid) {
  const n = Number(pid);
  if (process.platform === 'win32') {
    const script = `$p = Get-Process -Id ${n} -ErrorAction SilentlyContinue; if ($p) { try { $t = $p.StartTime.ToString('o'); $ms = ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() } catch { $t = 'start time unknown'; $ms = '' }; $p.ProcessName + ' started ' + $t; $ms }`;
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (r.error) return { text: `unknown: ${r.error.message}`, start: null };
    const [text, ms] = r.stdout.trim().split(/\r?\n/);
    return { text: text?.trim() || 'nothing runs under this number', start: Number(ms) || null };
  }
  if (process.platform === 'linux') {
    try {
      const stat = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
      const name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (fields[0] === 'Z' || fields[0] === 'X') return { text: `nothing runs under this number: ${name} has exited`, start: null };
      const ticks = Number(fields[19]);
      const boot = Number(/^btime (\d+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))?.[1]);
      // the kernel counts a process's start in clock ticks of 10 milliseconds, from the boot time
      const start = (boot + ticks / 100) * 1000;
      return { text: `${name} started ${new Date(start).toISOString()}`, start };
    } catch (e) {
      return { text: e.code === 'ENOENT' ? 'nothing runs under this number' : `unknown: ${e.message}`, start: null };
    }
  }
  const r = spawnSync('ps', ['-o', 'lstart=,comm=', '-p', String(n)], { encoding: 'utf8', timeout: 15000 });
  if (r.error) return { text: `unknown: ${r.error.message}`, start: null };
  const text = r.stdout.trim();
  return { text: text || 'nothing runs under this number', start: Date.parse(/^\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+/.exec(text)?.[0] ?? '') || null };
}

// the wrapper writes the agent's pid file after it started the agent, and is started right after its spec file is written: a process that
// started later than both, by more than a slow machine takes to start one, got the number after the agent's own process ended
const START_SLACK_MS = 10000;

function startedAfter(seen, files) {
  const written = Math.max(...files.map((file) => {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return -Infinity;
    }
  }));
  return seen.start != null && Number.isFinite(written) && seen.start > written + START_SLACK_MS;
}

// recorded before the kill: once the program is killed, its process number may name nothing, or another program
function recordStop(ctx, a, part, pid, why, under) {
  // the moment of a stop is the real one: a test that moves the tool's clock must not move the stops it writes
  const line = `${JSON.stringify({ minions: 'stop', agent: `A${a.first}`, part, pid, why, under, at: new Date(realMs()).toISOString() })}\n`;
  try {
    fs.appendFileSync(agentLogPath(ctx.root, a), line);
  } catch {}
  const shared = stopsFile();
  if (shared) {
    try {
      fs.appendFileSync(shared, line);
    } catch {}
  }
}

// a stop of one test's engine can hit another test's command
export function stopsFile(run = process.env.SUITE_RUN) {
  const dir = process.env.SUITE_STOPS;
  return run && dir ? path.join(dir, `minions-stops-${run}.log`) : null;
}

function seenUnder(pid) {
  try {
    return runsUnder(pid);
  } catch (e) {
    return { text: `unknown: ${e.message}`, start: null };
  }
}

export function stopAgentTree(ctx, a, why = 'stopped by Minions', { run = true } = {}) {
  if (startedElsewhere(ctx, a)) return;
  const pidFile = agentPidFile(ctx, a);
  let child = null;
  try {
    child = Number(fs.readFileSync(pidFile, 'utf8').trim()) || null;
  } catch {}
  // a dead leader's pid is not given out again while its group has members, so the group holds only what its wrapper started; Windows has no
  // such group, so there the number is the wrapper's only while what runs under it started with the agent
  if (a.pid && (pidAlive(a.pid) || process.platform !== 'win32')) {
    const seen = seenUnder(a.pid);
    if (process.platform !== 'win32' || !startedAfter(seen, [pidFile, ctx.local('agents', `A${a.first}.json`)])) {
      recordStop(ctx, a, 'wrapper', a.pid, why, seen.text);
      killTree(a.pid);
    }
  }
  if (child && pidAlive(child)) {
    const seen = seenUnder(child);
    if (!startedAfter(seen, [pidFile])) {
      recordStop(ctx, a, 'process', child, why, seen.text);
      killTree(child);
    }
  }
  if (run) stopRun(ctx, a);
}

// The prompt is built before its agent has a number, so it carries this token where the number goes. Building it later would change which refusal comes first.
export const AGENT_TOKEN = '{agent-number}';

// The last look before the engine starts anything, on the board as it stands under the record's lock, where a stop and `engine off` are written too:
// whatever step began before them, nothing starts after them
export function appendStart(ctx, items, check) {
  let now = null;
  const guarded = (item) => (...at) => (!now.engine.on || now.paused ? null : typeof item === 'function' ? item(...at) : item);
  return ctx.append(items.map(guarded), undefined, { check: (b) => { check?.(b); now = b; } });
}

// what has no number of its own is made once, however often the act is worked out again
const once = (make) => {
  let made = null;
  return (...at) => (made ??= make(...at));
};

export function startAgent(ctx, { role, ref, name, cwd, prompt, choice, attempt, code, before = [], repo, gitRef, root, title, key, note = '' }) {
  const b = ctx.board();
  const runner = runnerOf(b, role);
  if (!runner) return null;
  refuseRemoved(ctx, role, runner.cmd);
  refuseWorkflowsOff(ctx, runner.cmd, `the ${role} runner starts agents as T3 workflows, and they are off`);
  const dir = ownerOnlyDir(ctx.local('agents'));
  for (const old of b.agents.values()) if (ref && old.ref === ref && old.state === 'running') stopAgentTree(ctx, old, `${b.label(ref)} gets its next attempt`);
  let now = null;
  const written = appendStart(ctx, [...before, (prev, nextNo, takeBack) => {
    const no = nextNo('agent');
    const log = logPath(ctx.root, `A${no}.log`);
    const agent = `${writerId(ctx.root)}-A${no}`;
    const text = prompt.replaceAll(AGENT_TOKEN, `A${no}`);
    const env = agentEnv(ctx.root, name, { ...process.env, ...ctx.env });
    const vars = { prompt: text + note, dir: cwd, root: ctx.root, ...agentVars(choice), log, repo: repo ?? cwd, ref: gitRef ?? '', title: title ?? '', agent };
    let argv = buildArgv(runner.cmd, vars);
    let launch = launchSpec(argv, env);
    // cmd.exe takes no line break and no quote-like character: there the note is left to the brief, which holds the same
    if (note && launch.viaCmd && cmdUnsafe(role, runner.cmd, vars, {}) === '{prompt}') {
      vars.prompt = text;
      argv = buildArgv(runner.cmd, vars);
      launch = launchSpec(argv, env);
    }
    if (launch.viaCmd) {
      const from = choice?.from ?? `agents.${role}.*`;
      const key = cmdUnsafe(role, runner.cmd, vars, { model: from, provider: from, effort: from, options: from, dir: 'the worktree path', root: 'the record path', log: 'the record path', usage: 'the record path', repo: 'the repository path', ref: 'the target or the batch branch' });
      if (key) throw new Refusal(`${key} holds a character that cmd.exe cannot take safely (" % ^ & | < > ! or a line break): the ${role} runner is not started`, `do: ask the owner to change ${key}`);
    }
    writeJson(path.join(dir, `A${no}.json`), {
      argv: launch.argv, verbatim: launch.verbatim, input: promptInput(runner.cmd, vars.prompt), cwd, set: { MINIONS_ROOT: ctx.root, MINIONS_BY: name, MINIONS_AGENT: agent, ...(root ? { MINIONS_WORKSPACE: 'root' } : {}) }, bin: BIN, log, result: path.join(dir, `A${no}.result.json`), timeout: runner.timeout,
      pidFile: path.join(dir, `A${no}.pid`), code: true, group: true,
    }, { mode: 0o600 });
    const childEnv = withoutCode({ ...process.env, ...ctx.env, MINIONS_ROOT: ctx.root });
    if (code) childEnv.MINIONS_REVIEW_CODE = code;
    const child = spawn(process.execPath, [SCRIPT, '_exec', `A${no}`], { cwd, detached: true, stdio: 'ignore', windowsHide: true, env: childEnv });
    child.unref();
    takeBack?.(() => child.kill('SIGKILL'));
    return { do: 'agent.start', no: NEXT, role, ref, runner: runner.cmd, model: choice?.model || undefined, pid: child.pid, attempt: attempt ?? 1, key: key ?? undefined, ...(role === 'worker' ? turnMet(ctx, ref, now) : {}) };
  }], (latest) => { now = latest; });
  return written.length ? ctx.board().agents.get(written[written.length - 1].id) : null;
}

function leftWork(b, a) {
  if (a.role === 'worker') return !!b.batches.get(a.ref)?.reports.some((r) => r.n > a.n);
  if (a.role === 'reviewer') return b.reviews.get(a.ref)?.verdict?.n > a.n;
  if (a.role === 'visit') {
    const x = b.batches.get(a.ref);
    return !!x && (x.looks.some((l) => l.n > a.n) || x.reports.some((r) => r.n > a.n) || (x.pr?.n ?? 0) > a.n || !b.isOpenBatch(x));
  }
  return b.leads.get(a.ref)?.state === 'closed';
}

function remoteGone(ctx, a) {
  const b = ctx.board();
  const ent = b.batches.get(a.ref) ?? b.reviews.get(a.ref);
  if (!ent || !b.target || !b.landsAtRemote(ent.repo ?? null)) return false;
  const repo = ent.repo ?? null;
  const dir = ctx.repoDir(repo, { quiet: true });
  if (!dir) return false;
  freshTarget(ctx, dir, { repo });
  return ctx.board().remotes.has(ctx.board().repoKey(repo));
}

function excuse(ctx, a, endMs) {
  if (leftWork(ctx.board(), a)) return null;
  const gap = gapEndedAcross(ctx, endMs);
  if (gap) return { state: 'gap', gap };
  return remoteGone(ctx, a) ? { state: 'remote' } : null;
}

function mtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return clockMs();
  }
}

// The tool writes a stop into the agent's log before it kills the agent. On Windows a killed process can still hand in exit 1 first, so a stop in the log makes the end lost.
function stoppedByTool(ctx, a) {
  return sinceResume(ctx, a).includes(`{"minions":"stop","agent":"A${a.first}",`);
}

const RESUMED = '{"minions":"resume",';

// what the agent's log holds since its last resume: a stop or a pause before it belongs to the wait that was lost
function sinceResume(ctx, a) {
  const text = agentText(ctx.root, a);
  const at = text.lastIndexOf(RESUMED);
  return at < 0 ? text : text.slice(at);
}

export function isT3Runner(cmd) {
  return usesWorkflows(cmd) || path.basename(splitTemplate(cmd)[0] ?? '').replace(/\.(exe|cmd|bat)$/i, '') === 't3';
}

// the thread a T3 agent works in: the one its log names, else the one of the run it started
function threadOfLog(env, runner, text) {
  const named = threadEnd(runner.output, text)?.thread;
  if (named) return named;
  const run = lastRun(runner.output, text);
  return run ? threadIdOfRun(env, run) : null;
}

const RESUME_MESSAGE = 'Minions here. The machine restarted while you worked, and the process that waited on this thread ended with it. Your checkout and your commits are as you left them. Carry on with the brief from your first message where you stopped, and end the way it says.';

const STOP_MESSAGE = "Minions here. The board's agents are being stopped. Stop at your next safe point, without starting anything new: a worker commits everything it has in its checkout, finished or not, in one commit whose message follows the repository's own rules and says where it stopped and what comes next; a reviewer records nothing more. Do not report. Then end your turn. When the owner starts the board again, this thread is told to go on.";

const START_MESSAGE = 'Minions here. The board was stopped while you worked, and now starts again. Your checkout and your commits are as you left them. Carry on with the brief from your first message where you stopped, and end the way it says.';

// the T3 thread an agent works in, as its log names it; null for an agent of another runner, or when its log names none
export function agentThread(ctx, a) {
  const runner = runnerOf(ctx.board(), a.role);
  if (!runner || !isT3Runner(runner.cmd)) return null;
  const text = agentText(ctx.root, a);
  return threadOfLog({ ...process.env, ...ctx.env }, runner, text);
}

// a thread takes a message only after the turn it is in, so an agent of a board that is stopping or stopped hears it from the tool as well, on every call it makes
export function stopNotice(ctx) {
  try {
    if (!ctx.board().paused || !ctx.agentHere()) return null;
  } catch {
    return null;
  }
  return `minions: ${STOP_MESSAGE.replace(/^Minions here\. /, '').replace(/ When the owner starts.*$/, '')}`;
}

// T3 takes a message to a busy thread as its next turn: nothing is interrupted
function tellThread(ctx, a, thread, message, what) {
  const r = t3(['thread', 'send', thread, '-', '--json'], { ...process.env, ...ctx.env }, message);
  try {
    fs.appendFileSync(agentLogPath(ctx.root, a), `${JSON.stringify({ minions: what, agent: `A${a.first}`, thread, sent: r.ok, said: r.ok ? undefined : r.said.split('\n')[0], at: new Date(realMs()).toISOString() })}\n`);
  } catch {}
  return r;
}

// a soft stop: the agent is asked to end at its next safe point, and its end then counts as a pause, which uses up no attempt
export function askToStop(ctx, a) {
  markPaused(ctx, a, { soft: true });
  const thread = agentThread(ctx, a);
  if (!thread) return { thread: null, sent: false };
  const r = tellThread(ctx, a, thread, STOP_MESSAGE, 'stop-request');
  return { thread, sent: r.ok, said: r.said };
}

// T3 keeps a thread, its session and its checkout across a restart: an agent whose wrapper is gone without a result while its thread is still there
// gets that thread back, with a message to finish its brief and a new wrapper that waits on it, under the same number and attempt
function resumeInThread(ctx, a, specFile, { message = RESUME_MESSAGE, stopped = false } = {}) {
  const b = ctx.board();
  const runner = runnerOf(b, a.role);
  // an agent the tool stopped itself (stop, a cancel, a new attempt) is not taken back, unless the board's own stop ended it
  if (!runner || !isT3Runner(runner.cmd) || leftWork(b, a) || (!stopped && stoppedByTool(ctx, a))) return null;
  const spec = readJson(specFile, null);
  if (!spec?.log || !spec?.result) return null;
  const env = { ...process.env, ...ctx.env };
  const text = agentText(ctx.root, a);
  const thread = threadOfLog(env, runner, text);
  if (!thread || threadInfo(env, thread).state !== 'found') return null;
  const make = (now) => {
    stopAgentTree(ctx, a, 'its wrapper is gone, so what its group still holds is stopped before its thread is resumed', { run: false });
    const launch = launchSpec(['t3', 'thread', 'send', thread, '-', '--wait', '--json'], env);
    const log = agentLogPath(ctx.root, a);
    writeJson(specFile, { ...spec, log, argv: launch.argv, verbatim: launch.verbatim, input: message, code: false }, { mode: 0o600 });
    fs.rmSync(spec.result, { force: true });
    fs.appendFileSync(log, `${JSON.stringify({ minions: 'resume', agent: `A${a.first}`, thread, at: new Date(realMs()).toISOString() })}\n`);
    const child = spawn(process.execPath, [SCRIPT, '_exec', `A${a.first}`], { cwd: spec.cwd, detached: true, stdio: 'ignore', windowsHide: true, env: withoutCode({ ...env, MINIONS_ROOT: ctx.root }) });
    child.unref();
    return { do: 'agent.resume', agent: a.id, pid: child.pid, thread, ...(stopped ? { again: true } : {}), ...(a.role === 'worker' ? turnMet(ctx, a.ref, now) : {}) };
  };
  return { agent: a.id, thread, make };
}

function backText(b, f) {
  if (f.detail) return cut(f.detail, 1200);
  if (f.kind === 'changes') return f.review ? `the review ${b.label(f.review)} asks for changes` : 'its review asks for changes';
  return `a return of the kind ${f.kind}`;
}

function toldMessage(b, batch, { answers, news, back }) {
  const parts = [];
  if (answers.length) parts.push(`The question you stopped on is answered: ${answers.map((q) => `Q${q.no} "${cut(q.text, 300)}" is answered: "${cut(q.answer.text, 1200)}".`).join(' ')}`);
  if (back) parts.push(`B${batch.no} came back to you: ${backText(b, back)}.`);
  if (news && news.kind !== 'answer') parts.push(`New since your turn: ${news.text}.`);
  return `Minions here. ${parts.join(' ')} Your checkout and your commits are as you left them. Run the brief from your first message again, carry on with your work where you stopped, and end the way it says.`;
}

// the last worker of a returned batch hears what it is told in its own thread, under the same number and attempt. Null when this machine
// cannot tell it; 'gone' when T3 no longer has its thread, which is then written down, and only something new brings a fresh worker
export function resumeTold(ctx, a, told, batch) {
  const b = ctx.board();
  const runner = runnerOf(b, a.role);
  if (!runner || !isT3Runner(runner.cmd) || splitId(a.id)[0] !== writerId(ctx.root)) return null;
  const env = { ...process.env, ...ctx.env };
  const thread = agentThread(ctx, a);
  if (!thread) return null;
  if (threadInfo(env, thread).state !== 'found') {
    ctx.append([{ do: 'agent.gone', agent: a.id, thread }]);
    return 'gone';
  }
  let now = null;
  return appendStart(ctx, [once(() => {
    const dir = ownerOnlyDir(ctx.local('agents'));
    const no = a.first;
    const log = logPath(ctx.root, `A${no}.log`);
    const result = path.join(dir, `A${no}.result.json`);
    const launch = launchSpec(['t3', 'thread', 'send', thread, '-', '--wait', '--json'], env);
    const where = batch.worktree && fs.existsSync(batch.worktree) ? batch.worktree : ctx.root;
    const answered = told.answers.map((q) => `Q${q.no}`);
    writeJson(path.join(dir, `A${no}.json`), {
      argv: launch.argv, verbatim: launch.verbatim, input: toldMessage(b, batch, told), cwd: where, set: { MINIONS_ROOT: ctx.root, MINIONS_BY: batch.worker ?? 'worker', MINIONS_AGENT: `${writerId(ctx.root)}-A${no}` }, bin: BIN, log, result, timeout: runner.timeout,
      pidFile: path.join(dir, `A${no}.pid`), code: false, group: true,
    }, { mode: 0o600 });
    fs.rmSync(result, { force: true });
    fs.appendFileSync(log, `${JSON.stringify({ minions: 'resume', agent: `A${no}`, thread, answered: answered.length ? answered : undefined, back: told.back?.kind, at: new Date(realMs()).toISOString() })}\n`);
    const child = spawn(process.execPath, [SCRIPT, '_exec', `A${no}`], { cwd: where, detached: true, stdio: 'ignore', windowsHide: true, env: withoutCode({ ...env, MINIONS_ROOT: ctx.root }) });
    child.unref();
    return { do: 'agent.resume', agent: a.id, pid: child.pid, thread, again: true, answered: told.answers.length ? told.answers.map((q) => q.id) : undefined, back: told.back?.kind, news: told.news && told.news.kind !== 'answer' ? told.news.text : undefined, ...turnMet(ctx, batch.id, now) };
  })], (latest) => { now = latest; })[0] ?? null;
}

// an agent the board's stop ended goes on in its own thread when the board starts again; null when its thread is gone, and a new agent then takes its work from its checkout
export function resumeStopped(ctx, a) {
  const b = ctx.board();
  const specFile = ctx.local('agents', `A${a.first}.json`);
  const open = a.role !== 'worker' || (b.batches.has(a.ref) && b.isOpenBatch(b.batches.get(a.ref)));
  const resumed = open && fs.existsSync(specFile) ? resumeInThread(ctx, a, specFile, { message: START_MESSAGE, stopped: true }) : null;
  if (!resumed) fs.rmSync(specFile, { force: true });
  return resumed;
}

// written into the agent's log before its stop, so its end reads as a pause, which uses up no attempt
export function markPaused(ctx, a, { soft = false } = {}) {
  try {
    fs.appendFileSync(agentLogPath(ctx.root, a), `${JSON.stringify({ minions: 'pause', agent: `A${a.first}`, at: new Date(realMs()).toISOString(), ...(soft ? { soft: true } : {}) })}\n`);
  } catch {}
}

function pausedByTool(ctx, a) {
  return sinceResume(ctx, a).includes(`{"minions":"pause","agent":"A${a.first}",`);
}

// a resumed thread that T3 would not take a message for ends as lost, as an agent whose thread is gone does
function resumeRefused(ctx, a, res) {
  return !!a.resumes && res.exit !== 0 && !res.timedOut && !threadEnd('t3-json', sinceResume(ctx, a));
}

export function reconcileAgents(ctx) {
  const b = ctx.board();
  const writer = writerId(ctx.root);
  const ends = [];
  const resumes = [];
  for (const a of b.agents.values()) {
    if (a.state !== 'running' || splitId(a.id)[0] !== writer) continue;
    const specFile = ctx.local('agents', `A${a.first}.json`);
    const resultFile = ctx.local('agents', `A${a.first}.result.json`);
    const res = readJson(resultFile, null);
    if (res) {
      const runner = runnerOf(b, a.role);
      if (res.timedOut && outlivesLimit(ctx, a, runner)) continue;
      const spec = readJson(specFile, null) ?? { log: agentLogPath(ctx.root, a) };
      const limit = !res.timedOut && res.exit !== 0 ? limitInLog(spec.log ?? agentLogPath(ctx.root, a), runnerOf(b, a.role)) : null;
      // an agent a stop asked to end ends its turn as it was told, without a report: that end is the stop's, not a finished attempt
      const paused = pausedByTool(ctx, a) && (res.exit !== 0 || !leftWork(b, a));
      const state = res.timedOut ? 'timeout' : limit ? 'limit' : paused ? 'paused' : res.exit === 0 ? 'done' : stoppedByTool(ctx, a) || resumeRefused(ctx, a, res) ? 'lost' : 'failed';
      if (state === 'timeout' && !usesWorkflows(runner?.cmd)) stopRun(ctx, a);
      const secs = res.timedOut ? Math.max(res.secs, (clockMs() - Date.parse(a.at)) / 1000) : res.secs;
      ends.push({ do: 'agent.end', agent: a.id, state, exit: res.exit, secs: Math.round(secs * 10) / 10, limit: limit ?? undefined,...(limit || state === 'paused' ? {} : excuse(ctx, a, mtime(resultFile))) });
      fs.rmSync(resultFile, { force: true });
      if (!(state === 'paused' && isT3Runner(runner?.cmd))) fs.rmSync(specFile, { force: true });
      fs.rmSync(agentPidFile(ctx, a), { force: true });
    } else if (!pidAlive(a.pid)) {
      const paused = pausedByTool(ctx, a);
      const resumed = paused ? null : resumeInThread(ctx, a, specFile);
      if (resumed) {
        resumes.push(resumed);
        continue;
      }
      stopAgentTree(ctx, a, paused ? 'the board was paused' : 'its wrapper is gone, so what its group still holds is stopped');
      ends.push({ do: 'agent.end', agent: a.id, state: paused ? 'paused' : 'lost', exit: null, secs: Math.round((clockMs() - Date.parse(a.at)) / 1000), ...(paused ? {} : excuse(ctx, a, clockMs())) });
      // a stopped agent keeps what starts its wrapper, so the board's start can resume it in its thread
      if (!(paused && isT3Runner(runnerOf(b, a.role)?.cmd))) fs.rmSync(specFile, { force: true });
      fs.rmSync(agentPidFile(ctx, a), { force: true });
    }
  }
  // an agent is not taken back on a stopped board: it stays as it is until the stop reaches it, while what ended is written all the same
  let now = null;
  const back = resumes.map((r) => {
    const made = once(r.make);
    return () => (now.paused ? null : made(now));
  });
  const written = ends.length || resumes.length ? ctx.append([...back, ...ends], undefined, { check: (b) => { now = b; } }) : [];
  for (const r of written.filter((e) => e.do === 'agent.resume')) ctx.out?.(`A${ctx.board().agents.get(r.agent)?.no ?? '?'} is resumed in its T3 thread ${r.thread}: its wrapper was gone and the thread is still there`);
  freeAgentSeats(ctx.env, ctx.root, ends.map((end) => end.agent));
  for (const end of ends) {
    const a = ctx.board().agents.get(end.agent);
    if (a?.role === 'visit' && a.checkout) {
      const said = dropVisitCheckout(ctx, a);
      if (said) ctx.out?.(said);
    }
  }
  for (const end of ends) {
    const a = ctx.board().agents.get(end.agent);
    const batch = a?.role === 'worker' && a.ref ? ctx.board().batches.get(a.ref) : null;
    if (batch && !ctx.board().isOpenBatch(batch)) releaseBatchEnvironment(ctx, batch);
  }
  for (const end of ends) {
    const a = ctx.board().agents.get(end.agent);
    const said = a ? endedCheckout(ctx, a) : null;
    if (said) {
      end.note = said;
      ctx.out?.(said);
    }
  }
  return ends;
}

function dropVisitCheckout(ctx, a) {
  const b = ctx.board();
  const batch = b.batches.get(a.checkout.batch);
  const repoDir = ctx.repoDir(batch?.repo ?? null, { quiet: true });
  const { path: dir, branch } = a.checkout;
  if (!repoDir || !fs.existsSync(dir)) return null;
  const run = (cwd, args) => {
    forgetAnswers();
    return spawnSync('git', args, { cwd, encoding: 'utf8' });
  };
  const keep = [batch?.branch, batch?.tip].filter(Boolean).map((x) => `^${x}`);
  const own = branch ? run(repoDir, ['rev-list', `refs/heads/${branch}`, ...keep]).stdout.trim() : '';
  if (own) return `the checkout ${dir} that the visit A${a.no} ran in stays: its branch ${branch} holds commits that are nowhere else`;
  const loose = run(dir, ['rev-list', 'HEAD', ...(batch?.tip ? [`^${batch.tip}`] : []), '--not', '--branches', '--tags', '--remotes']);
  if (loose.status !== 0 || loose.stdout.trim()) return `the checkout ${dir} that the visit A${a.no} ran in stays: its HEAD holds commits that are nowhere else`;
  const containers = devContainersOf(dir);
  const r = run(repoDir, ['worktree', 'remove', dir]);
  if (r.status !== 0) return `the checkout ${dir} that the visit A${a.no} ran in stays: ${String(r.stderr || r.stdout).trim().split('\n')[0]}`;
  removeDevContainers(containers);
  removeDevImages([dir]);
  forgetAnswers();
  const dropped = dropBranch(repoDir, branch, { loop: b.loop, name: `A${a.no}-visit` });
  return dropped.state === 'stays' ? staysText(dropped) : null;
}

export function cmdRunner(ctx) {
  const [sub, arg] = ctx.args.pos;
  if (sub === 'preset') return preset(ctx, arg);
  if (sub === 'test') return runnerTest(ctx, arg);
  const b = ctx.board();
  if (!sub) {
    for (const role of ROLES) {
      const r = runnerOf(b, role);
      ctx.out(`${role}: ${r ? `${r.cmd} · output ${r.output} · timeout ${r.timeout} s${r.session === 'remote' ? ' · session remote' : ''}${r.limit ? ` · limit /${r.limit}/` : ''}` : 'none'}`);
    }
    return { runners: Object.fromEntries(ROLES.map((r) => [r, runnerOf(b, r)])) };
  }
  throw new UsageError('runner takes preset or test', `${ctx.m} runner preset <${Object.keys(PRESETS).join('|')}> --words "<the owner's exact words>"`);
}

function preset(ctx, name) {
  const p = PRESETS[name];
  if (REMOVED[name]) throw new Refusal(`runner preset ${name} is gone: Minions runs agents only through T3 Code, and runner preset takes ${Object.keys(PRESETS).join(' or ')}`, `do: ${ctx.m} ${SWITCH}`);
  if (!p) throw new UsageError(`runner preset takes ${Object.keys(PRESETS).join(' or ')}`, `${ctx.m} ${SWITCH}`);
  const role = ctx.args.get('role');
  if (role && !ROLES.includes(role)) throw new Refusal(`--role is worker or reviewer, got ${role}`, ctx.retry());
  ctx.requireOwner('setting', 'choosing a runner');
  refuseWorkflowsOff(ctx, p.cmd, `the ${name} runner starts agents as T3 workflows, and they are off on the T3 server: nothing is set`);
  let file;
  try {
    file = writeWorkflow({ ...process.env, ...ctx.env }).file;
  } catch (e) {
    throw new Refusal(`the workflow file could not be written to ${workflowsDir({ ...process.env, ...ctx.env })}: ${e.message}; nothing is set`, `do: make that folder writable, or set T3CODE_WORKFLOWS to the folder T3 loads workflows from, then try again`);
  }
  ctx.out(`the workflow ${file} starts each agent as a step, so its thread stays off T3's thread list; T3 groups it under the run on its Workflows page`);
  const roles = role ? [role] : ROLES;
  const quiet = [];
  for (const r of roles) {
    const save = ctx.lines.length;
    setConfig(ctx, `runner.${r}.cmd`, p.cmd);
    setConfig(ctx, `runner.${r}.output`, p.output);
    setConfig(ctx, `runner.${r}.session`, p.session);
    setConfig(ctx, `runner.${r}.limit`, p.limit);
    setConfig(ctx, `runner.${r}.stop`, p.stop);
    quiet.push(...ctx.lines.splice(save));
  }
  const bring = roles.includes('worker');
  if (bring) {
    const save = ctx.lines.length;
    setConfig(ctx, 'dispatch.bring', 'true');
    ctx.lines.splice(save);
  }
  ctx.out(`runner ${name} set for ${roles.join(', ')}: ${p.cmd} · output ${p.output} · session ${p.session}${bring ? ' · dispatch.bring on' : ''}`);
  writeTable(ctx, name, roles);
  const rule = ruleOfWords(ctx.board(), ctx.args.get('words'));
  if (rule) ctx.out(`on his words of rule ${ctx.board().label(rule.id)}`);
  ctx.next(ctx.cmd(`runner test ${roles[0]}`));
}

function writeTable(ctx, name, roles) {
  const p = PRESETS[name];
  const written = [];
  const kept = [];
  for (const role of roles) {
    const b = ctx.board();
    for (const d of DIFFICULTIES) {
      const key = `agents.${role}.${d}`;
      if (b.config.ownChoice(key)) {
        kept.push(key);
        continue;
      }
      const now = b.config.has(key) ? b.config.get(key) : null;
      if (now !== p.table[d]) {
        const save = ctx.lines.length;
        setConfig(ctx, key, p.table[d], { preset: name });
        ctx.lines.splice(save);
      }
      if (!written.includes(role)) written.push(role);
    }
  }
  if (written.length) ctx.out(`agents.<role>.<difficulty> for ${written.join(', ')}: ${DIFFICULTIES.map((d) => `${d} = ${p.table[d]}`).join(' · ')} (defaults of the ${name} preset, looked at ${p.looked}; change a line: ${ctx.m} set agents.<role>.<difficulty> "<model> effort=<level>" --words "…")`);
  if (kept.length) ctx.out(`kept as you set them: ${kept.join(', ')}`);
}

function runnerTest(ctx, role) {
  if (!ROLES.includes(role)) throw new UsageError('runner test takes worker or reviewer', `${ctx.m} runner test worker`);
  const b = ctx.board();
  const runner = runnerOf(b, role);
  if (!runner) throw new Refusal(`there is no ${role} runner`, ctx.cmd(`runner preset <${Object.keys(PRESETS).join('|')}> --role ${role} --words "<the owner's exact words>"`));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-runner-'));
  try {
    const log = path.join(tmp, 'agent.log');
    const result = path.join(tmp, 'result.json');
    const specFile = path.join(tmp, 'spec.json');
    const env = agentEnv(ctx.root, `${role}-test`, { ...process.env, ...ctx.env });
    const choice = chooseAgent(b, role, [{ difficulty: 'ordinary' }]);
    const repo = ctx.repoDir(null, { quiet: true }) ?? tmp;
    const prompt = 'Reply with the single word: ready';
    refuseWorkflowsOff(ctx, runner.cmd, `the ${role} runner starts agents as T3 workflows, and they are off`);
    const argv = buildArgv(runner.cmd, { prompt, dir: tmp, root: ctx.root, ...agentVars(choice), log, repo, ref: b.target ?? '', title: `${role} runner test`, agent: `${writerId(ctx.root)}-test-${randomBase36(6)}` });
    const launch = launchSpec(argv, env);
    writeJson(specFile, { argv: launch.argv, verbatim: launch.verbatim, input: promptInput(runner.cmd, prompt), cwd: tmp, set: { MINIONS_ROOT: ctx.root, MINIONS_BY: `${role}-test` }, bin: BIN, log, result, timeout: Math.min(runner.timeout, 600) }, { mode: 0o600 });
    spawnSync(process.execPath, [SCRIPT, '_exec', specFile], { stdio: 'ignore', windowsHide: true, env: withoutCode({ ...process.env, ...ctx.env }) });
    const res = readJson(result, { exit: 127, secs: 0 });
    let out = '';
    try { out = readText(log); } catch {}
    ctx.out(`${role} runner: ${argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
    if (choice.from) ctx.out(`model: ${choiceText(choice)}`);
    ctx.out(`exit ${res.exit}${res.timedOut ? ' (timeout)' : ''} · ${Math.round(res.secs ?? 0)} s`);
    const messages = readMessages(runner.output, out).items;
    const printed = messages.slice(-20).flatMap(printMessage).join('\n');
    ctx.out(printed.trim() ? cutTail(printed, 1500) : '(no output)');
    if (res.exit !== 0) ctx.exitCode = 1;
    return { exit: res.exit, output: out, messages, at: nowIso() };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
