import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const link = (title) => `[2 ${title}](2%20${title.replace(/ /g, '%20')}.md)`;
const groups = (title) => `# Totals\nHolds ${link(title)}, and [${title}](<2 ${title}.md>) too.\nNot 12 ${title}, which is another one.\n`;

// requirement 2 has a card under it; requirement 3 groups requirement 4 and names 2 by its title in its document, and so does card 6 in its why
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--words', 'agreed']);
  e.ok(['add', 'the totals group', '--kind', 'requirement', '--from', '1', '--plain', 'Totals hold together.', '--doc', '-', '--words', 'agreed'], { input: groups('the total adds the lines') });
  e.ok(['add', 'the receipt total', '--kind', 'requirement', '--from', '3', '--plain', 'The receipt shows the total.', '--words', 'agreed']);
  e.older(['add', 'invoice totals', '--from', '2', '--plain', 'Invoices add up.']);
  e.older(['add', 'receipt layout', '--plain', 'Receipts read well.', '--why', 'it sits beside 2 the total adds the lines']);
}

test('renaming a requirement makes every place that names it by its title name it by the new one, with no change waiting and nothing turned stale', withEnv({ git: false }, (e) => {
  tree(e);
  assert.match(e.ok(['edit', '2', '--title', 'totals add up']), /^C1 proposed: the title of requirement 2/m);
  assert.equal(e.ok(['show', '3', '--doc']).trim(), groups('the total adds the lines').trim(), 'nothing follows a rename that only waits');

  const applied = e.ok(['change', 'apply', 'C1', '--words', 'yes']);
  assert.match(applied, /^the 2 cards that name requirement 2 by its title name it by the new one, and stay as agreed as they were: 3 6$/m);
  assert.equal(e.ok(['show', '3', '--doc']).trim(), groups('totals add up').replace('Not 12 totals add up', 'Not 12 the total adds the lines').trim());
  assert.equal(e.json(['show', '6']).why, 'it sits beside 2 totals add up');
  assert.match(e.ok(['change', 'list']), /^no change above waits$/m);
  const holder = e.ok(['show', '3']);
  assert.match(holder, /^requirement: agreed · /m);
  assert.doesNotMatch(holder, /changed since agreed|a change waits/);
  assert.match(e.ok(['show', '4']), /^requirement: agreed · /m, 'the requirement under the group stays agreed');

  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  assert.ok(fs.existsSync(path.join(dir, '2 totals add up.md')));
  assert.match(fs.readFileSync(path.join(dir, '3 the totals group.md'), 'utf8'), new RegExp(`Holds ${link('totals add up').replace(/[[\]().%]/g, '\\$&')}`));
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /^4 files read: the files and the board agree$/m);
}));

test('the places that name a requirement by its title follow it through several renames in a row, also when a rename comes from the requirement files', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['edit', '2', '--title', 'totals add up', '--words', 'renamed']);
  const second = e.ok(['edit', '2', '--title', 'every total is the sum of its lines', '--words', 'renamed again']);
  assert.match(second, /^the 2 cards that name requirement 2 by its title name it by the new one, and stay as agreed as they were: 3 6$/m);
  const doc = e.ok(['show', '3', '--doc']);
  assert.match(doc, /Holds \[2 every total is the sum of its lines\]\(2%20every%20total%20is%20the%20sum%20of%20its%20lines\.md\), and \[every total is the sum of its lines\]\(<2 every total is the sum of its lines\.md>\) too\./);
  assert.doesNotMatch(doc, /totals add up/);
  assert.equal(e.json(['show', '6']).why, 'it sits beside 2 every total is the sum of its lines');
  assert.match(e.ok(['change', 'list']), /^no change above waits$/m);

  e.ok(['add', 'a credit note total', '--kind', 'requirement', '--from', '1', '--plain', 'A credit note lowers the total.']);
  e.ok(['add', 'the credit group', '--kind', 'requirement', '--from', '1', '--plain', 'Credit notes hold together.', '--doc', '-', '--words', 'agreed'], { input: 'Holds [7 a credit note total](7%20a%20credit%20note%20total.md).\n' });
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const seven = path.join(dir, '7 a credit note total.md');
  fs.writeFileSync(seven, fs.readFileSync(seven, 'utf8').replace('title: a credit note total', 'title: credit notes lower the total'));
  const imported = e.ok(['requirements', 'import', dir]);
  assert.match(imported, /^7 a credit note total\.md: the card that names requirement 7 by its title names it by the new one, and stays as agreed as it was: 8$/m);
  assert.match(imported, /^imported 1 file: the files and the board agree/m);
  assert.match(fs.readFileSync(path.join(dir, '8 the credit group.md'), 'utf8'), /Holds \[7 credit notes lower the total\]\(7%20credit%20notes%20lower%20the%20total\.md\)\./);
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /the files and the board agree$/m);
  assert.match(e.ok(['change', 'list']), /^no change above waits$/m);
}));
