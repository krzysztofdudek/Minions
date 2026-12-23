import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, codeOf, wtOf } from './helpers.mjs';

function okCheck(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

function inbox(e, lbl, data) {
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify(data));
}

test('a red landing check on a revert is not a red run on the target, so a defect from it waits for the owner', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') ? 0 : 1);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.run(['revert', 'B1', '--why', 'wrong']).code, 1);
  const red = e.events().filter((x) => x.do === 'run' && x.check === 'fast' && x.exit !== 0).pop();
  assert.equal(red.where, 'landing');
  e.ok(['add', '--plain', 'The owner would lose time.', 'the revert breaks the check', '--kind', 'defect', '--from', `R${red.no}`]);
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));

test('a review that has no code refuses a verdict until it is opened again', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'login', '--c', '[run] green', '--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').filter((l) => !l.includes('"review.code"')).join('\n'));
  }
  inbox(e, 'V1', { findings: [], covered: 'everything' });
  const none = e.run(['verdict', 'V1']);
  assert.equal(none.code, 1);
  assert.match(none.err, /V1 has no code/);
  assert.match(none.err, /open the review again \(minions review B1\)/);
  const again = e.ok(['review', 'B1']);
  assert.match(again, /^V1 open: batch B1/m);
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(again)]), /^V1 approve: B1/m);
}));
