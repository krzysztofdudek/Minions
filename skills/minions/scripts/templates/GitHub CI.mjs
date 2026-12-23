import { spawnSync } from 'node:child_process';
import { launchSpec } from '../lib/runners.mjs';
import { neverStarted } from '../lib/github.mjs';

// The CI result of one pushed commit, read from GitHub with gh in the checkout. It prints one JSON object:
// {"state":"passed"}, {"state":"red","failed":[{name,url,jobs,tests,files}]}, or {"state":"not answering","ended":true|false,"said":"…"};
// a job that never ran (it has no step, and it was cancelled, timed out, failed or failed to start) is not red: "said" of an ended answer names it, and "notRun" lists those GitHub can be asked to run again.
// A run that ended as cancelled was stopped as a whole, maybe by a person: its jobs that never ran are named and never asked for.
// With MINIONS_PUSH_RERUN set to 1 the script asks GitHub once for each run that holds such jobs, to run its failed jobs again, and answers {"state":"not answering","ended":false,"asked":[…]}; when GitHub refuses, it answers {"state":"not answering","ended":true,"refused":[…]}.
// it exits 1 with one line on stderr when it cannot answer, and 127 when gh is not installed on this machine.

const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
const PASSED = new Set(['success', 'neutral', 'skipped']);
const ENDED_AS = new Map([['action_required', 'waiting for approval']]);
const MOST_TESTS = 20;
const LISTED_MS = 2 * 60 * 1000;
const RUN_FIELDS = 'databaseId,name,workflowName,status,conclusion,url';

const LOG_PREFIX = /^[^\t]*\t[^\t]*\t(?:﻿)?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const TEST_LINES = [
  /^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/,
  /^\s*✖ (.+?)(?: \(\d+(?:\.\d+)?m?s\))?\s*$/,
  /^\s*(?:FAIL|FAILED)[:\s]+(.+?)\s*$/,
];
const FILE_LINES = [/^\s*test at (.+?):\d+:\d+\s*$/, /^\s*location: '(.+?):\d+:\d+'\s*$/];

