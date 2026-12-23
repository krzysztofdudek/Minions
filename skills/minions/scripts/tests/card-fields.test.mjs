import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo } from './helpers.mjs';

const words = ['--words', 'tak'];

// 1 the shop, 2 invoices add up (two criteria), 3 receipts print (one criterion); 4 to 6 are cards to link to
function shop(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  const web = path.join(e.base, 'web');
  makeRepo(web);
  e.ok(['repo', 'add', 'web', web]);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', '--c', '[see] every line rounds', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints', ...words]);
  for (const title of ['ask the bank', 'ask the printer', 'ask the shopkeeper']) e.ok(['add', title, '--for', 'owner', '--plain', 'An answer is needed.', ...words]);
}

const shown = (e, lines, text) => {
  for (const line of lines) assert.ok(text.split('\n').some((l) => l.includes(line)), `show prints "${line}":\n${text}`);
};

test('filing a card records the criteria it names and each of its other fields, and show prints each', withEnv({}, (e) => {
  shop(e);
  e.ok(['add', '--under', '2.1,3.1', '--class', 'critical', '--difficulty', 'hard', '--kind', 'idea', '--area', 'till', '--tag', 'feature:till', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--out', 'jira:A-2', '--after', '4', '--caused-by', '5', '--from', '6', '--related', '4', '--priority', '2', '--window', '01:00-02:00', '--repo', 'web', '--needs', 'gpu', '--result', 'merge']);
  shown(e, [
    'brings the code to criterion 1 of requirement 2; criterion 1 of requirement 3',
    'priority 2 · critical · difficulty hard · idea · area till · tags feature:till · repo web',
    'refs: jira:A-1 jira:A-2', 'goes out under: jira:A-2', 'window 01:00-02:00', 'needs: gpu', 'caused by: 5', 'after: 4', 'ask the shopkeeper', 'related: 4 ask the bank',
  ], e.ok(['show', '7']));
  // a result that is recorded changes no product, so such a card is a matter
  e.ok(['add', 'write the notes', '--plain', 'Notes are kept.', '--c', '[see] the notes are there', '--result', 'record', '--on', 'notes', ...words]);
  shown(e, ['result: record from notes'], e.ok(['show', '8']));
}));

test('editing a card changes what it names and each other field, and refuses text on a card that changes the product', withEnv({}, (e) => {
  shop(e);
  e.ok(['add', '--under', '2.1', '--ref', 'jira:A-1', '--related', '4']);
  const before = e.events().length;
  e.ok(['edit', '7', '--under', '2.2,3.1', '--class', 'critical', '--difficulty', 'hard', '--kind', 'idea', '--area', 'till', '--tag', 'feature:till', '--ref', 'jira:A-2', '--unref', 'jira:A-1', '--related', '5', '--unrelated', '4', '--from', '6', '--caused-by', '5', '--after', '4', '--priority', '2', '--window', '01:00-02:00', '--repo', 'web', '--needs', 'gpu', ...words]);
  assert.ok(e.events().slice(before).some((x) => x.do === 'card.edit'));
  const card = e.ok(['show', '7']);
  shown(e, ['brings the code to criterion 2 of requirement 2; criterion 1 of requirement 3', 'priority 2 · critical · difficulty hard · idea · area till · tags feature:till · repo web', 'refs: jira:A-2', 'window 01:00-02:00', 'needs: gpu', 'caused by: 5', 'after: 4', 'related: 5 ask the printer', 'ask the shopkeeper'], card);
  assert.doesNotMatch(card, /jira:A-1|related:.*ask the bank/);
  e.ok(['edit', '7', '--unfrom', '6', ...words]);
  assert.doesNotMatch(e.ok(['show', '7']), /ask the shopkeeper/);

  const doc = path.join(e.base, 'doc.md');
  fs.writeFileSync(doc, 'a document\n');
  const texts = [['--title', 'new words'], ['--plain', 'New words.'], ['--why', 'because'], ['--c', '[see] it'], ['--add-c', '[see] it'], ['--replace-c', '[see] it'], ['--doc', doc]];
  const refused = (no, extra = []) => {
    for (const text of texts) {
      const count = e.events().length;
      const r = e.run(['edit', no, ...extra, ...text, '--area', 'other', ...words]);
      assert.equal(r.code, 1, `${no} ${text[0]}: ${r.all}`);
      assert.match(r.all, /text of its own.*nothing is recorded/);
      assert.equal(e.events().length, count);
    }
  };
  refused('7');
  // a matter keeps words of its own, and takes none once it becomes work on the product
  e.ok(['edit', '4', '--title', 'ask the bank today', '--why', 'because', '--doc', doc, ...words]);
  e.ok(['edit', '4', '--for', 'agents', '--title', 'ask the bank tomorrow', ...words]);
  assert.match(e.ok(['show', '4']), /^result: record/m);
  e.ok(['edit', '4', '--title', 'ask the bank again', ...words]);
  refused('4', ['--result', 'merge']);
}));
