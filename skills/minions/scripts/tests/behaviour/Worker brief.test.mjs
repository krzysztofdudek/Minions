import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf } from '../board.mjs';

const docFile = (e, name, text) => {
  const file = path.join(e.base, name);
  fs.writeFileSync(file, text);
  return ['--doc', file];
};
const cards = (brief) => brief.slice(brief.indexOf('## Cards'), brief.indexOf('## How you work'));

test('a worker brief names its work as the criteria, lists each named leaf with its document, its criteria and their tests, and leaves out empty sections', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const leaf = e.leaf('an invoice shows the tax', ['[run] the tax is on the invoice', '[see] the rate is shown'], docFile(e, 'tax.md', '# Tax\nThe rate is 23%.\n'));
  e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']);
  const card = leaf + 1;
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^You carry batch B1 on the board "the goal"\. Work only in .*, on branch .*\. Your work is the criteria named below and nothing else\.$/m);
  assert.match(brief, new RegExp(`^ {3}requirement ${leaf}\\n {3}document:\\n {3}# Tax\\n {3}The rate is 23%\\.\\n {3}done when:\\n {3}1\\. \\[run:fast\\] the tax is on the invoice — requirement ${leaf} criterion 1 · tests of check fast: "an invoice shows the tax: the tax is on the invoice"$`, 'm'));
  assert.doesNotMatch(cards(brief), /the rate is shown/);
  assert.doesNotMatch(brief, /What earlier workers left|"notes"|## Answered questions|## Pruned|## What came back|## Requirements that hold over a scope/);
}));

test('a criterion measured over a scope is listed in the brief of a card that does not name its requirement', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const quick = e.leaf('reading is quick', '[run] Scope: the read-only commands. Measure: each answers in time.');
  e.ok(['probe', String(quick), '--every', '--check', 'fast', '--criterion', '1']);
  const card = e.card('an invoice shows the tax', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, new RegExp(`^## Requirements that hold over a scope: your work answers to each where it falls inside\\n- requirement ${quick} criterion 1, measured by check fast: Scope: the read-only commands\\. Measure: each answers in time\\.$`, 'm'));
}));

test('the documents of the named requirements share 8000 characters, and one that does not fit is given as its first part with the command for the rest', withEnv({}, (e) => {
  e.board('the goal', []);
  const first = e.leaf('the first', '[see] ok', docFile(e, 'a.md', 'a'.repeat(5000)));
  const second = e.leaf('the second', '[see] ok', docFile(e, 'b.md', 'b'.repeat(5000)));
  const third = e.leaf('the third', '[see] ok', docFile(e, 'c.md', 'c'.repeat(3000)));
  const nos = [first, second, third].map((leaf, i) => {
    e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']);
    return third + 1 + i;
  });
  const wt = wtOf(e.ok(['dispatch', ...nos.map(String)]));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.ok(brief.includes('a'.repeat(5000)), 'the first is given whole');
  assert.ok(!brief.includes('b'.repeat(601)));
  assert.match(brief, new RegExp(`^ {3}document, its first part:\\n {3}b{600}\\n {3}… 4400 more characters: minions show ${second} --doc$`, 'm'));
  assert.ok(!brief.includes('c'.repeat(601)), 'what is left after the first two no longer holds 3000');
  assert.match(brief, new RegExp(`^ {3}… 2400 more characters: minions show ${third} --doc$`, 'm'));
}));

test('the brief of a card that names criteria says nothing an agent added, gives each title and test once, and counts more than ten tests', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const leaf = e.leaf('an invoice shows the tax', '[run] the tax is on the invoice');
  e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'an invoice shows the tax: the tax is on the invoice', '--by', 'agentA']);
  const defect = leaf + 1;
  const wide = e.leaf('every page loads', '[run] each page loads');
  e.ok(['probe', String(wide), ...Array.from({ length: 11 }, (_, i) => ['--test', `page ${i} loads`]).flat(), '--criterion', '1']);
  const other = e.card('other');
  const first = wtOf(e.ok(['dispatch', String(other)]));
  e.run(['report', 'B1', '-'], { cwd: first, input: JSON.stringify({ cards: { [other]: 'done' }, found: [{ adds_to: defect, title: 'slow page', plain: 'Time is lost.', why: 'build a cache', beyond: true }] }) });
  assert.match(e.ok(['show', String(defect)]), /added by a finding of B1/);
  e.ok(['add', '--under', `${wide}.1`, '--words', 'do it']);
  e.ok(['accept', String(defect), '--words', 'do it']);
  const many = e.ok(['list', 'cards', '--column', 'ready']).match(/^ *(\d+) .*every page loads/m)[1];
  const wt = wtOf(e.ok(['dispatch', String(defect), many]));
  const text = cards(e.ok(['brief', 'B2'], { cwd: wt }));
  assert.doesNotMatch(text, /added by a finding|build a cache/);
  assert.equal(text.split('the tax is on the invoice"').length, 2, 'the defect names its test once');
  assert.equal(text.split('every page loads (criterion 1)').length, 2);
  assert.doesNotMatch(text, /requirement \d+ · /);
  assert.match(text, new RegExp(`tests of check fast: \\d+ tests, listed by minions show ${many}$`, 'm'));
  assert.doesNotMatch(text, /page 3 loads/);
}));
