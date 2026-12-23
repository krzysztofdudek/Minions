import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf } from './helpers.mjs';

const SPEC = 'docs/spec.md';
const REF = `description:${SPEC}`;
const HAND = ['# Shop', '', 'Every invoice shows the tax.', 'Prices are in euro.', 'This file is kept by hand.', ''].join('\n');

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, SPEC, HAND, 'description by hand');
  e.ok(['set', 'description', SPEC, '--words', 'the description is rendered from the tree']);
}

const spec = (e) => fs.readFileSync(path.join(e.dir, SPEC), 'utf8');

test('the hand-written description is decomposed as a source: the release names each line not decided and each quoted line no requirement\'s document carries, and writes it only once none is left', withEnv({}, (e) => {
  board(e);
  assert.match(e.ok(['release', '0.1.0']), /^description docs\/spec\.md: not written: its hand-written text is not kept yet; keep each of its files as a source, .*source description:<its path> --file <its path>/m);
  e.ok(['source', REF, '--file', SPEC, '--day', '2026-12-01']);
  e.ok(['add', 'Invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--doc', '-', '--words', 'agreed'], { input: 'Every invoice shows the tax.\nThe rate is the one of the buyer\'s country.\n' });
  e.ok(['add', 'Prices are in euro', '--kind', 'requirement', '--c', '[see] a price shows euro', '--words', 'agreed']);
  e.ok(['quote', '1', `${REF}#3`]);
  e.ok(['quote', '2', `${REF}#4`]);
  e.ok(['quote', 'context', `${REF}#5`]);

  const held = e.ok(['release', '0.1.0']);
  assert.match(held, /^description docs\/spec\.md: not written: its hand-written text \(description:docs\/spec\.md\) is not decomposed yet: 1 line not decided, 1 quoted line no requirement's document carries$/m);
  assert.match(held, /^ {2}description:docs\/spec\.md line 1 \("# Shop"\): not decomposed yet$/m);
  assert.match(held, /^ {2}description:docs\/spec\.md line 4 \("Prices are in euro\."\): quoted, and no requirement's document holds it$/m);
  assert.match(held, /until then the release leaves docs\/spec\.md as it is and the landing refuses no edit of it$/m);
  const j = e.json(['release', '0.1.0']).description;
  assert.deepEqual({ held: j.held, sources: j.sources, undecided: j.undecided, uncarried: j.uncarried }, { held: 'decomposition', sources: [REF], undecided: [{ ref: REF, line: 1, state: 'not decomposed yet' }], uncarried: [{ ref: REF, line: 4 }] });
  const shown = e.ok(['show', 'source', REF]);
  assert.match(shown, /^ {2}4 · quoted by requirement 2 · no requirement's document carries it · Prices are in euro\.$/m);
  assert.match(shown, /^ {2}3 · quoted by requirement 1 · Every invoice shows the tax\.$/m);
  assert.match(shown, /^1 quoted line of the product's description is carried by no requirement's document/m);
  assert.equal(e.json(['show', 'source', REF]).lines.find((l) => l.no === 4).carried, false);

  e.ok(['add', 'Prices', '--kind', 'requirement', '--doc', '-', '--words', 'agreed'], { input: '# Prices\n\nPrices are in euro.\n' });
  e.ok(['quote', 'context', `${REF}#1`]);
  for (const r of ['1', '2']) e.ok(['see', r, '--note', 'the product does it', '--by', 'tester']);
  const ready = e.ok(['release', '0.1.0']);
  assert.match(ready, /^description docs\/spec\.md: the release writes it from 3 requirements in force$/m);
  assert.doesNotMatch(e.ok(['show', 'source', REF]), /no requirement's document carries it/);
  assert.equal(e.json(['release', '0.1.0']).description.held, null);
  assert.equal(spec(e), HAND, 'nothing is written without --write');
}));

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

test('a batch that edits the rendered description is refused at its report and at its landing once no line of the old description is undecided, and lands while one still is', withEnv({}, (e) => {
  board(e);
  e.ok(['source', REF, '--file', SPEC, '--day', '2026-12-01']);
  e.ok(['add', 'Invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--doc', '-', '--words', 'agreed'], { input: 'Every invoice shows the tax.\n' });
  e.ok(['see', '1', '--note', 'the product does it', '--by', 'tester']);
  e.ok(['quote', '1', `${REF}#3`]);
  e.ok(['quote', 'context', `${REF}#4,5`]);
  for (const t of ['totals', 'export', 'merge', 'release']) e.ok(['add', t, '--plain', `The ${t} need work.`, '--c', `[see] ${t}`, '--area', t, '--words', 'w']);

  const wt1 = wtOf(e.ok(['dispatch', '2']));
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt1 }), /Never edit docs\/spec\.md/);
  commitFile(wt1, SPEC, `${HAND}A line by hand.\n`, '2: totals');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 2: { state: 'done', proof: SPEC } } }) }), /B1 landed at/, 'one line still undecided: no refusal yet');

  e.ok(['quote', 'context', `${REF}#1`]);
  const wt2 = wtOf(e.ok(['dispatch', '3']));
  assert.match(e.ok(['brief', 'B2'], { cwd: wt2 }), /Never edit docs\/spec\.md either: it is the product's description, which the release writes from the requirement tree, and the landing refuses a batch that edits it\./);
  commitFile(wt2, 'export.txt', 'csv\n', '3: export');
  commitFile(wt2, SPEC, `${spec(e)}Another line by hand.\n`, '3: description');
  const input = JSON.stringify({ cards: { 3: { state: 'done', proof: 'export.txt' } } });
  const reports = e.events().filter((x) => x.do === 'batch.report').length;
  const r = e.run(['report', 'B2', '-'], { cwd: wt2, input });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^minions: B2 edits docs\/spec\.md, the product's description, and a batch does not: the release writes it from the requirement tree, so what it should say goes into a requirement's title, criteria or document; nothing is recorded$/m);
  assert.match(r.err, /^do: take the change to docs\/spec\.md out of .* \(git checkout main -- docs\/spec\.md, then commit\), report again/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, reports);
  git(wt2, 'checkout', 'main', '--', SPEC);
  git(wt2, 'commit', '-q', '-m', '3: no description');
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input }), /B2 landed at/);

  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const wt3 = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt3, 'merge.txt', 'm\n', '4: merge');
  commitFile(e.dir, SPEC, `${spec(e)}A fix on main.\n`, 'description fix');
  git(wt3, 'merge', '-q', '-m', '4: catch up with main', 'main');
  assert.doesNotMatch(e.ok(['report', 'B3', '-'], { cwd: wt3, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'merge.txt' } } }) }), /landed at/);
  git(e.dir, 'update-ref', 'refs/heads/main', start);
  git(e.dir, 'reset', '-q', '--hard');
  const back = e.run(['land', 'B3']);
  assert.match(back.all, /^B3 back to you: B3 edits docs\/spec\.md, the product's description, and a batch does not: .*; main was not touched$/m);
  assert.doesNotMatch(back.all, /landed at/);
  assert.equal(git(e.dir, 'rev-parse', 'refs/heads/main'), start);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').at(-1).kind, 'description');
  assert.match(e.ok(['brief', 'B3'], { cwd: wt3 }), /it edits docs\/spec\.md, the product's description, which the release writes from the requirement tree: take that change out/);

  e.ok(['set', 'land.auto', 'true', '--words', 'land by itself']);
  const wt4 = wtOf(e.ok(['dispatch', '5']));
  e.ok(['release', '0.1.0', '--date', '2026-12-07', '--batch', 'B4', '--write', '--words', 'yes']);
  assert.equal(fs.readFileSync(path.join(wt4, SPEC), 'utf8'), '# Invoices show the tax\n\nEvery invoice shows the tax.\n\n- an invoice shows the tax\n');
  git(wt4, 'add', '-A');
  git(wt4, 'commit', '-q', '-m', '5: version 0.1.0');
  assert.match(e.ok(['report', 'B4', '--done', 'all', '--note', 'released'], { cwd: wt4 }), /B4 landed at/, 'the release written in its checkout lands with the description');
  assert.equal(spec(e), '# Invoices show the tax\n\nEvery invoice shows the tax.\n\n- an invoice shows the tax\n');
}));
