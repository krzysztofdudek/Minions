import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { boardSummary } from '../lib/hub.mjs';

test('a ready card carried by a thread shows in work by its carrier with its progress file in next, owner and the hub, and done --note closes it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'cut the requirement tree from the tickets', '--plain', 'the tree of requirements', '--c', '[see] the tree is written', '--words', 'yes']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.run(['carry', '1', '--progress', 'tree.md']).err, /needs who carries it/);
  assert.match(e.run(['carry', '1', '--carrier', 'thread 7f3a']).err, /needs the file its progress is written to/);

  const progress = path.join(e.dir, 'tree progress.md');
  assert.match(e.ok(['carry', '1', '--carrier', 'thread 7f3a', '--progress', 'tree progress.md']), /^card 1 is in work, carried outside a batch by thread 7f3a, progress in .*tree progress\.md/m);
  const shown = e.json(['show', '1']);
  assert.equal(shown.column, 'doing');
  assert.deepEqual({ carrier: shown.carried.carrier, progress: shown.carried.progress }, { carrier: 'thread 7f3a', progress });
  assert.match(shown.holder.text, /^thread 7f3a, which carries it outside a batch and writes its progress in /);

  const next = e.ok(['next']);
  assert.match(next, /^cards: .*1 doing in 0 batches \(1 carried outside one\)/m);
  assert.ok(next.includes(`in work outside a batch: card 1 (cut the requirement tree from the tickets), carried by thread 7f3a, progress in ${progress}`), next);
  const owner = e.ok(['owner']);
  assert.ok(owner.includes(`in work outside a batch:\n- 1 cut the requirement tree from the tickets · carried by thread 7f3a, progress in ${progress}`), owner);
  assert.deepEqual(e.json(['owner']).carried.map((x) => [x.no, x.carrier, x.progress]), [[1, 'thread 7f3a', progress]]);

  const hub = boardSummary(e.dir);
  assert.equal(hub.columns.doing, 1);
  assert.equal(hub.columns.ready, 0);
  assert.deepEqual(hub.turn.carried.map((x) => [x.no, x.carrier, x.progress]), [[1, 'thread 7f3a', progress]]);
  assert.equal(hub.stops, 0, 'a carried card asks nobody to turn the engine on');
  assert.deepEqual(e.json(['board']).columns.carried.map((c) => [c.no, c.carried.carrier]), [[1, 'thread 7f3a']]);

  assert.match(e.run(['dispatch', '1']).err, /card 1 is carried outside a batch by thread 7f3a.*no batch takes it while it is carried/);

  e.ok(['done', '1', '--note', 'the tree is written']);
  const closed = e.json(['show', '1']);
  assert.notEqual(closed.column, 'doing');
  assert.equal(closed.carried, undefined);
  assert.doesNotMatch(e.ok(['next']), /in work outside a batch|carried outside one/);
  assert.doesNotMatch(e.ok(['owner']), /in work outside a batch/);
  assert.deepEqual(boardSummary(e.dir).turn.carried, []);
}));

test('a carrier is taken off with a reason, and only a card in Ready is carried', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--words', 'yes']);
  e.ok(['add', 'an idea', '--plain', 'p', '--c', '[see] it is there']);
  assert.match(e.run(['carry', '2', '--carrier', 'thread 1', '--progress', 'p.md']).err, /card 2 is ideas: only a card in Ready is taken into work/);
  e.ok(['carry', '1', '--carrier', 'thread 1', '--progress', 'p.md']);
  assert.match(e.ok(['carry', '1', '--carrier', 'thread 2', '--progress', 'q.md']), /carried outside a batch by thread 2, progress in .*q\.md/);
  assert.match(e.run(['carry', '1', '--off']).err, /needs --why/);
  assert.match(e.ok(['carry', '1', '--off', '--why', 'the thread ended']), /^card 1 is carried by nobody now: ready again$/m);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));
