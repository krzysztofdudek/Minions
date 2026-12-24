import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, SCRIPT, skillPart } from '../board.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('An invoicing shop', ['--words', 'go', ...e.passing(check)]);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  const numbers = e.leaf('Number the invoices', '[run] green', ['--words', 'number them']);
  e.ok(['edit', String(numbers), '--plain', 'Each invoice gets its own number.', '--words', 'number them']);
  const numbering = Number(e.ok(['add', '--under', `${numbers}.1`, '--words', 'number them']).match(/^(\d+) /m)[1]);
  e.ok(['dispatch', String(numbering)]);
  const batch = e.json(['show', 'B1']);
  commitFile(batch.worktree, 'numbers.txt', '1\n', '1: numbers');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', 'https://forge.example/pull/7'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { cwd: batch.worktree });
  const mail = e.card('Send the invoice by e-mail', '[see] it arrives', ['--words', 'send it']);
  e.ok(['ask', 'Which mail service sends the invoices?', '--context', 'Invoices go out by e-mail.', '--option', 'the built-in one => at once', '--option', 'the firm server => its own address', '--recommend', '2', '--because', 'customers trust it', '--blocks', String(mail)]);
  const header = e.matter('The header reads like paper', ['--c', '[owner] the header reads like the paper invoice', '--words', 'check the header']);
  e.ok(['done', String(header), '--note', 'drawn']);
  e.ok(['ask', 'Does the header read like the paper invoice?', '--context', 'Only you can say.', '--option', 'it does => done', '--option', 'it does not => back', '--act', `1 tick ${header}`, '--act', `2 return ${header}`, '--recommend', '1', '--because', 'it matches', '--blocks', String(header)]);
  const filed = (args) => e.ok(['add', ...args]).match(/^(\d+) /m)[1];
  const idea = filed(['A dark theme', '--kind', 'idea', '--result', 'record', '--plain', 'The page glares at night.']);
  const own = filed(['Sign the contract with the printer', '--for', 'owner', '--c', '[owner] signed', '--words', 'I sign it myself']);
  return { tick: String(header), idea, own };
}

const names = ({ tick, idea, own }) => [['Q1', 'question', 'Which mail service sends the invoices?'], [tick, 'tick', 'Does the header read like the paper invoice?'], ['B1', 'pull request to merge', 'Each invoice gets its own number.'], [idea, 'idea', 'The page glares at night.'], [own, 'own task', 'Sign the contract with the printer']];

test('owner and the session start print each thing that waits on the owner with the name the page shows, and the skill says that <name>: <answer> from him is his answer', withEnv({}, (e) => {
  const filed = board(e);
  const NAMES = names(filed);
  const { tick, idea, own } = filed;
  const st = e.state();
  const page = [...st.waiting.map((w) => w.name), ...st.own.map((t) => t.name)];
  assert.deepEqual(page.slice().sort(), NAMES.map((n) => n[0]).sort());
  const owner = e.ok(['owner']);
  for (const line of [
    /^\d\. Q1: Which mail service sends the invoices\? .*\n(?: {3}.*\n)* {3}he answers an agent with: Q1: 1 · Q1: 2 · Q1: <your words> · Q1: later$/m,
    new RegExp(String.raw`^\d\. ${tick} · your tick, asked as Q2: Does the header read like the paper invoice\? .*\n(?: {3}.*\n)* {3}he answers an agent with: ${tick}: tick · ${tick}: back <what is wrong> · ${tick}: later$`, 'm'),
    new RegExp(String.raw`^\d\. ${idea} {3}→ .*\n {3}A new idea, not agreed yet: The page glares at night\.\n(?: {3}.*\n)* {3}he answers an agent with: ${idea}: accept · ${idea}: put away · ${idea}: drop$`, 'm'),
    /^\d\. B1 {3}→ merge it on the forge.*\n {3}A pull request is ready for you to merge\. It brings: Each invoice gets its own number\.\n/m,
    new RegExp(String.raw`^\d\. ${own} Sign the contract with the printer .*\n {3}(?:.*\n {3})?he answers an agent with: ${own}: done · ${own}: not mine · ${own}: later$`, 'm'),
  ]) assert.match(owner, line);
  const out = e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) });
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  const named = context.split('\n').find((l) => l.startsWith('what waits on the owner, by the name he answers with (<name>: <answer>): '));
  assert.ok(named, context);
  for (const [name, kind, title] of NAMES) assert.ok(named.includes(`${name} ${kind} "${title}"`), `${name} ${kind} "${title}" in\n${named}`);
  assert.match(e.ok(['next']), /^what waits on the owner, by the name he answers with/m);
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  assert.match(skill, /A message of his shaped `<name>: <answer>` is his answer to that thing\. Record it at once, with his whole message as `--words`, then say back in one line what you recorded/);
  assert.match(skillPart('Recording his answers'), /the same in `minions owner` and at the session start/);
}));
