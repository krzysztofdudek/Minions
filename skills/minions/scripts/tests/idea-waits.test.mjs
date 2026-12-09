import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const PLAIN = 'You would see it in the list of ideas before anything is done with it.';

test('an idea filed with --kind idea waits in Ideas whatever the words, the intake or a decision say; only accept takes it into Ready', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'intake', 'open', '--words', 'open it']);
  e.ok(['decide', 'every idea goes in', '--scope', 'lead', '--accepts', 'kind:idea', '--words', 'every idea goes in']);
  e.ok(['add', 'an idea with his words', '--kind', 'idea', '--plain', PLAIN, '--words', 'his sentence']);
  e.ok(['add', 'an idea under open intake and a decision', '--kind', 'idea', '--plain', PLAIN]);
  assert.deepEqual([1, 2].map((n) => e.json(['show', String(n)]).column), ['ideas', 'ideas']);
  assert.deepEqual(e.json(['board']).columns.ideas.map((c) => c.no), [1, 2]);
  e.ok(['accept', '1', '--words', 'take it']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));
