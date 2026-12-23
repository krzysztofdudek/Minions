import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// the keeper, and the board it folds
const KEEPER = 'lib/store.mjs';
const BOARD = 'lib/state.mjs';

const RULES = [
  { what: 'reads the entries of the record', allowed: [KEEPER], pattern: /\b(readEvents|followRecord)\b/ },
  { what: 'folds entries into a board', allowed: [KEEPER, BOARD], pattern: /import\s*\{[^}]*\bfold\b[^}]*\}\s*from/ },
  { what: 'walks the past entries of a board', allowed: [BOARD], pattern: /\b(b|nb|board|board\(\))\??\.(events|byId)\b/ },
  { what: 'names the files of the entries', allowed: [KEEPER], pattern: /(join|resolve|readdirSync|watch)\([^\n]*['"]events['"]/ },
];

const sources = () => ['minions.mjs', ...fs.readdirSync(path.join(CODE, 'lib'), { recursive: true }).map((f) => `lib/${f.split(path.sep).join('/')}`)].filter((f) => f.endsWith('.mjs'));

test('only the module that keeps the record opens its files or walks its past entries', () => {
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
