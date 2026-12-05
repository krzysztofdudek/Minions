import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, until, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

test('a check that runs past its timeout is recorded red, and the process it started is gone afterwards', withEnv({}, async (e) => {
  const beat = path.join(e.base, 'beat.txt');
  const pid = path.join(e.base, 'pid.txt');
  // a shell starts its writer at once, where a busy machine can take longer than the timeout to start node
  const hang = process.platform === 'win32'
    ? script(e, 'hang.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(pid)}, String(process.pid));\nsetInterval(() => fs.appendFileSync(${JSON.stringify(beat)}, 'x'), 100);\n`)
    : `(while :; do printf x >> "${beat}"; sleep 0.1; done) & echo $! > "${pid}"; wait`;
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.hang.cmd', hang, '--words', 'w']);
  // a busy machine may not start the check within its timeout: the timeout grows until the check runs when it strikes
  let limit = 2;
  let r;
  for (;;) {
    fs.rmSync(beat, { force: true });
    fs.rmSync(pid, { force: true });
    e.ok(['set', 'checks.hang.timeout', String(limit), '--words', 'w']);
    r = e.run(['run', 'hang']);
    if ((fs.existsSync(beat) && fs.existsSync(pid)) || limit * 1000 >= PATIENCE) break;
    limit *= 2;
  }
  assert.match(r.out, /^R\d+ hang RED \(exit 124\) · \d+ s · [0-9a-f]{7}$/m);
  const ev = e.events().filter((x) => x.do === 'run').pop();
  assert.equal(ev.exit, 124);
  assert.ok(ev.secs >= limit);
  assert.match(ev.tail, new RegExp(`stopped after ${limit} s \\(timeout\\)`));
  assert.ok(fs.statSync(beat).size > 0, 'the check had started before it was stopped');
  const started = Number(fs.readFileSync(pid, 'utf8'));
  if (process.platform === 'linux') assert.ok(!pidAlive(started), 'the process the check started still runs');
  else await until('the process the check started is gone', () => !pidAlive(started));
}));

test('a check run that is red exits 1', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.red.cmd', script(e, 'red.mjs', 'process.exit(1)\n'), '--words', 'w']);
  const r = e.run(['run', 'red']);
  assert.match(r.out, /^R1 red RED \(exit 1\)/m);
  assert.equal(r.code, 1);
}));
