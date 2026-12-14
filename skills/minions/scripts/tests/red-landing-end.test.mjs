import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

const CHECK = "import fs from 'node:fs';\nfor (let i = 1; i <= 60; i++) console.log(`ok ${i} - a passing check, number ${i}, with a name long enough to fill the output`);\nif (fs.existsSync('BROKEN')) { console.log('not ok 61 - FAILING TEST NAME IN THE END'); console.log('  location: test/end.test.mjs:129:1'); console.log('  error: ERROR TEXT IN THE END expected 1 to equal 2'); process.exit(1); }\n";

test('a red landing check shows the end of its output: the failing test, its line and its error reach the answer and the worker\'s brief', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', CHECK);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'break it', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'BROKEN', 'x\n', '1: oops');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 back to you: landing check fast RED \(R1\); main was not touched$/m);
  for (const text of ['FAILING TEST NAME IN THE END', 'test/end.test.mjs:129:1', 'ERROR TEXT IN THE END']) {
    assert.ok(out.includes(text), `the answer shows "${text}"`);
  }
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /## What came back\n- landing check red \(R1\): [\s\S]*FAILING TEST NAME IN THE END/);
  assert.match(brief, /ERROR TEXT IN THE END/);
}));
