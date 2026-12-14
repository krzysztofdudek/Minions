import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { writeFile, inbox } from './probe-twin-kit.mjs';
import { HAS } from './probe-twin-revert-kit.mjs';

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
