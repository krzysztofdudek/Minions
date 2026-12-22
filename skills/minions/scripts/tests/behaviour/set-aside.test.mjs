import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, parts } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  return [e.card('rules while planning', '[see] works', ['--area', 'views']), e.card('other', '[see] works', ['--area', 'views'])];
}

function stopOn(e, [one, two], batch, wt) {
  commitFile(wt, `${batch}.txt`, 'o\n', `${two}: other`);
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${batch}.json`), JSON.stringify({ cards: { [one]: { state: 'stuck', note: 'work it now or leave it out?' }, [two]: 'done' } }));
  return e.ok(['report', batch], { cwd: wt });
}

test('a lead that answers a second stop on the same card frees it as it freed the first: the card goes on in work, and only a question of the owner holds it', withEnv({}, (e) => {
  const cards = setup(e);
  const [one, two] = cards.map(String);
  stopOn(e, cards, 'B1', wtOf(e.ok(['dispatch', one, two])));
  const once = e.ok(['answer', 'Q1', 'leave card 1 out until the owner decides']);
  assert.match(once, new RegExp(`Q1 answered: “leave card 1 out until the owner decides” · no rule: the next brief of card ${one} prints it · cards ${one} free`));
  assert.doesNotMatch(once, /stopped before/);
  e.ok(['cancel', 'B1', '--why', 'the lead leaves card 1 out']);
  assert.equal(e.json(['show', one]).blocked, false);

  stopOn(e, cards, 'B2', wtOf(e.ok(['dispatch', one, two])));
  const twice = e.ok(['answer', 'Q2', 'leave card 1 out until the owner decides']);
  assert.match(twice, new RegExp(`cards ${one} free`));
  assert.match(twice, new RegExp(`card ${one} stopped before, and a ruling freed it then too: it goes on in work again`));
  assert.equal(e.json(['show', one]).blocked, false, 'no stop holds it: the lead\'s ruling frees it');
  e.ok(['cancel', 'B2', '--why', 'the lead leaves card 1 out']);
  assert.equal(e.json(['show', one]).blocked, false);

  const refused = e.run(['defer', one, '--why', 'set aside by an agent', '--by', 'agentA']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, new RegExp(`putting away the accepted card ${one} is the console's: this call comes from agentA, not the session that leads the board; nothing is recorded`));

  e.ok(['ask', 'work the rules change now or leave it out?', ...parts({ blocks: one })]);
  assert.equal(e.json(['show', one]).blocked, true);
  assert.equal(e.run(['dispatch', one]).code === 0, false);
}));
