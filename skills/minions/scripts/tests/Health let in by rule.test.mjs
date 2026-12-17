import { test } from 'node:test';
import assert from 'node:assert/strict';
import { script, withEnv } from './helpers.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };

test('health counts the cards let into work without the owner\'s accept, split by the rule that let each in', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--intake', 'open', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the product works', '--kind', 'requirement', '--plain', 'The product works.', '--c', '[owner] the product works', '--words', 'go']);
  e.ok(['decide', 'cards in area b go in by themselves', '--scope', 'area:b', '--accepts', 'area:b', '--words', 'go']);
  e.ok(['add', 'a card in area a', '--kind', 'task', '--from', '1', '--c', '[see] it works', '--area', 'a', '--plain', 'The work on area a would be done.'], LEAD);
  e.ok(['add', 'a card in area b', '--kind', 'task', '--from', '1', '--c', '[see] it works', '--area', 'b', '--plain', 'The work on area b would be done.'], LEAD);
  e.ok(['add', 'a card the owner takes in', '--kind', 'task', '--from', '1', '--c', '[see] it works', '--area', 'c', '--words', 'go']);
  for (const no of ['2', '3', '4']) e.ok(['dispatch', no]);
  for (const no of ['2', '3', '4']) assert.equal(e.json(['show', no]).column, 'doing');
  assert.equal(e.ok(['health', 'let_in']).split('\n')[0], 'cards let in without the owner: 2 (open 1, decision 1)');
}));
