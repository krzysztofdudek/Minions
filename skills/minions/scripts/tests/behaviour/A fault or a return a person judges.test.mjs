import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

const READ = `import fs from 'node:fs';
process.stdout.write((fs.existsSync('menu.txt') ? 'passed ' : 'failed ') + 'the menu opens\\n');
`;

const metLine = (e, leaf) => e.ok(['show', leaf]).match(/^met on the target: (.*)$/m)[1];

const leafOf = (e) => String(e.json(['list', 'cards']).cards.find((c) => c.kind === 'requirement' && c.title.startsWith('the menu')).no);

function land(e, card, batch, file, text, done = { tests: ['the menu opens'] }) {
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, file, text, `the work of ${batch}`);
  e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', ...done } } }) });
}

test('A defect on a [see] or [owner] criterion names what was seen, with no result and no command; from the moment it enters work the criterion reads not met until a look, or the owner\'s tick, given after its repair landed.', withEnv({}, (e) => {
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', '')}`]);
  const first = e.card('the menu', ['[see] it reads well', '[owner] he likes it']);
  land(e, first, 'B1', 'menu.txt', 'soup\n', {});
  const leaf = leafOf(e);
  e.ok(['see', String(first), '--note', 'read']);
  e.ok(['tick', leaf, '2', '--words', 'good']);
  assert.match(metLine(e, leaf), /^2 of 2/);

  const card = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--under', `${leaf}.2`, '--again', '--seen', 'the menu is cut off', '--words', 'mend it']).match(/^(\d+) /m)[1];
  assert.match(metLine(e, leaf), /^0 of 2/);
  assert.match(e.ok(['show', card]), /seen broken: "the menu is cut off"/);

  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'menu.txt', 'soup and bread\n', 'the whole menu');
  e.ok(['see', card, '--note', 'looked before the repair landed']);
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', no_test: 'a person judges it' } } }) });
  assert.match(metLine(e, leaf), /^0 of 2/, 'a look given before the repair landed gives nothing back');
  assert.match(e.ok(['owner']), new RegExp(`\\b${card}\\b`), 'he is asked on the card that repaired it');

  e.ok(['see', card, '--note', 'the whole menu shows']);
  assert.match(metLine(e, leaf), /^1 of 2 · 1 met · 2 not met/);
  e.ok(['tick', card, '--words', 'now it is good']);
  assert.match(metLine(e, leaf), /^2 of 2/);

  const refused = e.run(['add', '--kind', 'defect', '--under', `${e.leaf('the till', '[run] it adds up')}.1`, '--again', '--seen', 'wrong sum', '--words', 'mend it']);
  assert.match(refused.all, /only a \[see\] or \[owner\] criterion takes what was seen/);
}));

test('revert by the owner\'s words on a landed or done card he does not take returns it first in Ready with his words, its work stays in the code, and the next brief of the card shows both; from his words until the card lands again every criterion it names reads not met, whatever its results say.', withEnv({}, (e) => {
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', '')}`]);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'results.mjs', READ)}`, '--words', 'its results are read from files']);
  const card = e.card('the menu', '[run] it opens');
  land(e, card, 'B1', 'menu.txt', 'soup\n');
  const leaf = leafOf(e);
  assert.match(metLine(e, leaf), /^1 of 1/);
  e.matter('tidy the desk');

  e.ok(['return', String(card), '--words', 'not this menu']);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => c.column === 'ready')[0].no, card);
  e.ok(['run', 'fast']);
  assert.match(metLine(e, leaf), /^0 of 1/);
  assert.match(e.run(['gate']).all, /you sent its card back: "not this menu"/);

  const wt = wtOf(e.ok(['dispatch', String(card)]));
  assert.match(e.ok(['brief', 'B2']), /sent back by the owner: "not this menu" · the work it landed \(B1 at [0-9a-f]+\) stays in the code/);
  commitFile(wt, 'menu.txt', 'soup and bread\n', 'the menu again');
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', tests: ['the menu opens'] } } }) });
  assert.match(metLine(e, leaf), /^1 of 1/);
}));
