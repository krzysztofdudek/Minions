import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from './helpers.mjs';
import { standingAbout } from './probe-twin-kit.mjs';

const CARDS = { 2: { state: 'done', proof: 'about.txt' } };

test('a withdrawal of a twin the batch does not hold, or of a name that is no probe, is refused and nothing is recorded', withEnv({}, (e) => {
  standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const report = (extra) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: CARDS, ...extra }) });
  const reports = () => e.events().filter((x) => x.do === 'batch.report').length;
  const recorded = reports();
  const none = report({ withdraw_twins: ['P1'] });
  assert.equal(none.code, 1);
  assert.match(none.err, /withdraw_twins entry 1: B2 holds no twin of P1 to withdraw; nothing is recorded$/m);
  assert.match(report({ withdraw_twins: 'P1' }).err, /withdraw_twins is a list of probes, as P<n>; nothing is recorded$/m);
  assert.match(report({ withdraw_twins: ['about'] }).err, /withdraw_twins entry 1 names a probe, as P<n>, got "about"; nothing is recorded$/m);
  assert.equal(reports(), recorded);
}));
