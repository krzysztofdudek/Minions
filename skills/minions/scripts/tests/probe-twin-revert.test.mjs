import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { prBoard, forgeTakes } from './deliver-pr-kit.mjs';
import { SAYS, writeFile, inbox, standingAbout, faultyProbe, otherLands, judge } from './probe-twin-kit.mjs';

const HAS = (expr) => `import fs from 'node:fs';\nconst has = (f, w = '') => { try { return fs.readFileSync(f, 'utf8').includes(w); } catch { return false; } };\nprocess.exit(${expr} ? 0 : 1);\n`;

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

test('with deliver pr, work merged before the report under an issue key is in the review and in the revert', withEnv({}, (e) => {
  let forge;
  const { before, wt, twin, report } = faultyProbe(e, { start: () => { ({ forge } = prBoard(e)); } });
  const tip = commitFile(wt, 'about.txt', 'about us\n', 'PROJ-7: about page');
  forgeTakes(e, forge, git(wt, 'branch', '--show-current'));
  git(forge, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  git(e.dir, 'fetch', '-q', 'origin');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${before}..${tip}`));
  assert.doesNotMatch(brief, /no commit of its own/);
  assert.match(out, /^B1 landed at /m);
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 revert made at \w+ on branch /m);
}));

function pageReplacedTwice(e, p1) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS(p1));
  e.ok(['probe', '1', 'node {probes}/p/about.mjs']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /^B1 landed at /m);
  const replace = (no, file, replaces, expr) => {
    e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'do it']);
    const wt = wtOf(e.ok(['dispatch', `${no}`]));
    commitFile(wt, file, `${file}\n`, `${no}: ${file}`);
    const twinFile = path.join(e.base, 'handed', `twin-${no}.mjs`);
    writeFile(twinFile, HAS(expr));
    const twin = { replaces, cmd: `node {probes}/B${no}/twin-${no}.mjs`, files: [twinFile], at: before, why: `the page also needs ${file}` };
    const reported = e.run(['report', `B${no}`, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: file } }, probe_twins: [twin] }) });
    assert.match(reported.out, new RegExp(`^B${no} reported: waits for a review`, 'm'));
    const v = e.ok(['review', `B${no}`]);
    const label = v.match(/\bV\d+\b/)[0];
    inbox(e, label, { findings: [], covered: 'the twin guards the same page', not_covered: 'nothing' });
    assert.match(e.ok(['verdict', label, '--code', codeOf(v)]), new RegExp(`^B${no} landed at `, 'm'));
  };
  replace(2, 'a.txt', 'P1', "has('about.txt', 'version one') && has('a.txt') && !has('b.txt')");
  replace(3, 'b.txt', 'P2', "has('about.txt', 'version one') && has('b.txt')");
}

function guardedAbout(e, expr) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS(expr));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  return before;
}

function landBatch(e, batch, opts) {
  const out = e.ok(['report', batch, '-'], opts);
  if (!/waits for a review/.test(out)) {
    assert.match(out, new RegExp(`^${batch} landed at `, 'm'));
    return;
  }
  const r = e.ok(['review', batch]);
  const label = r.match(/\bV\d+\b/)[0];
  inbox(e, label, { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', label, '--code', codeOf(r)]), new RegExp(`^${batch} landed at `, 'm'));
}

function replaceWithoutCommit(e, no, before) {
  e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt = wtOf(e.ok(['dispatch', `${no}`]));
  const twinFile = path.join(e.base, 'handed', `twin-B${no}.mjs`);
  writeFile(twinFile, HAS("has('about.txt', 'version one')"));
  const twin = { replaces: 'P1', cmd: `node {probes}/B${no}/twin-B${no}.mjs`, files: [twinFile], at: before, why: 'the page only has to say version one' };
  landBatch(e, `B${no}`, { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'the files' } }, probe_twins: [twin] }) });
}

function landFile(e, no, file, text) {
  e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt = wtOf(e.ok(['dispatch', `${no}`]));
  commitFile(wt, file, text, `${no}: ${file}`);
  landBatch(e, `B${no}`, { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: file } }, probe_twins: [] }) });
}

test('a revert of a batch that brought no commit is refused, and records nothing, when a probe it brings back fails on the target', withEnv({}, (e) => {
  const before = guardedAbout(e, "has('about.txt', 'version one') && !has('banner.txt')");
  e.ok(['set', 'probes.when', 'landing', '--words', 'the standing probes guard every landing']);
  replaceWithoutCommit(e, 2, before);
  landFile(e, 3, 'banner.txt', 'a banner\n');

  const refused = e.run(['revert', 'B2', '--why', 'not wanted']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /B2 not reverted: P1 \(card 1: about page\) fails on the target; nothing was recorded/);
  assert.equal(e.events().filter((x) => x.do === 'batch.revert').length, 0);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · retired · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · standing · /);
}));

test('a revert of a batch that brought no commit runs the probe it brings back on the target, and is recorded when that probe passes', withEnv({}, (e) => {
  const before = guardedAbout(e, "has('about.txt', 'version one') && !has('banner.txt')");
  replaceWithoutCommit(e, 2, before);

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.revert').length, 1);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · standing · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
}));

test('with deliver pr, recording a merged revert runs the probe it brings back on the target, and a red one is charged to the undo, never to a landing made while it was retired', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  const merge = (branch, n) => {
    forgeTakes(e, forge, branch);
    git(forge, 'merge', '--no-ff', '-q', '-m', `Merge pull request #${n}`, 'FETCH_HEAD');
    git(forge, 'push', '-q', 'origin', 'main');
  };
  const land = (no, card, file, twins = []) => {
    const wt = wtOf(e.ok(['dispatch', `${card}`]));
    const branch = git(wt, 'branch', '--show-current');
    commitFile(wt, file[0], file[1], `${card}: ${file[0]}`);
    const r = e.ok(['report', `B${no}`, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'x' } }, probe_twins: twins }) });
    if (/waits for a review/.test(r)) {
      const v = e.ok(['review', `B${no}`]);
      const label = v.match(/\bV\d+\b/)[0];
      inbox(e, label, { findings: [], covered: 'all', not_covered: 'nothing' });
      e.ok(['verdict', label, '--code', codeOf(v)]);
    }
    merge(branch, no);
    const out = e.ok(['land', `B${no}`]);
    assert.match(out, new RegExp(`^B${no} landed at `, 'm'));
    return out;
  };
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add it']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS("has('about.txt', 'version one') && !has('banner.txt')"));
  e.ok(['probe', '1', 'node {probes}/p/about.mjs']);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  land(1, 1, ['about.txt', 'version one\n']);
  e.ok(['add', '--tag', 'feature:work', 'version two', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const twin = path.join(e.base, 'handed', 'two.mjs');
  writeFile(twin, HAS("has('about.txt', 'version')"));
  land(2, 2, ['about.txt', 'version two\n'], [{ replaces: 'P1', cmd: 'node {probes}/B2/two.mjs', files: [twin], at, why: 'two now' }]);
  const branch = e.ok(['revert', 'B2', '--why', 'not wanted']).match(/on branch (\S+),/)[1];
  e.ok(['add', '--tag', 'feature:work', 'banner', '--c', '[run] green', '--area', 'about', '--words', 'add a banner']);
  land(3, 3, ['banner.txt', 'a banner\n']);
  merge(branch, 9);

  const rec = e.ok(['revert', 'B2']);
  assert.match(rec, /^P1 guards card 1 again: its twin P2 is retired$/m);
  const said = rec.match(/^P1 \(card 1: about page\) fails on origin\/main at \w+ after the undo of B2 \(R\d+\); filed (\d+) ready .*; it charges no landing until it is green on main again$/m);
  assert.ok(said, rec);
  const filed = e.json(['show', said[1]]);
  assert.match(filed.title, /P1 \(card 1: about page\) fails on main after the undo of B2/);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));

  e.ok(['add', '--tag', 'feature:work', 'work 5', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const next = land(4, 5, ['unrelated.txt', 'x\n']);
  assert.match(next, new RegExp(`^known and being fixed: P1 by card ${said[1]}$`, 'm'));
  assert.doesNotMatch(next, /landed and broke P1/);
  assert.ok(e.events().filter((x) => x.do === 'gate').every((x) => !(x.broke ?? []).length));
}));

