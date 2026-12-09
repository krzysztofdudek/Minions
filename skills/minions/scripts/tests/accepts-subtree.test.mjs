import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';

const column = (e, no) => e.json(['list', 'cards']).cards.find((c) => c.no === no).column;

test('a rule that lets cards into Ready by a tag lets in the cards of every tag under it, as a tag always means its subtree', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'the template belongs to x']);
  e.ok(['decide', 'ideas of this release start', '--scope', 'once', '--accepts', 'tag:release:2.2.0', '--words', 'w']);
  e.ok(['add', 'under it', '--plain', PLAIN, '--c', '[see] ok', '--tag', 'feature:x']);
  e.ok(['add', 'two levels under it', '--plain', PLAIN, '--c', '[see] ok', '--tag', 'ecom-template:1.0.0']);
  e.ok(['add', 'an idea under it', '--kind', 'idea', '--plain', PLAIN, '--c', '[see] ok', '--tag', 'feature:x']);
  e.ok(['tag', 'feature:y', '--parent', 'release:3.0.0', '--words', 'w']);
  e.ok(['add', 'elsewhere', '--plain', PLAIN, '--c', '[see] ok', '--tag', 'feature:y']);
  assert.equal(column(e, 1), 'ready');
  assert.equal(column(e, 2), 'ready');
  assert.equal(column(e, 3), 'ideas');
  assert.equal(column(e, 4), 'ideas');
}));
