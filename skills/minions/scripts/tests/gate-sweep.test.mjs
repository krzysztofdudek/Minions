import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, commitFile, track, until, withEnv, wtOf } from './helpers.mjs';

// the probe holds its sweep open once go2.txt is on the target's tip; the landing of the batch that brought go.txt has no go2.txt, so it passes at once
const HOLD = `import fs from 'node:fs';
const [release, started] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
if (!fs.existsSync('go2.txt')) process.exit(0);
fs.writeFileSync(started, 'started');
for (let i = 0; i < 300 && !fs.existsSync(release); i++) await new Promise((r) => setTimeout(r, 100));
process.exit(fs.existsSync(release) ? 0 : 1);
`;

const TIMES = `import fs from 'node:fs';
const [name, times] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
fs.appendFileSync(times, \`start \${name} \${Date.now()}\\n\`);
await new Promise((r) => setTimeout(r, 1500));
fs.appendFileSync(times, \`end \${name} \${Date.now()}\\n\`);
process.exit(0);
`;

function spansOf(file) {
  const at = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [what, name, ms] = line.split(' ');
    (at[name] ??= {})[what] = Number(ms);
  }
  return at;
}

const atOnce = (at) => Math.max(...Object.values(at).map((a) => Object.values(at).filter((b) => b.start <= a.start && a.start < b.end).length));

test('a reported batch lands while the standing probes of an interval gate are still running: the sweep holds no landing back', withEnv({ processes: true }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hold.mjs'), HOLD);
  const release = path.join(e.base, 'release');
  const started = path.join(e.base, 'started');
  e.ok(['add', 'part 1', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', `node {probes}/x/hold.mjs "${release}" "${started}"`]);
  e.ok(['add', 'part 2', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'part 3', '--c', 'works', '--area', 'c', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt1, 'go.txt', 'go\n', '1: go');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at /);
  commitFile(wt2, 'go2.txt', 'go\n', '2: go two');
  commitFile(wt3, 'three.txt', 'three\n', '3: three');
  const before = e.events().length;
  const sweep = track(spawn(process.execPath, [SCRIPT, 'report', 'B2', '--done', 'all'], { cwd: wt2, env: e.env() }));
  const exited = new Promise((resolve) => sweep.once('exit', resolve));
  await until('the probe of the sweep has started', () => fs.existsSync(started));
  const back = e.run(['report', 'B3', '--done', 'all'], { cwd: wt3 });
  assert.match(back.out, /B3 landed at /);
  assert.deepEqual(e.events().slice(before).filter((x) => x.do === 'gate'), [], 'B3 landed while the sweep of B2 still runs');
  fs.writeFileSync(release, 'go\n');
  assert.equal(await exited, 0, 'the sweep ends green once its probe is let go');
  const gate = e.events().filter((x) => x.do === 'gate' && x.gate === 'probes').at(-1);
  assert.equal(gate.state, 'green');
  assert.equal(gate.runs.length, 1);
}));

test('an interval gate runs its standing probes as many at once as the machine has cores less one, whatever land.parallel says', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'land.parallel', '1', '--words', 'landings run their probes one after another']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'times.mjs'), TIMES);
  const times = path.join(e.base, 'times.log');
  for (let k = 1; k <= 5; k++) {
    e.ok(['add', `part ${k}`, '--c', 'works', '--area', 'a', '--words', 'w']);
    e.ok(['probe', String(k), `node {probes}/x/times.mjs p${k} "${times}"`]);
  }
  const first = wtOf(e.ok(['dispatch', '1', '2', '3', '4', '5']));
  commitFile(first, 'go.txt', 'go\n', '1: go');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: first });
  fs.writeFileSync(times, '');
  e.ok(['add', 'part 6', '--c', 'works', '--area', 'b', '--words', 'w']);
  const next = wtOf(e.ok(['dispatch', '6']));
  commitFile(next, 'six.txt', 'six\n', '6: six');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: next }), /B2 landed at /);
  const at = spansOf(times);
  assert.deepEqual(Object.keys(at).sort(), ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(atOnce(at), Math.min(5, Math.max(1, os.availableParallelism() - 1)));
}));
