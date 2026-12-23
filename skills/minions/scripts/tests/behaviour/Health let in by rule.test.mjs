import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };

test('health counts the cards let into work without the owner\'s accept, split by the rule that let each in', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const leaf = e.leaf('the product works', ['[owner] the product works', '[owner] the product opens', '[owner] the product closes']);
  e.ok(['decide', 'cards in area b go in by themselves', '--scope', 'area:b', '--accepts', 'area:b', '--words', 'go']);
  const filed = (args, opts) => Number(e.ok(['add', ...args], opts).match(/^(\d+) /m)[1]);
  const cards = [
    filed(['--under', `${leaf}.1`, '--area', 'a'], LEAD),
    filed(['--under', `${leaf}.2`, '--area', 'b'], { env: { MINIONS_BY: 'w9' } }),
    filed(['--under', `${leaf}.3`, '--area', 'c', '--words', 'go']),
  ];
  for (const no of cards) e.ok(['dispatch', String(no)]);
  for (const no of cards) assert.equal(e.json(['show', String(no)]).column, 'doing');
  assert.equal(e.ok(['health', 'let_in']).split('\n')[0], 'cards let in without the owner: 2 (under 1, decision 1)');
}));
