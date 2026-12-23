import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile } from './helpers.mjs';

const SPEC = 'docs/spec.md';
const REF = `description:${SPEC}`;
const HAND = ['# Shop', '', 'Every invoice shows the tax.', 'Prices are in euro.', 'This file is kept by hand.', ''].join('\n');

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, SPEC, HAND, 'description by hand');
  e.ok(['set', 'description', SPEC, '--words', 'the description is rendered from the tree']);
}

const spec = (e) => fs.readFileSync(path.join(e.dir, SPEC), 'utf8');

test('the release writes the description from the titles, criteria and documents of the texts in force, in the tree\'s order and with no board numbers, on the owner\'s yes that writes the changelog section', withEnv({}, (e) => {
  board(e);
  e.ok(['source', REF, '--file', SPEC, '--day', '2026-12-01']);
  e.ok(['add', 'Invoices', '--kind', 'requirement', '--doc', '-', '--words', 'agreed'], { input: '# Invoices\n\nWhat an invoice holds.\n\n## Where it goes\n\nIt goes out by e-mail.\n\n```\n# not a heading\n```\n' });
  e.ok(['add', 'Every invoice shows the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Faktura pokazuje podatek.', '--c', '[run] the tax line shows the rate', '--c', '[see] the total adds the tax', '--doc', '-', '--words', 'agreed'], { input: 'Every invoice shows the tax.\n' });
  e.ok(['add', 'Credit notes show the tax', '--kind', 'requirement', '--from', '1', '--c', '[see] a credit note shows the tax', '--words', 'agreed']);
  e.older(['add', 'credit notes', '--from', '3', '--plain', 'Credit notes lack the tax.', '--c', '[see] the tax shows', '--words', 'w']);
  e.ok(['add', 'Prices are in euro', '--kind', 'requirement', '--plain', 'Prices show in euro.', '--c', '[see] a price shows euro']);
  e.ok(['add', 'Orders', '--kind', 'requirement', '--c', '[see] an order lists its lines', '--words', 'agreed']);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', '--words', 'the tests']);
  e.ok(['probe', '2', '--test', 'fast', '--criterion', '1']);
  e.ok(['run', 'fast']);
  for (const r of ['2', '6']) e.ok(['see', r, '--note', 'the product does it', '--by', 'tester']);
  e.ok(['quote', '2', `${REF}#3`]);
  e.ok(['quote', 'context', `${REF}#1,4,5`]);

  const expected = [
    '# Invoices',
    '',
    'What an invoice holds.',
    '',
    '## Where it goes',
    '',
    'It goes out by e-mail.',
    '',
    '```',
    '# not a heading',
    '```',
    '',
    '## Every invoice shows the tax',
    '',
    'Every invoice shows the tax.',
    '',
    '- the tax line shows the rate',
    '- the total adds the tax',
    '',
    '# Orders',
    '',
    '- an order lists its lines',
    '',
  ].join('\n');
  const preview = e.ok(['release', '0.1.0', '--date', '2026-12-07']);
  assert.match(preview, /^description docs\/spec\.md: the release writes it from 3 requirements in force \(left out: 1 on its way\)$/m);
  assert.equal(e.json(['release', '0.1.0', '--date', '2026-12-07']).description.text, expected);
  assert.equal(spec(e), HAND);
  assert.equal(e.run(['release', '0.1.0', '--write']).code, 1);
  assert.equal(spec(e), HAND, 'without his yes nothing is written');

  const out = e.ok(['release', '0.1.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.match(out.split(path.sep).join('/'), /docs\/spec\.md: the description is written from 3 requirements in force \(left out: 1 on its way\)$/m);
  assert.equal(spec(e), expected);
  assert.doesNotMatch(spec(e), /Faktura|\[run\]|\[see\]|Credit notes|Prices are in euro/);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /^## 0\.1\.0 \(2026-12-07\)$/m, 'the same yes writes the changelog section');
  assert.equal(e.events().filter((x) => x.do === 'release').at(-1).description, SPEC);

  e.ok(['add', 'Refunds', '--kind', 'requirement', '--c', '[see] a refund follows card 4, D2 and runs on V8', '--words', 'agreed']);
  e.ok(['see', '7', '--note', 'the product does it', '--by', 'tester']);
  e.ok(['decide', 'first', '--scope', 'lead', '--words', 'w']);
  e.ok(['decide', 'second', '--scope', 'lead', '--words', 'w']);
  const numbered = e.ok(['release', '0.2.0', '--date', '2026-12-08', '--write', '--words', 'yes']);
  assert.match(numbered, /^description docs\/spec\.md: not written: 1 text in force carries a number of the board, which the description never holds$/m);
  assert.match(numbered, /^ {2}requirement 7, criterion 1: "card 4", "D2"$/m);
  assert.equal(spec(e), expected, 'a held description stays as the last release wrote it');
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /^## 0\.2\.0 \(2026-12-08\)$/m, 'the changelog section is written all the same');
  assert.deepEqual(e.json(['release', '0.2.0']).description.numbers, [{ requirement: 7, where: 'criterion 1', said: ['card 4', 'D2'] }]);
}));
