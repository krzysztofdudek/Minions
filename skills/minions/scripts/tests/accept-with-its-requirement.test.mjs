import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

const words = ['--words', 'tak'];
const column = (e, no) => e.json(['show', String(no)]).column;

test('the command the tool prints agrees a proposed requirement and takes its card into Ready in one act; the card alone, with that requirement not in the act, stays in Ideas', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints', ...words]);
  e.ok(['add', 'the till opens', '--kind', 'requirement', '--from', '1', '--plain', 'The till opens.', '--c', '[see] the till opens at eight']);
  const filed = e.ok(['add', '--under', '3.1']);
  const printed = /the owner's yes agrees it and takes the card in: .*?accept ([\d ]+) --words/.exec(filed);
  assert.ok(printed, `the card names the command that agrees its requirement:\n${filed}`);
  assert.equal(printed[1].trim(), '3 4');
  assert.equal(column(e, 4), 'ideas');

  const alone = e.run(['accept', '4', ...words]);
  assert.notEqual(alone.code, 0);
  assert.match(alone.all, /card 4 has no agreed requirement behind it \(requirement 3 is proposed, not agreed\)/);
  assert.equal(column(e, 4), 'ideas', 'the card alone stays in Ideas while its requirement is not agreed');

  assert.match(e.ok(['accept', '3', '4', ...words]), /^accepted 3 4:/m);
  assert.equal(column(e, 4), 'ready', 'the printed command takes the card into Ready in the same act');
}));

// answers every question with its inside choice, or the first choice a question offers
const INSIDE = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  const choice = 'inside' in q.criteria ? 'inside' : Object.keys(q.criteria)[0];
  answers[id] = { choice, probabilities: { [choice]: 0.95 } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 1 } }));
`;

test('with a decision model switched on, the printed command still takes the card into Ready in one act', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints', ...words]);
  e.ok(['add', 'the till opens', '--kind', 'requirement', '--from', '1', '--plain', 'The till opens.', '--c', '[see] the till opens at eight']);
  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', INSIDE), ...words]);
  const filed = e.ok(['add', '--under', '3.1']);
  const printed = /the owner's yes agrees it and takes the card in: .*?accept ([\d ]+) --words/.exec(filed);
  assert.ok(printed, `the card names the command that agrees its requirement:\n${filed}`);
  assert.match(e.ok(['accept', ...printed[1].trim().split(/\s+/), ...words]), /^accepted 3 4:/m);
  assert.equal(column(e, 4), 'ready');
}));
