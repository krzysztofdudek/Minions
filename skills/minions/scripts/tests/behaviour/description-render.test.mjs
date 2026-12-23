import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf } from '../board.mjs';

const SPEC = 'docs/spec.md';
const REF = `description:${SPEC}`;
const HAND = ['# Shop', '', 'Every invoice shows the tax.', 'Prices are in euro.', 'This file is kept by hand.', ''].join('\n');

function board(e) {
  e.board('g');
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

test('a batch that edits the rendered description is refused at its report and at its landing once no line of the old description is undecided, and lands while one still is', withEnv({}, (e) => {
  board(e);
  e.ok(['source', REF, '--file', SPEC, '--day', '2026-12-01']);
  e.ok(['add', 'Invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--doc', '-', '--words', 'agreed'], { input: 'Every invoice shows the tax.\n' });
  e.ok(['see', '1', '--note', 'the product does it', '--by', 'tester']);
  e.ok(['quote', '1', `${REF}#3`]);
  e.ok(['quote', 'context', `${REF}#4,5`]);
  const [totals, exported, merged, released] = ['totals', 'export', 'merge', 'release'].map((t) => e.card(t, `[see] ${t}`, ['--area', t]));

  const wt1 = wtOf(e.ok(['dispatch', String(totals)]));
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt1 }), /Never edit docs\/spec\.md/);
  commitFile(wt1, SPEC, `${HAND}A line by hand.\n`, `${totals}: totals`);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [totals]: { state: 'done', proof: SPEC } } }) }), /B1 landed at/, 'one line still undecided: no refusal yet');

  e.ok(['quote', 'context', `${REF}#1`]);
  const wt2 = wtOf(e.ok(['dispatch', String(exported)]));
  assert.match(e.ok(['brief', 'B2'], { cwd: wt2 }), /Never edit docs\/spec\.md either: it is the product's description, which the release writes from the requirement tree, and the landing refuses a batch that edits it\./);
  commitFile(wt2, 'export.txt', 'csv\n', `${exported}: export`);
  commitFile(wt2, SPEC, `${spec(e)}Another line by hand.\n`, `${exported}: description`);
  const input = JSON.stringify({ cards: { [exported]: { state: 'done', proof: 'export.txt' } } });
  let r;
  const wrote = e.wrote(() => { r = e.run(['report', 'B2', '-'], { cwd: wt2, input }); });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^minions: B2 edits docs\/spec\.md, the product's description, and a batch does not: the release writes it from the requirement tree, so what it should say goes into a requirement's title, criteria or document; nothing is recorded$/m);
  assert.match(r.err, /^do: take the change to docs\/spec\.md out of .* \(git checkout main -- docs\/spec\.md, then commit\), report again/m);
  assert.equal(wrote, false);
  git(wt2, 'checkout', 'main', '--', SPEC);
  git(wt2, 'commit', '-q', '-m', `${exported}: no description`);
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input }), /B2 landed at/);

  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const wt3 = wtOf(e.ok(['dispatch', String(merged)]));
  commitFile(wt3, 'merge.txt', 'm\n', `${merged}: merge`);
  commitFile(e.dir, SPEC, `${spec(e)}A fix on main.\n`, 'description fix');
  git(wt3, 'merge', '-q', '-m', `${merged}: catch up with main`, 'main');
  assert.doesNotMatch(e.ok(['report', 'B3', '-'], { cwd: wt3, input: JSON.stringify({ cards: { [merged]: { state: 'done', proof: 'merge.txt' } } }) }), /landed at/);
  git(e.dir, 'update-ref', 'refs/heads/main', start);
  git(e.dir, 'reset', '-q', '--hard');
  const back = e.run(['land', 'B3']);
  assert.match(back.all, /^B3 back to you: B3 edits docs\/spec\.md, the product's description, and a batch does not: .*; main was not touched$/m);
  assert.doesNotMatch(back.all, /landed at/);
  assert.equal(git(e.dir, 'rev-parse', 'refs/heads/main'), start);
  assert.equal(e.thing('B3').fails.at(-1).kind, 'description');
  assert.match(e.ok(['brief', 'B3'], { cwd: wt3 }), /it edits docs\/spec\.md, the product's description, which the release writes from the requirement tree: take that change out/);

  e.ok(['set', 'land.auto', 'true', '--words', 'land by itself']);
  const wt4 = wtOf(e.ok(['dispatch', String(released)]));
  e.ok(['release', '0.1.0', '--date', '2026-12-07', '--batch', 'B4', '--write', '--words', 'yes']);
  const cards = ['totals', 'export'].map((t) => `## ${t}\n\n- ${t}\n`).join('\n');
  const written = `# Invoices show the tax\n\nEvery invoice shows the tax.\n\n- an invoice shows the tax\n\n# the product\n\n${cards}`;
  assert.equal(fs.readFileSync(path.join(wt4, SPEC), 'utf8'), written);
  git(wt4, 'add', '-A');
  git(wt4, 'commit', '-q', '-m', `${released}: version 0.1.0`);
  assert.match(e.ok(['report', 'B4', '--done', 'all', '--note', 'released'], { cwd: wt4 }), /B4 landed at/, 'the release written in its checkout lands with the description');
  assert.equal(spec(e), written);
}));
