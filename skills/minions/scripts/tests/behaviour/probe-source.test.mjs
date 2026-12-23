import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

function oneCard(e) {
  e.board('the goal', e.passing('node -e 0'));
  return String(e.card('part 1', '[run] works', ['--area', 'a', '--words', 'w']));
}

test('a probe whose command reads a file of the tool\'s own source is refused when recorded, with the reason, and nothing is recorded', withEnv({}, (e) => {
  const no = oneCard(e);
  const r = e.run(['probe', no, 'node -e "require(\'fs\').readFileSync(\'skills/minions/scripts/lib/gates.mjs\')"']);
  assert.equal(r.code, 1);
  assert.match(r.err, /the probe reads a file of the tool's own source \(skills\/minions\/scripts\/lib\)/);
  assert.match(r.err, /so a probe drives a command of the tool instead/);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
}));

test('a probe script in the probe folder that reads the source of the tool is refused too', withEnv({}, (e) => {
  const no = oneCard(e);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'source.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.readFileSync('skills/minions/scripts/lib/gates.mjs', 'utf8').includes('Live') ? 0 : 1);\n");
  const r = e.run(['probe', no, 'node {probes}/x/source.mjs']);
  assert.equal(r.code, 1);
  assert.match(r.err, /reads a file of the tool's own source/);
}));

test('a probe that drives a command and reads no source is recorded as before', withEnv({}, (e) => {
  const no = oneCard(e);
  const r = e.run(['probe', no, 'node -e "process.exit(1)"']);
  assert.equal(r.code, 0, r.all);
  assert.equal(e.json(['list', 'probes']).probes.length, 1);
}));
