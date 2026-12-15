import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, beforeTracing } from './helpers.mjs';

test('add, accept and list cards print the class of each card and say when it is the default', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const plain = e.ok(['add', '--plain', 'The owner would lose time.', 'plain']);
  assert.match(plain, /^1 ideas, held: /m);
  assert.match(plain, /^class standard \(default\): 1$/m);
  const said = e.ok(['add', '--plain', 'The owner would lose time.', 'said', '--class', 'standard']);
  assert.match(said, /^2 ideas, held: /m);
  assert.match(said, /^class standard: 2$/m);
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify([{ plain: 'The owner would lose time.', title: 'risky', class: 'critical' }, { plain: 'The owner would lose time.', title: 'quiet' }]));
  const added = e.ok(['add', '--file', file]);
  assert.match(added, /^class critical: 3 · class standard \(default\): 4$/m);
  beforeTracing(e);
  assert.match(e.ok(['accept', 'all', '--words', 'ok']), /^accepted 1 2 3 4: ready · class standard \(default\): 1 4 · class standard: 2 · class critical: 3$/m);
  const list = e.ok(['list', 'cards']);
  assert.match(list, /^1 · plain {3}\[standard \(default\)\] · ready$/m);
  assert.match(list, /^2 · said {3}\[standard\] · ready$/m);
  assert.match(list, /^3 · risky {3}\[critical\] · ready$/m);
  e.ok(['edit', '4', '--class', 'critical']);
  assert.match(e.ok(['list', 'cards']), /^4 · quiet {3}\[critical\] · ready$/m);
}));
