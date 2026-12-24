import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { COMMANDS } from '../../lib/commands.mjs';

const treeOf = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => {
  const file = path.join(x.parentPath ?? x.path, x.name);
  return [path.relative(dir, file), fs.readFileSync(file, 'utf8'), fs.statSync(file).mtimeMs];
}).sort(([a], [b]) => (a < b ? -1 : 1));

test('a folder with the record of an earlier version is refused by every command, with a sentence that says so, and nothing in it changes', withEnv({ git: false }, (e) => {
  const board = path.join(e.base, 'old');
  const rec = path.join(board, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, 'events', 'abcd1234.jsonl'), '{"id":"abcd1234.1","n":1,"at":"2026-12-01T10:00:00Z","by":"owner","words":"go","do":"init","goal":"a shop"}\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), 'abcd1234\n');
  const before = treeOf(board);
  const taken = {};
  const asks = (...args) => {
    const r = e.run(args, { cwd: board });
    if (r.code === 0 || !/was made by an earlier version of Minions, which this version does not read; nothing is read and nothing is written/.test(r.err)) taken[args[0]] = `${r.code} ${r.all}`;
  };
  // what asks no board has nothing to refuse, but for init, which would make one there
  for (const name of Object.keys(COMMANDS).filter((one) => COMMANDS[one].root !== false)) asks(name);
  asks('init', 'a shop', '--words', 'go');
  assert.deepEqual(taken, {});
  assert.deepEqual(treeOf(board), before);
}));
