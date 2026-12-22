import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, probeScript, commitFile, git, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args, opts) => e.ok([...args, ...words], opts);
// a record holds a file for each writer: what the test adds as an older one is read where its number puts it
const read = (e) => fold(e.events().sort((x, y) => x.n - y.n));
const card = (e, no) => read(e).find('card', no);
const added = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === no);
const said = (e, no) => card(e, no).criteria.map((c) => c.text);
const TEXT = ['title', 'why', 'plain', 'criteria', 'doc'];

// 1 the shop holds 2 invoices, with three criteria, and 3 receipts, with one
function tree(e, init = []) {
  e.ok(['init', 'a shop that sells', ...init, ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', '--c', '[see] the tax is rounded once', '--c', '[see] a discount comes before the tax', '--doc', '-'], { input: 'How an invoice adds up.' });
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints']);
}

function refused(e, args, what, opts) {
  const before = e.events().length;
  const r = e.run(args, opts);
  assert.equal(r.code, 1, `${args.join(' ')}\n${r.all}`);
  assert.match(r.err, what);
  assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  return r.err;
}

function list(e, cards) {
  const file = path.join(e.base, 'list.json');
  fs.writeFileSync(file, JSON.stringify(cards));
  return ['add', '--file', file];
}

// a suite that reads results.txt, one test and its outcome on each line, and writes a JUnit report
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
  e.ok(['init', 'a shop that sells', ...words, '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', ...words]);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[run] every total adds up', '--c', '[run] the tax is rounded once']);
}

const results = (e, lines, dir = e.dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');

const report = (e, label, wt, cards) => e.run(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, not_covered: 'nothing', landing_message: 'The total is right' }) });

test('a card that changes the product is recorded with the requirements and criteria it names and no text, and reads as they do', withEnv({}, (e) => {
  tree(e);
  assert.match(owner(e, ['add', '--under', '2.1', '--under', '2.3']), /^4 ready \(owner\)$/m);
  const ev = added(e, 4);
  for (const k of TEXT) assert.equal(ev[k], undefined, `the record of the card holds no ${k}`);
  const c = card(e, 4);
  assert.deepEqual(ev.brings, [{ ref: card(e, 2).id, criteria: [1, 3] }]);
  assert.deepEqual([c.title, c.plain, c.why, c.doc], ['invoices add up (criteria 1 and 3)', 'Every invoice adds up.', null, 'How an invoice adds up.']);
  assert.deepEqual(c.criteria, [card(e, 2).criteria[0], card(e, 2).criteria[2]], 'its criteria are those of the requirement');
  const show = e.json(['show', '4']);
  assert.deepEqual(show.brings, [{ requirement: 2, criteria: [1, 3] }]);
  assert.deepEqual(show.links.from, [2], 'it stands under the requirement it names');
  assert.match(e.ok(['show', '4']), /^brings the code to criteria 1, 3 of requirement 2$/m);

  owner(e, ['add', '--under', '2.2,3.1', '--difficulty', 'hard', '--area', 'till']);
  const two = card(e, 5);
  assert.deepEqual([two.title, two.plain, two.difficulty, two.area], ['invoices add up (criterion 2); receipts print (criterion 1)', 'Every invoice adds up. A receipt prints.', 'hard', 'till']);
  assert.deepEqual(said(e, 5), ['the tax is rounded once', 'a receipt prints']);
  assert.deepEqual(e.json(['show', '5']).links.from, [2, 3]);

  owner(e, list(e, [{ under: ['3.1'] }, { under: '2.1', kind: 'idea' }]));
  assert.deepEqual([card(e, 6).title, card(e, 7).title, card(e, 7).kind], ['receipts print (criterion 1)', 'invoices add up (criterion 1)', 'idea']);
}));

