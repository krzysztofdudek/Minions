import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const column = (e, no) => e.json(['list', 'cards']).cards.find((c) => c.no === no).column;

test('a rule that lets cards into Ready by a tag lets in the cards of every tag under it, as a tag always means its subtree', withEnv({}, (e) => {
  e.board('g');
  const one = e.leaf('under it');
  const two = e.leaf('two levels under it');
  const three = e.leaf('an idea under it');
  const four = e.leaf('elsewhere');
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'the template belongs to x']);
  e.ok(['decide', 'ideas of this release start', '--scope', 'once', '--accepts', 'tag:release:2.2.0', '--words', 'w']);
  const file = (leaf, flags) => Number(e.ok(['add', '--under', `${leaf}.1`, '--by', 'w9', ...flags]).match(/^(\d+) /m)[1]);
  const under = file(one, ['--tag', 'feature:x']);
  const deeper = file(two, ['--tag', 'ecom-template:1.0.0']);
  const idea = file(three, ['--kind', 'idea', '--tag', 'feature:x']);
  e.ok(['tag', 'feature:y', '--parent', 'release:3.0.0', '--words', 'w']);
  const elsewhere = file(four, ['--tag', 'feature:y']);
  assert.equal(column(e, under), 'ready');
  assert.equal(column(e, deeper), 'ready');
  assert.equal(column(e, idea), 'ideas');
  assert.equal(column(e, elsewhere), 'ideas');
}));
