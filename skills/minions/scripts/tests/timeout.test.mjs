import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, until, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

test('a check that runs past its timeout runs once more, and when that run runs past its timeout too it is shown not run, and no process it started is left', withEnv({}, async (e) => {
  const beat = path.join(e.base, 'beat.txt');
  const pid = path.join(e.base, 'pid.txt');
  const starts = path.join(e.base, 'starts.txt');
  // a shell starts its writer at once, where a busy machine can take longer than the timeout to start node
  const hang = process.platform === 'win32'
    ? script(e, 'hang.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(starts)}, 's');\nfs.appendFileSync(${JSON.stringify(pid)}, String(process.pid) + ' ');\nsetInterval(() => fs.appendFileSync(${JSON.stringify(beat)}, 'x'), 100);\n`)
    : `printf s >> "${starts}"; (while :; do printf x >> "${beat}"; sleep 0.1; done) & echo $! >> "${pid}"; wait`;
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.hang.cmd', hang, '--words', 'w']);
  // a busy machine may not start the check within its timeout: the timeout grows until the check runs when it strikes
  let limit = 2;
  let r;
  for (;;) {
    for (const f of [beat, pid, starts]) fs.rmSync(f, { force: true });
    e.ok(['set', 'checks.hang.timeout', String(limit), '--words', 'w']);
    r = e.run(['run', 'hang']);
    if ((fs.existsSync(beat) && fs.existsSync(pid)) || limit * 1000 >= PATIENCE) break;
    limit *= 2;
  }
  assert.match(r.out, /^R\d+ hang not run: stopped at its time limit · [\d.]+ s · [0-9a-f]{7}$/m);
  assert.equal(fs.readFileSync(starts, 'utf8').length, 2, 'the check ran once more after it was stopped, and not again');
  const ev = e.events().filter((x) => x.do === 'run').pop();
  assert.equal(ev.exit, 124);
  assert.ok(ev.secs >= limit);
  assert.match(ev.tail, new RegExp(`stopped after ${limit} s \\(timeout\\)`));
  assert.match(e.ok(['log', `R${ev.no}`]), /cut off by its time limit: run once more/);
  assert.ok(fs.statSync(beat).size > 0, 'the check had started before it was stopped');
  const started = fs.readFileSync(pid, 'utf8').split(/\s+/).filter(Boolean).map(Number);
  assert.equal(started.length, 2, 'each run started one process');
  for (const p of started) {
    if (process.platform === 'linux') assert.ok(!pidAlive(p), 'a process the check started still runs');
    else await until('a process the check started is gone', () => !pidAlive(p));
  }
}));

test('a check that runs past its timeout once and finishes on the run once more is shown with the result of that run', withEnv({}, (e) => {
  const once = path.join(e.base, 'once.txt');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.once.cmd', script(e, 'once.mjs', `import fs from 'node:fs';\nif (fs.existsSync(${JSON.stringify(once)})) process.exit(0);\nfs.writeFileSync(${JSON.stringify(once)}, '');\nsetInterval(() => {}, 1000);\n`), '--words', 'w']);
  e.ok(['set', 'checks.once.timeout', '3', '--words', 'w']);
  const r = e.run(['run', 'once']);
  assert.match(r.out, /^R\d+ once green · [\d.]+ s · [0-9a-f]{7}$/m);
  assert.equal(r.code, 0);
  const ev = e.events().filter((x) => x.do === 'run').pop();
  assert.equal(ev.exit, 0);
  assert.match(e.ok(['log', `R${ev.no}`]), /cut off by its time limit: run once more/);
}));

test('a check run detached that runs past its timeout once runs once more on the next command that reconciles the runs, and the run that finishes is the one shown', withEnv({}, async (e) => {
  const once = path.join(e.base, 'once.txt');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.once.cmd', script(e, 'once.mjs', `import fs from 'node:fs';\nif (fs.existsSync(${JSON.stringify(once)})) process.exit(0);\nfs.writeFileSync(${JSON.stringify(once)}, '');\nsetInterval(() => {}, 1000);\n`), '--words', 'w']);
  e.ok(['set', 'checks.once.timeout', '3', '--words', 'w']);
  e.ok(['run', 'once', '--detach']);
  await until('the check ends green on the run once more', () => {
    // every command first reconciles the runs that ended, which starts the run once more
    e.run(['log', 'R1']);
    return e.events().some((x) => x.do === 'run.end' && x.state === 'done' && x.exit === 0);
  });
  assert.ok(e.events().some((x) => x.do === 'run.end' && x.state === 'cut' && x.exit === 124), 'the first run was stopped at its time limit and not shown');
}));

test('a check run that is red exits 1', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.red.cmd', script(e, 'red.mjs', 'process.exit(1)\n'), '--words', 'w']);
  const r = e.run(['run', 'red']);
  assert.match(r.out, /^R1 red RED \(exit 1\)/m);
  assert.equal(r.code, 1);
}));
