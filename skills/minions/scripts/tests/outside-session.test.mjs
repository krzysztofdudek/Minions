import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, skillPart, withEnv } from './helpers.mjs';

const PART = '## A session that is not the console';
const secondLine = (e, env = {}, cwd = e.dir) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd }), env })).hookSpecificOutput.additionalContext.split('\n').find((l) => l.startsWith('You are'));

test('the session start tells a session with a name of its own that it is not the console, and names the part to read', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const env of [{}, { MINIONS_BY: 'lead' }, { MINIONS_BY: 'console' }, { MINIONS_BY: ' ' }]) assert.match(secondLine(e, env), /^You are this board's console:/, JSON.stringify(env));
  const line = secondLine(e, { MINIONS_BY: 'jira-pass' });
  assert.match(line, /^You are not this board's console: this session is jira-pass\./);
  assert.ok(line.includes(`"${PART.slice(3)}"`), line);
  assert.match(line, /docs\/guide\.md/);
  assert.match(line, /The moves below are the console's: make none of them\./);
}));

test('the session start does not send a worker of the board to the part for the owner\'s sessions', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'x', '--c', '[see] y', '--words', 'w']);
  e.ok(['dispatch', '1', '--worker', 'w-one']);
  const batch = e.events().find((x) => x.do === 'batch.open');
  const expected = "You are not this board's console: you work on it as w-one. Follow only your brief.";
  assert.equal(secondLine(e, { MINIONS_BY: 'w-one' }), expected);
  assert.equal(secondLine(e, {}, batch.worktree), expected);
}));

test('the skill and the guide have the part, with the example that lets cards in and takes it back', () => {
  const skillDir = path.join(path.dirname(SCRIPT), '..');
  for (const file of [path.join(skillDir, 'references', `${PART.slice(3)}.md`), path.join(skillDir, '..', '..', 'docs', 'guide.md')]) {
    const text = fs.readFileSync(file, 'utf8');
    const start = text.indexOf(`\n${PART}\n`);
    assert.ok(start >= 0, file);
    const next = text.indexOf('\n## ', start + 4);
    const part = text.slice(start + 1, next < 0 ? text.length : next);
    for (const said of ['MINIONS_BY', '--by', 'minions filed --ref', 'minions show ref', '--once', '--from', '--related', '--doc', 'minions decide', '--to outside', 'minions duties', 'minions duty done', 'without your words', "without the owner's words"]) {
      if (said === 'without your words' && file.includes('references')) continue;
      if (said === "without the owner's words" && !file.includes('references')) continue;
      assert.ok(part.includes(said), `${path.basename(file)}: ${said}`);
    }
  }
});

test('the worked example of the part runs as it is written', withEnv({}, (e) => {
  const skill = skillPart(PART.slice(3));
  const guide = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', '..', '..', 'docs', 'guide.md'), 'utf8');
  const argv = (line) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(1);
  const blocks = (text) => [...text.matchAll(/```\n(minions [^\n]+)\n([^\n]+)\n```/g)].map((m) => ({ cmd: m[1], says: m[2] })).filter((b) => /jira-pass|--replaces D1/i.test(b.cmd));
  const steps = blocks(skill);
  assert.equal(steps.length, 3);
  assert.deepEqual(blocks(guide), steps);
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop sells.', '--words', 'go']);
  e.ok(['add', 'totals add up', '--kind', 'requirement', '--from', '1', '--plain', 'A total adds up.', '--c', '[see] totals add up', '--words', 'go']);
  e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'an order goes through', '--ref', 'jira:ABC-12', '--by', 'jira-pass']);
  for (const s of steps) assert.equal(e.ok(argv(s.cmd)).split('\n')[0], s.says);
  assert.match(e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'a coupon is used once', '--ref', 'jira:ABC-14', '--by', 'jira-pass']), /^5 ideas /);
  assert.match(e.ok(['show', '4']), /^ready /m);
  assert.match(e.ok(['show', '3']), /^ideas /m);
}));
