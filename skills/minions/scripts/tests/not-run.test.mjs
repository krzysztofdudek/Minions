import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// a check that never ends and writes a line each time it starts: its time limit stops it, once more and then for good
function hanging(e, starts) {
  return script(e, 'hang.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(starts)}, 's');\nsetInterval(() => {}, 1000);\n`);
}

test('a gate whose check its time limit stopped twice reads not run, never red: it records nothing, files nothing, and runs the check again at its next pass', withEnv({}, (e) => {
  const starts = path.join(e.base, 'starts.txt');
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'checks.hang.cmd', hanging(e, starts), '--words', 'w']);
  e.ok(['set', 'checks.hang.timeout', '2', '--words', 'w']);
  e.ok(['set', 'checks.hang.when', '1', '--words', 'after every landing']);
  e.ok(['add', 'first work', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const first = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(first, /^B1 landed at /m);
  assert.match(first, /^check hang \(after every landing\) at \S+ after 1 landing: not run, stopped at its time limit: hang \(R\d+\)$/m);
  assert.doesNotMatch(first, /RED|filed card|is red on/);
  assert.equal(fs.readFileSync(starts, 'utf8').length, 2, 'the check ran once more after it was stopped, and not again');
  assert.deepEqual(e.events().filter((x) => x.do === 'gate' && x.gate === 'hang'), [], 'a gate that did not run records nothing');
  e.ok(['add', 'second work', '--c', '[run] green', '--area', 'b', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'b.txt', 'b\n', '2: b');
  const second = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(second, /: not run, stopped at its time limit: hang \(R\d+\)$/m);
  assert.equal(fs.readFileSync(starts, 'utf8').length, 4, 'the next pass ran the check again');
}));

test('a landing whose check its time limit stopped twice is not landed and not sent back: it waits, and the check runs again on the next landing', withEnv({}, (e) => {
  const starts = path.join(e.base, 'starts.txt');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${hanging(e, starts)}`]);
  e.ok(['set', 'checks.fast.timeout', '2', '--words', 'w']);
  e.ok(['add', 'work', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const out = e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all;
  assert.match(out, /^B1 waits: fast not run, stopped at its time limit twice \(R\d+\); main was not touched; the check runs again at the next landing$/m);
  assert.doesNotMatch(out, /landed at|back to you|RED/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0, 'nothing is sent back to the worker');
  assert.equal(fs.readFileSync(starts, 'utf8').length, 2);
  const again = e.run(['land', 'B1']).all;
  assert.match(again, /^B1 waits: fast not run, stopped at its time limit twice/m);
  assert.equal(fs.readFileSync(starts, 'utf8').length, 4, 'the next landing ran the check again');
}));
