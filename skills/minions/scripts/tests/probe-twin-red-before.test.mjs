import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, codeOf, script } from './helpers.mjs';
import { SAYS, writeFile, inbox } from './probe-twin-kit.mjs';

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

test('a twin of a probe repair under a release tag, on a board that lists no tag in twins.unproven, takes its red-before from a run in the checkout of its commit, as on any board', withEnv({}, (e) => {
  const { before, report } = repairOfAboutPage(e);
  const accepted = report();
  assert.equal(accepted.code, 0, accepted.all);
  assert.match(accepted.out, /^B1 reported/m);

  const events = e.events();
  const [p] = events.filter((x) => x.do === 'batch.report').at(-1).probe_twins;
  assert.equal(p.unproven, undefined);
  const proof = events.find((x) => x.do === 'run' && x.id === p.red);
  assert.equal(proof.commit, before);
  assert.equal(proof.exit, 1);
  assert.deepEqual(events.filter((x) => x.do === 'run' && String(x.cmd).includes('about-us.mjs')).map((x) => x.id), [p.red, p.green]);
}));

test('a twin of a probe repair under a tag that twins.unproven lists is accepted with nothing run in the checkout of its commit, neither red nor green: the record and the review brief say its red-before is not proven and that GitHub is the only green', withEnv({}, (e) => {
  const { before, report } = repairOfAboutPage(e);
  e.ok(['set', 'twins.unproven', TAG, '--words', 'probe repairs under this tag land without a red-before']);
  const accepted = report();
  assert.equal(accepted.code, 0, accepted.all);
  assert.match(accepted.out, /^B1 reported/m);

  const events = e.events();
  const [p] = events.filter((x) => x.do === 'batch.report').at(-1).probe_twins;
  assert.equal(p.unproven, true);
  assert.equal(p.red, null);
  assert.equal(p.green, null);
  assert.equal(p.at, before);
  assert.deepEqual(events.filter((x) => x.do === 'run' && String(x.cmd).includes('about-us.mjs')), []);

  const r = e.ok(['review', 'B1']);
  const vb = e.ok(['brief', 'V1']);
  assert.match(vb, /^- P1 of card 1, a card of B1 itself: was `node \{probes\}\/p\/about\.mjs`; now `node \{probes\}\/B1\/about-us\.mjs`: red-before and green not run here: nothing ran at \w+, because a tag of its card is listed in twins\.unproven; GitHub's test run is the only green; judge the twin by reading it; why:/m);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r)]), /^B1 landed at /m);

  const landed = e.events();
  assert.deepEqual(landed.filter((x) => x.do === 'run' && String(x.cmd).includes('about-us.mjs')), []);
  const registered = landed.filter((x) => x.do === 'probe.add').at(-1);
  assert.equal(registered.unproven, true);
  assert.equal(registered.run, null);
  assert.equal(registered.green, undefined);
}));
