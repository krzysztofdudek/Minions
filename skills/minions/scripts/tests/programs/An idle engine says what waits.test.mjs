import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { tick } from '../engine-kit.mjs';
import { setup } from '../engine-tree-kit.mjs';
import { rootCtx } from '../../lib/server.mjs';
import { standsOn } from '../../lib/live.mjs';

function idle(e, asked) {
  setup(e);
  e.ok(asked);
  assert.equal(e.wrote(() => assert.equal(tick(e), '')), false);
  return standsOn(rootCtx(e.dir)).line;
}

test('an engine with nothing to start writes nothing and says what waits on the owner', withEnv({}, (e) => {
  assert.equal(idle(e, ['ask', '--scope', 'once', 'Which colour?', '--words', 'w']), 'the owner: 1 thing');
}));

test('an engine with nothing to start writes nothing and says what waits for whoever leads the board', withEnv({}, (e) => {
  assert.equal(idle(e, ['ask', 'Which database?', '--to', 'lead']), 'nothing on the owner: 1 thing waits for whoever leads the board');
}));