test('a revert takes back the probe replacements of its batch, whichever of two batches that replaced the same probe is undone first', async (t) => {
  for (const order of [['B2', 'B3'], ['B3', 'B2']]) {
    await t.test(`reverted ${order.join(' then ')}`, withEnv({}, (e) => {
      pageReplacedTwice(e, "has('about.txt', 'version one') && !has('a.txt')");
      const outcomes = order[0] === 'B2'
        ? [['P1 stays retired: its twin P2 was replaced by P3, which stands'], ['P2 stays retired: B2 was reverted too; its twin P3 is retired', 'P1 guards card 1 again: its twin P2 is retired']]
        : [['P2 guards card 1 again: its twin P3 is retired'], ['P1 guards card 1 again: its twin P2 is retired']];
      for (const [i, x] of order.entries()) {
        const out = e.ok(['revert', x, '--why', 'not wanted']);
        assert.match(out, new RegExp(`^${x} reverted at `, 'm'));
        for (const line of outcomes[i]) assert.ok(out.split('\n').includes(line), out);
      }
      const guards = e.ok(['list', 'probes']);
      assert.match(guards, /^P1 card 1 · standing/m);
      assert.match(guards, /^P2 card 1 · retired/m);
      assert.match(guards, /^P3 card 1 · retired/m);
      e.ok(['add', '--tag', 'feature:work', 'work 4', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
      const wt4 = wtOf(e.ok(['dispatch', '4']));
      commitFile(wt4, 'unrelated.txt', 'x\n', '4: unrelated.txt');
      assert.match(e.ok(['report', 'B4', '--done', 'all'], { cwd: wt4 }), /^B4 landed at /m);
    }));
  }
});

test('the next batch lands after the older of two batches that replaced the same probe is undone while the newer one stands', withEnv({}, (e) => {
  pageReplacedTwice(e, "has('about.txt', 'version one') && !has('b.txt')");
  const out = e.ok(['revert', 'B2', '--why', 'not wanted']);
  assert.match(out, /^B2 reverted at /m);
  assert.match(out, /^P1 stays retired: its twin P2 was replaced by P3, which stands$/m);
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · retired/m);
  e.ok(['add', '--tag', 'feature:work', 'work 4', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt4 = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt4, 'unrelated.txt', 'x\n', '4: unrelated.txt');
  assert.match(e.ok(['report', 'B4', '--done', 'all'], { cwd: wt4 }), /^B4 landed at /m);
}));
