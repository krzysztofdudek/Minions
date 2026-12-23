import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, wtOf } from '../board.mjs';

function board(e) {
  e.board('g');
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--result', 'record', '--plain', 'You would see it sooner.']);
  e.matter('a ready card');
  e.matter('another ready card');
}

test('no card can be moved to considering, and the column is gone from next, show, the board', withEnv({ git: false }, async (e) => {
  board(e);
  let r;
  assert.equal(e.wrote(() => { r = e.run(['consider', '1', '--note', 'worth a look']); }), false);
  assert.notEqual(r.code, 0);
  assert.match(e.ok(['next']), /^cards: 1 ideas · 2 ready /m);
  for (const args of [['next'], ['show', '1'], ['show', '2'], ['list', 'cards'], ['help', 'kinds']]) assert.doesNotMatch(e.ok(args), /consider/i, args.join(' '));
}));

test('an idea stays in ideas while a card that came from it is in work', withEnv({}, (e) => {
  e.board('g');
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--result', 'record', '--plain', 'You would see it sooner.']);
  const analysis = e.matter('analyse the item', ['--from', '1', '--c', '[see] analysed', '--words', 'analyse it']);
  const wt = wtOf(e.ok(['dispatch', String(analysis)]));
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.doesNotMatch(e.ok(['show', '1']), /consider/i);
  assert.deepEqual(e.state().columns.ideas.map((c) => c.no), [1]);
  git(wt, 'commit', '-q', '--allow-empty', '-m', `${analysis}: analysis`);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [analysis]: { state: 'done', doc: 'analysed' } } }) });
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));
