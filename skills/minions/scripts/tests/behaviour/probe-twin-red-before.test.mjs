import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, script } from './helpers.mjs';
import { SAYS, writeFile } from './probe-twin-kit.mjs';

const TAG = 'release:9.9.9';

function repairOfAboutPage(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', '--tag', TAG, 'about page', '--c', '[run] green', '--class', 'routine', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const twinFile = path.join(e.base, 'handed', 'about-us.mjs');
  writeFile(twinFile, SAYS('about us'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B1/about-us.mjs', files: [twinFile], at: before, why: 'the old one exits 1 whatever the page says' };
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });
  return { before, report };
}

test('a twin of a probe repair under a release tag takes its red-before from a run in the checkout of its commit, as on any board', withEnv({}, (e) => {
  const { before, report } = repairOfAboutPage(e);
  const accepted = report();
  assert.equal(accepted.code, 0, accepted.all);
  assert.match(accepted.out, /^B1 reported/m);

  const events = e.events();
  const [p] = events.filter((x) => x.do === 'batch.report').at(-1).probe_twins;
  const proof = events.find((x) => x.do === 'run' && x.id === p.red);
  assert.equal(proof.commit, before);
  assert.equal(proof.exit, 1);
  assert.deepEqual(events.filter((x) => x.do === 'run' && String(x.cmd).includes('about-us.mjs')).map((x) => x.id), [p.red, p.green]);
}));

test('a removed setting that would take a replacement test in without its red before the fix is refused with its reason, and nothing is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const set = e.run(['set', 'twins.unproven', TAG, '--words', 'probe repairs under this tag land without a red-before']);
  assert.equal(set.code, 1, set.all);
  assert.match(set.all, /^minions: twins\.unproven is not a setting any more: a replacement test is always run red before the fix and green after/m);
  assert.equal(e.events().some((x) => x.do === 'config' && x.key === 'twins.unproven'), false);
}));
