import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const TICKET = ['Invoices', '', 'Every invoice shows the tax.', 'The tax is rounded per line.', 'A credit note cancels an invoice.', 'Prices are in euro.'].join('\n');

function setUp(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'product', 'repo']);
  const file = path.join(e.dir, 'ticket.txt');
  fs.writeFileSync(file, TICKET);
  e.ok(['source', 'jira:ABC-12', '--file', file, '--day', '2026-12-01']);
  fs.rmSync(file);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed', '--c', '[owner] the tax shows', '--c', '[owner] a credit note cancels an invoice', '--c', '[owner] prices are in euro']);
}

test('lines quoted to points 1 and 2 of a requirement show under each point, and a quote to a removed point shows as a finding', withEnv({ git: false }, (e) => {
  setUp(e);
  assert.match(e.ok(['quote', '1.1', 'jira:ABC-12#3-4']), /^requirement 1, point 1, quotes jira:ABC-12, lines 3-4 of the copy of 2026-12-01$/m);
  assert.match(e.ok(['quote', '1.2', 'jira:ABC-12#5']), /^requirement 1, point 2, quotes jira:ABC-12, line 5 of the copy of 2026-12-01$/m);
  const shown = e.ok(['show', '1']);
  assert.ok(shown.includes([
    'source lines behind each point:',
    '  1. jira:ABC-12, lines 3-4 of the copy of 2026-12-01: "Every invoice shows the tax." "The tax is rounded per line."',
    '  2. jira:ABC-12, line 5 of the copy of 2026-12-01: "A credit note cancels an invoice."',
    '  3. none',
    'finding: point 3 has no source line behind it: minions quote 1.3 <system>:<key>#<lines>',
  ].join('\n')), shown);
  const origin = e.json(['show', '1']).origin;
  assert.deepEqual(origin.points.map((p) => [p.point, p.quotes.map((q) => [q.ref, q.lines])]), [[1, [['jira:ABC-12', [3, 4]]]], [2, [['jira:ABC-12', [5]]]], [3, []]]);
  assert.deepEqual(origin.findings, [{ kind: 'unbacked', point: 3 }]);
  assert.equal(e.json(['show', 'source', 'jira:ABC-12']).lines.find((l) => l.no === 5).state, 'quoted', 'a line quoted to a point is quoted');

  e.ok(['edit', '1', '--replace-c', '[owner] the tax shows', '--replace-c', '[owner] prices are in euro', '--words', 'credit notes go elsewhere']);
  const after = e.ok(['show', '1']);
  assert.ok(after.includes([
    'source lines behind each point:',
    '  1. jira:ABC-12, lines 3-4 of the copy of 2026-12-01: "Every invoice shows the tax." "The tax is rounded per line."',
    '  2. none',
  ].join('\n')), after);
  assert.ok(after.includes('finding: jira:ABC-12, line 5 is quoted to point 2, "a credit note cancels an invoice", which card 1 no longer has: quote it to a point that stands (minions quote 1.<point> jira:ABC-12#5) or take it off (minions quote 1 jira:ABC-12#none)'), after);
  assert.deepEqual(e.json(['show', '1']).origin.findings, [
    { kind: 'unbacked', point: 2 },
    { kind: 'point gone', ref: 'jira:ABC-12', day: '2026-12-01', lines: [5], text: ['A credit note cancels an invoice.'], quoted_to: { point: 2, text: 'a credit note cancels an invoice' } },
  ]);

  e.ok(['quote', '1', 'jira:ABC-12#none']);
  const cleared = e.json(['show', '1']).origin;
  assert.deepEqual(cleared.quotes.map((q) => [q.point, q.lines]), [[1, [3, 4]]], 'taking off the whole quote takes the gone point\'s lines and keeps the points that stand');
  assert.deepEqual(cleared.findings, [{ kind: 'unbacked', point: 2 }]);
}));

test('a quote to a point follows its words, moves lines off a gone point, and is refused past the points', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['quote', '1.3', 'jira:ABC-12#6']);
  e.ok(['quote', '1.2', 'jira:ABC-12#5']);
  e.ok(['edit', '1', '--replace-c', '[owner] the tax shows', '--replace-c', '[owner] prices are in euro', '--words', 'no credit notes']);
  assert.deepEqual(e.json(['show', '1']).origin.points.map((p) => [p.point, p.quotes.map((q) => q.lines)]), [[1, []], [2, [[6]]]], 'the euro line follows its point from 3 to 2');
  e.ok(['quote', '1.1', 'jira:ABC-12#5']);
  assert.deepEqual(e.json(['show', '1']).origin.findings, [], 'quoted to a point that stands, the lines leave the gone point');
  assert.match(e.run(['quote', '1.3', 'jira:ABC-12#3']).err, /requirement 1 has points 1 to 2, not 3/);
  assert.match(e.run(['quote', '1', 'jira:ABC-12#none']).err, /quotes nothing of jira:ABC-12 as a whole: its points quote it/);
  assert.match(e.ok(['quote', '1.1', 'jira:ABC-12#none']), /^requirement 1, point 1, no longer quotes jira:ABC-12$/m);
  e.ok(['add', 'other currencies', '--kind', 'requirement', '--words', 'agreed', '--c', '[owner] none']);
  e.ok(['prune', '2', 'yen', '--why', 'one currency', '--words', 'nie']);
  assert.match(e.run(['quote', 'X1.1', 'jira:ABC-12#6']).err, /X1 has no numbered points/);
}));

test('the files of the requirements carry the quotes to points both ways', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['quote', '1.1', 'jira:ABC-12#3']);
  e.ok(['quote', '1', 'jira:ABC-12#6']);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const file = path.join(dir, fs.readdirSync(dir)[0]);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^## Quotes\n\n- jira:ABC-12#6 · Prices are in euro\.\n- point 1: jira:ABC-12#3 · Every invoice shows the tax\.$/m);
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /the files and the board agree/);
  fs.writeFileSync(file, text.replace('- point 1: jira:ABC-12#3 · Every invoice shows the tax.', '- point 1: jira:ABC-12#3 · Every invoice shows the tax.\n- point 2: jira:ABC-12#5 · A credit note cancels an invoice.'));
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /: quote jira:ABC-12, line 5, to point 2$/m);
  e.ok(['requirements', 'import', dir]);
  assert.deepEqual(e.json(['show', '1']).origin.points.map((p) => [p.point, p.quotes.map((q) => q.lines)]), [[1, [[3]]], [2, [[5]]], [3, []]]);
  fs.writeFileSync(file, text.replace('- point 1: jira:ABC-12#3', '- point 4: jira:ABC-12#3'));
  assert.match(e.run(['requirements', 'import', dir, '--dry']).all, /point 4 is no point of the requirement: it has points 1 to 3/);
}));
