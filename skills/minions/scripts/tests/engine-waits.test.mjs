import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, midday } from './helpers.mjs';
import { HEAD, go, STUCK_THEN_HELD, runner, setup, tick, of, settle, started, coming, openQuestions } from './engine-kit.mjs';

const POINTS_AT_OWNER = `${HEAD}const asked = m('ask', 'Which database should the app use, postgres or sqlite?', '--context', 'The card does not say which one the owner wants.', '--option', 'postgres => the server database', '--option', 'sqlite => a file next to the app', '--recommend', '2', '--because', 'the app runs on one machine', '--meanwhile', '1');
const no = asked.stdout.match(/^Q(\\d+) asked/m)[1];
m('answer', 'Q1', 'asked the owner: Q' + no);
m('lead', label, '--made', 'Q' + no, '--note', 'only the owner knows which database');
`;

const STUCK_THEN_SEES = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (!fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'seen-' + label + '.json'), JSON.stringify({ cwd: process.cwd() }));
  m('report', label, '--done', 'all');
}
`;

test('engine: a lead that answers its stuck question by asking the owner makes the card wait on his question, whatever the lead asked with: no worker starts until he answers, then one goes on in the same checkout with his answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_SEES });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', POINTS_AT_OWNER), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  const wt = e.json(['show', 'B1']).worktree;
  assert.match(tick(e), /L1 stuck on Q1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.match(e.ok(['show', 'Q1']), /answered by lead: asked the owner: Q2/);
  assert.match(e.ok(['show', 'Q2']), /^meanwhile card 2 waits$/m);
  assert.doesNotMatch(tick(e), /worker w1 started on B1/);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker'), [['worker', 'B1', 'the answer to Q2']]);
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'worker').length, 1);
  e.ok(['answer', 'Q2', 'sqlite', '--words', 'sqlite']);
  assert.match(e.ok(['brief', 'B1']), /- card 2 stopped on Q1: "which database, postgres or sqlite\?" Answer: "sqlite"/);
  assert.match(tick(e), /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(e.json(['show', '1']).column, 'done');
  const seen = JSON.parse(fs.readFileSync(path.join(e.base, 'seen-B1.json'), 'utf8'));
  assert.equal(path.resolve(seen.cwd), path.resolve(wt));
  assert.deepEqual(started(e), ['worker', 'lead', 'worker']);
  assert.equal(of(e, 'batch.open').length, 1);
}));

test('engine: a reached daily budget stops new agents and asks the owner once', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const t1 = tick(e);
  assert.match(t1, /A1 worker w1 started on B1/);
  assert.match(t1, /Q1 to the owner: Today's limit on helpers started is reached: raise it, or wait for tomorrow\?/);
  await settle(e);
  tick(e);
  tick(e);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(of(e, 'question').length, 1);
  const budget = of(e, 'question')[0];
  assert.deepEqual([budget.waits, budget.meanwhile, budget.default], ['option', 2, undefined], 'the work waits for tomorrow meanwhile, and that is no default an answer could go against');
  assert.match(e.ok(['show', 'Q1']), /^meanwhile the work goes on with option 2: wait for tomorrow$/m);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /^default:/m);
  assert.equal(of(e, 'batch.open').length, 1);
  const st = e.json(['board']);
  assert.deepEqual(st.board.budget.agents, { used: 1, limit: 1 });
  assert.match(st.board.engine.why, /the daily budget of agents is used|no server runs the engine/);
}));

test('engine: with wip 1, a batch that waits on an answer lets the engine dispatch a ready card of another area', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(tick(e), /B2 dispatched: 1 card/);
  assert.equal(e.json(['show', '3']).column, 'doing');
  go(e, 'B2');
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '3']).column, 'done');
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('engine: a batch that waits on an answer gives up its slot; after the answer its worker goes on in its own checkout once a slot is free, before new cards start', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'four', '--c', 'works', '--area', 'api', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /B2 dispatched: 1 card/);
  for (const q of openQuestions(e)) e.ok(['answer', q, 'use sqlite', '--words', 'use sqlite']);
  const held = tick(e);
  assert.doesNotMatch(held, /dispatched|started on B1/);
  assert.equal(e.json(['show', '4']).column, 'ready');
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
  assert.deepEqual(['1', '2', '3', '4'].map((n) => e.json(['show', n]).column), ['done', 'done', 'done', 'done']);
  assert.ok(fs.existsSync(path.join(e.dir, 'work-B1.txt')) && fs.existsSync(path.join(e.dir, 'answered.txt')), 'the worker went on in the batch\'s own checkout and branch');
}));
