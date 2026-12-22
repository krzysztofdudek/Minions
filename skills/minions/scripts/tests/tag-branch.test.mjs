import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

function finish(e, ...cards) {
  for (const n of cards) {
    e.ok(['done', String(n), '--note', 'n']);
    e.ok(['see', String(n), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  }
}

function branch(e) {
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
}

test('show, the progress line, tag:<t> as a card list, gate --tag and --park of a release take the cards of its child tags, each card once', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature', '--c', '[see] ok', '--tag', 'release:2.2.0', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['add', 'the template', '--c', '[see] ok', '--tag', 'feature:x', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'beside it', '--c', '[see] ok', '--tag', 'feature:y', '--words', 'w']);
  branch(e);

  const rel = e.json(['show', 'tag:release:2.2.0']);
  assert.deepEqual([rel.done, rel.total, rel.cards], [0, 2, [1, 2]]);
  assert.match(e.ok(['next']), /^tags: release:2\.2\.0 0\/2$/m);
  assert.deepEqual(e.json(['list', 'cards', '--tag', 'release:2.2.0']).cards.map((c) => c.no), [1, 2]);
  assert.match(e.run(['gate', '--tag', 'release:2.2.0']).out, /^open: 1 ready · 2 ready$/m);

  assert.match(e.ok(['tag', 'release:2.2.0', '--park', '--words', 'not now']), /^tag release:2\.2\.0 parked: 2 cards put away$/m);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['parked', 'parked', 'ready']);
  e.ok(['tag', 'release:2.2.0', '--unpark', '--words', 'back']);

  const opened = e.ok(['dispatch', 'tag:release:2.2.0', '--here']);
  assert.match(opened, /cards 1 2\b/);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['doing', 'doing', 'ready']);

  const missing = e.run(['dispatch', 'tag:feature:z', '--here']);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /no card carries the tag feature:z or a tag under it/);
}));

test('closing a release with an open card two levels down is refused and names the card and its tag; once it is done the release closes', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the release note', '--c', '[see] ok', '--tag', 'release:2.2.0', '--words', 'w']);
  e.ok(['add', 'a page of the template', '--c', '[see] ok', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'dropped on the way', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  branch(e);
  e.ok(['drop', '3', '--why', 'not needed', '--words', 'no']);
  finish(e, 1);

  const before = e.events().length;
  const r = e.run(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /tag release:2\.2\.0 is not closed: 1 card under it is not finished/);
  assert.match(r.err, /^ {2}2 · a page of the template {3}\[ecom-template:1\.0\.0\] \(ready\)$/m);
  assert.doesNotMatch(r.err, /the release note|dropped on the way/);
  assert.match(r.err, /nothing is recorded/);
  assert.equal(e.events().length, before);
  assert.equal(e.json(['show', 'tag:release:2.2.0']).state, 'open');

  finish(e, 2);
  assert.match(e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']), /^tag release:2\.2\.0 closed$/m);
  assert.equal(e.json(['show', 'tag:release:2.2.0']).state, 'closed');
}));

test('a rule that lasts until a tag in a closed branch is refused and names the closed tag; nothing is recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the page', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  branch(e);
  finish(e, 1);
  e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);

  const r = e.run(['decide', 'nothing about payments', '--scope', 'all', '--until', 'tag:feature:x', '--words', 'until the feature ships']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag feature:x stands under release:2\.2\.0, which is closed/);
  assert.equal(e.json(['list', 'decisions']).decisions.length, 0);
}));

test('a titled tag under a closed release reads as closed, and its progress line and owner tick go with the release', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature page', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--title', 'Feature X', '--c', '[owner] ships', '--words', 'w']);
  finish(e, 1);
  assert.match(e.ok(['next']), /^tags: .*feature:x 1\/1/m);
  assert.match(e.ok(['next']), /^\d+\. the tag feature:x waits for the owner's tick on "ships"/m);

  e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /^tags:/m);
  assert.doesNotMatch(next, /waits for the owner's tick/);
  assert.match(e.ok(['list', 'tags']), /^ {4}└ feature:x \(Feature X\) · closed\b/m);
  assert.match(e.ok(['show', 'tag:release:2.2.0']), /^ {2}feature:x \(Feature X\) 1\/1 · closed$/m);
  assert.equal(e.json(['list', 'tags']).tags.find((t) => t.tag === 'feature:x').state, 'closed');
  assert.match(e.ok(['tag']), /^feature:x \(Feature X\) 1\/1 · closed$/m);
  assert.equal(e.json(['show', 'tag:feature:x']).state, 'closed');
  const hook = e.run(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }), cwd: e.base });
  assert.equal(hook.code, 0, hook.all);
  assert.doesNotMatch(JSON.parse(hook.out).hookSpecificOutput.additionalContext, /^Tags: /m);
}));
