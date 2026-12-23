import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf } from '../board.mjs';

function landedByVerdict(e, engine) {
  e.board('the goal', ['--check', `fast=${script(e, 'fast.mjs', '')}`, '--check', `slow=${script(e, 'slow.mjs', '')}`]);
  e.ok(['set', 'checks.slow.when', '1', '--words', 'w']);
  if (engine) {
    e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'w']);
    e.ok(['set', 'runner.reviewer.cmd', 'node -e 0', '--words', 'w']);
    e.ok(['engine', 'on', '--words', 'drive']);
  }
  const card = e.card('login', '[see] ok', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'login.txt', 'login\n', 'login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const opened = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  return e.ok(['verdict', 'V1', '--code', codeOf(opened)], { cwd: wt });
}

test('a check set to run every few landings runs after a landing a review\'s verdict made', withEnv({}, (e) => {
  const out = landedByVerdict(e, false);
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^check slow \(after every landing\) at \S+ after 1 landing: green \(R\d+\)$/m);
}));

test('a check set to run every few landings runs after a verdict\'s landing also with the engine on and nothing driving it', withEnv({}, (e) => {
  const out = landedByVerdict(e, true);
  assert.match(out, /^check slow \(after every landing\) at \S+ after 1 landing: green \(R\d+\)$/m);
}));
