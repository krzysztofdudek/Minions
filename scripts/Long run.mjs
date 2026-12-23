#!/usr/bin/env node
// Runs a long run of a committed tip on GitHub, waits for its end and gives its output and exit code as if it had run here:
//   node "scripts/Long run.mjs" <name> <tip> faults <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>]
//     [--least-limit <seconds>] [<next test file> …]
//   node "scripts/Long run.mjs" <name> <tip> faults --list <list file> [--lanes <n>] [--least-limit <seconds>]
//   node "scripts/Long run.mjs" <name> <tip> tests <test file> …                   the named files, run whole
//   node "scripts/Long run.mjs" <name> <tip> rounds <n> <test file> …              the named files, <n> times over (scripts/soak.mjs)
//   node "scripts/Long run.mjs" <name> <tip> costs <test file> … [--base <ref>]    what each file costs, on the tip and beside it on the base
//   node "scripts/Long run.mjs" <name> <tip> record <test file> … | all            test files of the tool, or all of them, with every board they make on the
//                                                                                 new form of the record, against its list (scripts/Record trial.mjs)
// Of faults each test file and each list is one job on GitHub; the other kinds are cut into jobs of about five minutes by the times of
// "Test times per file.csv". Each job runs in the dev container. A commit on the tip that says in its message
// what to run is pushed to long/<name>; the workflow long starts from it, and the branch is taken away once the run is read. A call cut off and made
// again waits for the same run. A newer run under the same name stops the older one.
// All long runs together hold at most 12 jobs: each job takes one of 12 places, and GitHub runs one job of a place at a time.
// LONG_POLL_MS and LONG_LOST_MS set how often GitHub is asked and after how long a run it does not list is pushed again.
// Exit codes: those of the jobs, the highest of them (of "Plant faults.mjs": 0, 1, 2; of the tests and the rounds: 0, 1); 2 also on a wrong call or a tip that cannot be run;
// 126 when git or GitHub cannot be asked, or a run ends with no result. A run whose results cannot be fetched keeps its branch.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CannotAsk, branches, dropAt, known, must, parents, publicOnly, push, run, runsOf, short, sleep } from './candidate.mjs';
import { readList } from './Plant faults.mjs';
import { TESTS, answer, optionsOf, trialEnv } from './Record trial.mjs';
import { cutShards, readTimes } from './Shard tests.mjs';
import { read as readCounts } from './Test costs.mjs';

export const PLACES = 12;
const PREFIX = 'long/';
const WORKFLOW = 'long';
const POLL_MS = 20 * 1000;
const LOST_MS = 5 * 60 * 1000;
// Seconds of tests, as the times file counts them, that one job takes on: the files of a job run beside each other, so with the start of the dev
// container this comes to about five minutes on GitHub.
export const JOB_SECONDS = 450;
const TIMES = 'scripts/Test times per file.csv';
const USAGE = `usage: node "scripts/Long run.mjs" <name> <tip> <kind> …, the kind one of:
  faults (<test file> [options of "Plant faults.mjs"])… | --list <list file> […]
  tests <test file>…
  rounds <n> <test file>…
  costs <test file>… [--base <ref>]
  record <test file>… | all`;

class Refused extends Error {}

const NUMBERS = ['faults', 'lanes', 'seed', 'least-limit'];

function testSh(args, env = {}) {
  const ran = spawnSync('scripts/test.sh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  return { code: ran.status ?? 126, stdout: ran.stdout ?? '', stderr: ran.stderr ?? String(ran.error?.message ?? '') };
}

const whole = (n) => Number.isInteger(n) && n > 0;

const testsOptions = () => [`--test-concurrency=${os.availableParallelism()}`, '--test-timeout=900000'];

function testFiles(words, repoPath) {
  if (!words.length || words.some((word) => word.startsWith('-'))) throw new Refused(USAGE);
  return [...new Set(words.map(repoPath))];
}

function checkFiles(files, has) {
  if (!Array.isArray(files) || !files.length) throw new Refused('a job names no test file');
  for (const file of files) if (typeof file !== 'string' || !file.endsWith('.test.mjs') || !has(file)) throw new Refused(`the tip has no test file ${file}`);
}

// as many jobs as keep each about five minutes, where the files allow it: one file is never cut
function cut(files, times, factor = 1) {
  const count = Math.min(files.length, PLACES, Math.ceil((times().of(files) * factor) / JOB_SECONDS) || 1);
  return cutShards(files, times().all, 'linux', count).filter((shard) => shard.length);
}

function timesOf(tip) {
  const all = readTimes(must('git', ['show', `${tip}:${TIMES}`]));
  const byName = new Map([...all].map(([file, seconds]) => [path.posix.basename(file), seconds.linux]));
  const sorted = [...all.values()].map((s) => s.linux).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1] ?? 0;
  return { all, of: (files) => files.reduce((sum, file) => sum + (byName.get(path.posix.basename(file)) ?? median), 0) };
}

const label = (job) => job.files.map((file) => path.posix.basename(file)).join(', ');

