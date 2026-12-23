import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts, probeScript, ruledByLead } from './helpers.mjs';

const column = (e, no) => e.json(['show', String(no)]).column;

test('putting a tag away counts the cards it puts away: a dropped card is not one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--tag', 'feature:x', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['add', 'b', '--tag', 'feature:x', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--title', 'x', '--words', 'w']);
  e.ok(['drop', '1', '--why', 'not wanted', '--words', 'w']);
  assert.match(e.ok(['tag', 'feature:x', '--park', '--why', 'later', '--words', 'later']), /^tag feature:x parked: 1 card put away$/m);
}));

test('series: progress counts, parking hides cards from Ready and proposals, an agent cannot close a declared series', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const t of ['a', 'b', 'c']) e.ok(['add', t, '--tag', 'rel', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['add', '--tag', 'work', 'other', '--c', '[see] ok', '--area', 'y', '--words', 'w']);
  e.ok(['add', 'old', '--tag', 'rel', '--done', '--words', 'w']);
  assert.match(e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships']), /tag rel declared: 1\/4 done/);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['lead', undefined], 'the console declares a series without his words');
  e.ok(['set', 'engine.tags', 'rel work', '--words', 'the work is on']);
  assert.match(e.ok(['next']), /^tags: rel 1\/4$/m);
  assert.match(e.ok(['next']), /dispatch 1 2 3/);
  assert.match(e.ok(['tag', 'rel', '--park', '--why', 'later', '--words', 'later']), /parked: 3 cards put away/);
  assert.equal(column(e, 1), 'parked');
  assert.equal(column(e, 5), 'done');
  const n = e.ok(['next']);
  assert.doesNotMatch(n, /dispatch 1/);
  assert.match(n, /dispatch 4/);
  e.ok(['tag', 'rel', '--unpark', '--words', 'back']);
  assert.equal(column(e, 1), 'ready');
  const r = e.run(['tag', 'rel', '--close', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /closing the tag rel is the console's: this call comes from agentA/);
  e.ok(['drop', '1-3', '--why', 'the release ships without them', '--words', 'w']);
  e.ok(['tag', 'rel', '--close', '--words', 'done with it']);
}));


test('loose input: card lists, tag selectors, missing markers, read as, try with the caller values', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -v']);
  const r = e.ok(['add', 'x', '--c', 'it works', '--c', '[see] it looks right', '--words', 'w']);
  assert.match(r, /^read as: "it works" as \[run\]: it has no marker$/m);
  e.ok(['tag', 'grp', '--title', 'Group', '--words', 'w']);
  for (const t of ['b', 'c', 'd', 'e']) e.ok(['add', '--plain', 'The owner would lose time.', t, '--tag', 'grp']);
  assert.match(e.ok(['accept', '2-4', '--words', 'ok']), /^read as: cards 2 3 4$/m);
  assert.match(e.ok(['defer', '#2,3', '--why', 'x', '--words', 'x']), /2 3 deferred/);
  assert.match(e.ok(['reopen', '2', '3', '--words', 'back']), /2 3 reopened/);
  assert.match(e.ok(['accept', 'tag:grp', '--words', 'ok']), /read as: cards 5\naccepted 5: ready/);
  const bad = e.run(['tick', '1', '1']);
  assert.match(bad.err, /try: minions tick 1 1 --words "<the owner's exact words>"/);
  const bad2 = e.run(['add', 'y', '--class', 'huge', '--plain', 'The owner would lose time.']);
  assert.equal(bad2.code, 1);
  assert.match(bad2.err, /class is routine, standard or critical, got huge\ntry: minions add y --class huge/);
  assert.equal(e.run(['show', 'q9']).code, 1);
  assert.match(e.ok(['show', 'd1'].slice(0, 1).concat(['1'])), /1 · x/);
}));

test('views: show, list, owner, health, stats, move and edit', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const t of ['a', 'b', 'c']) e.ok(['add', t, '--c', '[see] ok', '--area', 'z', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'idea one', '--kind', 'idea']);
  assert.match(e.ok(['move', '3', '--top']), /3 is 1 of 3 in ready/);
  assert.match(e.ok(['move', '1', '--after', '2']), /1 is 3 of 3 in ready/);
  assert.match(e.ok(['edit', '2', '--class', 'critical', '--title', 'B card']), /2 edited: title, class/);
  const list = e.json(['list', 'cards', '--column', 'ready']).cards.map((c) => c.no);
  assert.deepEqual(list, [3, 2, 1]);
  const bj = e.state();
  assert.equal(bj.columns.ideas[0].no, 4);
  assert.equal(bj.columns.ready[0].outside, true);
  assert.deepEqual(bj.waiting.map((w) => [w.kind, w.label]), [['idea', '4']]);
  assert.deepEqual(bj.settle.map((x) => [x.kind, x.cards]), []);
  assert.match(e.ok(['owner']), /^1\. 4 {3}→ minions accept 4 --words "…"\n {3}A new idea, not agreed yet: The owner would lose time\.$/m);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  assert.ok(e.json(['stats']).cards.columns.ready === 3);
  assert.match(e.ok(['list', 'decisions']), /no decisions/);
  const fail = probeScript(e, 'f.mjs', 'process.exit(1)');
  e.ok(['probe', '1', fail]);
  assert.match(e.ok(['list', 'probes']), /P1 card 1 · last red \(R1\)/);
}));
