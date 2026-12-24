import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const firstLine = (out) => out.split('\n')[0];

test('decide and overturn open with the line that names the decision they recorded, and print the other decisions in force over the same ground below it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.equal(firstLine(e.ok(['decide', 'workers write tests first', '--scope', 'worker', '--words', 'his word'])), 'D1 recorded: reaches workers');
  const second = e.ok(['decide', 'keep it short', '--scope', 'worker', '--words', 'his word']);
  assert.equal(firstLine(second), 'D2 recorded: reaches workers');
  assert.match(second, /^in force over the same ground:\n- D1 \(owner: "his word"\): workers write tests first$/m);
  const overturned = e.ok(['overturn', 'D2', '--words', 'not short', 'keep it long']);
  assert.equal(firstLine(overturned), 'D2 overturned: D3 in its place, reaches workers');
  assert.match(overturned, /^in force over the same ground:\n- D1 \(owner: "his word"\): workers write tests first$/m);
}));

test('answer opens with the line that names the question it answered and the answer given, the option\'s text included, and what it recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['ask', '--scope', 'once', 'which size?', '--context', 'the size of the list', '--option', 'large => the list is long', '--option', 'small => the list is short', '--recommend', '1', '--because', 'it reads better', '--nothing-waits']);
  assert.equal(firstLine(e.ok(['answer', 'Q1', 'large', '--read', 'rule', '--words', 'large'])), 'Q1 answered: “large” · recorded as D1');
  e.ok(['ask', '--scope', 'once', 'which colour?', '--context', 'the colour of the page', '--option', 'blue => it is calm', '--option', 'red => it is loud', '--recommend', '1', '--because', 'it is calm', '--nothing-waits']);
  assert.equal(firstLine(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'red'])), 'Q2 answered with option 2: “red” · recorded as D2');
  e.ok(['ask', '--scope', 'once', 'which shape?', '--context', 'the shape of the box', '--option', 'round => it rolls', '--option', 'square => it stacks', '--recommend', '1', '--because', 'it stacks', '--nothing-waits']);
  assert.equal(firstLine(e.ok(['answer', 'Q3', 'the square one', '--pick', '2', '--words', 'square'])), 'Q3 answered with option 2: “square” · recorded as D3');
}));
