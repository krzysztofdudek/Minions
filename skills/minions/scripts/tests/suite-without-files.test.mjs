import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, waitForGo, wtOf, SCRIPT } from './helpers.mjs';

// Run without files, the suite script runs every test file of the folder it is in. The whole suite is not run on the owner's machine
// (its rule): this proof runs the script, in a copy, with one stand-in test file, and runs in the GitHub run of the suite. Linux only:
// the script's checks read /proc, as in the dev container.
const SKIP = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';
const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');

const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

function collect(bin, args, { cwd, env }) {
  const child = track(spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  let all = '';
  child.stdout.on('data', (d) => { all += d; });
  child.stderr.on('data', (d) => { all += d; });
  const done = new Promise((r) => child.once('close', (code) => r({ code, all })));
  return { done, said: () => all };
}

test('two runs of the suite script without files, one through the full check of a board and one by hand, run one after the other, and the second says it waits', { skip: SKIP }, withEnv({}, async (e) => {
  const dir = path.join(e.base, 'suite');
  const bin = path.join(e.base, 'stand-ins');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  for (const f of ['test.sh', 'suite-place.mjs', 'left-agents.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  fs.cpSync(path.join(ROOT, 'skills', 'minions', 'scripts', 'lib'), path.join(dir, 'skills', 'minions', 'scripts', 'lib'), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const runner = path.join(dir, 'scripts', 'test.sh');
  // NODE_TEST_CONTEXT: a node --test started inside a test run takes its file as that run's child and does not run it
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), MINIONS_DEV_CONTAINER: '1', NODE_TEST_CONTEXT: undefined });
  const log = path.join(e.base, 'order.log');
  const go = path.join(e.base, 'go');
  const hold = path.join(e.base, 'hold');
  // the stand-in suite: while the hold file is there, its one test waits for the go file
  fs.writeFileSync(path.join(dir, 'stand-in.test.mjs'), `import { test } from 'node:test';
import fs from 'node:fs';
test('stand-in', async () => {
  fs.appendFileSync(${JSON.stringify(log)}, 'start\\n');
  if (fs.existsSync(${JSON.stringify(hold)})) { ${waitForGo(go)} }
  fs.appendFileSync(${JSON.stringify(log)}, 'end\\n');
});
`);
  fs.writeFileSync(hold, '');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `full=sh ${runner}`]);
  e.ok(['add', 'card one', '--c', '[run] green', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const tool = collect(process.execPath, [SCRIPT, 'run', 'full'], { cwd: wt, env });
  await until('the full check holds the place', () => lines(log).includes('start'));
  const hand = collect('sh', [runner], { cwd: dir, env });
  await until('the run by hand says it waits', () => /waiting for a free place/.test(hand.said()));
  assert.deepEqual(lines(log), ['start'], 'the run by hand does not start while the full check holds the place');
  fs.writeFileSync(go, '');
  const [t, h] = await Promise.all([tool.done, hand.done]);
  assert.equal(t.code, 0, t.all);
  assert.equal(h.code, 0, h.all);
  assert.deepEqual(lines(log), ['start', 'end', 'start', 'end'], 'the two runs go one after the other');
  assert.match(h.all, /minions: waiting for a free place among the full test suites of this machine \(1 at once\); running now: check full of B1 on repo \(pid \d+\)/);
  assert.match(h.all, /minions: waited \d+ s for a free place among the full test suites, and runs now/);
  assert.ok(!fs.existsSync(path.join(e.base, 'home', 'suites.json')), 'no place stays taken once the runs ended');
}));
