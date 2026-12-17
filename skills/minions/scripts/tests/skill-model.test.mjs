import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, skillPart } from './helpers.mjs';
import { keyAct } from '../lib/owneracts.mjs';
import { COMMANDS } from '../lib/commands.mjs';

const ROOT = path.join(path.dirname(SCRIPT), '..', '..', '..');
const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
const spec = fs.readFileSync(path.join(ROOT, 'docs', 'Specification', '04 Configuration.md'), 'utf8');
const commands = fs.readFileSync(path.join(ROOT, 'docs', 'Specification', '07 Commands.md'), 'utf8');

test('the skill opens with the model: one glossary before the first moves, with the kinds, the states and the words the tool uses', () => {
  assert.equal(skill.indexOf('\n## '), skill.indexOf('\n## The model\n'));
  const model = skill.slice(skill.indexOf('\n## The model\n'), skill.indexOf('\n## First moves\n'));
  assert.ok(model.length > 0);
  for (const term of ['**Kind.**', '**Class and difficulty.**', '**Tag.**', '**Area.**', '**Reference.**', '**State.**', '**Put away.**', '**Decision and rule.**', '**Check and probe.**', '**Batch.**', '**Engine.**', '**Lead thread.**', '**Requirement tree.**', '**Selector.**', '**Question.**', "**The owner's words.**"]) assert.ok(model.includes(term), term);
  const roles = skill.slice(skill.indexOf('\n## Who is who\n'), skill.indexOf('\n## First moves\n'));
  for (const role of ['**owner**', '**console**', '**a session beside the board**', '**worker**', '**reviewer**', '**visit**', '**carrier**', '**someone outside**']) assert.ok(roles.includes(role), role);
  for (const state of ['`ideas`', '`ready`', '`owner`', '`doing`', '`checking`', '`done`', '`agreed`', '`delivered`', '`put away`', '`dropped`']) assert.ok(model.includes(state), state);
  for (const kind of ['`task`', '`defect`', '`idea`', '`requirement`']) assert.ok(model.includes(kind), kind);
});

test('the release sequence runs in order: list the release, work, gate, release, close, take it off the list; who runs it is named', () => {
  const release = skillPart('Cutting a release');
  let at = -1;
  for (const step of ['**List the release.**', '**Work.**', '**Gate.**', '**Release.**', '**Close the tag.**', '**Take it off the list.**']) {
    const i = release.indexOf(step);
    assert.ok(i > at, step);
    at = i;
  }
  assert.match(release, /Who runs these steps: the console, every one of them\./);
});

test('the commands part has an entry for every command the tool lists in help, with whose act it is and every flag of its usage explained', () => {
  const part = skillPart('The commands');
  const everywhere = new Set(['--root', '--record', '--by', '--json', '--words']);
  for (const [name, spec] of Object.entries(COMMANDS)) {
    if (spec.hidden) continue;
    const at = part.indexOf(`\n#### \`${name}\`\n`);
    assert.ok(at >= 0, name);
    const next = part.indexOf('\n#### ', at + 1);
    const entry = part.slice(at, next < 0 ? undefined : next);
    assert.match(entry.split('\n')[3], /^(Anyone|Console|His words|Worker|Reviewer|Lead|The visit|The platform|Raised agent|Any agent|Whoever|Anyone but)/, `${name}: says whose act it is`);
    for (const flag of new Set(spec.usage.match(/--[a-z][a-z-]*/g) ?? [])) {
      if (!everywhere.has(flag)) assert.ok(entry.includes(`\`${flag}`), `${name} ${flag}`);
    }
  }
});

test('the settings part names every setting the specification lists, and says which keys are free of the owner\'s words', () => {
  const part = skillPart('The settings');
  const table = spec.slice(spec.indexOf('| Key | Default | Meaning |'), spec.indexOf('### 4.1'));
  const keys = [...table.matchAll(/^\| ([^|]+) \|/gm)].flatMap((m) => [...m[1].matchAll(/`([^`]+)`/g)].map((k) => k[1]));
  assert.ok(keys.length > 50);
  for (const key of [...keys, 'runner.<role>.stop', 'runner.<role>.settle']) assert.ok(part.includes(`\`${key}\``), key);
  const intro = part.slice(0, part.indexOf('\n### '));
  for (const key of ['wip', 'batch.max', 'stale', 'pr.open', 'pr.visit', 'pr.visit.max']) assert.ok(intro.includes(`\`${key}\``), key);
});

test('what never bends sends the free settings to the settings part, which names the same ones as the spec, and the code frees exactly those; his keys are his, every other one belongs to the console', () => {
  const free = ['wip', 'batch.max', 'stale', 'pr.open', 'pr.visit', 'pr.visit.max', 'product'];
  const bends = skill.slice(skill.indexOf('## What never bends'));
  assert.match(bends, /every setting except his and the free ones The settings names/i);
  const intro = skillPart('The settings').slice(0, skillPart('The settings').indexOf('\n### '));
  for (const key of free) assert.ok(intro.includes(`\`${key}\``), key);
  const line = spec.split('\n').find((l) => l.startsWith('The free keys '));
  assert.ok(line, 'the spec names the free settings');
  for (const key of free) {
    assert.ok(line.includes(`\`${key}\``), key);
    assert.equal(keyAct(key), 'free', key);
  }
  assert.equal(keyAct('mode'), 'console');
  assert.equal(keyAct('sync.push'), 'owner');
});

test('the spec says there is no default scope, and that a decision without one is refused, with the owner\'s words too', () => {
  assert.match(commands, /There is no default scope\./);
  assert.match(commands, /A decision without `--scope` is refused, whether it comes with the owner's words or without them/);
  assert.doesNotMatch(commands, /the owner's default\)/);
});

test('the console is told to pick a card again before it dispatches it when the guidance it reads gives a later day for its data than the pick records', () => {
  const part = skillPart('Driving by hand');
  const step = part.split('\n').find((line) => line.startsWith("**Before you dispatch, check the pick's day.**"));
  assert.ok(step, 'the step to check the pick is in the console part');
  assert.match(step, /When the guidance you read now gives a later day for its data, pick again with `minions pick` before you dispatch/);
  assert.match(step, /the board records the change/);
});
