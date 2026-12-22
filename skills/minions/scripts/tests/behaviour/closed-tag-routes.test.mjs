import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

function finish(e, n) {
  e.ok(['done', String(n), '--note', 'n']);
  e.ok(['see', String(n), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
}

test('a dropped card of a closed tag is not reopened: the reopen is refused and records nothing, until the tag is reopened', withEnv({}, (e) => {
  e.board('g');
  e.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  const shipped = e.card('shipped page', '[see] ok', ['--tag', 'release:0.2']);
  const later = e.card('idea for later', '[see] ok', ['--tag', 'release:0.2']);
  e.ok(['drop', String(later), '--why', 'not now', '--words', 'drop it']);
  finish(e, shipped);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  assert.equal(e.wrote(() => {
    const r = e.run(['reopen', String(later), '--why', 'we want it after all', '--words', 'bring it back']);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`card ${later} cannot be reopened: the tag release:0\\.2 is closed, since the rules of release:0\\.2 have ended; nothing is recorded`));
    assert.match(r.err, /tag release:0\.2 --reopen, then run the command again/);
  }), false);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  e.ok(['reopen', String(later), '--why', 'we want it after all', '--words', 'bring it back']);
}));

test('a done card of a closed tag is not returned to Ready: the return is refused and records nothing', withEnv({}, (e) => {
  e.board('g');
  e.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  const shipped = e.card('shipped page', '[see] ok', ['--tag', 'release:0.2']);
  finish(e, shipped);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  assert.equal(e.wrote(() => {
    const r = e.run(['return', String(shipped), '--words', 'not this']);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`card ${shipped} cannot be returned: the tag release:0\\.2 is closed, since the rules of release:0\\.2 have ended; nothing is recorded`));
  }), false);
}));
