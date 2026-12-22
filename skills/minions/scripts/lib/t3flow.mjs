import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from './spawns.mjs';
import { launchSpec } from './runners.mjs';
import { parseArgs } from './args.mjs';
import { processCache, readJson, writeJson, sleepSync } from './util.mjs';
import { localDir } from './store.mjs';
import { realMs } from './clock.mjs';

export const WORKFLOW = 'minions-agent';
export const WAITER = '_t3-workflow';
export const THREAD_WAITER = '_t3-thread';
// no git ref starts with @, so this value of the workflow's ref stands for the project's own folder, with no worktree
const ROOT_REF = '@root';

export const WORKFLOW_SOURCE = `const { workflow, agent } = T3;

workflow("${WORKFLOW}", {
  version: 1,
  payload: Schema.Struct({
    project: Schema.String,
    prompt: Schema.String,
    provider: Schema.String,
    model: Schema.String,
    options: Schema.Array(Schema.Struct({ id: Schema.String, value: Schema.String })),
    ref: Schema.String,
    title: Schema.String,
  }),
}, Effect.fn(function* (p) {
  const r = yield* agent("work", {
    project: p.project,
    brief: p.prompt,
    title: p.title,
    ...(p.model ? { model: { instanceId: p.provider, model: p.model, options: p.options } } : {}),
    workspace: p.ref === "${ROOT_REF}" ? { type: "root" } : p.ref ? { type: "worktree", baseRef: p.ref } : { type: "worktree" },
  });
  return { reply: r.value, threadId: r.thread.threadId };
}));
`;

// where T3 loads workflows from: the server's host, $T3CODE_WORKFLOWS or ~/.t3/workflows
export function workflowsDir(env = process.env) {
  return env.T3CODE_WORKFLOWS || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.t3', 'workflows');
}

export function writeWorkflow(env = process.env) {
  const file = path.join(workflowsDir(env), `${WORKFLOW}.ts`);
  let now = null;
  try {
    now = fs.readFileSync(file, 'utf8');
  } catch {}
  if (now === WORKFLOW_SOURCE) return { file, written: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, WORKFLOW_SOURCE);
  return { file, written: true };
}

