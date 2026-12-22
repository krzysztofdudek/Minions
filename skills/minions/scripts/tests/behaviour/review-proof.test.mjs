import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';


test('run <check> --cmd under the name of a configured check is not observed proof of that check', withEnv({}, (e) => {
  const fast = script(e, 'fast.mjs', 'process.exit(0)\n');
  const full = script(e, 'full.mjs', 'process.exit(1)\n');
  e.board('the goal', ['--check', `fast=${fast}`, '--check', `full=${full}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const card = e.card('export to CSV', '[run:full] the full suite is green', ['--words', 'add CSV export']);
  commitFile(e.dir, 'csv.txt', 'csv\n', '1: csv');
  e.ok(['land', '--here', String(card), '--since', start]);
  assert.equal(e.run(['run', 'full']).code, 1);
  assert.equal(e.thing(card).column, 'checking');
  e.run(['run', 'full', '--cmd', 'node -e "process.exit(0)"']);
  assert.equal(e.thing(card).column, 'checking');
}));

test('a probe file that does not exist at registration is refused, so it cannot be written later to make the probe pass', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', e.passing(check));
  const card = e.card('back keeps the pin', '[run] green', ['--words', 'fix back']);
  const probes = () => e.json(['list', 'probes']).probes.length;
  const before = probes();
  const missing = e.run(['probe', String(card), 'node {probes}/V9/back-pin.mjs', '--by', 'r9']);
  assert.equal(missing.code, 1, missing.all);
  assert.match(missing.err, /\{probes\}\/V9\/back-pin\.mjs, which does not exist/);
  assert.match(missing.err, /^do: /m);
  assert.equal(probes(), before);
  const planted = path.join(e.dir, '.minions', 'probes', 'V9', 'back-pin.mjs');
  fs.mkdirSync(path.dirname(planted), { recursive: true });
  fs.writeFileSync(planted, 'process.exit(1)\n');
  const added = e.ok(['probe', String(card), 'node {probes}/V9/back-pin.mjs', '--by', 'r9']);
  assert.match(added, new RegExp(`^P\\d+ guards card ${card}: red now`, 'm'));
  const probe = added.match(/^(P\d+) /m)[1];
  const out = e.ok(['dispatch', String(card)]);
  const wt = wtOf(out);
  commitFile(wt, 'nothing.txt', 'no fix\n', '1: no fix at all');
  fs.writeFileSync(planted, 'process.exit(0)\n');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'fixed'], { cwd: wt });
  assert.doesNotMatch(rep.all, /landed at/, rep.all);
  assert.match(rep.all, new RegExp(`B1 back to you: ${probe} still fails`));
}));

test('a refused edit --probe records none of the edit', withEnv({ git: false }, (e) => {
  e.board();
  const card = e.card('login', '[see] works', ['--class', 'critical', '--words', 'make login']);
  const r = e.run(['edit', String(card), '--class', 'routine', '--probe', 'node -e "process.exit(0)"']);
  assert.equal(r.code, 1, r.all);
  assert.equal(e.thing(card).class, 'critical');
}));
