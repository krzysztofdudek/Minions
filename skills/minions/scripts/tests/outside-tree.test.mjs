import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, git } from './helpers.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
`);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\nresults.txt\n', 'reports stay out of git');
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax: invoice --tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['add', 'build the tax line', '--from', '2', '--c', '[see] the tax line shows', '--words', 'w']);
  e.ok(['cut', '2', '--finished', '--note', 'all of it']);
}

const TAX = `import { test } from 'node:test';

${'test'}('the tax line shows the rate', () => {
  const rate = 23;
  if (rate !== 23) throw new Error('rate');
});
`;

const write = (wt, files, msg) => {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(wt, file)), { recursive: true });
    fs.writeFileSync(path.join(wt, file), text);
  }
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', msg);
};

const report = (e, batch, wt, body) => e.run(['report', batch, '-'], { cwd: wt, input: JSON.stringify(body) });

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, '..', `copy-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function landTax(e) {
  const wt = wtOf(e.ok(['dispatch', '3']));
  write(wt, { 'src/tax.mjs': 'export const rate = 23;\n', 'tests/tax.test.mjs': TAX }, 'the tax line and its test');
  const r = report(e, 'B1', wt, { cards: { 3: { state: 'done', proof: 'the tax line shows' } } });
  assert.equal(r.code, 0, r.all);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  return r;
}

const entry = (o, handle) => o.branches.flatMap((b) => b.entries).find((x) => x.entry === handle);
const branch = (o, no) => o.branches.find((b) => (no == null ? b.branch == null : b.branch?.no === no));

