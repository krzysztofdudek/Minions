import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

function board(e, dir) {
  const ok = (args) => e.ok(args, { cwd: dir });
  // A line another process is still writing does not parse yet: skip it; a later read sees it whole.
  const whole = (l) => { try { return [JSON.parse(l)]; } catch { return []; } };
  const events = () => fs.readdirSync(path.join(dir, '.minions', 'events')).flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split(/\r?\n/).filter(Boolean).flatMap(whole));
  return { ok, events };
}

test('remote: the events a test reads skip a line that is still being written, and count it once it is whole', withEnv({}, (e) => {
  const b = board(e, e.dir);
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const before = b.events().length;
  const file = path.join(e.dir, '.minions', 'events', 'writing.jsonl');
  const line = '{"id":"lead.9","n":9,"at":"2026-12-07T10:00:00Z","by":"lead","do":"card.add","no":9}';
  fs.writeFileSync(file, line.slice(0, 40));
  assert.equal(b.events().length, before);
  fs.writeFileSync(file, `${line}\n`);
  assert.equal(b.events().length, before + 1);
}));
