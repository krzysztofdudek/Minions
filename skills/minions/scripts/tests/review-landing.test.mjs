import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git } from './helpers.mjs';


test('a red landing check that touches a file of the merge still leaves the target exactly at pre', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nconst bad = fs.existsSync('lock.txt') && fs.readFileSync('lock.txt', 'utf8').startsWith('v2');\nfs.appendFileSync('lock.txt', 'regenerated\\n');\nprocess.exit(bad ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  commitFile(e.dir, 'lock.txt', 'v1\n', 'lock file');
  const pre = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'add a dependency', '--c', '[run] green', '--words', 'add the dependency']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  commitFile(wt, 'lock.txt', 'v2\n', '1: new dependency');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'added'], { cwd: wt });
  assert.equal(git(e.dir, 'rev-parse', 'HEAD'), pre, rep.all);
  assert.ok(e.events().some((x) => x.do === 'batch.fail' && x.kind === 'red'), rep.all);
}));

test('revert does not sweep the owner\'s staged changes in the target checkout into the revert commit', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'banner', '--c', '[run] green', '--words', 'add a banner']);
  commitFile(e.dir, 'banner.txt', 'banner\n', '1: banner');
  e.ok(['land', '--here', '1', '--since', start]);
  fs.writeFileSync(path.join(e.dir, 'owner-notes.txt'), 'half-written by the owner\n');
  git(e.dir, 'add', 'owner-notes.txt');
  e.ok(['revert', 'B1', '--why', 'not wanted']);
  const files = git(e.dir, 'show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean);
  assert.deepEqual(files, ['banner.txt']);
}));

test('a batch whose cards all came back stuck does not keep its area and its wip slot', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'ui', '--words', 'footer']);
  const wt = e.ok(['dispatch', '1', '2']).match(/· (\S+)$/m)[1];
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which menu, the top or the side one?' }, 2: { state: 'stuck', note: 'which footer, the short or the long one?' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['answer', 'Q1', 'the top menu']);
  e.ok(['answer', 'Q2', 'the short footer']);
  assert.equal(e.json(['show', 'B1']).label, 'B1');
  const r = e.run(['dispatch', '1', '2']);
  assert.equal(r.code, 0, r.all);
}));

test('a landing while the owner has an unrelated uncommitted edit in the target checkout leaves the card done or the batch busy, not stuck in checking', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'about page', '--c', '[run] the landing check is green', '--words', 'add an about page']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  commitFile(wt, 'about.txt', 'about\n', '1: about');
  fs.appendFileSync(path.join(e.dir, 'README.md'), 'a note the owner is still writing\n');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'added'], { cwd: wt });
  const landed = e.events().some((x) => x.do === 'batch.land');
  if (landed) assert.equal(e.json(['show', '1']).column, 'done', rep.all);
  else assert.ok(e.events().some((x) => x.do === 'batch.fail' && x.kind === 'busy'), rep.all);
}));
