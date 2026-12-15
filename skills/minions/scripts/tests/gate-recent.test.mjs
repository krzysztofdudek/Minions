import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

test('probes.recent is 50 landings unless the owner sets it, config shows it, and it is one or more', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  assert.equal(e.json(['config'])['probes.recent'], 50);
  assert.match(e.ok(['config']), /^probes\.recent = 50$/m);
  const refused = e.run(['set', 'probes.recent', '0', '--words', 'w']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /probes\.recent is 1 or more/);
  e.ok(['set', 'probes.recent', '7', '--words', 'w']);
  assert.match(e.ok(['config']), /^probes\.recent = 7$/m);
}));

test('a probe of a requirement delivered from its cards is not listed as standing: once its card is done it stands guard over nothing', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['probe', '1', has('missing.txt')]);
  assert.match(e.ok(['probes']), /^P1 card 1 · last /m);
  assert.equal(e.json(['probes']).probes[0].standing, false);
}));
