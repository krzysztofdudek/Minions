import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { withEnv, wtOf, commitFile } from './helpers.mjs';
import { fiveGuarded, spans, overlap, probeRuns } from './probe-parallel-kit.mjs';

const atOnceOf = (at, names) => Math.max(...names.map((a) => names.filter((b) => at[b].start <= at[a].start && at[a].start < at[b].end).length));

test('an interval gate runs the standing probes several at once, an exclusive one alone, and goes on past a red one to know each that is red', withEnv({}, (e) => {
  const times = fiveGuarded(e, 2);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  e.ok(['add', 'break two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '6']));
  commitFile(wt, 'broken-p2.txt', 'x\n', '6: break p2');
  commitFile(wt, 'broken-p4.txt', 'x\n', '6: break p4');
  fs.writeFileSync(times, '');
  const from = e.events().at(-1).n;
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt }), /B2 landed at /);
  const at = spans(times, { first: true });
  assert.deepEqual(Object.keys(at).sort(), ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(atOnceOf(at, ['p1', 'p2', 'p4', 'p5']), Math.min(2, Math.max(1, os.availableParallelism() - 1)), 'the standing probes run as many at once as the machine has cores less one, not land.parallel');
  for (const k of ['p1', 'p2', 'p4', 'p5']) assert.ok(!overlap(at.p3, at[k]), `the exclusive p3 runs without ${k}`);
  assert.deepEqual(probeRuns(e, from).filter((r) => r.where === 'target').map((r) => [r.probe, r.exit]), [['p1', 0], ['p2', 1], ['p3', 0], ['p4', 1], ['p5', 0]]);
  const g = e.events().filter((x) => x.do === 'gate' && x.gate === 'probes').at(-1);
  assert.equal(g.state, 'red');
  assert.equal(g.filed.length, 2);
}));
