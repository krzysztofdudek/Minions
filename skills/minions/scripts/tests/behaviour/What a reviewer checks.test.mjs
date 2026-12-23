import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf } from '../board.mjs';

const section = (brief, name) => brief.split(`\n## ${name}\n`)[1]?.split('\n## ')[0].trim().split('\n') ?? null;

test('the reviewer\'s brief holds the cards in scope with their criteria and proof, the requirements over them, what is guarded and what is known, and asks to repeat no green run and to block only with a result or a command that fails now', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const cart = e.leaf('the cart keeps its lines', ['[run] a line stays after a reload', '[see] the lines read well']);
  const card = Number(e.ok(['add', '--under', `${cart}.1`, '--under', `${cart}.2`, '--class', 'critical', '--area', 'cart', '--words', 'do it']).match(/^(\d+) /m)[1]);
  const outside = e.card('the menu opens', '[see] it opens at once', ['--area', 'menu']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'cart.txt', 'lines\n', 'the cart');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  const found = { requirement: cart, title: 'the cart is kept for a month', plain: 'The buyer finds the cart again after a holiday.', beyond: true, criteria: ['[see] it is there after a month'] };
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [card]: { state: 'done', proof: 'the lines stand in cart.txt' } }, found: [found] }));
  e.ok(['run', 'fast'], { cwd: wt });
  assert.match(e.ok(['report', 'B1'], { cwd: wt }), /B1 reported: waits for a review/);
  const brief = e.ok(['brief', 'V1', '--code', codeOf(e.ok(['review', 'B1']))]);

  const scope = section(brief, 'Cards in scope').join('\n');
  assert.match(scope, new RegExp(`^${card} · the cart keeps its lines`));
  assert.match(scope, /^ {3}1\. \[run:fast\] a line stays after a reload +seen: R\d+ fast green at [0-9a-f]{7}$/m);
  assert.match(scope, /^ {3}2\. \[see\] the lines read well +said: "the lines stand in cart\.txt"$/m);
  assert.doesNotMatch(brief, new RegExp(`the menu opens|card ${outside}\\b`));

  const checks = section(brief, 'What you check');
  assert.ok(checks.includes(`- requirement ${cart} · the cart keeps its lines   [agreed] · cards here: ${card}`), checks.join('\n'));
  assert.ok(checks.includes('Guarded already, not yours to check again: the check fast on every landing'));
  assert.ok(section(brief, 'Known already').some((l) => l.includes('the cart is kept for a month')));

  assert.match(brief, /^1\. Do not repeat a run the tool recorded green on this commit, and never start a check marked heavy\./m);
  assert.match(brief, /^4\. A finding blocks only when it breaks a test, a boundary or a criterion listed here, a real user hits it, and a result or a command that fails now shows it\. This batch holds a critical card: /m);
  assert.match(brief, /^ {3}Show a finding by "test", a check's result that fails now, by exact name, or by "probe", one whole command that exits 1 on the defect, another code when it cannot look\. .* A verdict whose blocking finding it does not show is refused\.$/m);
  assert.doesNotMatch(brief, /stands? guard|on guard|standing/);
}));
