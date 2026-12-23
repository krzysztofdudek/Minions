import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, script, tmpDir, withEnv } from '../board.mjs';

const DAY = 86400000;

test('health and next suggest for a debt review that waits the call that names its repository and its area', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  e.ok(['repo', 'add', 'other', makeRepo(tmpDir())]);
  const card = String(e.matter('the till is described', ['--c', '[see] it reads well', '--repo', 'other', '--area', 'till']));
  e.ok(['done', card, '--note', 'made by hand', '--by', 'w7']);
  e.ok(['review', '--debt', '--area', 'till', '--repo', 'other']);
  e.clock.shift(DAY);
  const call = /review --debt --area till --repo other$/m;
  assert.match(e.ok(['health', 'waits']), call);
  assert.match(e.ok(['next']), call);
  assert.match(e.ok(['show', card]), call);
}));

test('a card that waits for the debt review of its area is suggested the call that names that area', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  e.ok(['tag', 'release:1', '--title', 'The first', '--words', 'w']);
  const made = String(e.matter('the till is described', ['--c', '[see] it reads well', '--area', 'till']));
  e.ok(['done', made, '--note', 'made by hand', '--by', 'w7']);
  const next = String(e.matter('the till is named', ['--c', '[see] it reads well', '--area', 'till', '--tag', 'release:1']));
  e.ok(['set', 'engine.tags', 'release:1', '--words', 'this one']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'review often']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.clock.shift(DAY);
  assert.match(e.ok(['show', next]), /review --debt --area till$/m);
}));

test('a suggested debt review gives an area whose name holds a space in quotes', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const card = String(e.matter('the till is described', ['--c', '[see] it reads well', '--area', 'front till']));
  e.ok(['done', card, '--note', 'made by hand', '--by', 'w7']);
  e.ok(['review', '--debt', '--area', 'front till']);
  e.clock.shift(DAY);
  assert.match(e.ok(['show', card]), /review --debt --area "front till"$/m);
}));
