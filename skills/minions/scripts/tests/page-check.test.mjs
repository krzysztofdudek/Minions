import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => fs.readFileSync(fileURLToPath(new URL(`../../../../scripts/${p}`, import.meta.url)), 'utf8');

test('the page check creates a board log before it starts the board and reads the log', () => {
  const sh = read('page-check.sh').split('\n');
  const reads = sh.filter((l) => /sed -n .* "\$log"/.test(l));
  assert.ok(reads.length > 0);
  const made = sh.findIndex((l) => l.trim() === ': > "$log"');
  const started = sh.findIndex((l) => /> "\$log" 2>&1 &$/.test(l));
  assert.ok(made >= 0 && started > made, 'the shell opens a background redirect in the child, so the parent can read the file first');
});
