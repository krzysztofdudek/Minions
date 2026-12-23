import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const PLAIN = 'You would see it in the list of ideas before anything is done with it.';

test('an idea filed with --kind idea waits in Ideas whatever the words, the intake or a decision say; only accept takes it into Ready', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'intake', 'open', '--words', 'open it']);
  e.ok(['decide', 'every idea goes in', '--scope', 'lead', '--accepts', 'kind:idea', '--words', 'every idea goes in']);
  const idea = (title, ...flags) => Number(e.ok(['add', title, '--kind', 'idea', '--result', 'record', '--plain', PLAIN, ...flags]).match(/^(\d+) /m)[1]);
  const worded = idea('an idea with his words', '--words', 'his sentence');
  const open = idea('an idea under open intake and a decision');
  assert.deepEqual([worded, open].map((n) => e.thing(n).column), ['ideas', 'ideas']);
  assert.deepEqual(e.json(['board']).columns.ideas.map((c) => c.no), [worded, open]);
  e.ok(['accept', String(worded), '--words', 'take it']);
  assert.equal(e.thing(worded).column, 'ready');
  assert.equal(e.thing(open).column, 'ideas');
}));
