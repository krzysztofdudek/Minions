import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('a refused option gives its cause first and the corrected command on one try line, never the usage, and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'goal', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] it reads well', '--words', 'make the page']);
  const before = e.events().length;
  const edit = e.run(['edit', '1', '--tags', 'one', '--words', 'w']);
  assert.equal(edit.code, 2);
  assert.deepEqual(edit.err.split('\n'), [
    'minions: edit has no option --tags: did you mean --tag?; nothing is recorded',
    'try: minions edit 1 --tag one --words w',
    '',
  ]);
  const decide = e.run(['decide', 'keep it short', '--scoe', 'worker']);
  assert.equal(decide.code, 2);
  assert.deepEqual(decide.err.split('\n'), [
    'minions: decide has no option --scoe; nothing is recorded',
    'try: minions decide "keep it short" --<option> worker',
    '',
  ]);
  assert.equal(e.events().length, before);
}));

test('a refused option keeps the value it was given under a placeholder, and a flag after it is never taken as its value', withEnv({}, (e) => {
  e.ok(['init', 'goal', '--words', 'go']);
  const before = e.events().length;
  const placeholder = e.run(['add', 'page', '--criterias', '[see] it reads well', '--words', 'make the page']);
  assert.equal(placeholder.code, 2);
  assert.equal(placeholder.err.split('\n')[1], 'try: minions add page --<option> "[see] it reads well" --words "make the page"');
  const flagged = e.run(['add', 'page', '--urgent', '--c', '[see] it reads well', '--words', 'make the page']);
  assert.equal(flagged.code, 2);
  assert.equal(flagged.err.split('\n')[1], 'try: minions add page --c "[see] it reads well" --words "make the page"');
  assert.equal(e.events().length, before);
}));
