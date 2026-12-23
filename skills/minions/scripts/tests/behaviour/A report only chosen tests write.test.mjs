import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from '../board.mjs';

const MISSING = /no test outcomes: the JUnit report junit-chosen\.xml is not there after the run/;

test('a whole run says nothing of a missing report that only the run of chosen tests writes, and still says so of one the whole run owes', withEnv({}, (e) => {
  commitFile(e.dir, 'chosen.mjs', "export const REPORT = 'junit-chosen.xml';\n");
  commitFile(e.dir, 'whole.mjs', "export const REPORT = 'junit-chosen.xml';\n");
  e.board('the goal', ['--check', `fast=${script(e, 'syntax.mjs', '')}`]);
  e.ok(['set', 'checks.fast.only', 'node chosen.mjs {tests}', '--words', 'go']);
  e.ok(['set', 'checks.fast.outcomes', 'junit junit-chosen.xml', '--words', 'go']);
  assert.doesNotMatch(e.ok(['run', 'fast']), /no test outcomes/, 'only the script of the chosen tests names the report');
  e.ok(['set', 'checks.fast.cmd', 'node whole.mjs', '--words', 'go']);
  assert.match(e.ok(['run', 'fast']), MISSING, 'the whole run names it too, so it owes it');
}));
