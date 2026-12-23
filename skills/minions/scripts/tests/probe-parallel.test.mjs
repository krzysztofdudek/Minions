import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { sixGuarded, spans, overlap } from './probe-parallel-kit.mjs';

test('a landing starts its probes several at once, up to land.parallel, and a probe marked exclusive runs with no other', withEnv({}, (e) => {
  const times = sixGuarded(e, 2);
  const at = spans(times);
  assert.deepEqual(Object.keys(at).sort(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  assert.ok(overlap(at.p1, at.p2), 'p1 and p2 run at once');
  assert.ok(overlap(at.p4, at.p5), 'p4 and p5 run at once');
  for (const k of ['p1', 'p2', 'p4', 'p5']) assert.ok(!overlap(at.p3, at[k]), `the exclusive p3 runs without ${k}`);
  const most = Math.max(...Object.values(at).map((a) => Object.values(at).filter((b) => b.start <= a.start && a.start < b.end).length));
  assert.equal(most, 2, 'never more than land.parallel at once');
  assert.match(e.ok(['list', 'probes']), /^P3 card 3 · runs alone · /m);
  assert.equal(e.json(['list', 'probes']).probes.find((p) => p.label === 'P3').exclusive, true);
  assert.match(e.ok(['probe', 'exclusive', 'P3', '--off']), /^P3 runs beside other probes again$/m);
  assert.equal(e.json(['list', 'probes']).probes.find((p) => p.label === 'P3').exclusive, false);
}));
