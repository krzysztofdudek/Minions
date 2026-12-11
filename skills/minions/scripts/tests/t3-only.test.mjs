import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { setup, tick, of } from './engine-kit.mjs';

// what a board that took the claude preset before it was removed still holds
const OLD_CLAUDE = 'claude -p {prompt} --model {model} --effort {effort} --permission-mode acceptEdits --allowedTools Bash,Read,Edit,Write,Glob,Grep --output-format stream-json --verbose';

test('a board whose runner starts a removed platform: the engine raises no agent, says what to run, and the board says it while it waits', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', OLD_CLAUDE, '--words', 'claude reviews']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const said = /the reviewer runner starts claude, and Minions runs agents only through T3 Code: no agent is started until the owner switches the board: \S*minions\S* runner preset t3-workflow --words "<the owner's exact words>"/;
  assert.match(tick(e), said);
  assert.equal(of(e, 'agent.start').length, 0);
  assert.equal(of(e, 'batch.open').length, 0);
  assert.equal(of(e, 'question').length, 0, 'the owner is told what to run, not asked');
  assert.match(e.json(['board']).board.engine.why, said);
  e.ok(['set', 'runner.reviewer.cmd', 'codex exec --json {prompt}', '--words', 'codex reviews']);
  assert.match(tick(e), /the reviewer runner starts codex, and Minions runs agents only through T3 Code/);
  assert.equal(of(e, 'agent.start').length, 0);
}));

test('turning the engine on is refused while a runner starts a removed platform, with the command that switches the board', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', 'cursor-agent -p {prompt} --output-format json --force --workspace {dir}', '--words', 'cursor works']);
  const r = e.run(['engine', 'on', '--words', 'drive']);
  assert.equal(r.code, 1);
  assert.match(r.all, /the worker runner starts cursor-agent, and Minions runs agents only through T3 Code: .*; the engine stays off/);
  assert.match(r.all, /runner preset t3-workflow --words/);
  assert.ok(!of(e, 'engine').some((x) => x.on));
}));
