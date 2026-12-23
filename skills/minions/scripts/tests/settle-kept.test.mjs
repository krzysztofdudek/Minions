import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

const runner = (e, name, code) => `${script(e, name, code)} {prompt}`;
const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);
const moves = (e) => e.json(['next']).moves;

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

test('an idea about work he commissioned raises no lead call: it waits for the session that leads the board, which next names, and the owner is not asked', withEnv({}, async (e) => {
  setup(e);
  e.older(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.older(['add', 'an idea', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['set', 'product', 'repo']);
  assert.doesNotMatch(tick(e), /L\d|lead started/);
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length], [0, 0], 'no call and no question, however many rounds pass');
  assert.deepEqual(moves(e).filter((x) => x.settle), []);
  assert.deepEqual(moves(e).filter((x) => /in Ideas wait/.test(x.text)).map((x) => [x.text, x.cmd]), [['1 card in Ideas waits for the word of the session that leads the board or the owner\'s: 2', 'minions accept 2 --note "…"']]);
  assert.match(e.ok(['show', '2']), /^held by: the session that leads the board, whose word or the owner's lets it in$/m);
  assert.deepEqual(e.owner().waiting, []);
  e.ok(['drop', '2', '--why', 'not worth doing']);
  assert.deepEqual(moves(e).filter((x) => /in Ideas wait/.test(x.text)), []);
}));
