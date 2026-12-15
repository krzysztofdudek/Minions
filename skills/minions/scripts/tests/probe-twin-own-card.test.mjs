import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from './helpers.mjs';
import { tick, of } from './engine-kit.mjs';
import { prBoard } from './deliver-pr-kit.mjs';
import { SAYS, writeFile, faultyProbe, otherLands, judge, standingAbout } from './probe-twin-kit.mjs';

test('a report replaces a faulty probe of a card in its own batch when the twin is red at the named commit and green on the tip, and is refused when it is not', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  const early = report([twin]);
  assert.equal(early.code, 1);
  assert.match(early.err, /the twin of P1 fails on your tip \(R\d+\); nothing is recorded/);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const green = report([{ ...twin, at: git(wt, 'rev-parse', 'HEAD') }]);
  assert.equal(green.code, 1);
  assert.match(green.err, /the twin of P1 passes at \w+ too \(R\d+\): it shows nothing there; nothing is recorded/);
  const stuck = report([twin], { 1: { state: 'stuck', note: 'which page is the about page?' } });
  assert.equal(stuck.code, 1);
  assert.match(stuck.err, /P1 guards card 1, which this report does not hand in as done/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
}));

test('a routine batch that replaces a probe of its own card lands only after a reviewer approves it, with the old probe retired for its twin and the card done', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  e.ok(['set', 'review.routine', 'none', '--words', 'no review of routine work']);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  assert.match(report([]).out, /^B1 back to you: P1 still fails/m);
  assert.match(e.ok(['brief', 'B1']), /P1 still fails \(R\d+\); when the probe itself is faulty or cannot pass as written, rule 2 says how to replace it/);
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const refused = e.run(['land', 'B1']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /B1 needs a review before it lands/);
  const { out } = judge(e, 'V1');
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.match(e.events().find((x) => x.do === 'probe.retire').why, /^replaced by its twin P2 in B1: /);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.deepEqual(e.json(['list', 'probes']).probes.map((p) => [p.label, p.retired]), [['P1', true], ['P2', false]]);
}));

test('a batch whose only change is a replaced probe of its own card is reported, reviewed and settled without a commit, and its revert leaves the target alone', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e, { landed: true });
  otherLands(e);
  git(wt, 'merge', '-q', '--ff-only', 'main');
  const tip = git(e.dir, 'rev-parse', 'main');
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const { brief, out } = judge(e, 'V1');
  assert.match(brief, /The batch has no commit of its own: what it changes is the probe replacement listed under What the tool saw\./);
  assert.ok(brief.includes(`git diff ${tip}..${tip}`));
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^B1 brought no commit of its own$/m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted in the record, since it brought no commit of its own; cards 1 back in Ready/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.ok(fs.existsSync(path.join(e.dir, 'other.txt')));
}));

test('work done in place is in the review and in the revert of a batch that replaces its own probe, whatever its commit subject says', async (t) => {
  for (const subject of ['about page', '#1: about page', 'fix: about page', 'PROJ-7: about page']) {
    await t.test(subject, withEnv({}, (e) => {
      const { before, twin, report } = faultyProbe(e, { here: true });
      const tip = commitFile(e.dir, 'about.txt', 'about us\n', subject);
      assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
      const { brief, out } = judge(e, 'V1');
      assert.ok(brief.includes(`git diff ${before}..${tip}`));
      assert.doesNotMatch(brief, /no commit of its own/);
      assert.match(out, /^B1 landed at /m);
      assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted at /m);
      assert.ok(!fs.existsSync(path.join(e.dir, 'about.txt')));
    }));
  }
});

test('in place, the landings of other batches and commits of the record alone are no work of a batch that only replaces its own probe', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true, here: true });
  otherLands(e);
  git(e.dir, 'add', '-f', '.minions/probes/p/about.mjs');
  git(e.dir, 'commit', '-q', '-m', 'the board');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  report([twin]);
  assert.match(judge(e, 'V1').brief, /The batch has no commit of its own/);
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted in the record, since it brought no commit of its own/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('the worker brief says when a faulty probe of its own card may be replaced, and the reviewer brief lists the swap with both commands', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /A probe of your own cards \(P1\) must pass\. Replace one only when the probe itself is faulty or cannot pass as written, never because your work does not pass it: write its twin, one command that exits 1 at a commit before the fix it guards and green on your tip/);
  assert.match(brief, /The twin guards the same act, never less/);
  assert.match(brief, /A reviewer judges it before the batch lands, whatever the class of its cards\./);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  report([twin]);
  const { brief: vb } = judge(e, 'V1');
  assert.match(vb, /- P1 of card 1, a card of B1 itself: was `node \{probes\}\/p\/about\.mjs`; now `node \{probes\}\/B1\/about\.mjs`: red at \w+ \(R\d+\), green on the tip; why: the old one exits 1 whatever the page says/);
  assert.match(vb, /probe P1 +replaced by this batch: judge its twin/);
  assert.match(vb, /It is right only when the old probe is faulty or cannot pass as written, and the new one guards the same act, never less\./);
}));