test('the state gives per branch, at each landing and at the gate, the source lines and the owner\'s words not decided, the tests and the surface no requirement names and the code no requirement claims; each entry carries the landing that opened it and its two ways out', withEnv({}, (e) => {
  board(e);
  copy(e, 'jira:INV-1', 'Invoices show the tax.\nInvoices go out by e-mail.\n', ['--day', '2026-12-01']);
  e.ok(['quote', '2', 'jira:INV-1#1']);
  e.ok(['source', 'words', '--file', '-'], { input: 'Credit notes cancel an invoice.\n' });
  fs.writeFileSync(path.join(e.dir, 'results.txt'), 'the tax line shows the rate passed\nan orphan test passed\n');
  const first = landTax(e);
  assert.match(first.all + e.ok(['show', 'B1']), /not in the tree, taken for the first time: /);
  const taken = e.events().filter((x) => x.do === 'outside.taken');
  assert.equal(taken.length, 1, 'the landing took the lists');
  assert.equal(taken[0].first, true);
  e.ok(['run', 'fast']);

  commitFile(e.dir, 'src/export.mjs', 'export const out = 1;\n', 'an export no card brought');
  e.ok(['add', 'the tax line rounds', '--from', '2', '--c', '[see] it rounds', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  write(wt, { 'src/round.mjs': 'export const round = Math.round;\n' }, 'rounding');
  const r = report(e, 'B2', wt, { cards: { 4: { state: 'done', proof: 'it rounds' } } });
  assert.equal(r.code, 0, r.all);
  e.ok(['see', '4', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B2']).state !== 'landed') e.ok(['land', 'B2']);
  assert.match(e.events().filter((x) => x.do === 'outside.taken').at(-1).opened.join('\n'), /^code:src\/export\.mjs$/m, 'the second landing recorded what it opened');

  const o = e.json(['outside']);
  assert.deepEqual(Object.keys(o.totals), ['source', 'words', 'test', 'surface', 'code']);
  assert.equal(o.totals.surface, 'not measured');
  const line = entry(o, 'jira:INV-1#2');
  assert.equal(line.kind, 'source');
  assert.deepEqual(line.branch, { top: 1, sub: 2 }, 'a source line stands in the branch where its source is quoted');
  assert.equal(line.opened, 'before the lists were first taken');
  assert.match(line.ways.take, /quote <requirement, C<n> or D<n>> jira:INV-1#2$/);
  assert.match(line.ways.cut, /outside cut jira:INV-1#2 --why "…"$/);
  assert.equal(entry(o, 'jira:INV-1#1'), undefined, 'a quoted line is decided');
  const words = o.branches.flatMap((b) => b.entries).find((x) => x.kind === 'words');
  assert.match(words.entry, /^words:\d{4}-\d{2}-\d{2}\.1#1$/);
  const orphan = entry(o, 'test:s > an orphan test');
  assert.equal(orphan.kind, 'test');
  assert.match(orphan.ways.take, /probe <requirement> --test "s > an orphan test" --criterion <n>$/);
  assert.equal(entry(o, 'test:s > the tax line shows the rate'), undefined, 'a test named on a criterion is in the tree');
  const code = entry(o, 'code:src/export.mjs');
  assert.equal(code.opened.batch, 'B2', 'the landing that opened it');
  assert.deepEqual(code.branch, { top: 1, sub: 2 }, 'a file stands in the branch of the files beside it');
  assert.match(code.ways.take, /outside take code:src\/export\.mjs --by <requirement>$/);
  assert.equal(entry(o, 'code:src/tax.mjs'), undefined, 'a file among a requirement\'s places is claimed');
  assert.equal(branch(o, 1).counts.code, 1);
  assert.equal(branch(o, 1).counts.source, 1);
  assert.equal(branch(o, null).counts.words, 1);
  assert.equal(branch(o, null).counts.test, 1);

  const shown = e.ok(['outside']);
  assert.match(shown, /^not in the tree at [0-9a-f]{7}: 1 source line not decided · 1 line of the owner's words not decided · 1 test no requirement names · surface not measured · \d+ files? no requirement claims$/m);
  assert.match(shown, /^top branch 1 \(invoices\): 1 source line not decided · 0 lines of the owner's words not decided · 0 tests no requirement names · surface not measured · 1 file no requirement claims$/m);
  assert.match(shown, /^ {2}code code:src\/export\.mjs · opened by the landing of B2 at [0-9a-f]{7}$/m);
  const gate = e.run(['gate']);
  assert.match(gate.all, /^not in the tree at [0-9a-f]{7}: 1 source line not decided · /m, 'the gate takes the lists too');
}));

test('a board setting names the command that prints the surface, one item per line; with none set the surface reads not measured', withEnv({}, (e) => {
  board(e);
  assert.equal(e.json(['outside']).totals.surface, 'not measured');
  assert.match(e.ok(['outside']), /^surface: not measured, no surface command is set \(surface\.cmd\)$/m);
  const cmd = script(e, 'surface.mjs', "console.log('invoice --tax');\nconsole.log('invoice --void');\nconsole.log('');\n");
  assert.match(e.run(['set', 'surface.cmd', cmd, '--by', 'agentA']).all, /console's/i, 'the setting is the console\'s');
  e.ok(['set', 'surface.cmd', cmd, '--words', 'w']);
  const o = e.json(['outside']);
  assert.equal(o.totals.surface, 1);
  assert.equal(entry(o, 'surface:invoice --tax'), undefined, 'a requirement\'s text names it');
  assert.equal(entry(o, 'surface:invoice --void').kind, 'surface');
}));

test('a message of the owner that asks for something is kept as a source of its own, each line ends as a change, a rule, a pruning or context, a bare yes makes no entry, and nothing about it is asked of him', withEnv({}, (e) => {
  board(e);
  const before = e.events().length;
  for (const yes of ['Tak', 'Kontynuuj.', 'go on', '1']) assert.match(e.ok(['source', 'words', '--file', '-'], { input: `${yes}\n` }), /is a bare yes, a pick or a go on: it is context and makes no entry; nothing is recorded/);
  assert.equal(e.events().length, before, 'a bare yes records nothing');
  const waits = () => e.json(['owner']).waiting.map((x) => x.name);
  const waited = waits();
  const kept = e.ok(['source', 'words', '--file', '-', '--day', '2026-12-10'], { input: 'Credit notes cancel an invoice.\nNever push to main.\nNo paper invoices.\nThanks for today.\n' });
  assert.match(kept, /^words:2026-12-10\.1: the owner's message of 2026-12-10 is kept, 4 lines; each line ends as a change or a requirement .*; nothing about deciding them is asked of him$/m);
  const ref = 'words:2026-12-10.1';
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--from', '1', '--c', '[see] a credit note cancels', '--words', 'agreed']);
  e.ok(['quote', '4', `${ref}#1`]);
  e.ok(['decide', 'never push to main', '--scope', 'lead', '--words', 'w']);
  e.ok(['quote', 'D1', `${ref}#2`]);
  e.ok(['prune', '1', 'paper invoices', '--why', 'all invoices are sent by e-mail', '--words', 'w']);
  e.ok(['quote', 'X1', `${ref}#3`]);
  e.ok(['quote', 'context', `${ref}#4`]);
  assert.deepEqual(e.json(['show', 'source', ref]).lines.map((l) => [l.state, l.by]), [['quoted', [4]], ['quoted', ['D1']], ['pruned', ['X1']], ['context', []]]);
  assert.equal(e.json(['outside']).totals.words, 0);
  assert.deepEqual(waits(), waited, 'nothing was asked of him');

  e.ok(['source', 'words', '--file', '-', '--day', '2026-12-10'], { input: 'Refunds go back the same day.\n' });
  e.ok(['edit', '2', '--add-c', '[see] refunds go back the same day', '--with', '3']);
  const c = e.events().filter((x) => x.do === 'change').at(-1);
  e.ok(['quote', `C${c.no}`, 'words:2026-12-10.2#1']);
  assert.deepEqual(e.json(['show', 'source', 'words:2026-12-10.2']).lines.map((l) => l.by), [[`C${c.no}`]], 'a change quotes his line');
}));

test('an entry closes by a test named on a criterion, by a requirement the session writes in a branch set to decide, or by a cut whose reason is the owner\'s; entries that need him are one item per branch', withEnv({}, (e) => {
  board(e);
  fs.writeFileSync(path.join(e.dir, 'results.txt'), 'the tax line shows the rate passed\nan orphan test passed\n');
  landTax(e);
  e.ok(['run', 'fast']);
  commitFile(e.dir, 'src/export.mjs', 'export const out = 1;\n', 'an export');
  commitFile(e.dir, 'src/print.mjs', 'export const print = 1;\n', 'printing');
  commitFile(e.dir, 'notes.txt', 'notes\n', 'notes');

  e.ok(['probe', '2', '--test', 'an orphan test', '--criterion', '1']);
  assert.equal(entry(e.json(['outside']), 'test:s > an orphan test'), undefined, 'named on a criterion, it is in the tree');

  assert.match(e.run(['outside', 'take', 'code:src/export.mjs', '--by', '3']).err, /card 3 is no agreed requirement in force/);
  assert.match(e.run(['outside', 'take', 'code:src/export.mjs']).err, /--by <requirement>/);
  e.ok(['branch', '1', 'decide', '--words', 'w']);
  e.ok(['add', 'invoices can be exported', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices can be exported.', '--c', '[see] an export holds every invoice']);
  e.ok(['accept', '4', '--note', 'the product exports already']);
  assert.match(e.ok(['outside', 'take', 'code:src/export.mjs', '--by', '4']), /^requirement 4 \(invoices can be exported\) holds code:src\/export\.mjs: it is in the tree$/m);
  assert.equal(entry(e.json(['outside']), 'code:src/export.mjs'), undefined);

  assert.match(e.run(['outside', 'cut', 'code:src/print.mjs']).err, /give --why/);
  assert.match(e.run(['outside', 'cut', 'code:notes.txt', '--why', 'notes are no part of the product']).err, /stands in no branch of the tree: say which branch its cut hangs on, --on <requirement>/);
  const asked = e.ok(['outside', 'cut', 'code:src/print.mjs', '--why', 'printing is no part of the product']);
  assert.match(asked, /^X1 proposed: 1 file that no promise of the product holds are cut from requirement 2 .*one item for the branch$/m);
  e.ok(['outside', 'cut', 'code:notes.txt', '--on', '2', '--why', 'notes are no part of the product']);
  assert.equal(e.events().filter((x) => x.do === 'prune').length, 1, 'a second entry of the same branch joins the proposed cut');
  const o = e.json(['outside']);
  assert.deepEqual(entry(o, 'code:src/print.mjs').cut, { pruning: 'X1', proposed: true }, 'proposed, it stays open');
  const items = e.json(['owner']).waiting.filter((x) => x.name === 'X1');
  assert.equal(items.length, 1, 'one item for the branch');
  assert.match(items[0].title, /2 files that no promise of the product holds/);
  const owner = e.ok(['owner']);
  assert.match(owner, /^ {3}What would be left out: 1 file that no promise of the product holds\.\n {3}The reason: printing is no part of the product\.$/m, 'the first cut keeps its reason');
  assert.match(owner, /^ {3}What would be left out: 1 file that no promise of the product holds\.\n {3}The reason: notes are no part of the product\.$/m, 'the second cut keeps its own reason');
  e.ok(['prune', 'X1', '--words', 'yes, cut them']);
  const after = e.json(['outside']);
  assert.equal(entry(after, 'code:src/print.mjs'), undefined, 'his words cut it');
  assert.equal(entry(after, 'code:notes.txt'), undefined);
  e.ok(['outside', 'cut', 'code:.gitignore', '--on', '1', '--why', 'tooling', '--words', 'cut it']);
  assert.equal(entry(e.json(['outside']), 'code:.gitignore'), undefined, 'with his words the cut holds at once');
}));
