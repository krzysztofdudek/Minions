import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git } from './helpers.mjs';

const todo = (why) => (process.env.MINIONS_REVIEW_STRICT ? {} : { todo: why });

test('run <check> --cmd under the name of a configured check is not observed proof of that check', todo('runOk matches the check name only, so --cmd "node -e 0" under the name full satisfies [run:full]'), withEnv({}, (e) => {
  const fast = script(e, 'fast.mjs', 'process.exit(0)\n');
  const full = script(e, 'full.mjs', 'process.exit(1)\n');
  e.ok(['init', 'the goal', '--check', `fast=${fast}`, '--check', `full=${full}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'export to CSV', '--c', '[run:full] the full suite is green', '--words', 'add CSV export']);
  commitFile(e.dir, 'csv.txt', 'csv\n', '1: csv');
  e.ok(['land', '--here', '1', '--since', start]);
  assert.equal(e.run(['run', 'full']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.run(['run', 'full', '--cmd', 'node -e "process.exit(0)"']);
  assert.equal(e.json(['show', '1']).column, 'checking');
}));

test('a probe file that did not exist at registration cannot be written later to make the probe pass', todo('probeFiles hashes only files that exist at registration, so a missing file planted later is not tampered'), withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--check', `fast=${check}`]);
  e.ok(['add', 'back keeps the pin', '--c', '[run] green', '--words', 'fix back']);
  const reg = e.ok(['probe', '1', 'node {probes}/V9/back-pin.mjs', '--by', 'r9']);
  assert.match(reg, /^P1 guards card 1: red now/m);
  const out = e.ok(['dispatch', '1']);
  const wt = out.match(/· (\S+)$/m)[1];
  commitFile(wt, 'nothing.txt', 'no fix\n', '1: no fix at all');
  const planted = path.join(e.dir, '.minions', 'probes', 'V9', 'back-pin.mjs');
  fs.mkdirSync(path.dirname(planted), { recursive: true });
  fs.writeFileSync(planted, 'process.exit(0)\n');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'fixed'], { cwd: wt });
  assert.doesNotMatch(rep.all, /landed at/, rep.all);
}));

test('a refused edit --probe records none of the edit', todo('edit appends card.edit before it registers the probe, then refuses with exit 1'), withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal']);
  e.ok(['add', 'login', '--class', 'critical', '--c', '[see] works', '--words', 'make login']);
  const r = e.run(['edit', '1', '--class', 'routine', '--probe', 'node -e "process.exit(0)"']);
  assert.equal(r.code, 1, r.all);
  assert.equal(e.json(['show', '1']).class, 'critical');
}));
