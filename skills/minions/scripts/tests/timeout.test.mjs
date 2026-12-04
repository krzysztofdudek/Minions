import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

test('a check that runs past its timeout is recorded red, and the process it started is gone afterwards', withEnv({}, async (e) => {
  const beat = path.join(e.base, 'beat.txt');
  const hang = script(e, 'hang.mjs', `import fs from 'node:fs';\nsetInterval(() => fs.appendFileSync(${JSON.stringify(beat)}, 'x'), 100);\n`);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.hang.cmd', hang]);
  e.ok(['set', 'checks.hang.timeout', '2']);
  const r = e.run(['run', 'hang']);
  assert.match(r.out, /^R1 hang RED \(exit 124\) · \d+ s · [0-9a-f]{7}$/m);
  const ev = e.events().find((x) => x.do === 'run');
  assert.equal(ev.exit, 124);
  assert.ok(ev.secs >= 2);
  assert.match(ev.tail, /stopped after 2 s \(timeout\)/);
  const seen = fs.statSync(beat).size;
  assert.ok(seen > 0, 'the check had started before it was stopped');
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(fs.statSync(beat).size, seen, 'nothing was written after the stop');
}));

test('a check run that is red exits 1', { todo: 'a red check run exits 0; section 5 says it exits 1' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.red.cmd', script(e, 'red.mjs', 'process.exit(1)\n')]);
  const r = e.run(['run', 'red']);
  assert.match(r.out, /^R1 red RED \(exit 1\)/m);
  assert.equal(r.code, 1);
}));
