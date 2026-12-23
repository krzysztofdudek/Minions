#!/usr/bin/env node
// Runs a long run of a committed tip on GitHub, waits for its end and gives its output and exit code as if it had run here:
//   node "scripts/Long run.mjs" <name> <tip> faults <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>]
//     [--least-limit <seconds>] [<next test file> …]
//   node "scripts/Long run.mjs" <name> <tip> faults --list <list file> [--lanes <n>] [--least-limit <seconds>]
// Each test file and each list is one job on GitHub, which runs "Plant faults.mjs" in the dev container. A commit on the tip that says in its message
// what to run is pushed to long/<name>; the workflow long starts from it, and the branch is taken away once the run is read. A call cut off and made
// again waits for the same run. A newer run under the same name stops the older one.
// All long runs together hold at most 12 jobs: each job takes one of 12 places, and GitHub runs one job of a place at a time.
// LONG_POLL_MS and LONG_LOST_MS set how often GitHub is asked and after how long a run it does not list is pushed again.
// Exit codes: those of the jobs, the highest of them (of "Plant faults.mjs": 0, 1, 2); 2 also on a wrong call or a tip that cannot be run;
// 126 when git or GitHub cannot be asked, or a run ends with no result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CannotAsk, branches, known, must, parents, push, run, short, sleep } from './candidate.mjs';
import { readList } from './Plant faults.mjs';

export const PLACES = 12;
const PREFIX = 'long/';
const WORKFLOW = 'long';
const POLL_MS = 20 * 1000;
const LOST_MS = 5 * 60 * 1000;
const USAGE = 'usage: node "scripts/Long run.mjs" <name> <tip> faults (<test file> [options of "Plant faults.mjs"])… | --list <list file> […]';

class Refused extends Error {}

const NUMBERS = ['faults', 'lanes', 'seed', 'least-limit'];

// a kind reads its part of the call into jobs, checks a job against the commits, and says the program a job runs
export const KINDS = {
  faults: {
    read(words, { repoPath, commitOf, tip }) {
      const jobs = [];
      for (let i = 0; i < words.length; i++) {
        const option = /^--(base|was|faults|lanes|seed|least-limit|list)$/.exec(words[i])?.[1];
        if (!option) {
          if (words[i].startsWith('-')) throw new Refused(USAGE);
          jobs.push({ file: repoPath(words[i]) });
          continue;
        }
        const value = words[++i];
        if (value === undefined) throw new Refused(USAGE);
        if (option === 'list') {
          if (!fs.existsSync(value)) throw new Refused(`there is no file ${value}`);
          jobs.push({ list: readList(fs.readFileSync(value, 'utf8')) });
          continue;
        }
        const job = jobs.at(-1);
        if (!job) throw new Refused(USAGE);
        if (option === 'base') job.base = commitOf(value);
        else if (option === 'was') job.was = value;
        else job[option] = Number(value);
      }
      // the runner has no branch main of this day, so the base a run here would take is named
      for (const job of jobs) if (job.file) job.base ??= must('git', ['merge-base', tip, commitOf('main', 'origin/main')]);
      return jobs;
    },
    check(job, { has }) {
      const number = (key) => job[key] === undefined || (Number.isInteger(job[key]) && job[key] > 0);
      if (!NUMBERS.every(number)) throw new Refused(`${NUMBERS.map((n) => `--${n}`).join(', ')} take a whole number above zero`);
      if (job.list) {
        if (job.base || job.was || job.faults || job.seed) throw new Refused(USAGE);
        for (const fault of readList(JSON.stringify(job.list))) {
          for (const file of [fault.file, fault.test]) if (!has(file)) throw new Refused(`the tip has no file ${file}`);
          if (!fault.test.endsWith('.test.mjs')) throw new Refused(`${fault.test} is no test file`);
        }
        return;
      }
      if (typeof job.file !== 'string' || !job.file.endsWith('.test.mjs') || !has(job.file)) throw new Refused(`the tip has no test file ${job.file}`);
      if (!/^[0-9a-f]{40}$/.test(job.base) || !known(job.base)) throw new Refused(`no commit ${job.base} here`);
      if (job.was !== undefined && (typeof job.was !== 'string' || !has(job.was, job.base))) throw new Refused(`the base has no file ${job.was}`);
    },
    label: (job) => job.file ?? 'the list of faults',
    program(job, scratch) {
      const options = NUMBERS.filter((key) => job[key] !== undefined).flatMap((key) => [`--${key}`, String(job[key])]);
      if (job.list) {
        const file = path.join(scratch, 'faults.json');
        fs.writeFileSync(file, JSON.stringify(job.list));
        return ['scripts/Plant faults.mjs', '--list', file, ...options];
      }
      return ['scripts/Plant faults.mjs', job.file, '--base', job.base, ...(job.was ? ['--was', job.was] : []), ...options];
    },
  },
};

