import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, until, jsonWhenWhole } from './helpers.mjs';

const words = ['--words', 'go'];
const lines = (out) => out.split('\n').filter((l) => l.startsWith('model: '));
const table = (e) => {
  for (const d of ['mechanical', 'ordinary', 'hard', 'hardest']) {
    e.ok(['set', `agents.worker.${d}`, `w-${d} effort=low`, ...words]);
    e.ok(['set', `agents.reviewer.${d}`, `r-${d} effort=high`, ...words]);
  }
};
const pick = (e, no, worker, reviewer, data = '2026-12-04') => e.ok(['pick', String(no), '--worker', worker, ...(reviewer ? ['--reviewer', reviewer] : []), '--data', data]);

test('pick: a card with a pick is dispatched, taken over and reviewed with exactly that pick, and the output names the card', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--difficulty', 'hard', '--class', 'critical', ...words]);
  const out = pick(e, 1, 'gpt-6.2-sol provider=codex effort=medium, because hard, cheap', 'claude-opus-5-5 provider=claudeAgent effort=xhigh, because one row harder, other provider');
  assert.match(out, /^1 picked: worker gpt-6\.2-sol provider=codex effort=medium, because hard, cheap, from the model data of 2026-12-04 · reviewer claude-opus-5-5 provider=claudeAgent effort=xhigh, because one row harder, other provider, from the model data of 2026-12-04$/m);
  const shown = e.ok(['show', '1']);
  assert.match(shown, /^worker pick: gpt-6\.2-sol provider=codex effort=medium, because hard, cheap, from the model data of 2026-12-04$/m);
  assert.deepEqual(e.json(['show', '1']).pick.worker, { model: 'gpt-6.2-sol', provider: 'codex', options: { effort: 'medium' }, why: 'hard, cheap', data: '2026-12-04' });
  const d = e.ok(['dispatch', '1']);
  assert.deepEqual(lines(d), ['model: gpt-6.2-sol · provider=codex · effort=medium · from card 1, picked from the model data of 2026-12-04 because hard, cheap']);
  const wt = d.match(/^B1 open: .* · (.+)$/m)[1];
  assert.deepEqual(lines(e.ok(['takeover', 'B1', '--hand', '--why', 'again'])), ['model: gpt-6.2-sol · provider=codex · effort=medium · from card 1, picked from the model data of 2026-12-04 because hard, cheap']);
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const review = e.ok(['review', 'B1']);
  assert.ok(codeOf(review));
  assert.deepEqual(lines(review), ['model: claude-opus-5-5 · provider=claudeAgent · effort=xhigh · from card 1, picked from the model data of 2026-12-04 because one row harder, other provider']);
}));

test('pick: the engine starts exactly what the card picked', withEnv({}, async (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  const seen = path.join(e.base, 'argv.json');
  const fake = script(e, 'fake.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt} --provider {provider} --model {model} --effort {effort}`, ...words]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', ...words]);
  pick(e, 1, 'picked-model provider=p9 effort=xhigh, because ordinary, fast');
  e.ok(['engine', 'on', ...words]);
  const out = e.ok(['_engine', '--once']);
  assert.match(out, /A1 worker w1 started on B1 · model: picked-model · provider=p9 · effort=xhigh · from card 1, picked from the model data of 2026-12-04 because ordinary, fast/);
  assert.deepEqual((await jsonWhenWhole(seen)).slice(1), ['--provider', 'p9', '--model', 'picked-model', '--effort', 'xhigh']);
  const result = path.join(e.dir, '.minions', 'local', 'agents', 'A1.result.json');
  await until('A1 ended', () => fs.existsSync(result) || e.events().some((x) => x.do === 'agent.end'));
}));

test('pick: two ready cards with different worker picks are never proposed or dispatched together', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', '--area', 'ui', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[see] ok', '--area', 'ui', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', '[see] ok', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'four', '--c', '[see] ok', ...words]);
  pick(e, 1, 'm-a effort=low, because mechanical, cheap');
  pick(e, 2, 'm-b effort=low, because mechanical, cheap');
  pick(e, 3, 'm-a effort=low, because mechanical, cheap');
  const r = e.run(['dispatch', '1', '2']);
  assert.equal(r.code, 1);
  assert.match(r.err, /the cards pick different workers: m-a effort=low for 1, m-b effort=low for 2/);
  assert.match(e.run(['dispatch', '3', '4']).err, /m-a effort=low for 3, no pick for 4/);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /dispatch 1 2|dispatch 3 4/);
  assert.match(next, /dispatch 1$/m);
  assert.match(next, /^\d+\. 1 ready card, no area: collisions are not checked · 2 cards +→ minions list cards 3 4$/m);
  const moves = e.json(['next']).moves.map((x) => x.cmd);
  assert.ok(moves.some((c) => /dispatch 3$/.test(c)) && moves.some((c) => /dispatch 4$/.test(c)), 'cards 3 and 4 stay two moves in the JSON');
  assert.equal(e.events().filter((x) => x.do === 'batch.open').length, 0);
  pick(e, 4, 'm-a effort=low, because mechanical, cheap');
  assert.match(e.ok(['next']), /dispatch 3 4$/m);
}));

test('pick: a card with no pick falls back to the table and says so; a pick is refused without a model, an effort, a why or the day of the data', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  e.ok(['add', 'one', '--c', '[see] ok', ...words]);
  assert.deepEqual(lines(e.ok(['dispatch', '1'])), ['model: w-ordinary · effort=low · from agents.worker.ordinary, as no card has a worker pick']);
  e.ok(['add', 'two', '--c', '[see] ok', ...words]);
  assert.match(e.run(['pick', '2', '--worker', 'effort=low, because x', '--data', '2026-12-04']).err, /--worker: it names no model/);
  assert.match(e.run(['pick', '2', '--worker', 'm, because x', '--data', '2026-12-04']).err, /--worker: it names no effort/);
  assert.match(e.run(['pick', '2', '--worker', 'm effort=low', '--data', '2026-12-04']).err, /--worker: it says no why/);
  assert.match(e.run(['pick', '2', '--worker', 'm effort=low, because x']).err, /--data is the day of the model data/);
  assert.match(e.run(['pick', '2']).err, /pick needs --worker, --reviewer or both/);
  assert.equal(e.events().filter((x) => x.do === 'card.edit').length, 0);
}));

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
