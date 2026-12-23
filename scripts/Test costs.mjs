#!/usr/bin/env node
// Holds one CI job of the Linux tests to what they cost when the limits were set, from what scripts/test.sh wrote into the folder MINIONS_CALLS:
//   node "scripts/Test costs.mjs" <folder> <shard>/<count>
// Exit codes: 0 within the limits, 1 over one or with nothing counted, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Starts in one of the three jobs of a push to next, just above the largest of the three on 23 December 2026 (git 74,574, Node 6,908, docker 82).
// They may only fall.
export const STARTS = { git: 77_000, node: 7_500, docker: 100 };
export const JOBS = 3;
// processor seconds a test file may take with everything it starts
export const FILE_SECONDS = 30;
// The files that take more, or came within a few seconds of it on the day the limit was set, each with why. A file is named without its folder, so it
// keeps its place here when it moves.
export const SLOW = Object.fromEntries([
  ['a day of work, of the size the specification names', ['day-memory.test.mjs']],
  ['plants faults and runs a test file under each, old and new', ['Plant faults.test.mjs']],
  ['keeps real containers', ['shared-box.test.mjs', 'inner-docker.test.mjs']],
  ['many pushes, landings or syncs with real git between clones', ['push-groups.test.mjs', 'push-ci-runs.test.mjs', 'push-defects.test.mjs', 'push-red-runs.test.mjs', 'push-red-stale.test.mjs', 'sync-labels.test.mjs', 'sync.test.mjs', 'shared-record-acts.test.mjs', 'git.test.mjs', 'one-hop.test.mjs', 'landing-guard.test.mjs', 'stacked-pr.test.mjs', 'Work taken back.test.mjs']],
  ['many runs of checks, agents and engine passes, each with its own git', ['CI command.test.mjs', 'CI result check.test.mjs', 'Not run CI jobs.test.mjs', 't3-workflow-checkouts.test.mjs', 't3-workflow-runs.test.mjs', 't3-workflow-stop.test.mjs', 'engine-agents-next.test.mjs', 'hub-drive.test.mjs', 'probe-twin-own-card.test.mjs', 'pr-care.test.mjs', 'reviews.test.mjs']],
  ['many cards and requirements filed and read back, each a command over real git', ['no-run-came.test.mjs', 'Folding a long record.test.mjs', 'places-recorded.test.mjs', 'question-about.test.mjs', 'question-waits.test.mjs']],
].flatMap(([why, files]) => files.map((file) => [file, why])));

const USAGE = 'usage: node "scripts/Test costs.mjs" <folder> <shard>/<count>';

const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(0, -1) : []);

// With `processes` set every command is a process of its own, as on the release run: Node starts and processor time are then other numbers, and
// only git and docker are held.
export function judge({ starts, seconds, jobs, processes, limits = STARTS, slow = SLOW }) {
  const over = [];
  for (const [program, limit] of Object.entries(limits)) {
    if (program === 'node' && processes) continue;
    const most = Math.round((limit * JOBS) / jobs);
    if (starts[program] > most) over.push(`${program} was started ${starts[program]} times in this job, above its limit of ${most}`);
  }
  if (!starts.git || !starts.node) over.push('no start of git or Node was counted, so nothing is held');
  if (processes) return over;
  for (const [file, took] of seconds) {
    if (took > FILE_SECONDS && !(file.slice(file.lastIndexOf('/') + 1) in slow)) over.push(`${file} took ${took} s of processor time, above ${FILE_SECONDS} s: make it cheaper, or name it in SLOW with why`);
  }
  return over;
}

export function read(folder) {
  return {
    starts: Object.fromEntries(Object.keys(STARTS).map((program) => [program, lines(path.join(folder, program)).length])),
    seconds: lines(path.join(folder, 'processor')).map((line) => [line.slice(line.indexOf(' ') + 1), Number(line.slice(0, line.indexOf(' ')))]),
  };
}

function main(args) {
  const [folder, shard, ...rest] = args;
  const jobs = Number(/^[1-9]\d*\/([1-9]\d*)$/.exec(shard ?? '')?.[1]);
  if (!folder || !jobs || rest.length) {
    console.error(USAGE);
    return 2;
  }
  const { starts, seconds } = read(folder);
  console.log(`starts in this job: ${Object.entries(starts).map(([program, n]) => `${program} ${n}`).join(', ')}`);
  console.log('costliest test files, seconds of processor:');
  for (const [file, took] of [...seconds].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${took} ${file}`);
  const over = judge({ starts, seconds, jobs, processes: !!process.env.MINIONS_TEST_PROCESSES });
  for (const line of over) console.error(line);
  return over.length ? 1 : 0;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
