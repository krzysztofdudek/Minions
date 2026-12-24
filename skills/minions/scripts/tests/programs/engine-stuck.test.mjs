import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { HEAD, APPROVE, runner, tick, settle, coming, openQuestions, libCtx, matters } from '../engine-kit.mjs';
import { setup, card, roles, batches, questions, leadCalls, CARDS, STUCK } from '../engine-tree-kit.mjs';

const STUCK_LATER = `${HEAD}${CARDS}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B2' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B2.json'), JSON.stringify({ cards: { [cards()[0]]: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B2');
} else m('report', label, '--done', 'all');
`;

test('engine: a debt with cards gets its review while the only open batch waits on the owner\'s answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_LATER });
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  const c1 = card(e, 'page', '[see] reads well', ['--area', 'ui']);
  const c2 = card(e, 'menu', '[run] works', ['--area', 'db']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.thing(c1).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.thing(c2).column, 'doing');
  e.ok(['ask', 'Which database should the menu use?', '--blocks', String(c2), '--context', 'The menu is stored in a database, and two are possible.', '--option', 'postgres => the menu lives on the shared server', '--option', 'sqlite => the menu lives in one file', '--recommend', '1', '--because', 'the shared server is already in use']);
  e.ok(['answer', 'Q1', 'asked the owner: Q2']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.thing(c1).column, 'done');
  assert.equal(e.thing(c2).column, 'doing');
  assert.deepEqual(openQuestions(e), ['Q2']);
}));

test('engine: a card that waits for a look longer than checkpoint.look gets a debt review, far under the card count', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.look', '0', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  const c1 = card(e, 'page', '[see] reads well', ['--area', 'ui']);
  const c2 = card(e, 'later', '[run] works', ['--area', 'other']);
  tick(e);
  await settle(e);
  assert.equal(e.thing(c1).column, 'checking');
  e.ok(['set', 'wip', '0']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.thing(c1).column, 'done');
}));

test("engine: a stuck card's question goes to the lead's thread with no agent raised for it, the session answers it, and a worker goes on with it in the same batch and checkout", withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  tick(e);
  await settle(e);
  const q = questions(e)[0];
  assert.equal(q.to, 'lead');
  tick(e);
  assert.equal(leadCalls(e).length, 0);
  const [m] = matters(e);
  assert.deepEqual([m.kind, m.cmd], ['stuck', 'minions answer Q1 "<your answer>"']);
  assert.match(m.line, new RegExp(`^Q1 to the lead, from worker w1 of B1 stopped on card ${c2}: "`));
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.deepEqual(matters(e), []);
  assert.match(e.ok(['show', 'Q1']), /answered by lead: use sqlite/);
  const t3 = tick(e);
  assert.doesNotMatch(t3, /B2 dispatched/);
  assert.match(t3, /A2 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.thing(c2).column, 'done');
  assert.equal(e.thing(c1).column, 'done');
  assert.equal(batches(e).length, 1);
  assert.equal(batches(e).filter((b) => b.state === 'cancelled').length, 0);
  assert.deepEqual(roles(e), ['worker', 'worker']);
}));

test('engine: a stuck question goes to the lead once and raises nothing more while it stays open, and no question to the owner; the answer of whoever leads the board starts the worker', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  tick(e);
  await settle(e);
  const keys = () => watchEvents(libCtx(e)).filter((x) => x.event === 'decide').map((x) => x.key);
  const first = keys();
  for (let i = 0; i < 3; i++) assert.doesNotMatch(tick(e), /started|to the owner/);
  assert.deepEqual(keys(), first, 'the same matter, sent once');
  assert.deepEqual([roles(e), questions(e).length, leadCalls(e).length], [['worker'], 1, 0]);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'Q1'), []);
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
}));

test("engine: a stuck question answered by the owner leaves the lead's matters, and no agent but its worker starts", withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  const c1 = card(e, 'one', '[run] works', ['--area', 'db']);
  const c2 = card(e, 'two', '[run] works', ['--area', 'db']);
  tick(e);
  await settle(e);
  assert.equal(questions(e)[0].to, 'lead');
  assert.deepEqual(matters(e).map((m) => m.kind), ['stuck']);
  e.ok(['answer', 'Q1', 'use sqlite', '--read', 'rule', '--words', 'use sqlite']);
  assert.deepEqual(matters(e), []);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
  assert.deepEqual(roles(e), ['worker', 'worker']);
}));

