import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { append, NEXT } from '../lib/store.mjs';

const tick = (e) => e.ok(['_engine', '--once']);

test('the engine withdraws by itself a question it put to the owner that holds no card, and says it asks the owner nothing; a question the owner asked himself stays', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'the totals', '--c', '[see] the total adds up', '--words', 'make it']);
  append(e.dir, { by: 'engine' }, [{ do: 'question', no: NEXT, text: 'Should the totals round?', to: 'owner', blocks: [] }]);
  e.ok(['ask', 'Which way for the totals?', ...parts({ blocks: '1' })]);
  assert.match(tick(e), /Q1 withdrawn: the engine asks the owner nothing$/m);
  assert.doesNotMatch(e.ok(['owner']), /Should the totals round\?/);
  assert.match(e.ok(['show', 'Q1']), /^withdrawn: the engine asks the owner nothing/m);
  assert.match(e.ok(['owner']), /Q2: Which way for the totals\? · holds card 1/);
  assert.doesNotMatch(tick(e), /Q2 withdrawn/);
}));