const QUERY = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { url } } } } } } }`;

class Stop extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

const cut = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
const plural = (n, one) => `${n} ${n === 1 ? one : one + 's'}`;
const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

function gh(args) {
  const launch = launchSpec(['gh', ...args], process.env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: launch.verbatim, maxBuffer: 64 * 1024 * 1024 });
  return { ok: !r.error && r.status === 0, out: r.stdout ?? '', err: String(r.stderr || r.error?.message || '').trim(), missing: r.error?.code === 'ENOENT' };
}

function ghList(args, what) {
  const r = gh(args);
  if (r.missing) throw new Stop('gh is not installed on this machine', 127);
  if (!r.ok) throw new Stop(`${what} ended with an error: ${cut(r.err.split('\n')[0] ?? '', 160)}`);
  const list = parse(r.out);
  if (!Array.isArray(list)) throw new Stop(`${what} answered something the tool does not read`);
  return list;
}

function failedTests(log) {
  const out = [];
  for (const raw of String(log).split(/\r?\n/)) {
    const line = raw.replace(LOG_PREFIX, '');
    for (const re of TEST_LINES) {
      const m = re.exec(line);
      if (!m) continue;
      const name = m[1].trim();
      if (name && !/^failing tests:?$/i.test(name) && !out.includes(name)) out.push(name);
      break;
    }
    if (out.length >= MOST_TESTS) break;
  }
  return out;
}

function failedTestFiles(log) {
  const out = [];
  for (const raw of String(log).split(/\r?\n/)) {
    const line = raw.replace(LOG_PREFIX, '');
    for (const re of FILE_LINES) {
      const m = re.exec(line);
      if (!m) continue;
      const file = m[1].trim().replace(/^file:\/\//, '').replaceAll('\\', '/');
      if (file && !out.includes(file)) out.push(file);
      break;
    }
  }
  return out;
}

function jobsOf(r) {
  return parse(gh(['run', 'view', String(r.databaseId), '--json', 'jobs']).out)?.jobs ?? [];
}

const neverRan = (r, jobs) => jobs.filter(neverStarted).map((j) => ({ run: r.databaseId, job: j.databaseId, name: String(j.name) }));

function readFailed(r) {
  const all = jobsOf(r);
  const jobs = all.filter((j) => FAILED.has(j.conclusion) && !neverStarted(j)).map((j) => String(j.name));
  const notRun = neverRan(r, all);
  const log = gh(['run', 'view', String(r.databaseId), '--log-failed']);
  const tests = failedTests(log.out);
  return { name: String(r.workflowName || r.name || r.databaseId), url: r.url ?? null, jobs, tests, files: failedTestFiles(log.out), notRun, onlyNotRun: !jobs.length && !tests.length && notRun.length > 0, id: r.databaseId };
}

function endedAs(runs, failed, stopped) {
  const notRun = [...failed.filter((f) => f.onlyNotRun).flatMap((f) => f.notRun), ...stopped].map((j) => j.name);
  const others = runs.filter((r) => !PASSED.has(r.conclusion) && !failed.some((f) => f.id === r.databaseId && f.onlyNotRun)).map((r) => ENDED_AS.get(r.conclusion) ?? r.conclusion);
  return [...new Set([notRun.length ? `not run: ${cut(notRun.join(', '), 160)}` : null, ...others].filter(Boolean))].join(', ') || null;
}

function newerPush(branch, commit, pushedAt) {
  const listed = ghList(['run', 'list', '--branch', branch, '--json', 'databaseId,headSha,status,createdAt', '--limit', '20'], 'gh run list');
  return listed.some((r) => r.headSha !== commit && Date.parse(r.createdAt) > pushedAt);
}

function shownRuns(list) {
  return list.map((r) => ({ id: r.databaseId, name: String(r.workflowName || r.name || r.databaseId), conclusion: r.conclusion, url: r.url ?? undefined }));
}

function answer(o) {
  process.stdout.write(JSON.stringify(o) + '\n');
}

function main() {
  const commit = process.env.MINIONS_PUSH_COMMIT;
  const branch = process.env.MINIONS_PUSH_BRANCH;
  const pushedAt = Date.parse(process.env.MINIONS_PUSH_AT ?? '');
  const own = ghList(['run', 'list', '--commit', commit, '--json', RUN_FIELDS, '--limit', '50'], 'gh run list');
  const runs = own.filter((r) => r.status === 'completed');
  // a run of a newer push going on the branch says nothing about the runs of this commit, so once all of them have ended they answer first
  if (!own.length || runs.length < own.length) {
    const listed = ghList(['run', 'list', '--branch', branch, '--json', 'databaseId,headSha,status,createdAt', '--limit', '20'], 'gh run list');
    // GitHub cancels a run of this commit that has not started once a newer push is queued: that run is then no reason to wait
    const newer = listed.some((r) => r.headSha !== commit && Date.parse(r.createdAt) > pushedAt);
    const taken = (r) => newer && r.headSha === commit && r.status !== 'in_progress';
    const going = listed.filter((r) => r.status !== 'completed' && !taken(r));
    const mine = going.filter((r) => r.headSha === commit);
    const listedOfIt = own.length ? own : mine;
    const ofIt = listedOfIt.length ? { runs: shownRuns(listedOfIt) } : {};
    if (going.length) return answer({ state: 'not answering', ended: false, said: mine.length ? 'the CI run of this commit is still going' : 'a CI run of the branch is still going', ...ofIt });
    if (!runs.length) {
      if (newer) return answer({ state: 'not answering', ended: true, said: 'a newer push took its place before GitHub started this commit', ...ofIt });
      if (Date.now() - pushedAt < LISTED_MS && listed.length && !listed.some((r) => r.headSha === commit)) return answer({ state: 'not answering', ended: false, said: 'GitHub has not listed the run of this commit yet' });
      // the run is listed here, so the engine does not take it for no CI run: this answer only stops the wait, and the result comes on a later answer
      return answer(own.length ? { state: 'not answering', ended: true, runs: shownRuns(own) } : { state: 'not answering', ended: true });
    }
  }
  const shown = shownRuns(runs);
  if (runs.every((r) => PASSED.has(r.conclusion))) return answer({ state: 'passed', runs: shown });
  const failed = runs.filter((r) => FAILED.has(r.conclusion)).map(readFailed);
  const red = failed.filter((f) => !f.onlyNotRun);
  if (red.length) return answer({ state: 'red', failed: red.map(({ name, url, jobs, tests, files }) => ({ name, url, jobs, tests, files })), runs: shown });
  const notRun = failed.flatMap((f) => f.notRun);
  const stopped = runs.filter((r) => r.conclusion === 'cancelled').flatMap((r) => neverRan(r, jobsOf(r)));
  if (notRun.length && process.env.MINIONS_PUSH_RERUN === '1' && !newerPush(branch, commit, pushedAt)) {
    // GitHub refuses to run a job again while its run goes, so each run is asked once, for all of its jobs that never ran
    const asked = [];
    const refused = [];
    for (const run of new Set(notRun.map((j) => j.run))) {
      const jobs = notRun.filter((j) => j.run === run);
      if (gh(['run', 'rerun', String(run), '--failed']).ok) asked.push(...jobs);
      else refused.push(...jobs);
    }
    if (asked.length) return answer({ state: 'not answering', ended: false, said: `GitHub is asked to run again: ${cut(asked.map((j) => j.name).join(', '), 160)}`, asked: asked.map((j) => j.name), runs: shown });
    return answer({ state: 'not answering', ended: true, refused: refused.map((j) => j.name), runs: shown });
  }
  return answer({ state: 'not answering', ended: true, said: endedAs(runs, failed, stopped), ...(notRun.length ? { notRun: notRun.map((j) => j.name) } : {}), ...(stopped.length ? { stopped: stopped.map((j) => j.name) } : {}), runs: shown });
}

try {
  main();
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  process.stderr.write(`${e.message}\n`);
  process.exitCode = e.code;
}