test('add refuses a title, a why, a plain line, criteria and a document on a card that changes the product, with or without what it names, and records nothing', withEnv({}, (e) => {
  tree(e);
  const texts = [['a title'], ['--why', 'because'], ['--plain', 'A line.'], ['--c', '[see] it holds'], ['--doc', '-']];
  for (const text of texts) {
    refused(e, ['add', '--under', '2.1', ...text, ...words], /holds no text of its own: .* beside what it names; nothing is recorded/, { input: 'A document.' });
    if (text[0] === 'a title') for (const kind of ['task', 'defect', 'idea']) {
      const err = refused(e, ['add', 'a title', '--kind', kind, '--from', '2', '--plain', 'A line.', '--c', '[see] it holds', ...words], /holds no text of its own: .*; this one gives a title, a plain line and criteria and names none; nothing is recorded/);
      assert.match(err, /add --under <requirement>\.<n>/, 'the refusal says what to give instead');
      assert.match(err, /--kind requirement --from <branch>/, 'and how to propose what no requirement says');
    }
  }
  refused(e, ['add', 'a title', '--done', ...words], /holds no text of its own/);
  refused(e, list(e, [{ under: ['2.1'] }, { title: 'a title', plain: 'A line.' }]), /card 2 of the list: a card that changes the product holds no text of its own/);
  refused(e, list(e, ['a title']), /card 1 of the list: a card that changes the product holds no text of its own/);
  refused(e, list(e, [{ under: ['2.1'], criteria: ['[see] x'] }]), /this one gives criteria beside what it names/);

  refused(e, ['add', '--under', '2.4', ...words], /requirement 2 has criteria 1 to 3, got 4; nothing is recorded/);
  refused(e, ['add', '--under', '9.1', ...words], /there is no requirement 9/);
  refused(e, ['add', '--under', '2.1', '--kind', 'requirement', ...words], /a requirement hangs under another by --from/);
  refused(e, ['add', '--under', '2.1', '--result', 'record', ...words], /is a matter, work that does not change the product .*, and names requirement 2/);

  owner(e, ['add', 'call the supplier', '--for', 'owner', '--plain', 'Only you have the number.']);
  owner(e, ['add', 'a note of prices', '--result', 'record', '--plain', 'The prices.', '--c', '[see] each price has its source']);
  assert.deepEqual([card(e, 4).title, card(e, 5).title], ['call the supplier', 'a note of prices'], 'a matter keeps its own words');
}));

test('a defect names the criterion it breaks and the failing test or the command that shows it broken, and is refused without one or with one that passes', withEnv({}, (e) => {
  board(e);
  results(e, ['totals failed', 'rounding passed']);
  e.run(['run', 'fast']);
  refused(e, ['add', '--kind', 'defect', '--under', '2.1'], /a defect names the requirement it breaks and what shows it broken: the failing test, or a command that exits 1 while the fault is there; nothing is recorded/);
  refused(e, ['add', '--under', '2.1', '--test', 'totals'], /--test names the failing test of a defect: give --kind defect/);
  refused(e, ['add', '--kind', 'defect', '--under', '2.2', '--test', 'rounding'], /the test "rounding" passes on main \(R1\): it shows nothing broken; nothing is recorded/);

  const out = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'totals']);
  assert.match(out, /^3 breaks criterion 1 of requirement 2, which the owner agreed: it goes into Ready with no words of his$/m);
  const ev = added(e, 3);
  for (const k of TEXT) assert.equal(ev[k], undefined, `the record of the defect holds no ${k}`);
  assert.deepEqual(ev.red_test, { test: 'totals', check: 'fast' });
  const c = card(e, 3);
  assert.equal(c.title, 'invoices add up (criterion 1): the test "totals" fails');
  assert.deepEqual(said(e, 3), ['every total adds up', 'the test "totals" passes']);
  assert.deepEqual(read(e).namedTests(c, 1).tests, ['totals'], 'the test that shows it broken proves it mended');
  assert.match(e.ok(['show', '3']), /^brings the code to criterion 1 of requirement 2 · shown broken by the test "totals"$/m);

  const fine = probeScript(e, 'fine.mjs', 'process.exit(0)\n');
  const broken = probeScript(e, 'broken.mjs', 'process.exit(1)\n');
  const runs = e.events().filter((x) => x.do === 'card.add').length;
  const passes = e.run(['add', '--kind', 'defect', '--under', '2.2', '--probe', fine]);
  assert.equal(passes.code, 1);
  assert.match(passes.err, /the probe passes already: it shows nothing broken \(R\d+\); no card is filed/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, runs);
  e.ok(['add', '--kind', 'defect', '--under', '2.2', '--probe', broken]);
  assert.equal(card(e, 4).title, 'invoices add up (criterion 2): broken');
  assert.equal(card(e, 4).probes.length, 1);
}));

