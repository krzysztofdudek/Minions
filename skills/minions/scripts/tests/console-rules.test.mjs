import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const numbers = (text) => [...text.matchAll(/^- D(\d+) /gm)].map((m) => Number(m[1]));

test('next and the session context print every rule in force for the console, one line each, the newest first', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (let i = 1; i <= 7; i++) e.ok(['decide', `rule ${i}\nsecond line of ${i}`, '--scope', 'lead']);
  for (const text of [e.ok(['next']), context(e)]) {
    assert.deepEqual(numbers(text), [7, 6, 5, 4, 3, 2, 1]);
    assert.match(text, /^- D7 \(lead\): rule 7 second line of 7$/m);
    assert.doesNotMatch(text, /more: .*list decisions/);
  }
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  assert.deepEqual(numbers(e.ok(['next'])), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(numbers(context(e)), [8, 7, 6, 5, 4, 3, 2, 1]);
}));

test('a session context too long for its limit leaves out the oldest rules and keeps the newest and the closing lines', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  for (let i = 2; i <= 50; i++) e.ok(['decide', `rule ${i} ${'x'.repeat(150)}`, '--scope', 'lead']);
  assert.equal(numbers(e.ok(['next'])).length, 50);
  const text = context(e);
  assert.ok(text.length <= 6000, String(text.length));
  const [boundary, ...rules] = numbers(text);
  assert.equal(boundary, 1);
  assert.ok(rules.length > 7 && rules.length < 49, String(rules.length));
  assert.deepEqual(rules, rules.map((_, i) => 50 - i));
  assert.match(text, new RegExp(`^… ${49 - rules.length} more: .*list decisions$`, 'm'));
  assert.match(text, /^The tool: /m);
}));
