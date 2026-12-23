import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo } from './helpers.mjs';
import { boardKey } from '../lib/boards.mjs';

function board(e, name) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', `${name} goal`, '--words', 'go'], { cwd: dir });
  return dir;
}

test('--related and --from link a card of another board the hub knows, and show names it by its board and its number', withEnv({ git: false }, (e) => {
  const work = board(e, 'work');
  const meetings = board(e, '2026.12.01 - Meetings app');
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'the task', '--words', 'w'], { cwd: work });
  e.ok(['add', 'an issue', '--words', 'w'], { cwd: meetings });
  e.ok(['add', 'another issue', '--words', 'w'], { cwd: meetings });

  e.ok(['edit', '1', '--related', '2026.12.01 - Meetings app#1'], { cwd: work });
  e.ok(['add', 'follows the issue', '--from', `${boardKey(meetings)}#2`, '--words', 'w'], { cwd: work });
  assert.match(e.ok(['show', '1'], { cwd: work }), /^related on another board: 2026\.12\.01 - Meetings app#1$/m);
  assert.match(e.ok(['show', '2'], { cwd: work }), /^came from another board: 2026\.12\.01 - Meetings app#2$/m);
  const events = path.join(work, '.minions', 'events');
  assert.doesNotMatch(fs.readdirSync(events).map((f) => fs.readFileSync(path.join(events, f), 'utf8')).join(''), /an issue"|another issue/);

  const unknown = e.run(['edit', '1', '--related', 'nowhere#1'], { cwd: work });
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /the hub knows no board nowhere/);
  const missing = e.run(['edit', '1', '--related', '2026.12.01 - Meetings app#9'], { cwd: work });
  assert.equal(missing.code, 1);
  assert.match(missing.err, /has no card 9/);
}));

test('edit --unrelated and --unfrom take a link to a card of another board back, with the hub or without it', withEnv({ git: false }, (e) => {
  const work = board(e, 'work');
  const meetings = board(e, '2026.12.01 - Meetings app');
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'the task', '--words', 'w'], { cwd: work });
  e.ok(['add', 'an issue', '--words', 'w'], { cwd: meetings });
  e.ok(['add', 'another issue', '--words', 'w'], { cwd: meetings });
  const links = () => e.ok(['show', '1'], { cwd: work });

  e.ok(['edit', '1', '--related', '2026.12.01 - Meetings app#1', '--from', `${boardKey(meetings)}#2`], { cwd: work });
  const wrong = e.run(['edit', '1', '--unfrom', '2026.12.01 - Meetings app#1'], { cwd: work });
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /card 1 holds no such link to 2026\.12\.01 - Meetings app#1/);

  e.ok(['edit', '1', '--unfrom', `${boardKey(meetings)}#2`], { cwd: work });
  assert.doesNotMatch(links(), /came from another board/);
  assert.match(links(), /^related on another board: 2026\.12\.01 - Meetings app#1$/m);

  e.ok(['hub', 'find', 'remove', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['edit', '1', '--unrelated', '2026.12.01 - Meetings app#1'], { cwd: work });
  assert.doesNotMatch(links(), /related on another board/);

  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'a second task', '--words', 'w'], { cwd: work });
  e.ok(['edit', '1', '--related', 'work#2'], { cwd: work });
  e.ok(['edit', '1', '--unrelated', 'work#2'], { cwd: work });
  assert.doesNotMatch(links(), /^related/m);
}));