test('a reviewer sends a wrong swap back without a probe, and an approval holds only for the swap it saw', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'I land by hand']);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const loose = { ...twin, cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'about.txt\')?0:1)"', files: [] };
  report([loose]);
  assert.match(judge(e, 'V1', [{ breaks: { card: 1, quote: 'green' }, done: ['[run] an empty page fails the probe'], title: 'it only looks for the file', plain: 'An empty page would pass.', why: 'it guards less', blocks: true }]).out, /^V1 changes: B1 back to w1/m);
  report([twin]);
  assert.match(judge(e, 'V2').out, /^V2 approve: B1/m);
  commitFile(e.dir, 'about.txt', 'something else\n', 'the same file on main');
  assert.match(e.run(['land', 'B1']).all, /^B1 back to you: conflict/m);
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~1');
  assert.match(report([loose]).out, /^B1 reported: waits for a review/m);
  assert.match(judge(e, 'V3', [{ breaks: { card: 1, quote: 'green' }, done: ['[run] an empty page fails the probe'], title: 'it only looks for the file again', plain: 'An empty page would pass.', why: 'it guards less', blocks: true }]).brief, /V2 approved this batch at \w+, and no reviewer has approved the probe replacement as it stands now/);
  report([twin]);
  assert.equal(e.run(['land', 'B1']).code, 1);
}));

test("a worker that replaces a reviewer's probe does not land on it: the swap and the commits since that review wait for a reviewer", withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const seen = git(wt, 'rev-parse', 'HEAD');
  report([twin]);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'phone.mjs'), SAYS('phone'));
  assert.match(judge(e, 'V1', [{ breaks: { card: 1, quote: 'green' }, title: 'no phone', plain: 'The page gives no phone.', why: 'nobody can call', blocks: true, probe: 'node {probes}/p/phone.mjs' }]).out, /^V1 changes: B1 back to w1/m);
  commitFile(wt, 'contact.txt', 'contact\n', '1: contact');
  const second = { ...twin, replaces: 'P2', why: 'the phone is elsewhere' };
  assert.match(report([twin, second]).out, /^B1 reported: waits for a review/m);
  const { brief, out } = judge(e, 'V2');
  assert.ok(brief.includes(`git diff ${seen}..`));
  assert.match(brief, /V1 asked for changes at \w+, and no reviewer has approved the probe replacement as it stands now/);
  assert.match(out, /^B1 landed at /m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('the engine lands a batch that only replaces a probe of its own card together with another batch', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  writeFile(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nengine\n`);
  writeFile(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'serve', url: null, parent: null }));
  e.ok(['add', '--tag', 'feature:work', 'a contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  const other = wtOf(e.ok(['dispatch', '2']));
  commitFile(other, 'contact.txt', 'contact\n', '2: contact page');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: other }), /^B2 reported: the engine lands it/m);
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  judge(e, 'V1');
  assert.equal(of(e, 'batch.land').length, 0);
  assert.match(tick(e), /B\d B\d landed together at /);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['landed', 'landed']);
  assert.deepEqual(['1', '2'].map((x) => e.json(['show', x]).column), ['done', 'done']);
  assert.deepEqual(e.json(['list', 'probes']).probes.map((p) => [p.label, p.retired]), [['P1', true], ['P2', false]]);
}));

test('with deliver pr a batch that only replaces a probe of its own card lands after its review, without a pull request', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true, start: () => prBoard(e) });
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const { out } = judge(e, 'V1');
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a replacement that gives a file its command does not reach is refused, and nothing is recorded', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const stray = path.join(e.dir, '.minions', 'probes', 'B1', 'stray.mjs');
  writeFile(stray, SAYS('about us'));
  const refused = report([{ ...twin, files: [...twin.files, stray] }]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /the twin of P1: its file stray\.mjs is not reached by its command; nothing is recorded/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('a report that replaces a standing probe of another card is refused, and nothing is recorded', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  const refused = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /probe twin entry 1: P1 is not a probe of a card of this batch/);
  assert.match(refused.err, /nothing is recorded/);
  assert.equal(e.json(['show', 'B2']).state, 'open');
  assert.equal(e.json(['list', 'probes']).probes.find((p) => p.label === 'P1').retired, false);
}));