test('a card reads as its requirement does after the requirement is edited, follows each criterion by its words, and keeps what it was built to once it is done', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', '--under', '2.2']);
  owner(e, ['add', '--under', '2.3']);
  owner(e, ['add', '--under', '2.1']);
  e.ok(['done', '6', '--note', 'built']);
  const edit = e.ok(['edit', '2', '--title', 'invoices are right', '--replace-c', '[see] the tax is rounded once', '--replace-c', '[see] every total adds up', '--replace-c', '[see] a discount comes before the tax', ...words]);
  assert.doesNotMatch(edit, /^C1 filed/m, edit);
  assert.deepEqual([card(e, 4).title, said(e, 4)], ['invoices are right (criterion 1)', ['the tax is rounded once']], 'its criterion moved, and the card with it');
  assert.deepEqual([card(e, 6).title, said(e, 6)], ['invoices add up (criterion 1)', ['every total adds up']], 'a done card keeps the words it was built to');
  owner(e, ['edit', '2', '--replace-c', '[see] the tax is rounded once', '--replace-c', '[see] every total adds up']);
  assert.deepEqual(said(e, 5), [], 'a criterion that is gone leaves the card with none');
  assert.equal(read(e).unshaped(card(e, 5)), true);
  owner(e, ['edit', '2', '--replace-c', '[see] the tax is rounded to the cent', '--replace-c', '[see] every total adds up']);
  assert.deepEqual(said(e, 4), ['the tax is rounded to the cent'], 'a criterion worded anew in its place is the same one');
}));

test('an edit changes what a card names and gives it no text, an older card takes none either, and naming puts its requirement in place of its words', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', '--under', '2.1']);
  for (const text of [['--title', 'x'], ['--why', 'x'], ['--plain', 'A line.'], ['--c', '[see] x'], ['--add-c', '[see] x'], ['--replace-c', '[see] x'], ['--doc', '-']]) {
    refused(e, ['edit', '4', ...text, ...words], /card 4 holds no text of its own: it reads as the criteria it names, so it takes no .*; nothing is recorded/, { input: 'A document.' });
  }
  const out = owner(e, ['edit', '4', '--under', '3.1', '--difficulty', 'hard']);
  assert.match(out, /^4 edited: difficulty, what it brings the code to, from_cards · /m);
  assert.deepEqual([card(e, 4).title, said(e, 4), card(e, 4).difficulty], ['receipts print (criterion 1)', ['a receipt prints'], 'hard']);
  assert.deepEqual(e.json(['show', '4']).links.from, [3], 'it stands under what it names now');
  refused(e, ['edit', '4', '--unfrom', '3', ...words], /card 4 brings the code to requirement 3, so it stands under it/);
  refused(e, ['home', '4', '2'], /card 4 stands under what it brings the code to/);
  refused(e, ['edit', '4', '--kind', 'requirement', ...words], /brings the code to a requirement and holds no text: a requirement has words of its own/);
  refused(e, ['edit', '4', '--result', 'record', ...words], /brings the code to a requirement and holds no text: a matter has words of its own/);
  refused(e, ['edit', '4', '--kind', 'defect', ...words], /card 4 has neither a failing test nor a command/);

  // a record of a card filed with its own words, as older boards hold them
  const all = e.events();
  const n = Math.max(...all.map((x) => x.n)) + 1;
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), `${JSON.stringify({ id: `older.${n}`, n, at: all.find((x) => x.n === n - 1).at, by: 'lead', do: 'card.add', no: 5, title: 'print the footer', plain: 'A footer.', criteria: [{ text: 'the footer prints', by: 'see' }], kind: 'task', from_cards: [card(e, 3).id], rank: 5 })}\n`);
  assert.deepEqual([card(e, 5).title, said(e, 5)], ['print the footer', ['the footer prints']], 'an older card keeps its words');
  refused(e, ['edit', '5', '--title', 'print a footer', ...words], /card 5 changes the product, so it holds no text of its own: .* so it takes no title; nothing is recorded/);
  e.ok(['edit', '5', '--under', '2.1']);
  assert.deepEqual([card(e, 5).title, card(e, 5).plain, said(e, 5)], ['invoices add up (criterion 1)', 'Every invoice adds up.', ['every total adds up']]);
}));

