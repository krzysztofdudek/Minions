import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT } from './helpers.mjs';

test('the skill tells the console how to take in what the owner says, in six steps', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  const part = skill.slice(skill.indexOf('## Taking in what the owner says'), skill.indexOf('## Shaping the board with the owner'));
  assert.ok(part.length > 0);
  assert.equal((part.match(/^\d\. \*\*/gm) ?? []).length, 6);
  for (const phrase of ['Name what it is', 'Look at what exists', 'Propose the place', 'Ask only where the choice is his', 'Read back what you filed', 'Keep the board tidy']) assert.ok(part.includes(phrase), phrase);
  for (const cmd of ['minions list series', 'minions list areas', 'minions list decisions']) assert.ok(part.includes(cmd), cmd);
});
