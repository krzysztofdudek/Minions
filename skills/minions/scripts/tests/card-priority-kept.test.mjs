import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skillPart, SCRIPT } from './helpers.mjs';

test('the skill names the priority in its model, and The commands gives add and move the flag', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  assert.match(skill, /^- \*\*Priority\.\*\* A whole number on a card not yet started: cards with one start from the smallest, before every card without one \(`move --priority`\)\./m);
  const part = skillPart('The commands');
  for (const name of ['add', 'move']) {
    const at = part.indexOf(`\n#### \`${name}\`\n`);
    const next = part.indexOf('\n#### ', at + 1);
    assert.ok(at >= 0, name);
    assert.match(part.slice(at, next), /`--priority/, name);
  }
});
