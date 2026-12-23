import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, SCRIPT, parts } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

test('the budgets of 8.5: the static text of a worker brief under 3300 characters and of a reviewer brief under 3200 (the board\'s folder, the tool\'s path and full commit ids left out), the digest of 200 cards under 3000', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const wb = e.ok(['brief', 'B1']);
  const own = (text) => text.split(e.base).join('').split(SCRIPT).join('').split(SCRIPT.split(path.sep).join('/')).join('').replace(/\b[0-9a-f]{40}\b/g, '');
  assert.ok(own(wb).length < 3300, `worker brief ${own(wb).length}`);
  assert.match(wb, /^1\. Commit as you go, each message by the repository's own rules\./m);
  assert.match(wb, /^ {3}Nothing you write into the repository names Minions, a board label \(B12, P12\) or a card number/m);
  assert.match(wb, /Never use `git stash`/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.ok(own(rb).length < 3200, `reviewer brief ${own(rb).length}`);
  const cards = [];
  for (let i = 0; i < 200; i++) cards.push({ plain: 'The owner would lose time.', title: `card number ${i} with a reasonably long title`, area: `area${i % 17}`, c: ['[see] ok'], kind: i % 9 === 0 ? 'idea' : 'task' });
  const f = path.join(e.base, 'many.json');
  fs.writeFileSync(f, JSON.stringify(cards));
  e.ok(['add', '--file', f, '--words', 'all']);
  for (let i = 0; i < 6; i++) e.ok(['decide', `rule number ${i} that is somewhat long to read in the digest of the board`, '--scope', 'lead', '--words', 'his word']);
  e.ok(['ask', '--scope', 'once', 'a question?', ...parts({ meanwhile: 'yes' })]);
  const d = e.ok(['next']);
  assert.ok(d.length < 3000, `digest ${d.length}`);
  assert.ok(d.split('\n').length <= 32);
}));
