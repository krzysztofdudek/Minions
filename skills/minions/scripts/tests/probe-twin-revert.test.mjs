import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { SAYS, writeFile, inbox, standingAbout, faultyProbe, otherLands, judge } from './probe-twin-kit.mjs';

test('reverting a batch that replaced a standing probe brings the probe back and retires its twin', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const r = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r)]), /^B2 landed at /m);
  const landed = e.ok(['list', 'probes']).split('\n');
  assert.match(landed.find((l) => l.startsWith('P1 ')), /^P1 card 1 · retired · /);

  const out = e.ok(['revert', 'B2', '--why', 'not wanted']);
  assert.match(out, /^P1 guards card 1 again: its twin P2 is retired$/m);
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · standing · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
  assert.equal(e.events().filter((x) => x.do === 'probe.unretire').length, 1);
}));

test('an owner\'s answer to a doubt about a probe replacement that a revert undid does not cover the next replacement of that probe', withEnv({}, (e) => {
  const before = standingAbout(e);
  e.ok(['set', 'review.clears', 'on', '--words', 'reviewers clear changes']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'about.txt', 'version two\n', '2: version two');
  const twoFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twoFile, SAYS('version two'));
  const twin2 = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twoFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin2] }) }), /^B2 reported: waits for a review/m);
  const r2 = e.ok(['review', 'B2']);
  inbox(e, r2.match(/\bV\d+\b/)[0], { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', r2.match(/\bV\d+\b/)[0], '--code', codeOf(r2)]), /^B2 landed at /m);
  const atTwo = git(e.dir, 'rev-parse', 'HEAD');

  const d = e.ok(['review', '--debt']);
  const debt = d.match(/\bV\d+\b/)[0];
  inbox(e, debt, { findings: [], covered: 'all of it', not_covered: 'nothing', flags: [{ flag: 'P1', doubt: 'The twin checks a line the card does not name.' }] });
  assert.match(e.ok(['verdict', debt, '--code', codeOf(d)]), /doubts P1 to the lead \(L1\)$/m);
  e.ok(['ask', 'Keep the twin that checks the page text?', '--context', 'The first check of the page was taken out when the card changed the page.', '--option', 'keep the twin => the page is checked as it says now', '--option', 'restore the first check => a card puts it back', '--recommend', '1', '--because', 'the card changes what the page says on purpose', '--meanwhile', '1', '--act', '2 restore P1']);
  e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'the twin']);
  e.ok(['answer', 'Q1', 'keep the twin', '--words', 'keep the twin']);
  const answered = e.json(['health', 'protection']).items.find((x) => x.label === 'P1');
  assert.equal(answered.answered.question, 'Q1');

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version three', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version three now']);
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt3, 'about.txt', 'version three\n', '3: version three');
  const threeFile = path.join(e.base, 'handed', 'about-three.mjs');
  writeFile(threeFile, SAYS('version three'));
  const twin3 = { replaces: 'P1', cmd: 'node {probes}/B3/about-three.mjs', files: [threeFile], at: atTwo, why: 'the page says version three now' };
  assert.match(e.ok(['report', 'B3', '-'], { cwd: wt3, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin3] }) }), /^B3 reported: waits for a review/m);
  const r3 = e.ok(['review', 'B3']);
  inbox(e, r3.match(/\bV\d+\b/)[0], { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', r3.match(/\bV\d+\b/)[0], '--code', codeOf(r3)]), /^B3 landed at /m);

  const item = e.json(['health', 'protection']).items.find((x) => x.label === 'P1');
  assert.equal(item.answered, null, 'the answer to the doubt about the undone replacement covers the new one');
  const again = e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', again.match(/\bV\d+\b/)[0], '--code', codeOf(again)]), /\bP1\b/);
}));

test('a revert does not run the probe it brings back while that probe\'s card waits in Ready', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'banner.txt', 'a banner\n', '2: banner');
  const twinFile = path.join(e.base, 'handed', 'about-one.mjs');
  writeFile(twinFile, SAYS('version one'));
  const cards = { 2: { state: 'done', proof: 'banner.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-one.mjs', files: [twinFile], at: before, why: 'the page still says version one' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const r = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r)]), /^B2 landed at /m);
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at /m);
  assert.equal(e.json(['show', '1']).column, 'ready');

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted either']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.doesNotMatch(probes.find((l) => l.startsWith('P1 ')), / · retired/);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
}));

test('a commit on the target that no batch brought is in the review of a branch that moved over it, and the revert does not undo it', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e, { landed: true });
  const base = git(wt, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'side.txt', 'side\n', 'side work');
  otherLands(e);
  git(wt, 'merge', '-q', '--ff-only', 'main');
  const tip = git(e.dir, 'rev-parse', 'main');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${base}..${tip}`));
  assert.match(out, /^B1 landed at /m);
  const r = e.run(['revert', 'B1', '--why', 'a mistake']);
  assert.equal(r.code, 1);
  assert.match(r.err, /B1 not reverted: its commits were on main before it landed, and the tool cannot tell them apart from \w+ /);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));
