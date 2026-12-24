import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from '../board.mjs';
import { POSIX, asked, boardOn, callOf, quoted, rulesOf, say, shared, inProcess, told } from '../Say kit.mjs';

test('an answer the disk has no room for whole leaves nothing of itself, also through answer, and the same call with room records all of it', POSIX, withEnv({ git: false }, async (e) => {
  e.board('g');
  const m = boardOn(e);
  // no file of the call grows past the limit, which counts in blocks of 512 bytes, so one block after another the room ends at another place of the act
  const within = (blocks, args) => inProcess(e, m, args, { room: blocks });
  const waits = () => m.json(['owner']).waits.length;
  const dropped = (q) => m.json(['show', String(q.slow)]).column === 'dropped';

  const q = asked(m);
  let blocks = 1;
  let r = told(await within(blocks, callOf(q, 1)));
  for (; r.code && blocks < 60; r = told(await within(++blocks, callOf(q, 1)))) {
    assert.deepEqual([r.exit > 0, r.code, r.said, waits(), rulesOf(m, q).length, dropped(q)], [true, 'stopped', null, 1, 0, false], `${blocks} blocks: ${JSON.stringify(r)}`);
  }
  assert.ok(blocks > 1, 'the room ended in the middle first');
  assert.deepEqual([r.exit, r.said.pick, waits(), rulesOf(m, q).length, dropped(q)], [0, 1, 0, 1, true]);

  const next = { ...asked(m, 'Should the mail leave out old orders?'), text: 'Should the mail' };
  // each entry is longer than a block, so the room ends once between the answer and its rule
  const words = 'keep them all, '.repeat(50);
  for (; waits() && blocks < 80; blocks++) {
    assert.deepEqual(rulesOf(m, next), [], `${blocks} blocks`);
    await within(blocks, ['answer', next.item, '--pick', '2', '--words', words]);
  }
  assert.deepEqual([waits(), rulesOf(m, next).length], [0, 1]);
}));

test('a remote that can be read and takes no push from this clone is told apart from one that is away, with what it said', POSIX, withEnv({ git: false }, (e) => {
  const { one, clones, q } = shared(e);
  const door = path.join(e.base, 'door');
  fs.writeFileSync(door, '#!/bin/sh\necho "ERROR: this key may only read" >&2\nexit 1\n', { mode: 0o755 });
  git(clones.one, 'config', 'remote.origin.receivepack', quoted([door]));
  let r;
  assert.equal(e.wrote(() => { r = say(one, q, 1); }), false);
  assert.deepEqual([r.exit > 0, r.code, r.said], [true, 'stopped', null]);
  assert.match(r.why, /this key may only read/);

  git(clones.one, 'config', 'remote.origin.uploadpack', quoted([door]));
  assert.equal(say(one, q, 1).code, 'no-network');
  git(clones.one, 'config', '--unset', 'remote.origin.uploadpack');
  git(clones.one, 'config', '--unset', 'remote.origin.receivepack');
  assert.equal(say(one, q, 1).exit, 0);
}));
