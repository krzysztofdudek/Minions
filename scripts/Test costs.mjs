#!/usr/bin/env node
// Holds one CI job of the Linux tests to what they cost when the limits were set, from what scripts/test.sh wrote into the folder MINIONS_CALLS:
//   node "scripts/Test costs.mjs" <folder> <shard>/<count>
// Exit codes: 0 within the limits, 1 over one or with nothing counted, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Starts one test file may make, with everything it starts. A count depends on the test alone: not on the computer, not on how the set is cut into jobs,
// not on how many test files there are.
export const COMMON = { git: 2_500, node: 200, docker: 20 };
// The files that make more, each with its own numbers. A file is named without its folder, so it keeps its place here when it moves. The numbers may
// only fall. Set on 23 December 2026 from a run of the whole set.
export const COSTLY = {
  'CI command.test.mjs': { node: 300 },
  'Findings outlive their card.test.mjs': { git: 6800, node: 450 },
  'git.test.mjs': { git: 2500 },
  'Homes of findings put away.test.mjs': { git: 7700, node: 500 },
  'Homes of findings taken along.test.mjs': { git: 8300, node: 500 },
  'Homes of findings.test.mjs': { git: 6900, node: 400 },
  'inner-docker.test.mjs': { node: 800 },
  'landing-guard.test.mjs': { git: 3700 },
  'left-by-finished-batches.test.mjs': { git: 5100 },
  'leftovers.test.mjs': { docker: 100 },
  'Mended findings.test.mjs': { git: 4100, node: 300 },
  'no-run-came.test.mjs': { git: 15_600, node: 1400 },
  'Nothing moves without his words.test.mjs': { git: 14_800 },
  'places-recorded.test.mjs': { git: 7700, node: 300 },
  'Plant faults.test.mjs': { node: 400 },
  'probe-shared-box.test.mjs': { node: 400 },
  'probe-twin-own-card.test.mjs': { node: 300 },
  'push-ci-runs.test.mjs': { git: 5100, node: 1000 },
  'push-defects.test.mjs': { node: 300 },
  'push-groups.test.mjs': { git: 5500, node: 1000 },
  'question-about.test.mjs': { git: 5800 },
  'question-waits.test.mjs': { git: 2700 },
  'remote.test.mjs': { git: 2600 },
  'shared-box.test.mjs': { node: 1500 },
  'shared-record-acts.test.mjs': { git: 8400 },
  'spawns.test.mjs': { node: 600 },
  'stacked-pr.test.mjs': { git: 2800 },
  'sync-labels.test.mjs': { git: 4600 },
  'sync.test.mjs': { git: 2600 },
  't3-workflow-checkouts.test.mjs': { node: 600 },
  't3-workflow-runs.test.mjs': { node: 300 },
  'Ways round a finding.test.mjs': { git: 5400, node: 300 },
};

const PROGRAMS = ['git', 'node', 'docker'];
const USAGE = 'usage: node "scripts/Test costs.mjs" <folder>';

const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(0, -1) : []);

// With `processes` set every command is a process of its own, as on the release run: the starts of Node are then another number and are not held.
export function judge({ counts = new Map(), processes, limits = COMMON, costly = COSTLY }) {
  const over = [];
  for (const [file, starts] of counts) {
    const own = costly[file.slice(file.lastIndexOf('/') + 1)] ?? {};
    for (const program of PROGRAMS) {
      if (program === 'node' && processes) continue;
      const most = own[program] ?? limits[program];
      if (starts[program] > most) over.push(`${file} started ${program} ${starts[program]} times, above its limit of ${most}`);
    }
  }
  return over;
}

// a line with no name is a start outside every test file, such as the test runner's own
export function read(folder) {
  const counts = new Map();
  const totals = {};
  for (const program of PROGRAMS) {
    const started = lines(path.join(folder, program));
    totals[program] = started.length;
    for (const file of started.filter(Boolean)) {
      if (!counts.has(file)) counts.set(file, Object.fromEntries(PROGRAMS.map((p) => [p, 0])));
      counts.get(file)[program] += 1;
    }
  }
  const seconds = lines(path.join(folder, 'processor')).map((line) => [line.slice(line.indexOf(' ') + 1), Number(line.slice(0, line.indexOf(' ')))]);
  return { counts, totals, seconds };
}

function main(args) {
  const [folder, ...rest] = args;
  if (!folder || rest.length) {
    console.error(USAGE);
    return 2;
  }
  const { counts, totals, seconds } = read(folder);
  console.log(`starts in this job: ${PROGRAMS.map((program) => `${program} ${totals[program]}`).join(', ')}`);
  console.log('costliest test files, seconds of processor:');
  for (const [file, took] of [...seconds].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${took} ${file}`);
  const counted = [...counts.values()];
  const over = judge({ counts, processes: !!process.env.MINIONS_TEST_PROCESSES });
  if (!counted.some((c) => c.git) || !counted.some((c) => c.node)) over.push('no start of git or Node was counted under a test file, so nothing is held');
  for (const line of over) console.error(line);
  return over.length ? 1 : 0;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
