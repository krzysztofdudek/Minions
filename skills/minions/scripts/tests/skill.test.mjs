import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT } from './helpers.mjs';

test('the skill tells the console to take in what the owner says in four open steps', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  const part = skill.slice(skill.indexOf('## Taking in what the owner says'), skill.indexOf('## Shaping the board with the owner'));
  assert.ok(part.length > 0);
  for (const step of ['**Catch.**', '**Name.**', '**Place.**', '**Read back.**']) assert.ok(part.includes(step), step);
  for (const kind of ['a task', 'a defect', 'an idea', 'a rule', 'a correction', 'a register entry', 'a question, or thinking aloud']) assert.ok(part.includes(`| ${kind} |`), kind);
  for (const cmd of ['minions list series', 'minions list areas', 'minions list decisions', 'minions filed']) assert.ok(part.includes(cmd), cmd);
  assert.match(part, /A new series is his decision/);
  assert.match(part, /narrowest scope that fits/);
  assert.match(part, /put away at once so that it is not worked/);
  assert.match(part, /"Always" alone does not widen it/);
});
