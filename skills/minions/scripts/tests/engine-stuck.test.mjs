import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { NEWS_WAIT } from '../lib/news.mjs';
import { HEAD, STUCK, APPROVE, LEAD, runner, setup, tick, of, settle, started, coming, openQuestions } from './engine-kit.mjs';

const STUCK_LATER = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B2' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B2.json'), JSON.stringify({ cards: { 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B2');
} else m('report', label, '--done', 'all');
`;

test('engine: a debt with cards gets its review while the only open batch waits on the owner\'s answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_LATER });
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.json(['show', '2']).column, 'doing');
  e.ok(['ask', 'Which database should the menu use?', '--blocks', '2', '--context', 'The menu is stored in a database, and two are possible.', '--option', 'postgres => the menu lives on the shared server', '--option', 'sqlite => the menu lives in one file', '--recommend', '1', '--because', 'the shared server is already in use']);
  e.ok(['answer', 'Q1', 'asked the owner: Q2']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.deepEqual(openQuestions(e), ['Q2']);
}));

test('engine: a card that waits for a look longer than checkpoint.look gets a debt review, far under the card count', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.look', '0', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'later', '--c', 'works', '--area', 'other', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['set', 'wip', '0']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a stuck card raises a lead call, the lead answers it, and a worker goes on with it in the same batch and checkout', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  const q = of(e, 'question')[0];
  assert.equal(q.to, 'lead');
  const t2 = tick(e);
  assert.match(t2, /L1 stuck on Q1/);
  assert.match(t2, /A2 lead lead started on L1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.match(e.ok(['show', 'Q1']), /answered by lead: use sqlite/);
  const t3 = tick(e);
  assert.doesNotMatch(t3, /B2 dispatched/);
  assert.match(t3, /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(of(e, 'batch.open').length, 1);
  assert.equal(of(e, 'batch.cancel').length, 0);
  assert.deepEqual(started(e), ['worker', 'lead', 'worker']);
}));

test('engine: a stuck call does not close with a decision while its question is open, and the refusal gives the answer command; after the answer the batch\'s worker is started', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('decide', 'sqlite is the database', '--scope', 'card:2');\nm('lead', label, '--made', 'D1', '--note', 'decided');\n`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 stuck on Q1\n.*lead lead started on L1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  const refused = e.run(['lead', 'L1', '--made', 'D1', '--note', 'decided', '--by', 'lead']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /L1 cannot close yet: Q1, the question it was raised for, is open[\s\S]*minions answer Q1/);
  assert.equal(started(e).filter((r) => r === 'worker').length, 1);
  e.ok(['answer', 'Q1', 'use sqlite', '--by', 'lead']);
  e.ok(['lead', 'L1', '--made', 'Q1', '--note', 'answered']);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
}));

test('engine: a stuck question whose call was closed while it stayed open gets no other call until something new comes, and no question to the owner; the answer of whoever leads the board starts the worker', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 stuck on Q1\n.*lead lead started on L1/);
  await settle(e);
  engineCtx(e.dir, e.env()).append([{ do: 'lead.close', lead: of(e, 'lead.open')[0].id, note: 'decided', outcome: { failed: true } }]);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /L2|to the owner/);
  assert.deepEqual([started(e).filter((r) => r === 'lead').length, of(e, 'question').length], [1, 1]);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'Q1'), [['lead', 'Q1', NEWS_WAIT]]);
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
}));

test('engine: a stuck call whose question was answered before its lead starts is closed without starting an agent', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(of(e, 'question')[0].to, 'lead');
  assert.match(tick(e), /L1 stuck on Q1/);
  e.ok(['answer', 'Q1', 'use sqlite', '--words', 'use sqlite']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  const t = tick(e);
  assert.match(t, /L1 closed: its question was answered before the lead started/);
  assert.doesNotMatch(t, /lead lead started on L1/);
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'lead').length, 0);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));
