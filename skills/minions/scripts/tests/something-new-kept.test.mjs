import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';
import { setup, tick, of, settle, coming, started } from './engine-kit.mjs';
import { NEWS_WAIT } from '../lib/news.mjs';

// a fresh board: made by init, with the settings a test needs and no decision of its own
const fresh = (e) => assert.deepEqual(e.json(['list', 'decisions']).decisions, []);

test('a batch that came back on a red check, whose worker keeps no thread, gets no new worker and no lead call until something new comes: an edit of the area of its card is not new, an edit of its why is', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'checks.fast.cmd', script(e, 'fixed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work-B1.txt') && !fs.existsSync('fixed-B1.txt') ? 1 : 0);\n"), '--words', 'w']);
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
