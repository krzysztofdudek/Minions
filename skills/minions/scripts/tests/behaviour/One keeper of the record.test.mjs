import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// the keeper, and the board it takes acts into
const KEEPER = 'lib/record/door.mjs';
const BOARD = 'lib/state.mjs';

const RULES = [
  { what: 'takes acts into a board', allowed: [KEEPER, BOARD], pattern: /import\s*\{[^}]*\bfold\b[^}]*\}\s*from/ },
  { what: 'reads or writes the files of the record', allowed: [KEEPER], pattern: /\b(gitStore|newRecord)\b/ },
  { what: 'names the folder of the record', allowed: [KEEPER, 'lib/root.mjs'], pattern: /(join|resolve|readdirSync|watch|localDir)\([^\n]*['"]record['"]/ },
];

const sources = () => ['minions.mjs', ...fs.readdirSync(path.join(CODE, 'lib'), { recursive: true }).map((f) => `lib/${f.split(path.sep).join('/')}`)].filter((f) => f.endsWith('.mjs') && !f.startsWith('lib/record/adapters/'));

test('only the module that keeps the record opens its files or takes acts into a board', () => {
  const found = [];
  for (const file of sources()) {
    const lines = fs.readFileSync(path.join(CODE, file), 'utf8').split('\n');
    for (const { what, allowed, pattern } of RULES) {
      if (allowed.includes(file)) continue;
      lines.forEach((line, i) => pattern.test(line) && found.push(`${file}:${i + 1} ${what}`));
    }
  }
  assert.deepEqual(found, []);
});
