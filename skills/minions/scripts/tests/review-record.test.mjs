import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const todo = (why) => (process.env.MINIONS_REVIEW_STRICT ? {} : { todo: why });

test('an append after a half-written last line keeps the new event readable', todo('append adds to a file whose last line has no newline, so the next event is glued to the broken one and lost'), withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal']);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const file = path.join(e.dir, '.minions', 'events', `${writer}.jsonl`);
  fs.appendFileSync(file, `{"id":"${writer}.9","n":9,"at":"2026-12-04T10:00:00Z","by":"lead","do":"card.a`);
  const r = e.run(['add', 'written after the crash', '--c', '[see] ok', '--words', 'add it']);
  assert.equal(r.code, 0, r.all);
  assert.equal(e.json(['show', '1']).title, 'written after the crash');
}));
