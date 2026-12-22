import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const setup = (e) => e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

const column = (e, card) => e.json(['show', String(card)]).column;

test('a probe added to a card whose result was recorded is refused, and one an older record holds never keeps the card from done', withEnv({}, (e) => {
  setup(e);
  const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow' } } }) });
  const late = e.run(['probe', '1', has('never.txt')]);
  assert.equal(late.code, 1);
  assert.match(late.err, /card 1's result was recorded, not merged: no run could ever count for a probe added now/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const dir = path.join(e.dir, '.minions', 'events');
  const file = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()[0];
  const writer = path.basename(file, '.jsonl');
  const last = e.events().filter((x) => x.id.startsWith(`${writer}.`)).at(-1);
  fs.appendFileSync(path.join(dir, file), JSON.stringify({ id: `${writer}.${last.n + 1}`, n: last.n + 1, at: '2026-12-01T10:00:00Z', by: 'lead', do: 'probe.add', no: 1, card: e.events().find((x) => x.do === 'card.add').id, cmd: has('never.txt'), files: [] }) + '\n');
  e.ok(['see', '1', '--note', 'read it', '--by', 'tester']);
  assert.equal(column(e, 1), 'done');
}));
