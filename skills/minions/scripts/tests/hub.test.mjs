import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo } from './helpers.mjs';

function board(e, name, goal) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', goal, '--words', 'go'], { cwd: dir });
  return dir;
}

test('hub find: patterns live in the user\'s own settings, find boards by folder pattern, and are added, listed and removed', withEnv({ git: false }, async (e) => {
  board(e, 'alpha', 'alpha goal');
  board(e, 'beta', 'beta goal');
  fs.mkdirSync(path.join(e.base, 'boards', 'plain'), { recursive: true });
  assert.match(e.ok(['hub', 'find', 'list'], { cwd: e.base }), /no patterns/);
  const pattern = path.join(e.base, 'boards', '*');
  assert.match(e.ok(['hub', 'find', 'add', pattern], { cwd: e.base }), /finds 2 boards now/);
  assert.match(e.ok(['hub', 'find', 'add', pattern], { cwd: e.base }), /already there/);
  const settings = JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8'));
  assert.deepEqual(settings.hub.find, [pattern]);
  assert.match(e.ok(['hub', 'find', 'list'], { cwd: e.base }), /· 2 boards/);
  const deep = path.join(e.base, '**');
  e.ok(['hub', 'find', 'add', deep], { cwd: e.base });
  assert.deepEqual(e.json(['hub', 'find', 'list'], { cwd: e.base }).patterns.map((p) => p.boards), [2, 2]);
  assert.equal(e.run(['hub', 'find', 'remove', '/no/such/*'], { cwd: e.base }).code, 1);
  assert.match(e.ok(['hub', 'find', 'remove', pattern], { cwd: e.base }), /removed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8')).hub.find, [deep]);
}));
