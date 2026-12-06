import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('edit --c on a card that has criteria never drops them silently: it refuses and names both ways on; --add-c adds, --replace-c replaces', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] it reads well', '--c', '[see] it has a title', '--words', 'make the page']);
  assert.equal(e.json(['show', '1']).evidence.length, 2);

  const refused = e.run(['edit', '1', '--c', '[see] it has a footer']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /already has 2 criteria/);
  assert.match(refused.err, /--add-c/);
  assert.match(refused.err, /--replace-c/);
  assert.equal(e.json(['show', '1']).evidence.length, 2, 'the refusal records nothing');

  e.ok(['edit', '1', '--add-c', '[see] it has a footer', '--words', 'add the footer']);
  assert.deepEqual(e.json(['show', '1']).evidence.map((c) => c.text), ['[see] it reads well', '[see] it has a title', '[see] it has a footer']);

  e.ok(['edit', '1', '--replace-c', '[see] it reads well', '--words', 'only the reading matters']);
  assert.deepEqual(e.json(['show', '1']).evidence.map((c) => c.text), ['[see] it reads well']);
}));
