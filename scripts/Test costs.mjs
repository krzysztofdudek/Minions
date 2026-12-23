#!/usr/bin/env node
// Holds one CI job of the Linux tests to what they cost when the limits were set, from what scripts/test.sh wrote into the folder MINIONS_CALLS:
//   node "scripts/Test costs.mjs" <folder> <shard>/<count>
// Exit codes: 0 within the limits, 1 over one or with nothing counted, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Starts one test file may make, with everything it starts. A count depends on the test alone: not on the computer, not on how the set is cut into jobs,
// not on how many test files there are.
export const COMMON = { git: 0, node: 0, docker: 0 };
// The files that make more, each with its own numbers. A file is named without its folder, so it keeps its place here when it moves. The numbers may
// only fall.
export const COSTLY = {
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
