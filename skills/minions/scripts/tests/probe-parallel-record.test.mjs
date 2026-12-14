import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf, commitFile } from './helpers.mjs';
import { fiveGuarded, spans, overlap, probeRuns } from './probe-parallel-kit.mjs';

test('land.parallel 1 runs the probes of a landing one after another', withEnv({}, (e) => {
  const at = spans(fiveGuarded(e, 1, 500));
  const names = Object.keys(at);
  for (const a of names) for (const b of names) if (a !== b) assert.ok(!overlap(at[a], at[b]), `${a} and ${b} do not overlap`);
}));

function guardedThenBroken(e, parallel, pause = 3000) {
  fiveGuarded(e, parallel, pause);
  const from = e.events().at(-1).n;
  e.ok(['add', 'break two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '6']));
  commitFile(wt, 'broken-p2.txt', 'x\n', '6: break p2');
  commitFile(wt, 'broken-p4.txt', 'x\n', '6: break p4');
  const out = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  return { out, runs: probeRuns(e, from) };
}

test('probes run at once are recorded as one after another would be: the same runs in the same order, with their output and verdict, ending with the first red and its run once more on the target\'s tip', withEnv({}, (one) => withEnv({}, (many) => {
  const a = guardedThenBroken(one, 1, 500);
  const b = guardedThenBroken(many, 3, 500);
  assert.match(a.out, /B2 back to you: P2 \(card 2: part 2\) fails after this change/);
  assert.match(b.out, /B2 back to you: P2 \(card 2: part 2\) fails after this change/);
  assert.deepEqual(a.runs.map((r) => [r.probe, r.exit, r.where]), [['p1', 0, 'landing'], ['p2', 1, 'landing'], ['p2', 0, 'target']]);
  assert.deepEqual(b.runs, a.runs);
  assert.match(b.runs[1].log, /probe p2 saw go\.txt/);
})(one)));
