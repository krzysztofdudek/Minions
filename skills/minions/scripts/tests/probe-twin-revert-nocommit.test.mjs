import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { prBoard, forgeTakes } from './deliver-pr-kit.mjs';
import { writeFile, inbox, faultyProbe, judge } from './probe-twin-kit.mjs';
import { HAS } from './probe-twin-revert-kit.mjs';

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
