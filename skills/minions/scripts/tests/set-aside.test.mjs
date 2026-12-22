import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, parts } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'rules while planning', '--c', 'works', '--area', 'views', '--words', 'w']);
  e.ok(['add', 'other', '--c', 'works', '--area', 'views', '--words', 'w']);
}

function stopOn(e, batch, wt) {
  commitFile(wt, `${batch}.txt`, 'o\n', '2: other');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${batch}.json`), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'work it now or leave it out?' }, 2: 'done' } }));
  return e.ok(['report', batch], { cwd: wt });
}

test('a lead that answers a second stop on the same card frees it as it freed the first: the card goes on in work, and only a question of the owner holds it', withEnv({}, (e) => {
  setup(e);
  stopOn(e, 'B1', wtOf(e.ok(['dispatch', '1', '2'])));
  const once = e.ok(['answer', 'Q1', 'leave card 1 out until the owner decides']);
  assert.match(once, /Q1 answered: “leave card 1 out until the owner decides” · no rule: the next brief of card 1 prints it · cards 1 free/);
  assert.doesNotMatch(once, /stopped before/);
  e.ok(['cancel', 'B1', '--why', 'the lead leaves card 1 out']);
  assert.equal(e.json(['show', '1']).blocked, false);

  stopOn(e, 'B2', wtOf(e.ok(['dispatch', '1', '2'])));
  const twice = e.ok(['answer', 'Q2', 'leave card 1 out until the owner decides']);
  assert.match(twice, /cards 1 free/);
  assert.match(twice, /card 1 stopped before, and a ruling freed it then too: it goes on in work again/);
  assert.equal(e.json(['show', '1']).blocked, false, 'no stop holds it: the lead\'s ruling frees it');
  e.ok(['cancel', 'B2', '--why', 'the lead leaves card 1 out']);
  assert.equal(e.json(['show', '1']).blocked, false);

  const refused = e.run(['defer', '1', '--why', 'set aside by an agent', '--by', 'agentA']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, /putting away the accepted card 1 is the console's: this call comes from agentA, not the session that leads the board; nothing is recorded/);

  e.ok(['ask', 'work the rules change now or leave it out?', ...parts({ blocks: '1' })]);
  assert.equal(e.json(['show', '1']).blocked, true);
  assert.equal(e.run(['dispatch', '1']).code === 0, false);
}));