// why a count that ended red did: the failed tests by name, else the last lines of what the run said
function reasons(side, ran) {
  const names = [...ran.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((match) => match[1]);
  if (names.length) return [...new Set(names)].map((name) => `costs: ${side}: failed: ${name}\n`).join('');
  const last = `${ran.stdout}\n${ran.stderr}`.split('\n').filter((line) => line.trim() && !line.startsWith('#')).slice(-5);
  return `costs: ${side}: no test is reported failed, and the run ended with ${ran.code}:\n${last.map((line) => `  ${line}\n`).join('')}`;
}

// what the files of a checkout cost, one row for each: starts of git, Node and docker and seconds of processor
function measure(files, side) {
  const present = files.filter((file) => fs.existsSync(file));
  const rows = {};
  if (!present.length) return { rows, code: 0, why: '' };
  // in /tmp, which the dev container shares with the runner; scripts/test.sh makes the folder
  const calls = `/tmp/minions-costs-${process.pid}-${side}`;
  const ran = testSh([...testsOptions(), '--test-reporter=tap', ...present], { MINIONS_CALLS: calls });
  process.stderr.write(ran.stdout);
  process.stderr.write(ran.stderr);
  const { counts, seconds } = readCounts(calls);
  const took = new Map(seconds.map(([file, s]) => [file, s]));
  for (const file of present) if (counts.has(file)) rows[file] = { ...counts.get(file), seconds: took.get(file) };
  try {
    fs.rmSync(calls, { recursive: true, force: true });
  } catch { /* the user of the dev container made it; the runner is thrown away */ }
  return { rows, code: ran.code, why: ran.code ? reasons(side, ran) : '' };
}

const COLUMNS = ['git', 'node', 'docker', 'seconds'];

function table(files, sides) {
  const head = ['file', ...sides.flatMap(([side]) => COLUMNS.map((column) => `${side} ${column}`))];
  const body = files.map((file) => [file, ...sides.flatMap(([, rows]) => COLUMNS.map((column) => String(rows[file]?.[column] ?? '-')))]);
  const widths = head.map((_, i) => Math.max(...[head, ...body].map((row) => row[i].length)));
  return [head, ...body].map((row) => `${row.map((cell, i) => (i ? cell.padStart(widths[i]) : cell.padEnd(widths[i]))).join('  ')}\n`).join('');
}

// a kind reads its part of the call into jobs, checks a job against the commits and runs one in a job of the workflow; with gather it makes one
// answer of what all jobs wrote
export const KINDS = {
  tests: {
    read: (words, { repoPath, times }) => cut(testFiles(words, repoPath), times).map((files) => ({ files })),
    check: (job, { has }) => checkFiles(job.files, has),
    label,
    run: (job) => testSh([...testsOptions(), ...job.files]),
  },
  rounds: {
    read([count, ...words], { repoPath, times }) {
      const rounds = Number(count);
      if (!whole(rounds)) throw new Refused(USAGE);
      const files = testFiles(words, repoPath);
      const jobs = Math.min(rounds, PLACES, Math.ceil((times().of(files) * rounds) / JOB_SECONDS) || 1);
      let from = 1;
      return Array.from({ length: jobs }, (_, i) => {
        const some = Math.floor(rounds / jobs) + (i < rounds % jobs ? 1 : 0);
        from += some;
        return { files, from: from - some, rounds: some };
      });
    },
    check(job, { has }) {
      checkFiles(job.files, has);
      if (!whole(job.from) || !whole(job.rounds)) throw new Refused('the count of rounds is a whole number above zero');
    },
    label: (job) => `rounds ${job.from} to ${job.from + job.rounds - 1}`,
    run: (job) => testSh(['--program', 'scripts/soak.mjs', '--runs', String(job.rounds), '--from', String(job.from), ...job.files]),
  },
  costs: {
    read(words, { repoPath, commitOf, times }) {
      const at = words.indexOf('--base');
      if (at >= 0 && words[at + 1] === undefined) throw new Refused(USAGE);
      const base = at < 0 ? undefined : commitOf(words[at + 1]);
      const files = testFiles(at < 0 ? words : words.filter((_, i) => i !== at && i !== at + 1), repoPath);
      return cut(files, times, base ? 2 : 1).map((some) => ({ files: some, ...(base ? { base } : {}) }));
    },
    check(job, { has }) {
      checkFiles(job.files, has);
      if (job.base !== undefined && (!/^[0-9a-f]{40}$/.test(job.base) || !known(job.base))) throw new Refused(`no commit ${job.base} here`);
    },
    label,
    run(job) {
      const tip = measure(job.files, 'tip');
      let base = null;
      if (job.base) {
        const head = must('git', ['rev-parse', 'HEAD']);
        must('git', ['checkout', '--quiet', '--detach', job.base]);
        try {
          base = measure(job.files, 'base');
        } finally {
          must('git', ['checkout', '--quiet', '--detach', head]);
        }
      }
      return { code: Math.max(tip.code, base?.code ?? 0), stdout: JSON.stringify({ tip: tip.rows, base: base?.rows }), stderr: tip.why + (base?.why ?? '') };
    },
    gather(jobs, outputs) {
      const rows = (side) => Object.assign({}, ...outputs.map((text) => JSON.parse(text)[side] ?? {}));
      const sides = [['tip', rows('tip')], ...(jobs[0].base ? [['base', rows('base')]] : [])];
      return table(jobs.flatMap((job) => job.files).sort(), sides);
    },
  },
  record: {
    read(words, { repoPath, tip, times }) {
      const all = () => must('git', ['ls-tree', '-r', '-z', '--name-only', '--full-tree', tip, TESTS]).split('\0').filter((file) => file.endsWith('.test.mjs'));
      return cut(words.join() === 'all' ? all() : testFiles(words, repoPath), times).map((files) => ({ files }));
    },
    check(job, { has }) {
      checkFiles(job.files, has);
      for (const file of job.files) if (!file.startsWith(TESTS)) throw new Refused(`${file} is no test of the tool, so it makes no board`);
    },
    label,
    run(job) {
      const ran = testSh([...testsOptions(), ...optionsOf(), ...job.files], trialEnv);
      return { ...answer(job.files, ran.stdout), stderr: ran.stderr };
    },
  },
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
    run(job, scratch) {
      const options = NUMBERS.filter((key) => job[key] !== undefined).flatMap((key) => [`--${key}`, String(job[key])]);
      if (job.list) {
        const file = path.join(scratch, 'faults.json');
        fs.writeFileSync(file, JSON.stringify(job.list));
        return testSh(['--program', 'scripts/Plant faults.mjs', '--list', file, ...options]);
      }
      return testSh(['--program', 'scripts/Plant faults.mjs', job.file, '--base', job.base, ...(job.was ? ['--was', job.was] : []), ...options]);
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

function requestOf(sha) {
  try {
    return JSON.parse(must('git', ['show', '-s', '--format=%B', sha]));
  } catch (error) {
    if (error instanceof CannotAsk) throw error;
    return null;
  }
}

const longRuns = (args) => runsOf(WORKFLOW, args).filter((r) => r.headBranch.startsWith(PREFIX));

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
  let read;
  const times = () => (read ??= timesOf(tip));
  const jobs = KINDS[kind].read(words, { repoPath, commitOf, tip, times });
  if (!jobs.length) throw new Refused(USAGE);
  if (!has(tip)(`.github/workflows/${WORKFLOW}.yml`)) throw new Refused(`${short(tip)} has no workflow ${WORKFLOW}: take in what the tip is missing first`);
  for (const job of jobs) KINDS[kind].check(job, { has: has(tip) });
  const bases = [...new Set(jobs.map((j) => j.base).filter(Boolean))].filter((base) => run('git', ['merge-base', '--is-ancestor', base, tip]).status !== 0);
  const refused = publicOnly([tip, ...jobs.map((j) => j.base).filter(Boolean)], `${PREFIX}${name}`);
  if (refused) throw new Refused(refused);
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
        dropAt(sha, branch);
        push(sha, branch);
        say(`long run: GitHub shows no run of ${short(sha)}; pushed it again`);
      }
    } catch (error) {
      if (!(error instanceof CannotAsk) || ++silent >= 3) throw error;
    }
    await sleep(pollMs);
  }
}

