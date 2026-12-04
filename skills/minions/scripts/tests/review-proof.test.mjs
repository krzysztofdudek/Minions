import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git } from './helpers.mjs';


test('run <check> --cmd under the name of a configured check is not observed proof of that check', withEnv({}, (e) => {
  const fast = script(e, 'fast.mjs', 'process.exit(0)\n');
  const full = script(e, 'full.mjs', 'process.exit(1)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${fast}`, '--check', `full=${full}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'export to CSV', '--c', '[run:full] the full suite is green', '--words', 'add CSV export']);
  commitFile(e.dir, 'csv.txt', 'csv\n', '1: csv');
  e.ok(['land', '--here', '1', '--since', start]);
  assert.equal(e.run(['run', 'full']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.run(['run', 'full', '--cmd', 'node -e "process.exit(0)"']);
  assert.equal(e.json(['show', '1']).column, 'checking');
}));

test('a probe file that does not exist at registration is refused, so it cannot be written later to make the probe pass', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'back keeps the pin', '--c', '[run] green', '--words', 'fix back']);
  const missing = e.run(['probe', '1', 'node {probes}/V9/back-pin.mjs', '--by', 'r9']);
  assert.equal(missing.code, 1, missing.all);
  assert.match(missing.err, /\{probes\}\/V9\/back-pin\.mjs, which does not exist/);
  assert.match(missing.err, /^do: /m);
  assert.ok(!e.events().some((x) => x.do === 'probe.add'));
  const planted = path.join(e.dir, '.minions', 'probes', 'V9', 'back-pin.mjs');
  fs.mkdirSync(path.dirname(planted), { recursive: true });
  fs.writeFileSync(planted, 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/V9/back-pin.mjs', '--by', 'r9']), /^P1 guards card 1: red now/m);
  const out = e.ok(['dispatch', '1']);
  const wt = out.match(/· (\S+)$/m)[1];
  commitFile(wt, 'nothing.txt', 'no fix\n', '1: no fix at all');
  fs.writeFileSync(planted, 'process.exit(0)\n');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'fixed'], { cwd: wt });
  assert.doesNotMatch(rep.all, /landed at/, rep.all);
  assert.match(rep.all, /B1 back to you: P1 still fails/);
}));

test('a refused edit --probe records none of the edit', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'login', '--class', 'critical', '--c', '[see] works', '--words', 'make login']);
  const r = e.run(['edit', '1', '--class', 'routine', '--probe', 'node -e "process.exit(0)"']);
  assert.equal(r.code, 1, r.all);
  assert.equal(e.json(['show', '1']).class, 'critical');
}));
