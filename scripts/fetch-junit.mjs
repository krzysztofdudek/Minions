#!/usr/bin/env node
// Fetches the test results of the CI run of one commit on one branch, and writes them as one JUnit report, which a check reads for each test's outcome.
//   node scripts/fetch-junit.mjs [--all-systems] <commit> <report file>
// Only the run a push started is read, never one started by hand. On main, a run that lacks the tests of Linux, macOS or Windows with Node 20 or 22 is refused.
// The branch is the one MINIONS_CI_BRANCH names, which the board sets when it runs the check after a CI result of its push branch;
// without it, the branch is main, so the full check of a release reads the release run.
// With --all-systems, the run read is the newest ended one of the commit that is meant to test all three systems, whatever MINIONS_CI_BRANCH says:
// one started by hand on any branch, or the push to main. It is refused when it lacks one of them, and a release asks for it this way.
// The commit is given by its full name, as `git rev-parse HEAD` prints it. The report is written in the folder the command runs in.
// Exit codes: 0 when the run passed, 1 when the run is missing, unfinished, lacks a system, has no results or did not pass, 2 on a wrong call.
// A run that did not pass still writes its report, so the outcomes of its failed tests are read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';

const WORKFLOW = 'ci';
// a release is a push to main; a push to next of the same commit has a run of its own, which a release does not read
const RELEASE_BRANCH = 'main';
const CI_BRANCH = 'MINIONS_CI_BRANCH';
const ALL_SYSTEMS = '--all-systems';
// the CI workflow keeps the report of each job as an artifact whose name starts with junit-
const ARTIFACTS = 'junit-*';
// a test that several jobs ran counts by the outcome that says most about the run: a failure in any system fails it
const WEIGHT = { skipped: 0, passed: 1, failed: 2 };
// the names .github/workflows/ci.yml gives the jobs that run the suite; a matrix job skipped by its condition is listed under no such name
const SUITE_JOBS = [
  ['Linux with Node 20', /^test \(ubuntu-latest, 20, \d+\/\d+\)$/],
  ['Linux with Node 22', /^test \(ubuntu-latest, dev container, \d+\/\d+\)$/],
  ...[['macOS', 'macos'], ['Windows', 'windows']].flatMap(([system, runner]) =>
    [20, 22].map((node) => [`${system} with Node ${node}`, new RegExp(`^test \\(${runner}-latest, ${node}, \\d+/\\d+\\)$`)])),
];
const SHA = /^[0-9a-f]{40}$/;
const USAGE = `usage: node scripts/fetch-junit.mjs [${ALL_SYSTEMS}] <commit> <report file>`;

export function mergeOutcomes(lists) {
  const merged = new Map();
  for (const tests of lists) {
    for (const { name, outcome } of tests) {
      if (!merged.has(name) || WEIGHT[outcome] > WEIGHT[merged.get(name)]) merged.set(name, outcome);
    }
  }
  return [...merged].map(([name, outcome]) => ({ name, outcome }));
}

const xmlText = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');

export function missingSystems(jobs) {
  return SUITE_JOBS.filter(([, name]) => {
    const own = jobs.filter((j) => name.test(j.name));
    return !own.length || own.some((j) => j.conclusion === 'skipped');
  }).map(([system]) => system);
}

// the names are written as the board reads them: a testcase with a name and no classname reads as that name
export function reportXml(tests, label) {
  const failed = tests.filter((t) => t.outcome === 'failed').length;
  const skipped = tests.filter((t) => t.outcome === 'skipped').length;
  const cases = tests.map(({ name, outcome }) => {
    const mark = outcome === 'failed' ? '<failure/>' : outcome === 'skipped' ? '<skipped/>' : '';
    return mark ? `    <testcase name="${xmlText(name)}">${mark}</testcase>` : `    <testcase name="${xmlText(name)}"/>`;
  });
  const attrs = `name="${xmlText(label)}" tests="${tests.length}" failures="${failed}" skipped="${skipped}"`;
  return ['<?xml version="1.0" encoding="UTF-8"?>', `<testsuites ${attrs}>`, `  <testsuite ${attrs}>`, ...cases, '  </testsuite>', '</testsuites>', ''].join('\n');
}

