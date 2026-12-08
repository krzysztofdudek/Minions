import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT } from './helpers.mjs';
import { isOwnerOnlyKey } from '../lib/config.mjs';

const ROOT = path.join(path.dirname(SCRIPT), '..', '..', '..');
const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
const spec = fs.readFileSync(path.join(ROOT, 'docs', 'Specification', '04 Configuration.md'), 'utf8');
const commands = fs.readFileSync(path.join(ROOT, 'docs', 'Specification', '07 Commands.md'), 'utf8');

test('the skill opens with the model: one glossary before the first moves, with the kinds, the states and the words the tool uses', () => {
  assert.equal(skill.indexOf('\n## '), skill.indexOf('\n## The model\n'));
  const model = skill.slice(skill.indexOf('\n## The model\n'), skill.indexOf('\n## First moves\n'));
  assert.ok(model.length > 0);
  for (const term of ['**Kind.**', '**Class and difficulty.**', '**Tag.**', '**Area.**', '**Reference.**', '**State.**', '**Put away.**', '**Decision and rule.**', '**Check and probe.**', '**Batch.**', '**Engine.**', '**Console and lead.**', '**Question.**', "**The owner's words.**"]) assert.ok(model.includes(term), term);
  for (const state of ['`ideas`', '`considering`', '`ready`', '`owner`', '`doing`', '`checking`', '`done`', '`agreed`', '`delivered`', '`put away`', '`dropped`']) assert.ok(model.includes(state), state);
  for (const kind of ['`task`', '`defect`', '`idea`', '`requirement`']) assert.ok(model.includes(kind), kind);
});

test('the release sequence runs in order: list the release, work, gate, release, close, take it off the list; the lead is named', () => {
  const release = skill.slice(skill.indexOf('## Cutting a release'), skill.indexOf('## Driving by hand'));
  let at = -1;
  for (const step of ['**List the release.**', '**Work.**', '**Gate.**', '**Release.**', '**Close the tag.**', '**Take it off the list.**']) {
    const i = release.indexOf(step);
    assert.ok(i > at, step);
    at = i;
  }
  assert.match(release, /Who leads: the engine's lead, while the engine runs with a `lead` runner; otherwise the console\./);
});

test('the command table names every command a console uses, consider, pick, narrow, later, rules, plan, filed and engine included', () => {
  const table = skill.slice(skill.indexOf('| To | Run |'), skill.indexOf('`minions help <command>`'));
  for (const command of ['next', 'show', 'list', 'plan', 'rules', 'filed', 'owner', 'later', 'add', 'edit', 'accept', 'consider', 'mark', 'drop', 'defer', 'reopen', 'tag', 'probe', 'pick', 'decide', 'narrow', 'overturn', 'ask', 'answer', 'dispatch', 'run', 'done', 'land', 'pr', 'revert', 'takeover', 'cancel', 'send', 'take', 'review', 'verdict', 'see', 'tick', 'return', 'confirm', 'owed', 'duties', 'duty', 'engine', 'serve', 'hub', 'sync', 'fine', 'stop', 'gate', 'changelog', 'release', 'init', 'set', 'mode', 'config', 'runner', 'doctor', 'close']) {
    assert.ok(table.includes(`\`${command}`), command);
  }
});

test('the list of what never bends names the six free settings, the same six as the spec, and the code frees exactly those', () => {
  const six = ['wip', 'batch.max', 'stale', 'pr.open', 'pr.visit', 'pr.visit.max'];
  const bends = skill.slice(skill.indexOf('## What never bends'), skill.indexOf('## The commands'));
  assert.ok(bends.includes('every setting except'), 'every setting except');
  for (const key of six) assert.ok(bends.includes(`\`${key}\``), key);
  const line = spec.split('\n').find((l) => l.startsWith('- every configuration key except '));
  assert.ok(line, 'the spec names the free settings');
  for (const key of six) {
    assert.ok(line.includes(`\`${key}\``), key);
    assert.equal(isOwnerOnlyKey(key), false, key);
  }
  assert.equal(isOwnerOnlyKey('mode'), true);
});

test('the spec says there is no default scope, and that a decision without one is refused, with the owner\'s words too', () => {
  assert.match(commands, /There is no default scope\./);
  assert.match(commands, /A decision without `--scope` is refused, whether it comes with the owner's words or without them/);
  assert.doesNotMatch(commands, /the owner's default\)/);
});
