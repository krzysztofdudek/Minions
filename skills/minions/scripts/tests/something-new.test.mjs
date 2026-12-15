import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, cloneRepo } from './helpers.mjs';
import { WORKER, setup, runner, tick, of, settle, coming, started } from './engine-kit.mjs';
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

test('a landing through a pull request records the files it changed, and one that touches none of the files of a batch waiting for something new is not something new for it', withEnv({}, async (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work-B2.txt') && !fs.existsSync('fixed-B2.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'deliver', 'pr', '--words', 'the work leaves through pull requests']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['set', 'wip', '2', '--words', 'two at once']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'the page', '--c', 'it works', '--area', 'pages', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'the invoice', '--c', 'it works', '--area', 'invoices', '--words', 'w']);
  fresh(e);
  tick(e);
  await settle(e);
  tick(e);
  const b1 = e.json(['show', 'B1']);
  assert.deepEqual([b1.state, e.json(['show', 'B2']).state], ['reported', 'back']);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B2'), [['worker', 'B2', NEWS_WAIT]]);
  const forge = path.join(e.base, 'forge');
  cloneRepo(origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  e.ok(['pr', 'B1', 'https://forge.example/acme/site/pull/7']);
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${b1.branch}`);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  e.ok(['land', 'B1']);
  assert.deepEqual(of(e, 'batch.land').map((x) => x.files), [['work-B1.txt']], 'the landing records the files it changed');
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B2'), [['worker', 'B2', NEWS_WAIT]], 'B2 still waits for something new');
  assert.doesNotMatch(tick(e), /started on B2/);
}));

