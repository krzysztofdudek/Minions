import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const words = ['--words', 'go'];
const lines = (out) => out.split('\n').filter((l) => l.startsWith('model: '));
const table = (e) => {
  for (const d of ['mechanical', 'ordinary', 'hard', 'hardest']) {
    e.ok(['set', `agents.worker.${d}`, `w-${d} effort=low`, ...words]);
    e.ok(['set', `agents.reviewer.${d}`, `r-${d} effort=high`, ...words]);
  }
};
const pick = (e, no, worker, reviewer, data = '2026-12-04') => e.ok(['pick', String(no), '--worker', worker, ...(reviewer ? ['--reviewer', reviewer] : []), '--data', data]);

test('pick: a re-pick keeps the other role, says what it replaced and stays in the card history; --clear goes back to the table', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  e.ok(['add', 'one', '--c', '[see] ok', ...words]);
  pick(e, 1, 'old effort=low, because ordinary, fast', 'rev effort=high, because one row harder', '2026-11-01');
  const again = pick(e, 1, 'new effort=medium, because ordinary, fast');
  assert.match(again, /^1 picked: worker new effort=medium, because ordinary, fast, from the model data of 2026-12-04 · reviewer rev effort=high, because one row harder, from the model data of 2026-11-01 \(worker was old effort=low, because ordinary, fast, from the model data of 2026-11-01\)$/m);
  assert.deepEqual(e.events().filter((x) => x.do === 'card.edit').map((x) => x.set.pick.worker.model), ['old', 'new']);
  assert.match(e.ok(['pick', '1', '--clear']), /^1 has no pick: agents\.<role>\.<difficulty> chooses \(worker was new effort=medium.*reviewer was rev effort=high/m);
  assert.deepEqual(lines(e.ok(['dispatch', '1'])), ['model: w-ordinary · effort=low · from agents.worker.ordinary, as no card has a worker pick']);
}));
