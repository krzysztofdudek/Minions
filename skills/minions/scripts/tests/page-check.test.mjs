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

test('the page check waits for the note with its Undo before it takes a put-away series back', () => {
  const js = read('page-check.cjs');
  assert.match(js, /until\(async \(\) => \/\^Put away the series clients[^\n]*await undoOn\(page\)\)[^\n]*\n\s*await page\.click\('#toast-u'\);/);
});

test('the page check reads the rows of Live output and their styles in one step', () => {
  const rows = read('page-check.cjs').split('\n').find((l) => l.includes('const rows = () =>'));
  assert.match(rows, /page\.evaluate\(\(\) => \[\.\.\.document\.querySelectorAll\('#term details\.msg'\)\]/);
});

test('the touch check asks a lane to follow a swipe only where the lane has something to scroll', () => {
  assert.match(read('touch-check.cjs'), /ok\(room < 60 \|\| scrolled > 40, 'the lane followed the whole swipe: ' \+ scrolled \+ ' of ' \+ room\);/);
});
