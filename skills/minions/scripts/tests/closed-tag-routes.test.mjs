import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const count = (e) => e.events().length;

function finish(e, n) {
  e.ok(['done', String(n), '--note', 'n']);
  e.ok(['see', String(n), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
}

test('a tag with an unfinished card is not put under a closed tag: the move is refused, names the card, and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  e.ok(['add', 'open work', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  const before = count(e);
  const r = e.run(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /tag feature:x is not put under release:0\.2: release:0\.2 is closed, and 1 card under feature:x is not finished/);
  assert.match(r.err, /1 · open work {3}\[feature:x\] \(ready\)/);
  assert.match(r.err, /nothing is recorded/);
  assert.equal(count(e), before);
  e.ok(['drop', '1', '--why', 'not now', '--words', 'drop it']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
}));

test('a dropped card of a closed tag is not reopened: the reopen is refused and records nothing, until the tag is reopened', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  e.ok(['add', 'shipped page', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['add', 'idea for later', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['drop', '2', '--why', 'not now', '--words', 'drop it']);
  finish(e, 1);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  const before = count(e);
  const r = e.run(['reopen', '2', '--why', 'we want it after all', '--words', 'bring it back']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /card 2 cannot be reopened: the tag release:0\.2 is closed, since the rules of release:0\.2 have ended; nothing is recorded/);
  assert.match(r.err, /tag release:0\.2 --reopen --words/);
  assert.equal(count(e), before);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  e.ok(['reopen', '2', '--why', 'we want it after all', '--words', 'bring it back']);
}));

test('a done card of a closed tag is not returned to Ready: the return is refused and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  e.ok(['add', 'shipped page', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  finish(e, 1);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  const before = count(e);
  const r = e.run(['return', '1', '--words', 'not this']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /card 1 cannot be returned: the tag release:0\.2 is closed, since the rules of release:0\.2 have ended; nothing is recorded/);
  assert.equal(count(e), before);
}));
