import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, parts } from './helpers.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

test('a record written before questions held references and cards named one reads as before', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: '1' })]);
  const asked = e.events().find((x) => x.do === 'question');
  assert.equal(asked.refs, undefined);
  assert.equal(e.events().find((x) => x.do === 'card.add').out, undefined);
  assert.match(e.ok(['show', 'Q1']), /^holds: card 1$/m);
  assert.match(e.ok(['show', '1']), /^goes out under: jira:A-1$/m);
}));
