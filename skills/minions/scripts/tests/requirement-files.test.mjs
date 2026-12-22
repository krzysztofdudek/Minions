import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const files = (dir) => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));

function tree(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'product', 'repo']);
  fs.writeFileSync(path.join(e.dir, 'abc-1.txt'), 'Invoices\nEvery invoice shows the tax.\nThe total adds the lines.\nCredit notes lower the total.\n');
  e.ok(['source', 'jira:ABC-1', '--file', 'abc-1.txt']);
  e.ok(['tag', 'feature:x', '--title', 'invoices', '--words', 'x']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--tag', 'feature:x', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[owner] every total is the sum of its lines', '--words', 'agreed']);
  e.ok(['quote', '2', 'jira:ABC-1#3']);
}

test('requirements export writes one file per requirement; an import files an edit of an agreed one as a change and a new leaf into ideas, and export again equals the files', withEnv({}, (e) => {
  tree(e);
  const dir = path.join(e.dir, 'tree');
  assert.match(e.ok(['requirements', 'export', dir]), /^exported 2 requirements to .*: 2 written, 0 unchanged$/m);
  const two = path.join(dir, '2 the total adds the lines.md');
  assert.equal(fs.readFileSync(two, 'utf8'), [
    '---', 'no: 2', `board: ${e.events().find((x) => x.do === 'init').loop}`, 'title: the total adds the lines', 'stage: agreed', 'parent: 1', '---',
    '', '## For the owner', '', 'The total is the sum of the lines.',
    '', '## Criteria', '', '- [owner] every total is the sum of its lines',
    '', '## Agreed', '', `- ${new Date().toLocaleDateString('sv')} "agreed"`,
    '', '## Quotes', '', '- jira:ABC-1#3 · The total adds the lines.', '',
  ].join('\n'));
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /^2 files read: the files and the board agree$/m);

  fs.writeFileSync(two, fs.readFileSync(two, 'utf8').replace('The total is the sum of the lines.', 'The total is the sum of the lines, rounded once.'));
  fs.writeFileSync(path.join(dir, 'credit notes.md'), [
    '---', 'title: credit notes lower the total', 'parent: 1', '---',
    '', '## For the owner', '', 'A credit note takes its amount off the total.',
    '', '## Criteria', '', '- [see] a credit note lowers the total',
    '', '## Quotes', '', '- jira:ABC-1#4 · Credit notes lower the total.', '',
  ].join('\n'));
  const before = e.events().length;
  const dry = e.ok(['requirements', 'import', dir, '--dry']);
  assert.match(dry, /^- 2 the total adds the lines\.md: edit 2: plain line, filed as a change for the owner, since it is agreed$/m);
  assert.match(dry, /^- credit notes\.md: file the new requirement "credit notes lower the total" under 1, into ideas$/m);
  assert.match(dry, /^- credit notes\.md: quote jira:ABC-1, line 4$/m);
  assert.match(dry, /^--dry: nothing is recorded$/m);
  assert.equal(e.events().length, before, 'a dry import records nothing');

  const out = e.ok(['requirements', 'import', dir]);
  assert.match(out, /^2 the total adds the lines\.md: C1 proposed: the plain line of requirement 2 /m);
  assert.match(out, /^imported 2 files: the files and the board agree/m);
  const req = e.json(['show', '2']);
  assert.equal(req.plain, 'The total is the sum of the lines.', 'the agreed text holds until the owner applies the change');
  assert.deepEqual(e.json(['list', 'changes']).changes.map((c) => [c.label, c.what, c.state]), [['C1', 'edit', 'proposed']]);
  const leaf = e.json(['show', '3']);
  assert.deepEqual([leaf.title, leaf.column, leaf.kind], ['credit notes lower the total', 'ideas', 'requirement']);
  assert.deepEqual(e.json(['requirements', '1']).tree[0].children.map((n) => n.card), [2, 3]);
  assert.deepEqual(e.json(['show', '3']).origin.quotes.map((q) => [q.ref, q.lines]), [['jira:ABC-1', [4]]]);

  const again = path.join(e.dir, 'again');
  e.ok(['requirements', 'export', again]);
  assert.deepEqual(files(again), files(dir));
  assert.deepEqual(Object.keys(files(dir)), ['1 invoices are right.md', '2 the total adds the lines.md', '3 credit notes lower the total.md']);
  assert.match(files(dir)['2 the total adds the lines.md'], /^change: C1$/m);
  const quiet = e.events().length;
  assert.match(e.ok(['requirements', 'import', dir]), /^3 files read: the files and the board agree; nothing is recorded$/m);
  assert.equal(e.events().length, quiet, 'importing the same files again files nothing a second time');
}));

test('an import refuses files that disagree with the board in a way it cannot settle, and records nothing', withEnv({}, (e) => {
  tree(e);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const two = path.join(dir, '2 the total adds the lines.md');
  fs.writeFileSync(two, fs.readFileSync(two, 'utf8').replace('- jira:ABC-1#3 · The total adds the lines.', '- jira:ABC-1#2 · The total adds the lines.').replace('stage: agreed', 'colour: red'));
  fs.writeFileSync(path.join(dir, 'loose.md'), '---\ntitle: a leaf without a line for the owner\nparent: 9\n---\n');
  const before = e.events().length;
  const r = e.run(['requirements', 'import', dir]);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.out, /^2 the total adds the lines\.md:5: colour is no header key/m);
  assert.match(r.out, /^loose\.md: parent 9 is no requirement on the board/m);
  assert.match(r.out, /^loose\.md: a new requirement needs its line for the owner/m);
  assert.match(r.all, /the files and the board disagree in 3 places the import cannot settle; nothing is recorded/);
  fs.writeFileSync(two, fs.readFileSync(two, 'utf8').replace('colour: red', 'stage: agreed'));
  fs.rmSync(path.join(dir, 'loose.md'));
  const q = e.run(['requirements', 'import', dir]);
  assert.match(q.out, /^2 the total adds the lines\.md:\d+: line 2 of the copy of jira:ABC-1 of \S+ reads "Every invoice shows the tax\.", not "The total adds the lines\."$/m);
  assert.equal(e.events().length, before);
  assert.match(e.run(['requirements', 'import', dir, '--words', 'go']).all, /an import files changes and new requirements for the owner to agree/);
}));