// what the jobs wrote; `fetched` is false when GitHub did not give the results, which then are still there to be asked for
function read(ended, kind, jobs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'long-run-'));
  try {
    const got = run('gh', ['run', 'download', String(ended.databaseId), '--dir', dir]);
    const fetched = got.status === 0 || /no valid artifacts/i.test(got.said);
    let code = 0;
    const outputs = [];
    jobs.forEach((job, index) => {
      const at = (file) => path.join(dir, `long-${index}`, file);
      if (jobs.length > 1 && !KINDS[kind].gather) process.stdout.write(`== ${KINDS[kind].label(job)}\n`);
      if (!fetched || !fs.existsSync(at('code'))) {
        process.stdout.write(`long run: no result of job ${index} of run ${ended.databaseId}${got.status === 0 ? '' : `: ${got.said}`}\n`);
        code = 126;
        return;
      }
      const out = fs.readFileSync(at('stdout'), 'utf8');
      if (KINDS[kind].gather) outputs.push(out);
      else process.stdout.write(out);
      process.stderr.write(fs.readFileSync(at('stderr'), 'utf8'));
      code = Math.max(code, Number(fs.readFileSync(at('code'), 'utf8')));
    });
    if (KINDS[kind].gather && outputs.length === jobs.length) process.stdout.write(KINDS[kind].gather(jobs, outputs));
    return { code, fetched };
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
  const { code, fetched } = read(ended, wanted.kind, wanted.jobs);
  if (fetched) dropAt(sha, wanted.branch);
  else say(`long run: ${wanted.branch} stays, so the same call reads run ${ended.databaseId} again`);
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
    const ran = kind.run(wanted, scratch);
    for (const name of ['stdout', 'stderr', 'code']) fs.writeFileSync(path.join(out, name), String(ran[name]));
    process.stdout.write(ran.stdout);
    process.stderr.write(ran.stderr);
    return ran.code;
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
