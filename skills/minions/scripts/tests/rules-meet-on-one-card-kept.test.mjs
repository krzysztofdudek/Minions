import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function card(e, title, area, ...tags) {
  e.ok(['add', title, '--c', 'works', '--area', area, ...tags.flatMap((t) => ['--tag', t]), '--words', 'w']);
}

test('a two-tag rule recorded by 0.3.0 still reaches only cards that carry both tags', withEnv({}, (e) => {
  setup(e);
  card(e, 'card of a', 'api', 'a');
  card(e, 'card of b', 'api', 'b');
  card(e, 'card of a and b', 'api', 'a', 'b');
  e.ok(['decide', 'cards of a and b keep their names', '--scope', 'tag:a', '--scope', 'tag:b', '--words', 'his word']);
  const dir = path.join(e.dir, '.minions', 'events');
  let stripped = 0;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
      if (!l.trim()) return l;
      const ev = JSON.parse(l);
      if (ev.do !== 'decision' || !('meets' in ev)) return l;
      delete ev.meets;
      stripped++;
      return JSON.stringify(ev);
    });
    fs.writeFileSync(file, lines.join('\n'));
  }
  assert.equal(stripped, 1, 'the rule is written as 0.3.0 wrote it, with no meets');
  assert.match(e.ok(['show', 'D1']), /reaches every brief holding tag a or a tag under it and tag b or a tag under it/);
  const briefs = [1, 2, 3].map((no) => {
    e.ok(['dispatch', String(no), '--force']);
    return e.ok(['brief', `B${no}`]);
  });
  assert.deepEqual(briefs.map((b) => /^- D1 \(/m.test(b)), [false, false, true]);
  assert.match(briefs[2], /^- D1 \(owner: "his word"\) \[tag a · tag b\]: cards of a and b keep their names$/m);
}));
