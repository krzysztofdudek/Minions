import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, probeScript } from '../board.mjs';

const setup = (e) => {
  e.board('the goal', e.passing('node -e 0'));
  return String(e.card('the search box jumps', '[see] the search box', ['--words', 'w']));
};

// the probe writes the folder it is given as its temporary folder and a file into it, then goes on with the code given
const writesIn = (seen, after) => `import fs from 'node:fs';\nconst dir = process.env.TMPDIR;\nfs.writeFileSync(${JSON.stringify(seen)}, dir);\nfs.writeFileSync(dir + '/left.txt', 'written by the probe');\n${after}`;

test('a probe works in a temporary folder of its own, and the folder is gone when the probe ends', withEnv({}, (e) => {
  const no = setup(e);
  const seen = path.join(e.base, 'seen.txt');
  e.run(['probe', no, probeScript(e, 'ends.mjs', writesIn(seen, ''))]);
  const dir = fs.readFileSync(seen, 'utf8');
  assert.match(path.basename(dir), /^minions-probe-/);
  assert.equal(fs.existsSync(dir), false, 'the probe left its folder behind');
}));

test('a probe that is stopped leaves no temporary folder behind either', withEnv({}, (e) => {
  const no = setup(e);
  const seen = path.join(e.base, 'seen.txt');
  e.run(['probe', no, probeScript(e, 'stopped.mjs', writesIn(seen, "process.kill(process.pid, 'SIGKILL');\n"))]);
  const dir = fs.readFileSync(seen, 'utf8');
  assert.match(path.basename(dir), /^minions-probe-/);
  assert.equal(fs.existsSync(dir), false, 'the stopped probe left its folder behind');
}));
