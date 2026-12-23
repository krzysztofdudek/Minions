import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile } from '../board.mjs';

// the words a command line hands the tool, quotes taken off as a POSIX shell takes them
const wordsOf = (line) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const PROMPT = / Go to (.+?) and run: (minions brief V\d+ --code [a-z0-9]+(?: --root (?:"[^"]*"|'[^']*'|\S+))?)\. Do what it prints\./;

function briefAsWritten(e, out) {
  const prompt = out.split('\n').find((l) => l.startsWith('You are a Minions reviewer.'));
  const [, dir, command] = prompt.match(PROMPT);
  return e.ok(wordsOf(command).slice(1), { cwd: dir });
}

test('a reviewer of work done in place, on a board in a subfolder of the checkout, gets a prompt that finds the board when run as written', withEnv({}, (e) => {
  const folder = path.join(e.dir, 'Topics', 'Notes');
  fs.mkdirSync(folder, { recursive: true });
  const at = { cwd: folder };
  e.board('notes of a topic', [], at);
  e.ok(['set', 'product', path.basename(e.dir), '--words', 'w'], at);
  e.ok(['repo', 'add', path.basename(e.dir), e.dir], at);
  const card = e.card('write what we found', '[see] ok', ['--class', 'critical'], at);
  e.ok(['dispatch', String(card), '--here'], at);
  commitFile(e.dir, 'notes.txt', 'found\n', 'notes');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], at), /B1 reported: waits for a review/);
  assert.match(briefAsWritten(e, e.ok(['review', 'B1'], at)), /^# Reviewer brief/m);
}));
