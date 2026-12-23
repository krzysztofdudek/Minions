import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, midday } from '../board.mjs';
import { HEAD, go, tick, settle, coming, openQuestions } from '../engine-kit.mjs';
import { setup, card, agents, roles, batches, questions, leadCalls, CARDS, STUCK_THEN_HELD } from '../engine-tree-kit.mjs';

const STUCK_THEN_SEES = `${HEAD}${CARDS}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (!fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [cards()[0]]: 'done', [cards()[1]]: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'seen-' + label + '.json'), JSON.stringify({ cwd: process.cwd() }));
  m('report', label, '--done', 'all');
}
`;

test('engine: a lead that answers its stuck question by asking the owner makes the card wait on his question, whatever the lead asked with: no worker starts until he answers, then one goes on in the same checkout with his answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_SEES });
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  tick(e);
  await settle(e);
  const wt = e.json(['show', 'B1']).worktree;
  tick(e);
  assert.equal(leadCalls(e).length, 0);
  assert.equal(questions(e).length, 1);
  const asked = e.ok(['ask', '--scope', 'once', 'Which database should the app use, postgres or sqlite?', '--context', 'The card does not say which one the owner wants.', '--option', 'postgres => the server database', '--option', 'sqlite => a file next to the app', '--recommend', '2', '--because', 'the app runs on one machine', '--meanwhile', '1', '--allowed-by', 'go on with what you recommend']);
  const no = asked.match(/^Q(\d+) asked/m)[1];
  e.ok(['answer', 'Q1', `asked the owner: Q${no}`]);
  assert.match(e.ok(['show', 'Q1']), /answered by lead: asked the owner: Q2/);
  assert.match(e.ok(['show', 'Q2']), new RegExp(`^meanwhile card ${c2} waits$`, 'm'));
  assert.doesNotMatch(tick(e), /worker w1 started on B1/);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker'), [['worker', 'B1', 'the answer to Q2']]);
  assert.equal(e.thing(c2).column, 'doing');
  assert.equal(agents(e).filter((a) => a.role === 'worker').length, 1);
  e.ok(['answer', 'Q2', 'sqlite', '--pick', '2', '--words', 'sqlite']);
  assert.match(e.ok(['brief', 'B1']), new RegExp(`- card ${c2} stopped on Q1: "which database, postgres or sqlite\\?" Answer: "sqlite"`));
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.thing(c2).column, 'done');
  assert.equal(e.thing(c1).column, 'done');
  const seen = JSON.parse(fs.readFileSync(path.join(e.base, 'seen-B1.json'), 'utf8'));
  assert.equal(path.resolve(seen.cwd), path.resolve(wt));
  assert.deepEqual(roles(e), ['worker', 'worker']);
  assert.equal(batches(e).length, 1);
}));

test('engine: a reached daily budget stops new agents and asks the owner nothing: it is a named wait', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
  const c1 = card(e, 'one', '[run] works', ['--area', 'a']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'b']);
  const t1 = tick(e);
  assert.match(t1, /A1 worker w1 started on B1/);
  assert.doesNotMatch(t1, /to the owner/);
  await settle(e);
  tick(e);
  tick(e);
  assert.equal(agents(e).length, 1);
  assert.equal(questions(e).length, 0);
  assert.equal(batches(e).length, 1);
  const st = e.json(['board']);
  assert.deepEqual(st.board.budget.agents, { used: 1, limit: 1 });
  assert.deepEqual(st.board.holds.map((h) => [h.kind, h.stops]), [['budget', true]]);
  assert.match(st.board.engine.why, /the daily budget of agents is used|no hub runs the engine/);
}));

test('engine: with wip 1, a batch that waits on an answer lets the engine dispatch a ready card of another area', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  const c3 = card(e, 'three', '[run] works', ['--area', 'ui']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(tick(e), /B2 dispatched: 1 card/);
  assert.equal(e.thing(c3).column, 'doing');
  go(e, 'B2');
  await settle(e);
  tick(e);
  assert.equal(e.thing(c3).column, 'done');
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('engine: a batch that waits on an answer gives up its slot; after the answer its worker goes on in its own checkout once a slot is free, before new cards start', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  const c3 = card(e, 'three', '[run] works', ['--area', 'ui']);
  const c4 = card(e, 'four', '[run] works', ['--area', 'api']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /B2 dispatched: 1 card/);
  for (const q of openQuestions(e)) e.ok(['answer', q, 'use sqlite', '--words', 'use sqlite']);
  const held = tick(e);
  assert.doesNotMatch(held, /dispatched|started on B1/);
  assert.equal(e.thing(c4).column, 'ready');
  go(e, 'B2');
  await settle(e);
  const back = tick(e);
  assert.match(back, /worker w1 started on B1/);
  assert.doesNotMatch(back, /dispatched/);
  await settle(e);
  tick(e);
  go(e, 'B3');
  await settle(e);
  tick(e);
  assert.deepEqual([c1, c2, c3, c4].map((n) => e.thing(n).column), ['done', 'done', 'done', 'done']);
  assert.ok(fs.existsSync(path.join(e.dir, 'work-B1.txt')) && fs.existsSync(path.join(e.dir, 'answered.txt')), 'the worker went on in the batch\'s own checkout and branch');
}));
