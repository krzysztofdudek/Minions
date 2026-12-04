import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, codeOf } from './helpers.mjs';

const wtOf = (out) => out.match(/· (\S+)$/m)[1];

function approve(e, lbl, wt) {
  const opened = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify({ findings: [], covered: 'everything' }));
  return e.ok(['verdict', lbl, '--code', codeOf(opened)], { cwd: wt });
}

test('a batch reported again with new commits after an approved review waits for a review of those commits before it lands', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('login.txt') && !fs.existsSync('fix.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const first = commitFile(wt, 'login.txt', 'login\n', '1: login');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: waits for a review/);
  const v1 = approve(e, 'V1', wt);
  assert.match(v1, /V1 approve: B1/);
  assert.equal(e.json(['show', 'B1']).state, 'back', v1);
  const fixed = commitFile(wt, 'fix.txt', 'fix\n', '1: fix the landing');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: waits for a review/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, 0);
  const land = e.run(['land', 'B1']);
  assert.equal(land.code, 1, land.all);
  assert.match(land.err, /B1 needs a review before it lands/);
  assert.match(e.ok(['next']), /B1 is reported and needs a review before it lands/);
  const v2 = e.ok(['review', 'B1']);
  assert.match(v2, /V2 open: batch B1 \(round 2 of 2\)/);
  const opened = e.events().filter((x) => x.do === 'review.open');
  assert.deepEqual([opened[1].from, opened[1].to], [first, fixed]);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ findings: [], covered: 'the fix' }));
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(v2)], { cwd: wt }), /^B1 landed at /m);
  assert.equal(git(e.dir, 'rev-parse', 'main^2'), fixed);
}));

test('a batch reported again on the same tip after an approved review lands without another review', withEnv({}, (e) => {
  const flag = path.join(e.base, 'red-once');
  fs.writeFileSync(flag, '');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(flag)};\nif (fs.existsSync('login.txt') && fs.existsSync(f)) { fs.rmSync(f); process.exit(1); }\n`);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  approve(e, 'V1', wt);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.equal(e.events().filter((x) => x.do === 'review.open').length, 1);
}));
