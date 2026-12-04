import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeScenario } from '../../../../bench/lib/scenario.mjs';
import { runMinions } from '../../../../bench/lib/minions-driver.mjs';

test('the benchmark drives a small scenario under Minions until every task is done', async () => {
  const scenario = makeScenario({ seed: 5, tasks: 12, packages: 4, rework: 0.5, critical: 0.25 });
  const r = await runMinions(scenario, { mode: 'balanced' });
  assert.equal(r.end.stopped, null);
  assert.equal(r.end.cards, r.end.done);
  assert.ok(r.end.done >= scenario.tasks.length);
  assert.equal(r.counts.findingsRaised, scenario.packages.filter((p) => p.rework).length);
  assert.equal(r.meter.all.refused, 0);
  assert.ok(r.meter.all.calls > 0 && r.meter.all.read > 0);
});
