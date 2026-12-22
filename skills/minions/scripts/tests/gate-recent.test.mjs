import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

test('the settings of standing probes are gone: config lists none of them, and setting one is refused with its reason', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  const config = e.json(['config']);
  for (const key of ['probes.recent', 'probes.when', 'land.probes']) {
    assert.equal(key in config, false, key);
    assert.doesNotMatch(e.ok(['config']), new RegExp(`^${key.replace('.', '\\.')} =`, 'm'), key);
    const refused = e.run(['set', key, key === 'land.probes' ? 'all' : '7', '--words', 'w']);
    assert.equal(refused.code, 1, key);
    assert.match(refused.all, new RegExp(`${key.replace('.', '\\.')} is not a setting any more: a probe proves only its own card`), key);
  }
  assert.equal(e.events().filter((x) => x.do === 'config' && /^(probes\.(recent|when)|land\.probes)$/.test(x.key)).length, 0);
}));

test('a probe of a card is listed with its card and nothing more: once its card is done it stands guard over nothing, and a requirement takes none', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.run(['probe', '1', has('missing.txt')]).err, /a command kept in the board's record proves no criterion of requirement 1/);
  e.ok(['probe', '2', has('missing.txt')]);
  const list = e.ok(['list', 'probes']);
  assert.match(list, /^P1 card 2 · last /m);
  assert.doesNotMatch(list, /standing/);
  const json = e.json(['list', 'probes']);
  assert.equal('standing' in json.probes[0], false);
  assert.equal(json.summary, undefined);
}));
