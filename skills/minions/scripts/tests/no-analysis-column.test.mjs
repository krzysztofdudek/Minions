import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, wtOf } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', 'You would see it sooner.']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'another ready card', '--c', '[see] ok', '--words', 'w']);
}

const ids = (e, ...nos) => nos.map((no) => e.events().find((x) => x.do === 'card.add' && x.no === no).id);

test('no card can be moved to considering, and the column is gone from next, show, the board', withEnv({ git: false }, async (e) => {
  board(e);
  const r = e.run(['consider', '1', '--note', 'worth a look']);
  assert.notEqual(r.code, 0);
  assert.equal(e.events().filter((x) => x.do === 'card.consider').length, 0);
  assert.match(e.ok(['next']), /^cards: 1 ideas · 2 ready /m);
  for (const args of [['next'], ['show', '1'], ['show', '2'], ['list', 'cards'], ['help', 'kinds']]) assert.doesNotMatch(e.ok(args), /consider/i, args.join(' '));
}));

test('an idea stays in ideas while a card that came from it is in work', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', 'You would see it sooner.']);
  e.ok(['add', 'analyse the item', '--from', '1', '--c', '[see] analysed', '--words', 'analyse it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.doesNotMatch(e.ok(['show', '1']), /consider/i);
  assert.deepEqual(e.state().columns.ideas.map((c) => c.no), [1]);
  git(wt, 'commit', '-q', '--allow-empty', '-m', '2: analysis');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));
