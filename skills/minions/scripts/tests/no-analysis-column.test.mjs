import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, git, wtOf } from './helpers.mjs';
import { act } from '../lib/server.mjs';
import { engineCtx } from '../lib/engine.mjs';

const PAGES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'page');

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', 'You would see it sooner.']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'another ready card', '--c', '[see] ok', '--words', 'w']);
}

const ids = (e, ...nos) => nos.map((no) => e.events().find((x) => x.do === 'card.add' && x.no === no).id);

test('no card can be moved to considering, and the column is gone from next, show, the board and the page', withEnv({ git: false }, async (e) => {
  board(e);
  const r = e.run(['consider', '1', '--note', 'worth a look']);
  assert.notEqual(r.code, 0);
  assert.equal(e.events().filter((x) => x.do === 'card.consider').length, 0);
  assert.equal((await act(e.dir, { do: 'consider', cards: '1' })).ok, false, 'the page takes nothing into consideration');
  assert.match(e.ok(['next']), /^cards: 1 ideas · 2 ready /m);
  for (const args of [['next'], ['show', '1'], ['show', '2'], ['board'], ['list', 'cards'], ['help', 'kinds']]) assert.doesNotMatch(e.ok(args), /consider/i, args.join(' '));
  assert.deepEqual(Object.keys(e.json(['board']).columns), ['ideas', 'ready', 'doing', 'carried', 'checking', 'done', 'parked']);
  for (const page of ['index.html', 'hub.html']) assert.doesNotMatch(fs.readFileSync(path.join(PAGES, page), 'utf8'), /considering/, page);
}));

test('an older record with cards in considering loads them as ideas; a card it brought back, or accepted again, stands in Ready', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['add', 'a card brought back', '--c', '[see] ok', '--words', 'w']);
  const [idea, ready, again, back] = ids(e, 1, 2, 3, 4);
  engineCtx(e.dir, e.env()).append([
    { do: 'card.consider', by: 'lead', cards: [idea, ready, again, back], note: 'worth a look' },
    { do: 'card.consider', by: 'lead', cards: [back], back: true },
    { do: 'card.accept', by: 'owner', words: 'go on with it', cards: [again] },
  ]);
  assert.deepEqual([1, 2, 3, 4].map((no) => e.json(['show', String(no)]).column), ['ideas', 'ideas', 'ready', 'ready']);
  assert.match(e.ok(['next']), /^cards: 2 ideas · 2 ready /m);
  assert.doesNotMatch(e.ok(['show', '2']), /consider/i);
  assert.match(e.run(['dispatch', '2']).err, /card 2 waits in ideas: only accepted cards are worked/);
  assert.match(e.ok(['accept', '2', '--words', 'take it back']), /^accepted 2: ready/m);
  assert.equal(e.json(['show', '2']).column, 'ready');
}));

test('a refused dispatch names the owner\'s words only for a card that needs them: a task the console filed is accepted without them', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'You would see it sooner.']);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.match(e.run(['dispatch', '1']).err, /card 1 waits in ideas: only accepted cards are worked\ntry: minions accept 1$/m);
}));

test('an idea stays in ideas while a card that came from it is in work', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', 'You would see it sooner.']);
  e.ok(['add', 'analyse the item', '--from', '1', '--c', '[see] analysed', '--words', 'analyse it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.doesNotMatch(e.ok(['show', '1']), /consider/i);
  assert.deepEqual(e.json(['board']).columns.ideas.map((c) => c.no), [1]);
  git(wt, 'commit', '-q', '--allow-empty', '-m', '2: analysis');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));
