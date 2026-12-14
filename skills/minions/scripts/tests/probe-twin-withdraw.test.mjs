import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, wtOf, codeOf } from './helpers.mjs';
import { of } from './engine-kit.mjs';
import { SAYS, writeFile, inbox, standingAbout } from './probe-twin-kit.mjs';

const CARDS = { 2: { state: 'done', proof: 'about.txt' } };

// card 2 changes the page to version two and replaces P1's check with a twin, which the first report names
function firstReport(e) {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  const out = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: CARDS, probe_twins: [twin] }) });
  return { wt, twin, out };
}

// the reviewer finds the page unchecked, so the batch goes back to its worker
function sendBack(e) {
  const sent = e.ok(['review', 'B2']);
  const label = sent.match(/\bV\d+\b/)[0];
  inbox(e, label, { findings: [{ done: ['[see] it is settled'], breaks: { card: 2, quote: 'green' }, title: 'the page is not checked', plain: 'The page could say anything.', why: 'it guards less', blocks: true }], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', label, '--code', codeOf(sent)]), new RegExp(`^${label} changes: B2 back to`, 'm'));
}

test('a report that merely omits a twin keeps it, and the report and the brief print the twin the batch holds', withEnv({}, (e) => {
  const { wt, twin, out } = firstReport(e);
  assert.match(out, /^Probe twins B2 holds \(1\):$/m);
  assert.match(out, /^- P1 \(card 1: about page\) `node \{probes\}\/p\/about\.mjs` retired for its twin `node \{probes\}\/B2\/about-two\.mjs` \(B2\): red at \w+ \(R\d+\), green on the tip; why: the page says version two now$/m);
  assert.match(out, /^B2 reported: waits for a review/m);
  sendBack(e);
  const brief = e.ok(['brief', 'B2']);
  assert.match(brief, /^## Probe twins this batch holds$/m);
  assert.match(brief, /^An earlier report named these\. Each later report keeps one until it withdraws it: list its probe under "withdraw_twins" as \["P<n>"\] in the report, and the probe then stays as it was\.$/m);
  assert.match(brief, /^- P1 \(card 1: about page\) `node \{probes\}\/p\/about\.mjs` retired for its twin `node \{probes\}\/B2\/about-two\.mjs` \(B2\): red at \w+ \(R\d+\), green on the tip; why: the page says version two now$/m);
  const again = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: CARDS }) });
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /^Probe twins B2 holds \(1\):$/m);
  assert.match(again.out, /^- P1 .* why: the page says version two now \(kept from an earlier report\)$/m);
  assert.match(again.out, /^B2 reported: waits for a review/m);
  const last = e.events().filter((x) => x.do === 'batch.report').at(-1);
  assert.deepEqual(last.probe_twins.map((t) => t.cmd), [twin.cmd]);
  assert.equal(last.withdrawn_twins, undefined);
}));

test('a second report that withdraws a twin an earlier report named lands without it: the probe stays as it was and nothing retires it', withEnv({}, (e) => {
  const { wt } = firstReport(e);
  sendBack(e);
  commitFile(wt, 'about.txt', 'version one\nplus a line\n', '2: keep version one and add a line');
  const out = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: CARDS, withdraw_twins: ['P1'] }) });
  assert.equal(out.code, 0, out.err);
  assert.match(out.out, /^P1 withdrawn: its twin is not kept, and P1 stays as it was$/m);
  assert.doesNotMatch(out.out, /^Probe twins B2 holds/m);
  assert.match(out.out, /^B2 reported: waits for a review/m);
  const last = e.events().filter((x) => x.do === 'batch.report').at(-1);
  assert.equal(last.probe_twins, undefined);
  assert.deepEqual(last.withdrawn_twins, [of(e, 'probe.add')[0].id]);

  const again = e.ok(['review', 'B2']);
  const label = again.match(/\bV\d+\b/)[0];
  assert.doesNotMatch(e.ok(['brief', label]), /Probe replacements the worker reported/);
  inbox(e, label, { findings: [], covered: 'the old check still holds', not_covered: 'nothing' });
  const landed = e.ok(['verdict', label, '--code', codeOf(again)]);
  assert.match(landed, /^B2 landed at /m);
  assert.ok(!e.events().some((x) => x.do === 'probe.retire'));
  assert.deepEqual(e.json(['health', 'probes']).items.map((p) => p.label), ['P1']);
}));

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

test('a withdrawal that the same report also replaces, or that names one probe twice, is refused and the batch keeps its twin', withEnv({}, (e) => {
  const { wt, twin } = firstReport(e);
  sendBack(e);
  const report = (extra) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: CARDS, ...extra }) });
  const reports = () => e.events().filter((x) => x.do === 'batch.report').length;
  const recorded = reports();
  const both = report({ probe_twins: [twin], withdraw_twins: ['P1'] });
  assert.equal(both.code, 1);
  assert.match(both.err, /withdraw_twins entry 1: P1 is replaced under "probe_twins" in this report too: a report either replaces a probe's twin or withdraws it; nothing is recorded$/m);
  const twice = report({ withdraw_twins: ['P1', 'P1'] });
  assert.equal(twice.code, 1);
  assert.match(twice.err, /withdraw_twins entry 2: P1 is withdrawn twice; nothing is recorded$/m);
  assert.equal(reports(), recorded);
}));
