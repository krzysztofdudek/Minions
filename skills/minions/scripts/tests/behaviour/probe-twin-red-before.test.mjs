import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, script } from '../board.mjs';
import { SAYS, writeFile } from '../probe-twin-kit.mjs';

const TAG = 'release:9.9.9';

function repairOfAboutPage(e) {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = e.card('about page', '[run] green', ['--tag', TAG, '--class', 'routine', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), 'process.exit(1)\n');
  assert.match(e.ok(['probe', `${card}`, 'node {probes}/p/about.mjs']), new RegExp(`^P1 guards card ${card}: red now`, 'm'));
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', `${card}`]));
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const twinFile = path.join(e.base, 'handed', 'about-us.mjs');
  writeFile(twinFile, SAYS('about us'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B1/about-us.mjs', files: [twinFile], at: before, why: 'the old one exits 1 whatever the page says' };
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });
  return { before, report };
}

test('a twin of a probe repair under a release tag takes its red-before from a run in the checkout of its commit, as on any board', withEnv({}, (e) => {
  const { before, report } = repairOfAboutPage(e);
  const accepted = report();
  assert.equal(accepted.code, 0, accepted.all);
  assert.match(accepted.out, /^B1 reported/m);

  const twins = e.json(['list', 'runs']).runs.map((r) => e.thing(r.label)).filter((r) => r.cmd.includes('about-us.mjs'));
  assert.deepEqual(twins.map((r) => r.exit), [1, 0], 'one run red before the fix, then one green after it');
  assert.equal(twins[0].commit, before);
  assert.ok(accepted.out.includes(`: red at ${before.slice(0, 7)} (${twins[0].label}), green on the tip; `), accepted.out);
  assert.match(e.ok(['show', twins[0].label]), / · expect fail · /);
}));

test('a removed setting that would take a replacement test in without its red before the fix is refused with its reason, and nothing is recorded', withEnv({}, (e) => {
  e.board();
  let set;
  assert.equal(e.wrote(() => { set = e.run(['set', 'twins.unproven', TAG, '--words', 'probe repairs under this tag land without a red-before']); }), false);
  assert.equal(set.code, 1, set.all);
  assert.match(set.all, /^minions: twins\.unproven is not a setting any more: a replacement test is always run red before the fix and green after/m);
}));
