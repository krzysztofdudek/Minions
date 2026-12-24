import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const setup = (e) => e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

const column = (e, card) => e.json(['show', String(card)]).column;

test('a probe added to a card whose result was recorded is refused, and the card is done without one', withEnv({}, (e) => {
  setup(e);
  const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow' } } }) });
  const late = e.run(['probe', '1', has('never.txt')]);
  assert.equal(late.code, 1);
  assert.match(late.err, /card 1's result was recorded, not merged: no run could ever count for a probe added now/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  e.ok(['see', '1', '--note', 'read it', '--by', 'tester']);
  assert.equal(column(e, 1), 'done');
}));