const lastLine = (text) => String(text ?? '').trim().split('\n').pop().trim();

function gh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000, windowsHide: true });
  const said = lastLine(r.stderr) || (r.error ? r.error.message : `gh exited ${r.status}`);
  return { ok: !r.error && r.status === 0, out: String(r.stdout ?? ''), said };
}

function xmlFiles(dir) {
  const found = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith('.xml')) found.push(file);
    }
  };
  walk(dir);
  return found.sort();
}

function fail(line, code = 1) {
  console.error(line);
  return code;
}

function main(args) {
  const allSystems = args[0] === ALL_SYSTEMS;
  const [commit, report, ...rest] = allSystems ? args.slice(1) : args;
  if (!commit || !report || rest.length) return fail(USAGE, 2);
  if (!SHA.test(commit)) return fail(`${USAGE}: the commit must be given by its full name, 40 characters, as git rev-parse HEAD prints it`, 2);
  const short = commit.slice(0, 7);
  const branch = process.env[CI_BRANCH] || RELEASE_BRANCH;
  const wanted = allSystems ? [] : ['--branch', branch, '--event', 'push'];
  const listed = gh(['run', 'list', '--workflow', WORKFLOW, ...wanted, '--commit', commit, '--limit', allSystems ? '50' : '5', '--json', 'databaseId,status,conclusion,event,headBranch']);
  if (!listed.ok) return fail(`cannot list the CI runs of commit ${short}: ${listed.said}`);
  let runs;
  try {
    runs = JSON.parse(listed.out || '[]');
  } catch {
    return fail(`cannot read the CI runs of commit ${short} from GitHub`);
  }
  if (allSystems) runs = runs.filter((r) => r.event === 'workflow_dispatch' || (r.event === 'push' && r.headBranch === RELEASE_BRANCH));
  const run = (allSystems && runs.find((r) => r.status === 'completed')) || runs[0];
  if (!run) {
    return fail(allSystems
      ? `no CI run of commit ${short} on GitHub tests all three systems: start one by hand (gh workflow run ${WORKFLOW}) or push the commit to ${RELEASE_BRANCH}`
      : `no CI run of commit ${short} on GitHub for the branch ${branch}, so there are no test results to fetch`);
  }
  const what = `CI run ${run.databaseId} of commit ${short}`;
  if (run.status !== 'completed') return fail(`${what} is not finished, so its test results are not all there yet`);
  if (allSystems || branch === RELEASE_BRANCH) {
    const viewed = gh(['run', 'view', String(run.databaseId), '--json', 'jobs']);
    if (!viewed.ok) return fail(`cannot list the jobs of ${what}: ${viewed.said}`);
    let jobs;
    try {
      jobs = JSON.parse(viewed.out).jobs;
    } catch {
      jobs = null;
    }
    if (!Array.isArray(jobs)) return fail(`cannot read the jobs of ${what} from GitHub`);
    const missing = missingSystems(jobs);
    if (missing.length) return fail(`${what} did not test ${missing.join(', ')}: those jobs were skipped or are missing, so its results do not count`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-junit-'));
  try {
    const got = gh(['run', 'download', String(run.databaseId), '--pattern', ARTIFACTS, '--dir', dir]);
    if (!got.ok) return fail(`cannot fetch the test results of ${what}: ${got.said}`);
    const files = xmlFiles(dir);
    if (!files.length) return fail(`${what} holds no test results`);
    const tests = mergeOutcomes(files.map((file) => parseJunit(fs.readFileSync(file, 'utf8'))));
    if (!tests.length) return fail(`the test results of ${what} name no test`);
    const out = path.resolve(report);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, reportXml(tests, what));
    if (run.conclusion !== 'success') {
      const failed = tests.filter((t) => t.outcome === 'failed').length;
      return fail(`${what} did not pass (${run.conclusion}): ${failed} of ${tests.length} tests failed, results in ${report}`);
    }
    console.log(`${what} passed: ${tests.length} tests, results in ${report}`);
    return 0;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
