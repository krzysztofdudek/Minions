import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';
import { HEAD, setup, runner, tick, of, settle, coming, started } from './engine-kit.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { NEWS_WAIT } from '../lib/news.mjs';

// a fresh board: made by init, with the settings a test needs and no decision of its own
const fresh = (e) => assert.deepEqual(e.json(['list', 'decisions']).decisions, []);

// a lead that looks and decides nothing
const LEAVES = `${HEAD}m('brief', label);\n`;

test('a batch that came back on a red check, whose worker keeps no thread, gets no new worker and no lead call until something new comes: an edit of the area of its card is not new, an edit of its why is', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'checks.fast.cmd', script(e, 'fixed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work-B1.txt') && !fs.existsSync('fixed-B1.txt') ? 1 : 0);\n"), '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAVES), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  fresh(e);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const t = tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.equal(of(e, 'batch.fail').at(-1).kind, 'red');
  assert.doesNotMatch(t, /A2|L1/);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['worker', 'B1', NEWS_WAIT]], 'the plan holds no start for B1');
  e.ok(['edit', '1', '--area', 'b']);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /started|L1/);
  assert.deepEqual([started(e), of(e, 'lead.open').length, of(e, 'question').length], [['worker'], 0, 0], 'no worker, no lead call and no question');
  assert.deepEqual(e.json(['show', '1']).holder, { held: true, text: NEWS_WAIT }, 'the card is held by what its batch waits for, so no wait call is opened on it');
  e.ok(['edit', '1', '--why', 'the owner needs it to work']);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['worker', 'B1', null]], 'the plan holds a start for B1');
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
}));

test('a lead call that closed while its idea still waits raises no other call until something new comes: the console sees it, and an edit of the why of the idea by whoever leads the board brings the next call', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAVES), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  fresh(e);
  assert.match(tick(e), /L1 ideas\n.*A1 lead lead started on L1/);
  await settle(e);
  engineCtx(e.dir, e.env()).append([{ do: 'lead.close', lead: of(e, 'lead.open')[0].id, note: 'left it as it was', outcome: { failed: true } }]);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /L2/);
  assert.deepEqual(coming(e).filter(([k]) => k === 'lead'), [['lead', null, NEWS_WAIT]], 'the plan holds no lead call on the idea');
  const move = e.json(['next']).moves.find((x) => x.settle);
  assert.match(move.text, /its last lead call left it as it was, so no lead is called on it again until an answer that decides/);
  assert.equal(of(e, 'question').length, 0);
  e.ok(['edit', '2', '--plain', 'You would find the cause sooner.']);
  assert.doesNotMatch(tick(e), /L2/, 'a new plain line is not something new');
  e.ok(['edit', '2', '--why', 'a defect hides its cause']);
  assert.deepEqual(coming(e).filter(([k]) => k === 'lead'), [['lead', null, null]]);
  assert.match(tick(e), /L2 ideas\n.*A2 lead lead started on L2/);
  await settle(e);
}));
