import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, oneLocalDay } from '../board.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'minions');
const PROMPT = /^You are a Minions worker\. Go to .+ and run: .+ brief B1(?: --root .+)?\. Do what it prints\. End with the one line the tool gives you\.$/m;

test('dispatch prints the prompt that raises a separate worker for a card on a code repository', oneLocalDay(withEnv({}, (e) => {
  e.board('code');
  const change = e.card('change', '[see] ok', ['--words', 'w']);
  const out = e.ok(['dispatch', String(change)]);
  assert.match(out, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.match(out, PROMPT);
})));

test('dispatch --here on a code repository prints the same prompt for a separate worker, so the work happens in the checkout and the console carries no card', oneLocalDay(withEnv({}, (e) => {
  e.board('code');
  const change = e.card('change', '[see] ok', ['--words', 'w']);
  const out = e.ok(['dispatch', String(change), '--here']);
  assert.match(out, new RegExp(`^B1 open: cards ${change} · worker w1 · `, 'm'));
  assert.match(out, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.match(out, PROMPT);
})));

test('dispatch --here on a board in a plain folder prints the prompt for a separate worker, which works in that folder', oneLocalDay(withEnv({ git: false }, (e) => {
  e.board('notes');
  const note = e.matter('write what we found', ['--c', '[see] the note says what we found', '--words', 'w']);
  const out = e.ok(['dispatch', String(note), '--here']);
  assert.match(out, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.match(out, PROMPT);
})));

const CARRY = [
  /Work you do yourself/,
  /work and commit there/,
  /or the console for a batch it opened/,
  /where the console works/,
  /\b(?:you|the console|the session|whoever leads the board) (?:carry|carries|work|works|do|does) (?:the|a|this|its own|it|them) (?:card|cards|batch|batches|work)\b/,
  /\b(?:carry|carries|work|works|do|does) (?:the|this|its) (?:card|cards|batch|batches|work) itself\b/,
];

test('no part of the skill, the guide, the specification or the tool tells whoever leads the board to carry a card', () => {
  const folders = [path.join(SKILL_DIR, 'references'), path.join(ROOT, 'docs', 'Specification'), path.join(SKILL_DIR, 'scripts', 'lib')];
  const files = [path.join(SKILL_DIR, 'SKILL.md'), path.join(ROOT, 'docs', 'guide.md'), ...folders.flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()))];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const phrase of CARRY) assert.doesNotMatch(text, phrase, `${path.relative(ROOT, file)}: ${phrase}`);
  }
});

test('the skill holds one table that says what the engine, whoever leads the board and a worker do with the engine on and with it off', () => {
  const skill = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  assert.equal(skill.match(/^\| Duty \| Engine on \| Engine off \|$/gm)?.length, 1);
  const who = skill.slice(skill.indexOf('\n## Who is who\n'), skill.indexOf('\n## First moves\n'));
  const rows = who.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Duty |'));
  for (const duty of ['Hands out work', 'Carries a card', 'Judges a batch', 'Sends landed work to CI', 'Shapes the work with the owner']) {
    assert.ok(rows.some((row) => row.startsWith(`| ${duty}`)), duty);
  }
  assert.match(who, /^\| Carries a card \| a worker, raised by the engine \| a worker, raised by the console /m);
  assert.match(who, /The console never carries a card itself, not even with `dispatch --here`: a worker does\./);
});
