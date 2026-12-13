import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, SCRIPT, skillPart } from './helpers.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  e.ok(['add', 'Number the invoices', '--c', '[run] green', '--plain', 'Each invoice gets its own number.', '--words', 'number them']);
  e.ok(['dispatch', '1']);
  const batch = e.json(['show', 'B1']);
  commitFile(batch.worktree, 'numbers.txt', '1\n', '1: numbers');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', 'https://forge.example/pull/7'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { cwd: batch.worktree });
  e.ok(['add', 'Send the invoice by e-mail', '--c', '[see] it arrives', '--words', 'send it']);
  e.ok(['ask', 'Which mail service sends the invoices?', '--context', 'Invoices go out by e-mail.', '--option', 'the built-in one => at once', '--option', 'the firm server => its own address', '--recommend', '2', '--because', 'customers trust it', '--blocks', '2']);
  e.ok(['add', 'The header reads like paper', '--c', '[owner] the header reads like the paper invoice', '--done', '--words', 'check the header']);
  e.ok(['ask', 'Does the header read like the paper invoice?', '--context', 'Only you can say.', '--option', 'it does => done', '--option', 'it does not => back', '--act', '1 tick 3', '--act', '2 return 3', '--recommend', '1', '--because', 'it matches', '--nothing-waits', '--card', '3']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  e.ok(['add', 'Sign the contract with the printer', '--for', 'owner', '--c', '[owner] signed', '--words', 'I sign it myself']);
}

const NAMES = [['Q1', 'question', 'Which mail service sends the invoices?'], ['3', 'tick', 'Does the header read like the paper invoice?'], ['B1', 'pull request to merge', 'Each invoice gets its own number.'], ['4', 'idea', 'The page glares at night.'], ['5', 'own task', 'Sign the contract with the printer']];

test('owner and the session start print each thing that waits on the owner with the name the page shows, and the skill says that <name>: <answer> from him is his answer', withEnv({}, (e) => {
  board(e);
  const st = e.json(['board']);
  const page = [...st.waiting.map((w) => w.name), ...st.own.map((t) => t.name)];
  assert.deepEqual(page.slice().sort(), NAMES.map((n) => n[0]).sort());
  const owner = e.ok(['owner']);
  for (const line of [
    /^\d\. Q1: Which mail service sends the invoices\? .*\n(?: {3}.*\n)* {3}he answers an agent with: Q1: 1 · Q1: 2 · Q1: <your words> · Q1: later$/m,
    /^\d\. 3 · your tick, asked as Q2: Does the header read like the paper invoice\? .*\n(?: {3}.*\n)* {3}he answers an agent with: 3: tick · 3: back <what is wrong> · 3: later$/m,
    /^\d\. 4 {3}→ .*\n {3}A new idea, not agreed yet: The page glares at night\.\n(?: {3}.*\n)* {3}he answers an agent with: 4: accept · 4: put away · 4: drop$/m,
    /^\d\. B1 {3}→ merge it on the forge.*\n {3}A pull request is ready for you to merge\. It brings: Each invoice gets its own number\.\n/m,
    /^- 5 Sign the contract with the printer .*\n {2}he answers an agent with: 5: done · 5: not mine · 5: later$/m,
  ]) assert.match(owner, line);
  const out = e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) });
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  const named = context.split('\n').find((l) => l.startsWith('what waits on the owner, by the name he answers with (<name>: <answer>): '));
  assert.ok(named, context);
  for (const [name, kind, title] of NAMES) assert.ok(named.includes(`${name} ${kind} "${title}"`), `${name} ${kind} "${title}" in\n${named}`);
  assert.match(e.ok(['next']), /^what waits on the owner, by the name he answers with/m);
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  assert.match(skill, /A message of his shaped `<name>: <answer>` is his answer to that thing\. Record it at once, with his whole message as `--words`, then say back in one line what you recorded/);
  assert.match(skillPart('Recording his answers'), /the same on the page, in `minions owner` and at the session start/);
}));
