import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

test('add, accept and list cards print the class of each card and say when it is the default', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.ok(['add', 'plain']), /^1 ideas .* · class standard \(default\)$/m);
  assert.match(e.ok(['add', 'said', '--class', 'standard']), /^2 ideas .* · class standard$/m);
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify([{ title: 'risky', class: 'critical' }, { title: 'quiet' }]));
  const added = e.ok(['add', '--file', file]);
  assert.match(added, /^3 ideas .* · class critical$/m);
  assert.match(added, /^4 ideas .* · class standard \(default\)$/m);
  assert.match(e.ok(['accept', 'all', '--words', 'ok']), /^accepted 1 2 3 4: ready · class standard \(default\): 1 4 · class standard: 2 · class critical: 3$/m);
  const list = e.ok(['list', 'cards']);
  assert.match(list, /^1 · plain {3}\[standard \(default\)\] · ready$/m);
  assert.match(list, /^2 · said {3}\[standard\] · ready$/m);
  assert.match(list, /^3 · risky {3}\[critical\] · ready$/m);
  e.ok(['edit', '4', '--class', 'critical']);
  assert.match(e.ok(['list', 'cards']), /^4 · quiet {3}\[critical\] · ready$/m);
}));
