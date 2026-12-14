import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, codeOf, wtOf } from './helpers.mjs';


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
  assert.match(v2, /^V2 open: batch B1 · reviewer r2 · /m);
  const brief = e.ok(['brief', 'V2', '--code', codeOf(v2)]);
  assert.match(brief, /^V1 approved this batch at [0-9a-f]{7}; it came back and its worker committed again\. Judge the commits since [0-9a-f]{7} in full: anything in them may block\.$/m);
  assert.match(brief, /^3\. Hunt for what the proof does not show, inside What you check\./m);
  assert.doesNotMatch(brief, /Judge only whether each open finding is resolved/);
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

test('an approved batch that comes back for landing conflicts again and again still gets its review and lands: a review after an approval spends no round', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  for (const [lbl, text] of [['V1', 'one'], ['V2', 'two']]) {
    const opened = e.ok(['review', 'B1']);
    commitFile(e.dir, 'README.md', `main ${text}\n`, 'main moves');
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify({ findings: [], covered: 'everything' }));
    assert.match(e.ok(['verdict', lbl, '--code', codeOf(opened)], { cwd: wt }), /B1 back to you: conflict with main/);
    try { git(wt, 'merge', '-q', 'main'); } catch {}
    fs.writeFileSync(path.join(wt, 'README.md'), `merged ${text}\n`);
    git(wt, 'add', '-A');
    git(wt, 'commit', '-q', '-m', '1: merge main');
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: waits for a review/);
  }
  const v3 = e.ok(['review', 'B1']);
  assert.match(v3, /^V3 open: batch B1 · reviewer r3 · /m);
  assert.deepEqual(e.events().filter((x) => x.do === 'review.open').map((x) => x.round), [1, 1, 1]);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V3.json'), JSON.stringify({ findings: [], covered: 'the merge' }));
  assert.match(e.ok(['verdict', 'V3', '--code', codeOf(v3)], { cwd: wt }), /^B1 landed at /m);
}));

test('a round that asked for changes still counts: after changes, an approval and a conflict, the next review is round 2', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1 }], covered: 'everything' }));
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt }), /V1 changes: B1 back/);
  commitFile(wt, 'safe.txt', 'safe\n', '1: safe');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v2 = e.ok(['review', 'B1']);
  assert.match(v2, /V2 open: batch B1 \(round 2 of 2\)/);
  assert.match(e.ok(['brief', 'V2', '--code', codeOf(v2)]), /Judge only whether each open finding is resolved/);
  commitFile(e.dir, 'README.md', 'main moves\n', 'main moves');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ findings: [], covered: 'the fix' }));
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(v2)], { cwd: wt }), /B1 back to you: conflict with main/);
  try { git(wt, 'merge', '-q', 'main'); } catch {}
  fs.writeFileSync(path.join(wt, 'README.md'), 'merged\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: merge main');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const v3 = e.ok(['review', 'B1']);
  assert.match(v3, /V3 open: batch B1 \(round 2 of 2\)/);
  const brief = e.ok(['brief', 'V3', '--code', codeOf(v3)]);
  assert.match(brief, /^V2 approved this batch at /m);
  assert.doesNotMatch(brief, /Judge only whether each open finding is resolved/);
}));
