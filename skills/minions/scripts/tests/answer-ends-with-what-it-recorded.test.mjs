import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const lastLine = (out) => out.trimEnd().split('\n').at(-1);

test('decide and overturn end with the line that names the decision they recorded, and print no other decision in force over the same ground', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.equal(lastLine(e.ok(['decide', 'workers write tests first', '--scope', 'worker'])), 'D1 recorded: reaches workers');
  const second = e.ok(['decide', 'keep it short', '--scope', 'worker']);
  assert.equal(lastLine(second), 'D2 recorded: reaches workers');
  assert.doesNotMatch(second, /same ground|^- D1/m);
  const overturned = e.ok(['overturn', 'D2', '--words', 'not short', 'keep it long']);
  assert.equal(lastLine(overturned), 'D2 overturned: D3 in its place, reaches workers');
  assert.doesNotMatch(overturned, /same ground|^- D1/m);
}));

test('answer ends with the line that names the question it answered and the answer given, the option\'s text included, and what it recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['ask', 'which size?', '--context', 'the size of the list', '--option', 'large => the list is long', '--option', 'small => the list is short', '--recommend', '1', '--because', 'it reads better', '--nothing-waits']);
  assert.equal(lastLine(e.ok(['answer', 'Q1', 'large', '--words', 'large'])), 'Q1 answered: “large” · recorded as D1');
  e.ok(['ask', 'which colour?', '--context', 'the colour of the page', '--option', 'blue => it is calm', '--option', 'red => it is loud', '--recommend', '1', '--because', 'it is calm', '--nothing-waits']);
  assert.equal(lastLine(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'red'])), 'Q2 answered with option 2: “red” · recorded as D2');
  e.ok(['ask', 'which shape?', '--context', 'the shape of the box', '--option', 'round => it rolls', '--option', 'square => it stacks', '--recommend', '1', '--because', 'it stacks', '--nothing-waits']);
  assert.equal(lastLine(e.ok(['answer', 'Q3', 'the square one', '--pick', '2', '--words', 'square'])), 'Q3 answered with option 2: “square” · recorded as D3');
}));

test('applying a proposed rule change ends with the line that names the decision it recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:1.0.0', '--words', 'x in 1.0.0']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--tag', 'feature:x', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['decide', 'round the total once per invoice', '--scope', 'worker', '--scope', 'tag:feature:x']);
  const proposed = e.ok(['decide', 'round the total once per line', '--scope', 'worker', '--scope', 'tag:feature:x', '--replaces', 'D1']);
  const change = /^(C\d+) proposed: replace D1/m.exec(proposed)?.[1];
  assert.ok(change, proposed);
  assert.equal(lastLine(e.ok(['change', 'apply', change, '--words', 'tak'])), 'D2 recorded: reaches workers holding tag feature:x or a tag under it · replaces D1');
}));
