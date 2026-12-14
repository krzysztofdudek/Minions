import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, skillPart } from './helpers.mjs';

test('the skill tells the console to take in what the owner says in four open steps', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  const from = skill.indexOf('## Taking in what the owner says');
  const part = skill.slice(from, skill.indexOf('\n## ', from));
  assert.ok(part.length > 0);
  for (const step of ['**Catch.**', '**Name.**', '**Place.**', '**Read back.**']) assert.ok(part.includes(step), step);
  for (const kind of ['a task', 'a defect', 'an idea', 'a rule', 'a correction', 'a register entry', 'a question, or thinking aloud']) assert.ok(part.includes(`| ${kind} |`), kind);
  for (const cmd of ['minions list tags', 'minions list areas', 'minions list decisions', 'minions filed']) assert.ok(part.includes(cmd), cmd);
  assert.match(part, /A new tag is his decision/);
  assert.match(part, /narrowest scope that fits/);
  assert.match(part, /it waits in Ideas, whatever words come with it/);
  assert.doesNotMatch(part, /put away at once/);
  assert.match(part, /"Always" alone does not widen it/);
});

test('the console asks the owner one thing at a time, with something to look at', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  const from = skill.indexOf('## Asking the owner');
  const part = skill.slice(from, skill.indexOf('\n## ', from));
  assert.ok(part.length > 0);
  for (const sentence of [
    'A message to him holds at most one open question.',
    'Each comes with its options and the one you would take.',
    'Show, when it is about how something looks or behaves:',
    'a screenshot, a page or a running example comes with the question',
    'Results of work in the background wait until the open question is closed.',
    'Before you propose, say what exists already and from which branch you read it.',
    'A proposal beyond what he asked is filed as an idea',
    'and not argued in the conversation.',
    'Small points that can be undone you decide.',
    'Record each as your own ruling',
    'and list them to him; do not ask.',
  ]) assert.ok(part.includes(sentence), sentence);
});

test('the skill tells the console how to shape a plan with the owner: work starts on his word only, a reply reads the changes first', () => {
  const skill = skillPart('Shaping the board');
  const part = skill.slice(skill.indexOf('## Shaping a plan with him'));
  assert.ok(part.length > 0);
  assert.match(part, /cards wait as ideas or in consideration/);
  assert.match(part, /requirements are not agreed/);
  assert.match(part, /minions accept <cards> --words/);
  assert.match(part, /minions plan --changes/);
  assert.match(part, /Nothing records what he has seen, so nobody marks it for him/);
  assert.match(part, /two or three plain sentences/);
  assert.match(part, /at most one question/);
  assert.match(part, /Never retell the plan/);
  const outside = skillPart('A session that is not the console');
  assert.match(outside, /analysis session that hands a plan back to him/);
  assert.doesNotMatch(outside, /presses seen/);
});

test('the skill tells the console that a decision about a card rewrites the card on its current state, and names the move that next and dispatch offer', () => {
  const skill = skillPart('Shaping the board');
  const part = skill.slice(skill.indexOf('## Shaping a plan with him'));
  assert.match(part, /A decision about a card rewrites the card\./);
  assert.match(part, /so the card states the requirement and not the history of the analysis/);
  assert.match(part, /Do not append the decision below the old text\./);
  assert.match(part, /`minions next` offers the rewrite/);
  assert.match(part, /`minions dispatch` names it before a worker starts/);
  assert.match(part, /`minions edit <card> --doc <file>`/);
});

test('the skill is a core under 24,000 bytes that names each of its parts with when to open it, and no section is lost between them', () => {
  const dir = path.join(path.dirname(SCRIPT), '..');
  const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  const body = skill.slice(skill.indexOf('\n---\n', 4) + 5);
  assert.ok(Buffer.byteLength(body) < 24000, `the core's body is ${Buffer.byteLength(body)} bytes`);
  const from = skill.indexOf('## The parts of this skill');
  const table = skill.slice(from, skill.indexOf('\n## ', from));
  const named = [...table.matchAll(/^\| \[([^\]]+)\]\(<references\/([^>]+)\.md>\) \| (.+) \|$/gm)];
  const files = fs.readdirSync(path.join(dir, 'references')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
  assert.deepEqual(named.map((m) => m[2]).sort(), files);
  for (const [, title, file, when] of named) {
    assert.equal(title, file);
    assert.ok(when.length > 20, file);
    assert.ok(skillPart(file).startsWith(`# Minions: ${file}\n`), file);
  }
  assert.match(table, /Open a part before you act in its area/);
  const headings = (text) => [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const all = [...headings(skill), ...files.flatMap((f) => headings(skillPart(f)))];
  for (const section of ['The model', 'First moves', 'Taking in what the owner says', 'Asking the owner', 'Shaping the board with the owner', 'Shaping a plan with him', 'Cutting a release', 'Driving by hand', 'What to start', 'Leaving it to the engine', 'Another board on another machine', 'A session that is not the console', 'What never bends', 'The commands']) {
    assert.equal(all.filter((h) => h === section).length, 1, section);
  }
  for (const kept of ['The model', 'First moves', 'Taking in what the owner says', 'Asking the owner', 'What never bends']) assert.ok(headings(skill).includes(kept), kept);
  for (const text of [skill, ...files.map(skillPart)]) {
    for (const [, target] of text.matchAll(/\]\(<([^>]+\.md)(?:#[^>]*)?>\)/g)) {
      const base = text === skill ? dir : path.join(dir, 'references');
      assert.ok(fs.existsSync(path.join(base, target)), target);
    }
  }
});

test('one section of the agent text holds the order from an idea to work and the two tenses', () => {
  const part = skillPart('Keeping the requirements');
  const from = part.indexOf('## From an idea to work');
  assert.ok(from > 0);
  const section = part.slice(from, part.indexOf('\n## ', from + 1));
  const steps = [...section.matchAll(/^\d\. \*\*([^*]+)\*\*/gm)].map((m) => m[1]);
  assert.deepEqual(steps, ['An idea.', 'A requirement or a change.', 'Its account.', 'One yes.', 'Work.', 'The landing.']);
  assert.match(section, /An idea is never in Ready and nobody works it\./);
  assert.match(section, /\*\*Two tenses\.\*\* Each requirement has a text in force, which says what the product does today, and changes on their way, which say what is being changed\./);
  assert.match(section, /restores a text in force .* or builds a change on its way/);
});
