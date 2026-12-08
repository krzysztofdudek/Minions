import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withEnv, script, wtOf, commitFile } from './helpers.mjs';

const PROBE = `import fs from 'node:fs';
const [name, times] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
fs.appendFileSync(times, \`start \${name} \${Date.now()}\\n\`);
await new Promise((r) => setTimeout(r, 300));
fs.appendFileSync(times, \`end \${name} \${Date.now()}\\n\`);
process.exit(0);
`;

function spans(file) {
  const at = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [what, name, ms] = line.split(' ');
    at[name] ??= {};
    at[name][what] = Number(ms);
  }
  return at;
}

// eight readings at the number of cores, which is not under it, and then a calm one: each process that reads the load waits four seconds before it starts a probe
const busy = [...Array(8).fill(os.availableParallelism()), 0].join(',');

test('a sweep starts its standing probes only while the load of the machine is under its cores: at the cores or above, none starts', withEnv({ env: { SUITE_LOAD: busy } }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.parallel', '2', '--words', 'probes at once']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'times.mjs'), PROBE);
  const times = path.join(e.base, 'times.log');
  for (let k = 1; k <= 2; k++) {
    e.ok(['add', `part ${k}`, '--c', 'works', '--area', 'a', '--words', 'w']);
    e.ok(['probe', String(k), `node {probes}/x/times.mjs p${k} "${times}"`]);
  }
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'go.txt', 'go\n', '1: go');
  const began = Date.now();
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at /);
  // the landing runs the two probes first, unguarded; the sweep after it runs them again, and its runs are the last ones
  const at = spans(times);
  assert.ok(at.p1.end && at.p2.end, 'both probes ran');
  // two probes at once wait in the process that starts the sweep and again in the one that starts them together
  const waits = os.availableParallelism() - 1 > 1 ? 2 : 1;
  const first = Math.min(at.p1.start, at.p2.start);
  assert.ok(first - began >= 4000 * waits - 500, `the first probe started ${first - began} ms after the report began, while the load stood at the cores`);
}));

test('a report whose sweep waits for a busy machine says so, with the load it has', withEnv({ env: { SUITE_LOAD: [os.availableParallelism(), 0].join(',') } }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.parallel', '2', '--words', 'probes at once']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'times.mjs'), PROBE);
  const times = path.join(e.base, 'times.log');
  for (let k = 1; k <= 2; k++) {
    e.ok(['add', `part ${k}`, '--c', 'works', '--area', 'a', '--words', 'w']);
    e.ok(['probe', String(k), `node {probes}/x/times.mjs p${k} "${times}"`]);
  }
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'go.txt', 'go\n', '1: go');
  const r = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(r.all, /^B1 landed at /m);
  assert.match(r.all, /the machine is busy \(load \d+\.\d on \d+ cores\): the standing probes start once it is calm/);
}));
