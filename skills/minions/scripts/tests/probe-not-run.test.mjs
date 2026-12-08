import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "console.log('all good');\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
}

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('a batch whose own probe its time limit stopped twice is held: not landed, not sent back, and read as not run', withEnv({}, (e) => {
  setup(e);
  const fixed = path.join(e.base, 'fixed.txt');
  const probes = path.join(e.dir, '.minions', 'probes', 't');
  fs.mkdirSync(probes, { recursive: true });
  // as a probe its limit stops it: it exits 124 once the change is in, 1 before it, and 0 once the change is seen to hold
  fs.writeFileSync(path.join(probes, 'stop.mjs'), `import fs from 'node:fs';\nif (fs.existsSync(${JSON.stringify(fixed)})) process.exit(0);\nprocess.exit(fs.existsSync('go.txt') ? 124 : 1);\n`);
  e.ok(['add', 'make a', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', 'node {probes}/t/stop.mjs']);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'go.txt', 'go\n', '1: go');
  const before = git(e.dir, 'rev-parse', 'main');
  const rep = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(rep, /^B1 waits: P1 not run, stopped at its time limit twice \(R\d+\); the check runs again at the next landing/m);
  assert.doesNotMatch(rep, /still fails|back to you/);
  assert.ok(!e.events().some((x) => x.do === 'batch.fail'), 'nothing is sent back as failing');
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  const card = e.ok(['show', '1']);
  assert.match(card, /probe P1 not run \(R\d+\)/);
  assert.doesNotMatch(card, /probe P1 red/);
  assert.match(e.ok(['probes']), /P1 card 1 · .*last not run \(R\d+\)/);
  assert.match(e.ok(['land', 'B1']), /B1 waits: P1 not run, stopped at its time limit twice \(R\d+\); main was not touched; the check runs again at the next landing/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  fs.writeFileSync(fixed, 'fixed\n');
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
  assert.ok(e.events().every((x) => x.do !== 'batch.fail'), 'nothing was sent back as failing');
}));
