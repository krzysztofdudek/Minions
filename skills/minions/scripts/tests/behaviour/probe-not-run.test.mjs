import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf } from '../board.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "console.log('all good');\n");
  e.board('the goal', e.passing(chk));
}

const fails = (e) => e.json(['show', 'B1']).fails;

test('a batch whose own probe its time limit stopped twice is held: not landed, not sent back, and read as not run', withEnv({}, (e) => {
  setup(e);
  const fixed = path.join(e.base, 'fixed.txt');
  const probes = path.join(e.dir, '.minions', 'probes', 't');
  fs.mkdirSync(probes, { recursive: true });
  // as a probe its limit stops it: it exits 124 once the change is in, 1 before it, and 0 once the change is seen to hold
  fs.writeFileSync(path.join(probes, 'stop.mjs'), `import fs from 'node:fs';\nif (fs.existsSync(${JSON.stringify(fixed)})) process.exit(0);\nprocess.exit(fs.existsSync('go.txt') ? 124 : 1);\n`);
  const no = e.card('make a', '[run] works', ['--area', 'a', '--words', 'w']);
  e.ok(['probe', String(no), 'node {probes}/t/stop.mjs']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'go.txt', 'go\n', `${no}: go`);
  const before = git(e.dir, 'rev-parse', 'main');
  const rep = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(rep, /^B1 waits: P1 not run, stopped at its time limit twice \(R\d+\); the check runs again at the next landing/m);
  assert.doesNotMatch(rep, /still fails|back to you/);
  assert.deepEqual(fails(e), [], 'nothing is sent back as failing');
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  const card = e.ok(['show', String(no)]);
  assert.match(card, /probe P1 not run \(R\d+\)/);
  assert.doesNotMatch(card, /probe P1 red/);
  assert.match(e.ok(['list', 'probes']), new RegExp(`P1 card ${no} · .*last not run \\(R\\d+\\)`));
  assert.match(e.ok(['land', 'B1']), /B1 waits: P1 not run, stopped at its time limit twice \(R\d+\); main was not touched; the check runs again at the next landing/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  fs.writeFileSync(fixed, 'fixed\n');
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
  assert.deepEqual(fails(e), [], 'nothing was sent back as failing');
}));

const COULD_NOT_RUN = 'it exits 127, not 1: a probe exits 1 to show its fault, and any other failure says it could not run';
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('a batch whose own probe exits 127 once the change is in, as when the program it runs is missing, is held as not run at its report and its landing, and lands once the probe passes', withEnv({}, (e) => {
  setup(e);
  const fixed = path.join(e.base, 'fixed.txt');
  const probes = path.join(e.dir, '.minions', 'probes', 't');
  fs.mkdirSync(probes, { recursive: true });
  fs.writeFileSync(path.join(probes, 'start.mjs'), `import fs from 'node:fs';\nif (fs.existsSync(${JSON.stringify(fixed)})) process.exit(0);\nprocess.exit(fs.existsSync('go.txt') ? 127 : 1);\n`);
  const no = e.card('make a', '[run] works', ['--area', 'a', '--words', 'w']);
  e.ok(['probe', String(no), 'node {probes}/t/start.mjs']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'go.txt', 'go\n', `${no}: go`);
  const before = git(e.dir, 'rev-parse', 'main');
  const rep = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(rep, new RegExp(`^B1 waits: P1 not run, ${escaped(COULD_NOT_RUN)} \\(R\\d+\\); the check runs again at the next landing`, 'm'));
  assert.doesNotMatch(rep, /still fails|back to you/);
  assert.deepEqual(fails(e), [], 'nothing is sent back as failing');
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  const card = e.ok(['show', String(no)]);
  assert.match(card, /probe P1 not run \(R\d+\)/);
  assert.doesNotMatch(card, /probe P1 red/);
  assert.match(e.ok(['land', 'B1']), new RegExp(`^B1 waits: P1 not run, ${escaped(COULD_NOT_RUN)} \\(R\\d+\\); main was not touched; the check runs again at the next landing`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), before, 'nothing landed');
  fs.writeFileSync(fixed, 'fixed\n');
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
  assert.deepEqual(fails(e), [], 'nothing was sent back as failing');
}));