test('a card that travels with a change reads as the change leaves its requirement, and takes the criteria the change brings when it names none', withEnv({}, (e) => {
  tree(e);
  const out = owner(e, ['add', '--under', '2']);
  assert.match(out, /^card 4 names no criterion of requirement 2 yet: name one \(.*edit 4 --under 2\.<n>\), or bring the one it builds with it \(.*edit 2 --add-c "<criterion>" --with 4\)$/m);
  assert.deepEqual([card(e, 4).title, said(e, 4)], ['invoices add up (no criterion yet)', []]);
  e.ok(['edit', '2', '--add-c', '[see] the currency stands beside the total', '--with', '4', ...words]);
  assert.deepEqual([card(e, 4).title, said(e, 4)], ['invoices add up (criterion 4)', ['the currency stands beside the total']]);
  assert.equal(card(e, 2).criteria.length, 3, 'the text in force holds until the card lands');
  refused(e, ['add', '--under', '2.4', ...words], /requirement 2 has criteria 1 to 3, got 4: C1, on its way, brings one of that number/);
  owner(e, ['add', '--under', '2']);
  e.ok(['edit', '2', '--with', '5']);
  assert.deepEqual(said(e, 5), ['the currency stands beside the total']);
  owner(e, ['edit', '5', '--under', '2.1', '--under', '2.4']);
  assert.deepEqual(said(e, 5), ['every total adds up', 'the currency stands beside the total'], 'it may name what the change brings by number');
  e.ok(['done', '4', '--note', 'built']);
  e.ok(['done', '5', '--note', 'built']);
  e.ok(['cut', 'C1', '--finished', '--note', 'all of it']);
  assert.equal(card(e, 2).criteria.length, 4, 'the change is in force');
  assert.deepEqual([card(e, 4).title, said(e, 5).length], ['invoices add up (criterion 4)', 2]);

  refused(e, ['add', '--under', '1', ...words], /no agreed requirement behind it is taken in by nobody/);
  e.ok(['add', '--under', '1']);
  e.ok(['add', 'the till opens', '--kind', 'requirement', '--from', '1', '--plain', 'The till opens.', '--c', '[see] the till opens at eight', '--with', '6', ...words]);
  assert.deepEqual([card(e, 6).title, said(e, 6)], ['the till opens (criterion 1)', ['the till opens at eight']], 'a card that brings a new requirement reads as it');
}));

test('a test a report names on a card stands on the criterion of the requirement, and the card lands once it passes', withEnv({}, (e) => {
  board(e);
  results(e, ['totals failed', 'rounding passed']);
  owner(e, ['add', '--under', '2.1']);
  const open = e.ok(['dispatch', '3', '--by', 'lead']);
  const wt = wtOf(open);
  assert.match(open, /^B1 open/m);
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), 'invoices-add-up', 'the branch is named by the work of the card, not by the criterion it brings, and holds no number of the board');
  results(e, ['totals passed', 'rounding passed'], wt);
  const r = report(e, 'B1', wt, { 3: { state: 'done', proof: 'the totals test passes', tests: { '3.1': ['totals'] } } });
  assert.equal(r.code, 0, r.all);
  const named = e.events().find((x) => x.do === 'criterion.tests');
  assert.deepEqual([named.card, named.criterion, named.tests], [card(e, 2).id, 0, ['totals']], 'the criterion is the requirement\'s');
  assert.deepEqual(read(e).namedTests(card(e, 3), 0)?.tests, ['totals'], 'and the card is proven by the same test');
  assert.ok(card(e, 3).landed, r.all);
  assert.equal(card(e, 3).title, 'invoices add up (criterion 1)');
}));

test('a board with no requirement tree files a card with its own words, as before', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', 'print the footer', '--plain', 'A footer.', '--c', '[see] the footer prints']);
  assert.deepEqual([card(e, 1).title, said(e, 1)], ['print the footer', ['the footer prints']]);
}));
