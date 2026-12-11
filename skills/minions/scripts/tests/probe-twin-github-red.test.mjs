import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, script } from './helpers.mjs';
import { SAYS, writeFile } from './probe-twin-kit.mjs';
import { append } from '../lib/store.mjs';

const RUNS = 'https://github.com/example/minions/actions/runs';
const ci = (commit, state, id) => ({ do: 'ci', commit, branch: 'next', state, runs: [{ id, name: 'ci', conclusion: state === 'red' ? 'failure' : 'success', url: `${RUNS}/${id}` }] });

test('a twin of a probe repair under release 0.4.1 takes its red-before from the run GitHub recorded: nothing runs here for it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', '--tag', 'release:0.4.1', 'about page', '--c', '[run] green', '--class', 'routine', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const twinFile = path.join(e.base, 'handed', 'about-us.mjs');
  writeFile(twinFile, SAYS('about us'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B1/about-us.mjs', files: [twinFile], at: before, why: 'the old one exits 1 whatever the page says' };
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });

  append(e.dir, { by: 'engine' }, [ci(before, 'green', 2)]);
  const refused = report();
  assert.equal(refused.code, 1);
  assert.match(refused.err, /the twin of P1: no red run is recorded on GitHub for \w+ \(it is green\): the red-before of a probe repair under release:0\.4\.1 is that run; nothing is recorded/);
  assert.equal(e.json(['show', 'B1']).state, 'open');

  append(e.dir, { by: 'engine' }, [ci(before, 'red', 1)]);
  const accepted = report();
  assert.equal(accepted.code, 0, accepted.all);
  assert.match(accepted.out, /^B1 reported/m);

  const events = e.events();
  const [p] = events.filter((x) => x.do === 'batch.report').at(-1).probe_twins;
  const runs = events.filter((x) => x.do === 'run');
  const proof = runs.find((x) => x.id === p.red);
  assert.equal(proof.commit, before);
  assert.equal(proof.exit, 1);
  assert.equal(proof.tail, `recorded on GitHub: CI of ${before.slice(0, 7)} is red (${RUNS}/1); nothing ran on this machine`);
  assert.deepEqual(runs.filter((x) => String(x.cmd).includes('about-us.mjs')).map((x) => x.id), [p.red, p.green]);
}));
