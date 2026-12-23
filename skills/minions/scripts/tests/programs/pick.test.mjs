import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, until, jsonWhenWhole } from '../board.mjs';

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
  e.board('g');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  const one = e.card('one', '[see] ok', ['--difficulty', 'hard', '--class', 'critical', ...words]);
  const out = pick(e, one, 'gpt-6.2-sol provider=codex effort=medium, because hard, cheap', 'claude-opus-5-5 provider=claudeAgent effort=xhigh, because one row harder, other provider');
  assert.match(out, new RegExp(`^${one} picked: worker gpt-6\\.2-sol provider=codex effort=medium, because hard, cheap, from the model data of 2026-12-04 · reviewer claude-opus-5-5 provider=claudeAgent effort=xhigh, because one row harder, other provider, from the model data of 2026-12-04$`, 'm'));
  const shown = e.ok(['show', String(one)]);
  assert.match(shown, /^worker pick: gpt-6\.2-sol provider=codex effort=medium, because hard, cheap, from the model data of 2026-12-04$/m);
  assert.deepEqual(e.thing(one).pick.worker, { model: 'gpt-6.2-sol', provider: 'codex', options: { effort: 'medium' }, why: 'hard, cheap', data: '2026-12-04' });
  const d = e.ok(['dispatch', String(one)]);
  assert.deepEqual(lines(d), [`model: gpt-6.2-sol · provider=codex · effort=medium · from card ${one}, picked from the model data of 2026-12-04 because hard, cheap`]);
  const wt = d.match(/^B1 open: .* · (.+)$/m)[1];
  assert.deepEqual(lines(e.ok(['takeover', 'B1', '--hand', '--why', 'again'])), [`model: gpt-6.2-sol · provider=codex · effort=medium · from card ${one}, picked from the model data of 2026-12-04 because hard, cheap`]);
  commitFile(wt, 'a.txt', 'a\n', `${one}: a`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const review = e.ok(['review', 'B1']);
  assert.ok(codeOf(review));
  assert.deepEqual(lines(review), [`model: claude-opus-5-5 · provider=claudeAgent · effort=xhigh · from card ${one}, picked from the model data of 2026-12-04 because one row harder, other provider`]);
}));

test('pick: the engine starts exactly what the card picked', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  const seen = path.join(e.base, 'argv.json');
  const fake = script(e, 'fake.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt} --provider {provider} --model {model} --effort {effort}`, ...words]);
  const one = e.card('one', '[see] ok', ['--tag', 'feature:work', ...words]);
  pick(e, one, 'picked-model provider=p9 effort=xhigh, because ordinary, fast');
  e.ok(['engine', 'on', ...words]);
  const out = e.round();
  assert.match(out, new RegExp(`A1 worker w1 started on B1 · model: picked-model · provider=p9 · effort=xhigh · from card ${one}, picked from the model data of 2026-12-04 because ordinary, fast`));
  assert.deepEqual((await jsonWhenWhole(seen)).slice(1), ['--provider', 'p9', '--model', 'picked-model', '--effort', 'xhigh']);
  const result = path.join(e.dir, '.minions', 'local', 'agents', 'A1.result.json');
  await until('A1 ended', () => fs.existsSync(result) || e.thing('A1').ended);
}));

test('pick: two ready cards with different worker picks are never proposed or dispatched together', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  const one = e.card('one', '[see] ok', ['--tag', 'feature:work', '--area', 'ui', ...words]);
  const two = e.card('two', '[see] ok', ['--tag', 'feature:work', '--area', 'ui', ...words]);
  const three = e.card('three', '[see] ok', ['--tag', 'feature:work', ...words]);
  const four = e.card('four', '[see] ok', ['--tag', 'feature:work', ...words]);
  pick(e, one, 'm-a effort=low, because mechanical, cheap');
  pick(e, two, 'm-b effort=low, because mechanical, cheap');
  pick(e, three, 'm-a effort=low, because mechanical, cheap');
  const r = e.run(['dispatch', String(one), String(two)]);
  assert.equal(r.code, 1);
  assert.match(r.err, new RegExp(`the cards pick different workers: m-a effort=low for ${one}, m-b effort=low for ${two}`));
  assert.match(e.run(['dispatch', String(three), String(four)]).err, new RegExp(`m-a effort=low for ${three}, no pick for ${four}`));
  const next = e.ok(['next']);
  assert.doesNotMatch(next, new RegExp(`dispatch ${one} ${two}|dispatch ${three} ${four}`));
  assert.match(next, new RegExp(`dispatch ${one}$`, 'm'));
  assert.match(next, new RegExp(`^\\d+\\. 1 ready card, no area: collisions are not checked · 2 cards +→ minions list cards ${three} ${four}$`, 'm'));
  const moves = e.json(['next']).moves.map((x) => x.cmd);
  assert.ok(moves.some((c) => c.endsWith(`dispatch ${three}`)) && moves.some((c) => c.endsWith(`dispatch ${four}`)), 'cards 3 and 4 stay two moves in the JSON');
  assert.equal(e.json(['list', 'batches']).batches.length, 0);
  pick(e, four, 'm-a effort=low, because mechanical, cheap');
  assert.match(e.ok(['next']), new RegExp(`dispatch ${three} ${four}$`, 'm'));
}));

test('pick: a card with no pick falls back to the table and says so; a pick is refused without a model, an effort, a why or the day of the data', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  table(e);
  const one = e.card('one', '[see] ok', words);
  assert.deepEqual(lines(e.ok(['dispatch', String(one)])), ['model: w-ordinary · effort=low · from agents.worker.ordinary, as no card has a worker pick']);
  const two = e.card('two', '[see] ok', words);
  assert.equal(e.wrote(() => {
    assert.match(e.run(['pick', String(two), '--worker', 'effort=low, because x', '--data', '2026-12-04']).err, /--worker: it names no model/);
    assert.match(e.run(['pick', String(two), '--worker', 'm, because x', '--data', '2026-12-04']).err, /--worker: it names no effort/);
    assert.match(e.run(['pick', String(two), '--worker', 'm effort=low', '--data', '2026-12-04']).err, /--worker: it says no why/);
    assert.match(e.run(['pick', String(two), '--worker', 'm effort=low, because x']).err, /--data is the day of the model data/);
    assert.match(e.run(['pick', String(two)]).err, /pick needs --worker, --reviewer or both/);
  }), false);
}));
