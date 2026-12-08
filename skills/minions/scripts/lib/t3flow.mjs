import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { launchSpec } from './runners.mjs';
import { parseArgs } from './args.mjs';
import { sleepSync } from './util.mjs';

export const WORKFLOW = 'minions-agent';
export const WAITER = '_t3-workflow';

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
    workspace: p.ref ? { type: "worktree", baseRef: p.ref } : { type: "worktree" },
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

export function t3(args, env = process.env) {
  const launch = launchSpec(['t3', ...args], env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { env, encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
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

// a thread as T3 keeps it, with its checkout (worktreePath) and branch; gone when T3 has no such thread, unknown when T3 does not answer
export function threadInfo(env, threadId) {
  const r = t3(['thread', 'show', threadId, '--json'], env);
  const o = parsed(r.out);
  if (o?.thread && typeof o.thread === 'object') return { state: 'found', thread: o.thread };
  return { state: /not found/i.test(r.said) ? 'gone' : 'unknown' };
}

// T3 ends an agent step when the agent ends its turn, also a turn that waits for background work: its thread then wakes and works on
// in the batch's checkout, so the attempt ends only when the thread stops; gives the thread's last word when it worked on, else null
function lingers(env, threadId, every) {
  let worked = false;
  let word = null;
  let misses = 0;
  for (let i = 0; ; i++) {
    const r = t3(['thread', 'show', threadId, '--json', '--messages', '1'], env);
    const o = parsed(r.out);
    if (!o?.thread) {
      if (/not found/i.test(r.said) || ++misses >= 10) return worked ? word : null;
      sleepSync(Math.min(every, 250 * 2 ** i));
      continue;
    }
    misses = 0;
    const said = [...(Array.isArray(o.messages) ? o.messages : [])].reverse().find((m) => m?.role === 'assistant' && typeof m.text === 'string' && m.text);
    if (said) word = said.text;
    if (!threadAlive(o.thread)) return worked ? word : null;
    worked = true;
    sleepSync(Math.min(every, 250 * 2 ** i));
  }
}

// T3's command line cannot stop a thread: once its run has ended, a stop cannot end the thread's work
export function lingeringThread(env, runId) {
  const run = parsed(t3(['workflow', 'show', runId, '--json'], env).out)?.run;
  const threadId = run && ENDS.has(run.status) && run.result && typeof run.result === 'object' ? run.result.threadId : null;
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

export function waiterMain(argv, env = process.env) {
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
  const every = Math.max(0.05, Number(one('every', '5')) || 5) * 1000;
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
  const input = JSON.stringify({ project: path.resolve(project), prompt, provider: one('provider', 'claudeAgent'), model: one('model'), options, ref: one('ref'), title: one('title') });
  const began = start(env, input, key);
  const run = parsed(began.out)?.run;
  if (!began.ok || !run?.runId) {
    say({ status: 'refused', error: hint(began.said.split('\n')[0] || 'T3 started no run') });
    return 1;
  }
  say({ runId: run.runId, status: run.status });
  let last = run;
  let misses = 0;
  // most short runs end within a second or two: the first looks come sooner, then one every --every seconds
  for (let i = 0; !ENDS.has(last.status); i++) {
    sleepSync(Math.min(every, 250 * 2 ** i));
    const r = t3(['workflow', 'show', last.runId, '--json'], env);
    const now = parsed(r.out)?.run;
    if (now) {
      last = now;
      misses = 0;
    } else if (/was not found/i.test(r.said) || ++misses >= 10) {
      say({ runId: last.runId, status: 'lost', error: r.said.split('\n')[0] || 'T3 does not answer' });
      return 1;
    }
  }
  if (last.status === 'paused') cancel(env, last.runId, 'its step failed: Minions counts it as a failed attempt and starts a new one itself');
  const result = last.result && typeof last.result === 'object' ? last.result : {};
  const threadId = result.threadId ?? null;
  const reply = (threadId ? lingers(env, threadId, every) : null) ?? result.reply ?? null;
  const error = last.status === 'completed' ? null : hint(String(last.detail ?? '') || `the run ended ${last.status}`);
  say({ runId: last.runId, threadId, status: last.status, reply, error });
  return last.status === 'completed' ? 0 : 1;
}