const has = (tip) => (file, at = tip) => run('git', ['cat-file', '-t', `${at}:${file}`]).out.trim() === 'blob';

function commitOf(...names) {
  for (const name of names) {
    const found = run('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`]);
    if (found.status === 0) return found.out.trim();
  }
  throw new Refused(`no commit ${names[0]} here`);
}

function publicOnly(commit) {
  const held = must('git', ['ls-tree', '-r', '-z', '--name-only', commit]).split('\0').filter((file) => file.split('/').includes('.minions'));
  if (held.length) throw new Refused(`${short(commit)} holds ${held[0]}: the repository is public, so nothing under .minions is pushed`);
}

function requestOf(sha) {
  try {
    return JSON.parse(must('git', ['show', '-s', '--format=%B', sha]));
  } catch (error) {
    if (error instanceof CannotAsk) throw error;
    return null;
  }
}

function longRuns(args) {
  const out = must('gh', ['run', 'list', ...args, '--event', 'push', '--limit', '100', '--json', 'databaseId,status,conclusion,headBranch,headSha,workflowName']);
  try {
    return JSON.parse(out || '[]').filter((r) => r.workflowName === WORKFLOW && r.headBranch.startsWith(PREFIX));
  } catch {
    throw new CannotAsk('cannot read the runs from GitHub');
  }
}

const fetchLong = () => run('git', ['fetch', '--quiet', 'origin', `+refs/heads/${PREFIX}*:refs/remotes/origin/${PREFIX}*`]);

// the jobs of the runs that still go, by place; a run under the name about to be pushed is stopped by the push, so it holds none
function placesHeld(branch) {
  const standing = branches(PREFIX).filter((b) => b.branch !== branch);
  const held = Array(PLACES).fill(0);
  if (!standing.length) return held;
  fetchLong();
  const ended = new Set(longRuns([]).filter((r) => r.status === 'completed').map((r) => r.headSha));
  for (const { sha } of standing) {
    if (ended.has(sha) || !known(sha)) continue;
    for (const job of requestOf(sha)?.jobs ?? []) if (Number.isInteger(job.place) && job.place >= 0 && job.place < PLACES) held[job.place] += 1;
  }
  return held;
}

function lease(sha, branch) {
  return run('git', ['push', '--quiet', `--force-with-lease=refs/heads/${branch}:${sha}`, 'origin', `:refs/heads/${branch}`]);
}

function prepare([name, tipName, kind, ...words]) {
  if (!name || !/^[\w-]+$/.test(name) || !tipName || !Object.hasOwn(KINDS, kind ?? '') || !words.length) throw new Refused(USAGE);
  const lists = words.flatMap((word, i) => (words[i - 1] === '--list' ? [path.resolve(word)] : []));
  const root = fs.realpathSync(must('git', ['rev-parse', '--show-toplevel']));
  const repoPath = (file) => path.relative(root, path.resolve(file)).split(path.sep).join('/');
  const dirty = must('git', ['-C', root, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']).split('\0').filter(Boolean)
    .map((line) => line.replace(/^.{0,2} /, ''))
    .filter((file) => !lists.includes(path.resolve(root, file)));
  if (dirty.length) throw new Refused(`there are uncommitted changes (${dirty.slice(0, 3).join(', ')}): a run on GitHub takes a commit, so commit them first`);
  const tip = commitOf(tipName);
  const jobs = KINDS[kind].read(words, { repoPath, commitOf, tip });
  if (!jobs.length) throw new Refused(USAGE);
  if (!has(tip)(`.github/workflows/${WORKFLOW}.yml`)) throw new Refused(`${short(tip)} has no workflow ${WORKFLOW}: take in what the tip is missing first`);
  for (const job of jobs) KINDS[kind].check(job, { has: has(tip) });
  const bases = [...new Set(jobs.map((j) => j.base).filter(Boolean))].filter((base) => run('git', ['merge-base', '--is-ancestor', base, tip]).status !== 0);
  for (const commit of [tip, ...jobs.map((j) => j.base).filter(Boolean)]) publicOnly(commit);
  return { branch: `${PREFIX}${name}`, kind, tip, jobs, parentsOf: [tip, ...bases] };
}

const same = (request, { kind, jobs }) => JSON.stringify([request?.kind, request?.runs]) === JSON.stringify([kind, jobs]);

function start(wanted, say) {
  const { branch, kind, tip, jobs, parentsOf } = wanted;
  const standing = branches(PREFIX).find((b) => b.branch === branch);
  if (standing) {
    fetchLong();
    if (known(standing.sha) && same(requestOf(standing.sha), wanted) && parents(standing.sha).join() === parentsOf.join()) {
      say(`long run: ${short(standing.sha)} is on ${branch} already; waiting for it`);
      return standing.sha;
    }
  }
  const held = placesHeld(branch);
  const free = held.filter((n) => !n).length;
  if (free < jobs.length) say(`long run: ${free} of the ${PLACES} places of long runs are free for ${jobs.length} jobs; the others wait for a place`);
  const places = jobs.map((_, index) => {
    const place = held.indexOf(Math.min(...held));
    held[place] += 1;
    return { index, place };
  });
  const message = JSON.stringify({ kind, jobs: places, runs: jobs });
  const sha = must('git', ['commit-tree', `${tip}^{tree}`, ...parentsOf.flatMap((p) => ['-p', p]), '-m', message]);
  push(sha, branch);
  say(`long run: ${short(sha)} pushed to ${branch}, ${jobs.length} jobs on ${short(tip)}`);
  return sha;
}

async function wait(sha, branch, say, { pollMs, lostMs }) {
  const began = Date.now();
  let silent = 0;
  let again = false;
  let queued = false;
  for (;;) {
    try {
      const seen = longRuns(['--branch', branch]).filter((r) => r.headSha === sha).sort((a, b) => b.databaseId - a.databaseId)[0];
      silent = 0;
      if (seen?.status === 'completed') return seen;
      if (seen && ['queued', 'pending', 'waiting'].includes(seen.status) && !queued) {
        queued = true;
        say(`long run: run ${seen.databaseId} waits for a place`);
      }
      if (!seen && !again && Date.now() - began >= lostMs) {
        again = true;
        lease(sha, branch);
        push(sha, branch);
        say(`long run: GitHub shows no run of ${short(sha)}; pushed it again`);
      }
    } catch (error) {
      if (!(error instanceof CannotAsk) || ++silent >= 3) throw error;
    }
    await sleep(pollMs);
  }
}

function read(ended, kind, jobs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'long-run-'));
  try {
    const fetched = run('gh', ['run', 'download', String(ended.databaseId), '--dir', dir]);
    let code = 0;
    jobs.forEach((job, index) => {
      const at = (file) => path.join(dir, `long-${index}`, file);
      if (jobs.length > 1) process.stdout.write(`== ${KINDS[kind].label(job)}\n`);
      if (!fs.existsSync(at('code'))) {
        process.stdout.write(`long run: no result of job ${index} of run ${ended.databaseId}${fetched.status === 0 ? '' : `: ${fetched.said}`}\n`);
        code = 126;
        return;
      }
      process.stdout.write(fs.readFileSync(at('stdout'), 'utf8'));
      process.stderr.write(fs.readFileSync(at('stderr'), 'utf8'));
      code = Math.max(code, Number(fs.readFileSync(at('code'), 'utf8')));
    });
    return code;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function longRun(args, { say = (line) => process.stderr.write(`${line}\n`), pollMs = POLL_MS, lostMs = LOST_MS } = {}) {
  const wanted = prepare(args);
  const sha = start(wanted, say);
  const ended = await wait(sha, wanted.branch, say, { pollMs, lostMs });
  const newer = branches(PREFIX).find((b) => b.branch === wanted.branch && b.sha !== sha);
  if (ended.conclusion === 'cancelled' && newer) {
    say(`long run: a newer run of ${wanted.branch} took the place of this one`);
    return 126;
  }
  const code = read(ended, wanted.kind, wanted.jobs);
  lease(sha, wanted.branch);
  return code;
}

// in a job of the workflow: what the commit says is data, read here and held against the fixed list and the files of the commit
export function job(index, out) {
  const request = requestOf('HEAD');
  const kind = Object.hasOwn(KINDS, request?.kind ?? '') ? KINDS[request.kind] : null;
  const wanted = kind && request.runs?.[index];
  if (!wanted) throw new Refused(`the commit names no job ${index} of a known kind`);
  kind.check(wanted, { has: has('HEAD') });
  fs.mkdirSync(out, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'long-job-'));
  try {
    const ran = spawnSync('scripts/test.sh', ['--program', ...kind.program(wanted, scratch)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const code = ran.status ?? 126;
    for (const [name, text] of [['stdout', ran.stdout ?? ''], ['stderr', ran.stderr ?? String(ran.error?.message ?? '')], ['code', String(code)]]) fs.writeFileSync(path.join(out, name), text);
    process.stdout.write(ran.stdout ?? '');
    process.stderr.write(ran.stderr ?? '');
    return code;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function main(args) {
  try {
    if (args[0] === 'job' && args.length === 2) return job(Number(args[1]), path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'long'));
    const { LONG_POLL_MS: poll, LONG_LOST_MS: lost } = process.env;
    return await longRun(args, { pollMs: poll ? Number(poll) : undefined, lostMs: lost ? Number(lost) : undefined });
  } catch (error) {
    if (error instanceof CannotAsk) {
      console.error(`long run: cannot ask: ${error.message}`);
      return 126;
    }
    console.error(error.message);
    return 2;
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = await main(process.argv.slice(2));
