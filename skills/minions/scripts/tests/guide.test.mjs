import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT } from './helpers.mjs';

test("the guide's table of commands names the pr and land commands", () => {
  const guide = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', '..', '..', 'docs', 'guide.md'), 'utf8');
  const table = guide.split('\n## The commands\n')[1].split('\n## ')[0].split('\n').filter((l) => l.startsWith('|')).join('\n');
  for (const command of ['`minions pr <batch> <address>`', '`minions land <batch>`']) assert.ok(table.includes(command), command);
});