export function t3(args, env = process.env, input = undefined) {
  const launch = launchSpec(['t3', ...args], env);
  // T3 prints every thread of a project, so its output grows with the project's history: 2.5 MB for 2,415 threads on Private. A call whose
  // output outgrows its buffer fails, and the copy then holds no list
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { env, input, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
  const said = r.error ? (r.error.code === 'ENOENT' ? 'the program t3 is not on the PATH' : r.error.message) : `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  return { ok: !r.error && r.status === 0, out: r.stdout ?? '', said };
}

export const TURN_ON = 'turn on Settings → Labs → Workflows in T3, or without a desktop set "workflowsEnabled": true in userdata/settings.json of its T3 home (~/.t3 by default)';

// T3's own sentence when its server runs workflows off, else null; a server that does not answer is not "off"
export function workflowsOff(env = process.env) {
  const r = t3(['workflow', 'list', '--json'], env);
  if (r.ok || !/workflows are off/i.test(r.said)) return null;
  return r.said.split('\n')[0];
}

export function usesWorkflows(cmd) {
  return String(cmd ?? '').split(/\s+/).includes(WAITER);
}

export function usesThreadWaiter(cmd) {
  return String(cmd ?? '').split(/\s+/).includes(THREAD_WAITER);
}

const ENDS = new Set(['completed', 'paused', 'cancelled', 'stopped', 'skipped', 'failed']);

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function hint(detail) {
  return /No project is registered/i.test(detail) ? `${detail} (T3 runs agents only in a registered project: t3 project add <its folder>)` : detail;
}

function say(o) {
  process.stdout.write(`${JSON.stringify(o)}\n`);
}

function start(env, input, key) {
  let r;
  for (let i = 0; i < 10; i++) {
    r = t3(['workflow', 'start', WORKFLOW, '--key', key, '--json', '--input', input], env);
    // T3 reloads a workflow file it was just given a moment later
    if (r.ok || !/No workflow named/i.test(r.said)) break;
    sleepSync(1000);
  }
  return r;
}

function cancel(env, runId, reason) {
  return t3(['workflow', 'cancel', runId, '--reason', reason, '--json'], env);
}

const ALIVE = new Set(['running', 'waiting', 'starting', 'queued']);

export function threadAlive(thread) {
  if (!thread || typeof thread !== 'object') return false;
  return ALIVE.has(thread.status) || !!thread.activeRunId || !!thread.blockedOnThreadWait || (Array.isArray(thread.pendingBackgroundTasks) && thread.pendingBackgroundTasks.length > 0);
}

// T3 0.1.13 says a thread it no longer has "is no longer available", and a run it no longer has "was not found"
const GONE = /not found|no longer available/i;

// a thread as T3 keeps it, with its checkout (worktreePath) and branch; gone when T3 has no such thread, unknown when T3 does not answer
export function threadInfo(env, threadId) {
  const r = t3(['thread', 'show', threadId, '--json'], env);
  const o = parsed(r.out);
  if (o?.thread && typeof o.thread === 'object') return { state: 'found', thread: o.thread };
  return { state: GONE.test(r.said) ? 'gone' : 'unknown' };
}

// the thread a workflow run worked in: gone when T3 no longer has the run, none when the run names no thread, unknown when T3 does not answer
export function runThreadInfo(env, runId) {
  const r = t3(['workflow', 'show', runId, '--json'], env);
  const o = parsed(r.out);
  if (o?.run && typeof o.run === 'object') {
    const result = o.run.result && typeof o.run.result === 'object' ? o.run.result.threadId : null;
    const step = Array.isArray(o.steps) ? o.steps.find((s) => typeof s?.threadId === 'string' && s.threadId) : null;
    const thread = (typeof result === 'string' && result) || step?.threadId || null;
    return thread ? { state: 'found', thread } : { state: 'none' };
  }
  return { state: GONE.test(r.said) ? 'gone' : 'unknown' };
}

// T3 starts a process for every command it is asked, and each start costs most of its CPU in starting itself. The watchers of one
// project therefore share one copy of T3's lists of runs and of threads, each taken again once it is --every seconds old: what watching
// costs stays the same whatever the number of agents at work, and the list of threads, the costly one, is taken only while a thread lingers
export const WATCH_SECS = 30;
// the longest a watcher sleeps between two looks at the copy: an end T3 shows is seen within a few seconds of the copy that holds it
export const LOOK_SECS = 5;
// a copy being taken is read as it stands by the other watchers; a taking older than this was left by a watcher that was killed
const TAKE_SECS = 20;
// a copy nobody wrote for this long was left by watchers that were all killed
const STALE_COPY_MS = 10 * 60000;
const WATCH_FOLDER = 't3-watch';

const REAL_CLOCK = { now: () => realMs(), sleep: (ms) => sleepSync(ms) };

// the folder of the copies, in the board's folder of local records
export function watchFolder(root) {
  return localDir(root, WATCH_FOLDER);
}

// the copy of one part of one project, in the folder of its board; none when the board has no folder of its own
export function copyPath(env, project, part) {
  if (!env.MINIONS_ROOT) return null;
  const key = createHash('sha1').update(path.resolve(project)).digest('hex').slice(0, 16);
  return path.join(watchFolder(env.MINIONS_ROOT), `${key}-${part}.json`);
}

const runFields = (o) => ({ status: o.status ?? null, detail: o.detail ?? null, result: o.result ?? null, startedAt: o.startedAt ?? null, endedAt: o.endedAt ?? null });
const threadFields = (o) => ({ alive: threadAlive(o), status: o.status ?? null, updatedAt: o.updatedAt ?? null });

// T3's runs as its list command gives them; a list T3 did not give is null, and whoever needs it asks T3 itself
function takeRuns(env, now) {
  const runs = parsed(t3(['workflow', 'list', '--json'], env).out);
  return { at: now, runs: Array.isArray(runs) ? Object.fromEntries(runs.filter((r) => typeof r?.runId === 'string').map((r) => [r.runId, runFields(r)])) : null };
}

// T3's threads of one project as its list command gives them: the costly list, since it holds every thread the project has had
function takeThreads(env, project, now) {
  const threads = parsed(t3(['thread', 'list', '--project', path.resolve(project), '--json'], env).out);
  return { at: now, threads: Array.isArray(threads) ? Object.fromEntries(threads.filter((t) => typeof t?.threadId === 'string').map((t) => [t.threadId, threadFields(t)])) : null };
}

// one part of the copy as it stands while it is at most --every seconds old, else taken again and kept for the other watchers; null when the board has no folder for it.
// A watcher that finds it due marks it as being taken before it asks T3, so the watchers that look meanwhile read it as it stands: one take serves all
function section(env, project, part, every, now) {
  const file = copyPath(env, project, part);
  if (!file) return null;
  const old = readJson(file, null);
  if (old && Number.isFinite(old.at) && now >= old.at && now - old.at < every * 1000) return old;
  if (old?.taking && now >= old.taking && now - old.taking < TAKE_SECS * 1000) return old;
  try {
    writeJson(file, { ...old, taking: now });
    const fresh = part === 'runs' ? takeRuns(env, now) : takeThreads(env, project, now);
    writeJson(file, fresh);
    return fresh;
  } catch {
    return null;
  }
}

const runsCopy = (env, project, every, now) => section(env, project, 'runs', every, now);
const threadsCopy = (env, project, every, now) => section(env, project, 'threads', every, now);

// the copies go when the watcher that ends takes them away; a watcher still at work takes them again when it next looks
export function dropCopy(env, project) {
  for (const part of ['runs', 'threads']) {
    const file = copyPath(env, project, part);
    if (!file) return;
    try {
      fs.rmSync(file, { force: true });
    } catch {}
  }
}

// the copies that nobody wrote for ten minutes: the watchers that wrote them were killed before they could take them away
export function staleWatchCopies(root, now = realMs()) {
  const dir = watchFolder(root);
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => n.endsWith('.json')).map((n) => path.join(dir, n)).filter((f) => {
    try {
      return now - fs.statSync(f).mtimeMs >= STALE_COPY_MS;
    } catch {
      return false;
    }
  });
}

// a run keeps its thread for its whole life, and a thread is asked of T3 about its last change once per --every seconds, however often the engine looks
const runThreads = processCache();
const threadChanges = processCache();
const MEMO_KEPT = 64;

function remember(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MEMO_KEPT) map.delete(map.keys().next().value);
  return value;
}

export function threadIdOfRun(env, runId) {
  if (runThreads.has(runId)) return runThreads.get(runId);
  const id = threadOfRun(env, runId);
  return id ? remember(runThreads, runId, id) : null;
}

// the interval a runner's command looks at T3 by (its --every), which the engine keeps its answers about threads for as well
export function watchSecsOf(cmd) {
  const m = /(?:^|\s)--every\s+(\d+(?:\.\d+)?)(?=\s|$)/.exec(String(cmd ?? ''));
  return m ? Math.max(0.05, Number(m[1])) : WATCH_SECS;
}

// when T3 says a thread last changed; an answer is kept for --every seconds, so one thread is asked about at most that often
export function threadUpdatedAt(env, threadId, every = WATCH_SECS, now = realMs()) {
  const seen = threadChanges.get(threadId);
  if (seen && now - seen.at < every * 1000) return seen.updatedAt;
  const o = parsed(t3(['thread', 'show', threadId, '--json'], env).out)?.thread;
  const updatedAt = typeof o?.updatedAt === 'string' ? o.updatedAt : null;
  remember(threadChanges, threadId, { at: now, updatedAt });
  return updatedAt;
}

// a watcher asks T3 about one run or thread itself only when the copy lacks it, and then at most once per --every seconds for it
const asked = processCache();
function askDue(key, every, now) {
  const at = asked.get(key);
  if (at !== undefined && now - at < every * 1000) return false;
  asked.set(key, now);
  return true;
}

// a run as T3 has it now: the copy's when it holds the run, else T3's own answer; undefined while that answer is not due, false when T3 did not answer, null when T3 has no such run
export function runWatch(env, project, run, every, now = realMs()) {
  const copy = runsCopy(env, project, every, now);
  const hit = copy?.runs?.[run.runId];
  if (hit) return hit;
  const started = Date.parse(run.startedAt ?? '');
  // a copy taken after the run started holds it; one taken before does not, and the next copy will
  if (copy?.runs && Number.isFinite(started) && started > copy.at) return undefined;
  if (!askDue(`run:${run.runId}`, every, now)) return undefined;
  const r = t3(['workflow', 'show', run.runId, '--json'], env);
  const o = parsed(r.out)?.run;
  if (o && typeof o === 'object') return runFields(o);
  return GONE.test(r.said) ? null : false;
}

// a thread as T3 has it now, from the copy or else from T3's own answer; the same values as runWatch gives
export function threadWatch(env, project, threadId, every, now = realMs()) {
  const copy = threadsCopy(env, project, every, now);
  const hit = copy?.threads?.[threadId];
  if (hit) return hit;
  if (!askDue(`thread:${threadId}`, every, now)) return undefined;
  const r = t3(['thread', 'show', threadId, '--json'], env);
  const o = parsed(r.out)?.thread;
  if (o && typeof o === 'object') return threadFields(o);
  return GONE.test(r.said) ? null : false;
}

// T3 ends an agent step when the agent ends its turn, also a turn that waits for background work: its thread then wakes and works on
// in the batch's checkout, so the attempt ends only when the thread stops; gives the thread's last word when it worked on, else null
export function lingers(env, project, threadId, every, clock = REAL_CLOCK) {
  const look = Math.min(every, LOOK_SECS) * 1000;
  let worked = false;
  let misses = 0;
  for (let i = 0; ; i++) {
    const hit = threadWatch(env, project, threadId, every, clock.now());
    if (hit === null) break;
    if (hit && typeof hit === 'object') {
      misses = 0;
      if (!hit.alive) break;
      worked = true;
    } else if (hit === false && ++misses >= 10) break;
    clock.sleep(Math.min(look, 250 * 2 ** i));
  }
  if (!worked) return null;
  const o = parsed(t3(['thread', 'show', threadId, '--json', '--messages', '1'], env).out);
  const said = [...(Array.isArray(o?.messages) ? o.messages : [])].reverse().find((m) => m?.role === 'assistant' && typeof m.text === 'string' && m.text);
  return said ? said.text : null;
}

// T3's command line cannot stop a thread: once its run has ended, a stop cannot end the thread's work
// a run cancelled before its step ended names no thread in its result, only in its step
export function lingeringThread(env, runId) {
  const o = parsed(t3(['workflow', 'show', runId, '--json'], env).out);
  const run = o?.run;
  if (!run || !ENDS.has(run.status)) return null;
  const step = Array.isArray(o.steps) ? o.steps.find((s) => typeof s?.threadId === 'string' && s.threadId) : null;
  const threadId = (run.result && typeof run.result === 'object' && run.result.threadId) || step?.threadId || null;
  if (!threadId) return null;
  return threadAlive(parsed(t3(['thread', 'show', threadId, '--json'], env).out)?.thread) ? threadId : null;
}

// a thread as T3 shows it now, with its newest messages: its status, its runs (latestRunId; the ordinal counts them) and when it last changed (updatedAt); null when T3 does not know it
export function threadNow(env, threadId) {
  const o = parsed(t3(['thread', 'show', threadId, '--json', '--messages', '10'], env).out);
  return o?.thread && typeof o.thread === 'object' ? o : null;
}

// the thread a workflow run works in: the one its result names once it has ended, else the one of its step
export function threadOfRun(env, runId) {
  const o = parsed(t3(['workflow', 'show', runId, '--json'], env).out);
  const result = o?.run?.result && typeof o.run.result === 'object' ? o.run.result.threadId : null;
  const step = Array.isArray(o?.steps) ? o.steps.find((s) => typeof s?.threadId === 'string' && s.threadId) : null;
  return (typeof result === 'string' && result) || step?.threadId || null;
}

// the ordinal of a thread's run: 1 for the run a thread starts with, and a lead's answer sent to the thread starts the next one
export function runOrdinal(runId) {
  const m = /:ordinal:(\d+)$/.exec(String(runId ?? ''));
  return m ? Number(m[1]) : null;
}

// follows a run until T3 ends it: gives the run as T3 last had it, and why it could not be followed when T3 lost it
export function followRun(env, project, run, every, clock = REAL_CLOCK) {
  const look = Math.min(every, LOOK_SECS) * 1000;
  let last = run;
  let misses = 0;
  for (let i = 0; !ENDS.has(last.status); i++) {
    clock.sleep(Math.min(look, 250 * 2 ** i));
    const hit = runWatch(env, project, last, every, clock.now());
    if (hit && typeof hit === 'object') {
      last = { ...last, ...hit };
      misses = 0;
    } else if (hit === null) {
      return { last, lost: 'T3 has no such run' };
    } else if (hit === false && ++misses >= 10) {
      return { last, lost: 'T3 does not answer' };
    }
  }
  return { last, lost: null };
}

function waiter(argv, env) {
  const a = parseArgs(argv);
  const one = (k, d = '') => (a.flags[k] ? a.flags[k][a.flags[k].length - 1] : d);
  const project = a.pos[0];
  const key = one('key');
  if (!project || !key) {
    process.stderr.write(`usage: minions ${WAITER} <project> --key <key> [--provider <id>] [--model <model>] [--option <id=value>]... [--ref <ref>] [--title <title>] [--every <seconds>], the prompt on standard input\n`);
    return 2;
  }
  const options = (a.flags.option ?? []).filter(Boolean).map((o) => {
    const at = o.indexOf('=');
    return at > 0 ? { id: o.slice(0, at), value: o.slice(at + 1) } : null;
  }).filter(Boolean);
  let prompt = '';
  try {
    prompt = fs.readFileSync(0, 'utf8').trim();
  } catch {}
  const every = Math.max(0.05, Number(one('every', String(WATCH_SECS))) || WATCH_SECS);
  const off = workflowsOff(env);
  if (off) {
    say({ status: 'refused', error: off });
    return 1;
  }
  try {
    writeWorkflow(env);
  } catch (e) {
    say({ status: 'refused', error: `the workflow file could not be written to ${workflowsDir(env)}: ${e.message}` });
    return 1;
  }
  const home = path.resolve(project);
  const input = JSON.stringify({ project: home, prompt, provider: one('provider', 'claudeAgent'), model: one('model'), options, ref: env.MINIONS_WORKSPACE === 'root' ? ROOT_REF : one('ref'), title: one('title') });
  const began = start(env, input, key);
  const run = parsed(began.out)?.run;
  if (!began.ok || !run?.runId) {
    say({ status: 'refused', error: hint(began.said.split('\n')[0] || 'T3 started no run') });
    return 1;
  }
  say({ runId: run.runId, status: run.status });
  const followed = followRun(env, home, run, every);
  const last = followed.last;
  if (followed.lost) {
    say({ runId: last.runId, status: 'lost', error: followed.lost });
    return 1;
  }
  if (last.status === 'paused') cancel(env, last.runId, 'its step failed: Minions counts it as a failed attempt and starts a new one itself');
  const result = last.result && typeof last.result === 'object' ? last.result : {};
  const threadId = result.threadId ?? null;
  const reply = (threadId ? lingers(env, home, threadId, every) : null) ?? result.reply ?? null;
  const error = last.status === 'completed' ? null : hint(String(last.detail ?? '') || `the run ended ${last.status}`);
  say({ runId: last.runId, threadId, status: last.status, reply, error });
  return last.status === 'completed' ? 0 : 1;
}

// T3's own wait prints the thread only once the thread has ended, so an agent cut off before that would name no thread to resume in.
// This waiter starts the thread, prints its id at once, and then looks at the thread as the workflow waiter does until it stops
function threadWaiter(argv, env) {
  const project = argv[0];
  const rest = [];
  let every = WATCH_SECS;
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--every') every = Math.max(0.05, Number(argv[++i]) || WATCH_SECS);
    else rest.push(argv[i]);
  }
  if (!project || project.startsWith('-')) {
    process.stderr.write(`usage: minions ${THREAD_WAITER} <project> [the flags of t3 thread start] [--every <seconds>], the prompt on standard input\n`);
    return 2;
  }
  let prompt = '';
  try {
    prompt = fs.readFileSync(0, 'utf8');
  } catch {}
  const home = path.resolve(project);
  // T3 makes a worktree for a thread only when --worktree names its base
  const at = env.MINIONS_WORKSPACE === 'root' ? rest.indexOf('--worktree') : -1;
  if (at >= 0) rest.splice(at, 2);
  const began = t3(['thread', 'start', home, '-', ...rest, '--json'], env, prompt);
  const launched = parsed(began.out);
  if (!began.ok || typeof launched?.threadId !== 'string' || !launched.threadId) {
    say({ status: 'refused', error: hint(began.said.split('\n')[0] || 'T3 started no thread') });
    return 1;
  }
  const threadId = launched.threadId;
  say({ threadId, runId: launched.runId ?? null, status: 'running' });
  const look = Math.min(every, LOOK_SECS) * 1000;
  let misses = 0;
  for (let i = 0; ; i++) {
    sleepSync(Math.min(look, 250 * 2 ** i));
    const hit = threadWatch(env, home, threadId, every);
    if (hit === null) {
      say({ threadId, status: 'lost', error: 'T3 has no such thread' });
      return 1;
    }
    if (hit && typeof hit === 'object') {
      misses = 0;
      if (!hit.alive) break;
    } else if (hit === false && ++misses >= 10) {
      say({ threadId, status: 'lost', error: 'T3 does not answer' });
      return 1;
    }
  }
  const o = parsed(t3(['thread', 'show', threadId, '--json', '--messages', '1'], env).out);
  const status = typeof o?.thread?.status === 'string' ? o.thread.status : 'completed';
  const said = [...(Array.isArray(o?.messages) ? o.messages : [])].reverse().find((m) => m?.role === 'assistant' && typeof m.text === 'string' && m.text);
  const error = status === 'completed' ? null : (typeof o?.error === 'string' && o.error) || `the thread ended ${status}`;
  say({ threadId, runId: o?.thread?.latestRunId ?? launched.runId ?? null, status, reply: said?.text ?? null, error });
  return status === 'completed' ? 0 : 1;
}

export function threadWaiterMain(argv, env = process.env) {
  try {
    return threadWaiter(argv, env);
  } finally {
    if (argv[0]) dropCopy(env, path.resolve(argv[0]));
  }
}

export function waiterMain(argv, env = process.env) {
  const project = parseArgs(argv).pos[0];
  try {
    return waiter(argv, env);
  } finally {
    if (project) dropCopy(env, project);
  }
}
