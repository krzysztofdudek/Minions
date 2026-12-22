import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, commitFile } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const record = (dir) => {
  const events = path.join(dir, '.minions', 'events');
  return fs.readdirSync(events).sort().map((f) => fs.readFileSync(path.join(events, f), 'utf8')).join('');
};

function other(e, name) {
  const dir = path.join(e.base, name);
  makeRepo(dir);
  e.ok(['init', `${name} goal`, '--words', 'go'], { cwd: dir });
  e.ok(['set', 'product', name], { cwd: dir });
  return dir;
}

// the old board: a tree of three requirements, two quoting a source, and open cards under it linked to each other, besides a done card and a card under no requirement
function oldBoard(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'product', 'repo']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  fs.writeFileSync(path.join(e.dir, 'abc-1.txt'), 'Invoices\nEvery invoice shows the tax.\nThe total adds the lines.\n');
  e.ok(['source', 'jira:ABC-1', '--file', 'abc-1.txt']);
  e.ok(['tag', 'feature:x', '--title', 'invoices', '--words', 'x']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--tag', 'feature:x', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[owner] every total is the sum of its lines', '--words', 'agreed']);
  e.ok(['add', 'credit notes lower the total', '--kind', 'requirement', '--from', '1', '--plain', 'A credit note lowers the total.']);
  e.ok(['quote', '2', 'jira:ABC-1#3']);
  e.ok(['quote', '2.1', 'jira:ABC-1#2']);
  e.ok(['add', 'build the total', '--from', '2', '--plain', 'The total is built.', '--c', '[run] the total sums the lines', '--class', 'critical', '--words', 'w']);
  e.ok(['add', 'test the totals', '--from', '2', '--after', '4', '--plain', 'Totals are tested.']);
  e.ok(['add', 'a total that was done', '--from', '2', '--plain', 'Done.', '--words', 'w', '--done']);
  e.ok(['add', 'a rounding bug', '--kind', 'defect', '--from', '4', '--caused-by', '4', '--plain', 'Totals round twice.', '--words', 'w']);
  e.ok(['mark', '5', 'deferred', '--why', 'later', '--words', 'w']);
  e.ok(['add', 'a card of its own', '--plain', 'Under no requirement.', '--words', 'w']);
}

test('a requirement tree with its open cards, exported from one board and imported on another, arrives whole, in the stage it had, with its links under the new numbers', withEnv({}, (e) => {
  oldBoard(e);
  const dir = path.join(e.dir, 'tree');
  assert.match(e.ok(['requirements', 'export', dir]), /^exported 3 requirements to .* and 3 open cards under them to Open cards in it: 6 written, 0 unchanged$/m);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'Open cards')).sort(), ['4 build the total.md', '5 test the totals.md', '7 a rounding bug.md']);
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /^3 files read: the files and the board agree$/m, 'the board it came from reads its own export as before, its open cards apart');

  const neu = other(e, 'new');
  e.ok(['add', 'a card the new board had first', '--plain', 'First.', '--words', 'w'], { cwd: neu });
  const oldRecord = record(e.dir);
  const dry = e.ok(['requirements', 'import', dir, '--dry'], { cwd: neu });
  assert.match(dry, /^6 files of board \w+ read: 3 requirements and 3 open cards would be filed here/m);
  assert.match(dry, /^- Open cards\/5 test the totals\.md: card 5, an idea, parked$/m);
  assert.match(dry, /^--dry: nothing is recorded$/m);
  const out = e.ok(['requirements', 'import', dir, '--words', 'move the invoices here'], { cwd: neu });
  assert.match(out, /^moved from board \w+: 3 requirements and 3 open cards filed here/m);
  assert.match(out, /^numbers, there → here: 1 → 8, 2 → 2, 3 → 3, 4 → 4, 5 → 5, 7 → 7$/m);
  assert.equal(record(e.dir), oldRecord, 'the board the tree came from is as it was');

  const show = (no) => e.json(['show', String(no)], { cwd: neu });
  assert.deepEqual([8, 2, 3, 4, 5, 7].map((n) => [show(n).title, show(n).column]), [
    ['invoices are right', 'agreed'], ['the total adds the lines', 'agreed'], ['credit notes lower the total', 'ideas'],
    ['build the total', 'ready'], ['test the totals', 'parked'], ['a rounding bug', 'ready'],
  ]);
  const tree = e.json(['requirements'], { cwd: neu }).tree;
  assert.equal(tree[0].tag, 'feature:x');
  const top = tree[0].children[0];
  assert.deepEqual([top.card, top.children.map((n) => n.card)], [8, [2, 3]], 'each requirement hangs under the one it hung under there');
  assert.deepEqual(top.children[0].children.map((n) => [n.card, n.children.map((x) => x.card)]), [[4, [7]], [5, []]], 'each card hangs where it hung');
  const text = (no) => e.ok(['show', String(no)], { cwd: neu });
  assert.match(text(5), /^after: 4$/m, 'test the totals waits after build the total, as it did');
  assert.match(text(7), /^caused by: 4$/m, 'the bug is caused by build the total, as it was');
  assert.equal(show(4).class, 'critical');
  assert.match(text(4), /^ {2}1\. pending: \[run\] the total sums the lines/m);
  assert.match(text(2), /^accepted: owner$/m);
  const quotes = (j) => j.origin.quotes.map((q) => [q.ref, q.lines, q.text]);
  assert.deepEqual(quotes(show(2)), quotes(e.json(['show', '2'])), 'the requirement quotes what it quoted there');
  assert.equal(quotes(show(2)).length, 2);
  assert.match(e.ok(['show', '2'], { cwd: neu }), /^ {2}1\. jira:ABC-1, line 2 as quoted on the board it moved from: "Every invoice shows the tax\."$/m);
  assert.equal(show(1).title, 'a card the new board had first');

  const quiet = record(neu);
  assert.match(e.ok(['requirements', 'import', dir, '--words', 'again'], { cwd: neu }), /^the 6 files of board \w+ are all on this board already, moved before; nothing is recorded$/m);
  assert.equal(record(neu), quiet, 'moving the same files again files nothing a second time');
}));

test('a move the new board refuses leaves the old board as it was and adds nothing to the new one', withEnv({}, (e) => {
  oldBoard(e);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const neu = other(e, 'new');
  e.ok(['tag', 'feature:x', '--title', 'invoices', '--words', 'x'], { cwd: neu });
  e.ok(['tag', 'feature:x', '--close', '--words', 'closed'], { cwd: neu });
  const oldRecord = record(e.dir);
  const newRecord = record(neu);

  const closed = e.run(['requirements', 'import', dir, '--words', 'move it'], { cwd: neu });
  assert.notEqual(closed.code, 0, closed.all);
  assert.match(closed.out, /^1 invoices are right\.md: the tag feature:x is closed on this board/m);
  assert.match(closed.err, /the files cannot move onto this board in 1 place; nothing is recorded, here and on the board they came from/);

  e.ok(['tag', 'feature:x', '--reopen', '--words', 'open'], { cwd: neu });
  const reopened = record(neu);
  const card = path.join(dir, 'Open cards', '5 test the totals.md');
  fs.writeFileSync(card, fs.readFileSync(card, 'utf8').replace('after: 4', 'after: 99'));
  const broken = e.run(['requirements', 'import', dir, '--words', 'move it'], { cwd: neu });
  assert.notEqual(broken.code, 0, broken.all);
  assert.match(broken.out, /^Open cards\/5 test the totals\.md: after 99 is in no file of the folder/m);

  const asked = e.run(['requirements', 'import', path.join(e.base, 'nothing'), '--words', 'x'], { cwd: neu });
  assert.notEqual(asked.code, 0);
  fs.writeFileSync(card, fs.readFileSync(card, 'utf8').replace('after: 99', 'after: 4'));
  const unsaid = e.run(['requirements', 'import', dir], { cwd: neu });
  assert.notEqual(unsaid.code, 0, unsaid.all);
  assert.match(unsaid.err, /it needs his exact words/);

  assert.equal(record(e.dir), oldRecord, 'the old board is as it was');
  assert.notEqual(reopened, newRecord);
  assert.equal(record(neu), reopened, 'the new board holds nothing of the refused moves');
  assert.deepEqual(e.json(['requirements'], { cwd: neu }).tree, []);
}));

test('a card filed from finished work, a card put under a requirement by hand and one placed by the decision model move with the tree and keep their place', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[see] the total is the sum', '--words', 'agreed']);
  e.older(['add', 'build the total', '--from', '2', '--plain', 'The total is built.', '--words', 'w', '--done']);
  e.older(['add', 'totals round twice', '--kind', 'defect', '--from', '3', '--plain', 'Totals round twice.']);
  e.older(['add', 'show the total in bold', '--plain', 'The total stands out.']);
  e.ok(['home', '5', '2']);
  e.older(['add', 'a card of its own', '--plain', 'Under no requirement.']);
  const dir = path.join(e.dir, 'tree');
  assert.match(e.ok(['requirements', 'export', dir]), /^exported 2 requirements to .* and 2 open cards under them to Open cards in it: 4 written/m);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'Open cards')).sort(), ['4 totals round twice.md', '5 show the total in bold.md']);
  const head = (f) => fs.readFileSync(path.join(dir, 'Open cards', f), 'utf8');
  assert.match(head('4 totals round twice.md'), /^parent: 2$/m, 'the defect hangs under the requirement its finished work came from');
  assert.match(head('5 show the total in bold.md'), /^parent: 2$/m, 'a card put under a requirement by hand came from it');
  assert.doesNotMatch(head('5 show the total in bold.md'), /^home:/m);
  const sifted = path.join(dir, 'Open cards', '5 show the total in bold.md');
  fs.writeFileSync(sifted, head('5 show the total in bold.md').replace('parent: 2', 'home: 2 sifted 0.8'));

  const neu = other(e, 'new');
  const out = e.ok(['requirements', 'import', dir, '--words', 'move the invoices here'], { cwd: neu });
  assert.match(out, /^numbers, there → here: 1 → 1, 2 → 2, 4 → 4, 5 → 5$/m);
  const text = (no) => e.ok(['show', String(no)], { cwd: neu });
  assert.match(text(4), /^place in the tree: requirement 2 \(the total adds the lines\), .* · it came from it, linked by \S+ · builds a change on its way$/m);
  assert.match(text(5), /^place in the tree: no requirement behind it · the decision model reads it under requirement 2 \(the total adds the lines\), .* \(0\.80\)$/m);

  fs.writeFileSync(sifted, head('5 show the total in bold.md').replace('home: 2 sifted 0.8', 'home: 4'));
  const bad = other(e, 'bad');
  const quiet = record(bad);
  const refused = e.run(['requirements', 'import', dir, '--words', 'move it'], { cwd: bad });
  assert.notEqual(refused.code, 0, refused.all);
  assert.match(refused.out, /^Open cards\/5 show the total in bold\.md: home: 4 reads "<requirement> by hand"/m);
  assert.equal(record(bad), quiet, 'a refused move adds nothing');
}));

const folderOf = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));

test('after a move the advised folder is a fresh one beside the old one, and a save never changes another board\'s files', withEnv({}, (e) => {
  oldBoard(e);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const before = folderOf(dir);
  const neu = other(e, 'new');
  const moved = e.ok(['requirements', 'import', dir, '--words', 'move the invoices here'], { cwd: neu });
  const fresh = JSON.parse(moved.match(/requirements export ("[^"]+")/)[1]);
  assert.equal(path.dirname(fresh), path.dirname(dir), 'the advised folder sits beside the one the files came from');
  assert.equal(fs.existsSync(fresh), false, 'the advised folder is not there yet');
  assert.deepEqual(folderOf(dir), before, 'the move itself changes none of the old files');

  const clash = path.join(e.base, 'clash');
  fs.mkdirSync(clash);
  fs.writeFileSync(path.join(clash, '1 invoices are right.md'), '---\nno: 2\nboard: old-board\ntitle: invoices are right\nstage: agreed\n---\n');
  const refused = e.run(['requirements', 'export', clash], { cwd: neu });
  assert.notEqual(refused.code, 0, refused.all);
  assert.match(refused.all, /files of another board under the names this save writes: 1 invoices are right\.md/);
  assert.deepEqual(Object.keys(folderOf(clash)), ['1 invoices are right.md'], 'a refused save writes nothing');

  const shared = path.join(e.base, 'shared');
  fs.mkdirSync(shared);
  const kept = '---\nno: 1\nboard: old-board\ntitle: a requirement of the old board\nstage: agreed\n---\n';
  fs.writeFileSync(path.join(shared, '9 kept.md'), kept);
  e.ok(['requirements', 'export', shared], { cwd: neu });
  assert.equal(fs.readFileSync(path.join(shared, '9 kept.md'), 'utf8'), kept, 'another board\'s file stays as it was');
  assert.ok(fs.existsSync(path.join(shared, '1 invoices are right.md')), 'this board\'s own files are written beside it');

  e.ok(['requirements', 'export', fresh], { cwd: neu });
  assert.match(e.ok(['requirements', 'import', fresh, '--dry'], { cwd: neu }), /^\d+ files? read: the files and the board agree/m, 'the new board loads its own saved folder without a refusal about two boards');
  assert.deepEqual(folderOf(dir), before, 'the board the tree came from is as it was');
}));

test('a card that names criteria moves with them and no text: it names the same criteria under the new numbers, a defect its failing test, and reads as the requirement does there', withEnv({ traces: true }, (e) => {
  const words = ['--words', 'w'];
  e.ok(['init', 'g', ...words, '--check', 'fast=node -e 0']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', ...words]);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[see] the total is the sum', '--c', '[see] a line counts once', ...words]);
  e.ok(['add', '--under', '2.2', '--class', 'critical']);
  e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'a total of two lines']);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const cards = path.join(dir, 'Open cards');
  const [task, defect] = fs.readdirSync(cards).sort().map((f) => path.join(cards, f));
  assert.match(fs.readFileSync(task, 'utf8'), /^brings: 2\.2$/m);
  assert.doesNotMatch(fs.readFileSync(task, 'utf8'), /^## /m, 'its text stands in the file of the requirement');
  assert.match(fs.readFileSync(defect, 'utf8'), /^brings: 2\.1\ntest: a total of two lines$/m);

  const neu = other(e, 'new');
  e.ok(['add', 'receipts', '--kind', 'requirement', '--plain', 'Receipts print.'], { cwd: neu });
  const quiet = record(neu);
  const whole = fs.readFileSync(task, 'utf8');
  for (const [text, what] of [
    [whole.replace('brings: 2.2', 'brings: 2.9'), /brings 2\.9 is no criterion of the requirement: it has criteria 1 to 2/],
    [whole.replace('brings: 2.2', 'brings: 4.1'), /brings 4 is an open card, and a card brings the code to a requirement/],
    [whole.replace('brings: 2.2', 'brings: two'), /brings two reads <requirement>\.<n>/],
    [`${whole}\n## Why\n\nBecause.\n`, /holds no text of its own: take the section Why out/],
  ]) {
    fs.writeFileSync(task, text);
    const r = e.run(['requirements', 'import', dir, ...words], { cwd: neu });
    assert.equal(r.code, 1, r.all);
    assert.match(r.out, what);
  }
  fs.writeFileSync(task, whole);
  assert.equal(record(neu), quiet, 'a refused move records nothing');

  assert.match(e.ok(['requirements', 'import', dir, ...words], { cwd: neu }), /^numbers, there → here: 1 → 5, 2 → 2, 3 → 3, 4 → 4$/m);
  const show = (no) => e.json(['show', String(no)], { cwd: neu });
  const events = record(neu).split('\n').filter(Boolean).map((l) => JSON.parse(l)).sort((x, y) => x.n - y.n);
  const reads = (no) => fold(events).find('card', no).criteria.map((c) => c.text);
  assert.deepEqual([show(3).brings, reads(3), show(3).class], [[{ requirement: 2, criteria: [2] }], ['a line counts once'], 'critical']);
  assert.deepEqual([show(4).brings, reads(4)], [[{ requirement: 2, criteria: [1] }], ['the total is the sum', 'the test "a total of two lines" passes']]);
  const added = events.filter((x) => x.do === 'card.add' && x.brings);
  assert.equal(added.length, 2);
  for (const x of added) for (const k of ['title', 'why', 'plain', 'criteria', 'doc']) assert.equal(k in x, false, `the moved card holds no ${k}`);
}));

test('a moved requirement arrives with the owner\'s words and the day he agreed it, the tests its criteria name and the version it first worked in, and an open defect with the command that shows it', withEnv({}, (e) => {
  const cmd = 'node -e "process.exit(1)"';
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--c', '[run] the total is the sum', '--words', 'every invoice adds up, I want that']);
  e.ok(['probe', '1', '--test', 'a total of two lines', '--criterion', '1']);
  e.ok(['add', 'totals are bold', '--kind', 'requirement', '--plain', 'The total stands out.', '--c', '[owner] the total is bold', '--words', 'bold totals please, always']);
  e.ok(['edit', '2', '--difficulty', 'hard', '--area', 'print']);
  e.ok(['tick', '2', '--words', 'seen it']);
  e.ok(['release', '0.1.0', '--write', '--words', 'release it']);
  e.older(['add', 'a rounding bug', '--kind', 'defect', '--from', '1', '--plain', 'Totals round twice.', '--words', 'w', '--probe', cmd]);
  const agreed = e.ok(['show', '1']).match(/^ordered by: .*$/m)[0];
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const file = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  assert.match(file('2 totals are bold.md'), /^version: 0\.1\.0$/m);

  const neu = other(e, 'new');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  for (const f of files) fs.writeFileSync(path.join(dir, f), file(f).replace(/^- \d{4}-\d\d-\d\d "/gm, '- 2026-11-03 "'));
  e.ok(['requirements', 'import', dir, '--words', 'move them here'], { cwd: neu });
  const show = (no) => e.ok(['show', String(no)], { cwd: neu });
  assert.match(show(1), /^comes from: the owner's words on 2026-11-03: "every invoice adds up, I want that"$/m);
  assert.equal(show(1).match(/^ordered by: .*$/m)[0], agreed.replace(/\d{4}-\d\d-\d\d/, '2026-11-03'));
  assert.match(show(1), /a total of two lines/);
  assert.match(show(2), /^first worked in: 0\.1\.0, on the board it moved from$/m);
  assert.match(show(2), / · difficulty hard · .*area print · /);
  const defect = e.json(['list', 'cards'], { cwd: neu });
  assert.ok(defect);
  const moved = fs.readFileSync(path.join(neu, '.minions', 'events', fs.readdirSync(path.join(neu, '.minions', 'events'))[0]), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(moved.filter((x) => x.do === 'probe.add').map((x) => x.cmd), [cmd], 'the defect arrives with the command that shows it');

  const again = path.join(e.base, 'again');
  e.ok(['requirements', 'export', again], { cwd: neu });
  const kept = (d, f) => fs.readFileSync(path.join(d, f), 'utf8').replace(/^board: .*$/m, '');
  for (const f of files) assert.equal(kept(again, f), kept(dir, f).replace('stage: delivered', 'stage: agreed'), `${f} leaves the new board as it left the old one, his tick of a look apart`);
}));

test('a requirement or a card whose number no thing of the new board has keeps it, and the next number given is above all of them', withEnv({}, (e) => {
  oldBoard(e);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const neu = other(e, 'new');
  e.ok(['add', 'one', '--plain', 'One.', '--words', 'w'], { cwd: neu });
  e.ok(['add', 'two', '--plain', 'Two.', '--words', 'w'], { cwd: neu });
  assert.match(e.ok(['requirements', 'import', dir, '--words', 'move'], { cwd: neu }), /^numbers, there → here: 1 → 8, 2 → 9, 3 → 3, 4 → 4, 5 → 5, 7 → 7$/m);
  assert.match(e.older(['add', 'next', '--plain', 'Next.'], { cwd: neu }), /\b10\b/);
}));

// a requirement with a change the owner agreed, on its way with card 2
function changing(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax', '--words', 'the tax on every invoice, I want that']);
  e.ok(['add', 'the rate on every invoice', '--from', '1', '--plain', 'The rate is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '2']);
  e.ok(['change', 'agree', 'C1', '--words', 'yes, the rate on every invoice too']);
}

test('a requirement whose agreed change has come into force moves with the owner\'s words for the text in force', withEnv({}, (e) => {
  changing(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'rate.txt', 'x\n', 'the rate');
  e.ok(['land', '--here', '2', '--since', start]);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const said = fs.readFileSync(path.join(dir, '1 invoices show the tax.md'), 'utf8').match(/^- \d{4}-\d\d-\d\d "(.*)"$/gm).map((l) => l.slice(l.indexOf('"')));
  assert.deepEqual(said, ['"the tax on every invoice, I want that"', '"yes, the rate on every invoice too"']);
  const neu = other(e, 'new');
  e.ok(['requirements', 'import', dir, '--words', 'move'], { cwd: neu });
  const again = path.join(e.base, 'again');
  e.ok(['requirements', 'export', again], { cwd: neu });
  assert.match(fs.readFileSync(path.join(again, '1 invoices show the tax.md'), 'utf8'), /"yes, the rate on every invoice too"/);
}));

test('a change the owner agreed that is still on its way stops a move, and the save says so', withEnv({}, (e) => {
  changing(e);
  const dir = path.join(e.dir, 'tree');
  assert.match(e.ok(['requirements', 'export', dir]), /^agreed by the owner and still on their way, so not in these files: C1;/m);
  assert.match(e.ok(['requirements', 'import', dir, '--dry']), /the files and the board agree/);
  const neu = other(e, 'new');
  const quiet = record(neu);
  const refused = e.run(['requirements', 'import', dir, '--words', 'move'], { cwd: neu });
  assert.notEqual(refused.code, 0, refused.all);
  assert.match(refused.out, /^1 invoices show the tax\.md: C1, agreed by the owner, is still on its way/m);
  assert.equal(record(neu), quiet);
}));

test('a moved requirement keeps what it waits after, is related to and was caused by, and a moved defect what it says it breaks, under whatever numbers they get', withEnv({ traces: true }, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'cards are safe', '--kind', 'requirement', '--plain', 'Cards are safe.', '--words', 'w']);
  e.ok(['add', 'a card is reserved', '--kind', 'requirement', '--from', '1', '--plain', 'A card is reserved.', '--c', '[run] it is reserved', '--words', 'w']);
  e.ok(['add', 'every machine takes cards', '--kind', 'requirement', '--from', '1', '--plain', 'Every machine takes cards.', '--c', '[run] it takes', '--after', '2']);
  e.ok(['add', 'a card is freed', '--kind', 'requirement', '--from', '1', '--plain', 'A card is freed.', '--c', '[run] it is freed', '--related', '2']);
  e.older(['add', 'twice reserved', '--kind', 'defect', '--plain', 'A card is reserved twice.']);
  e.ok(['accept', '5', '--under', '2.1', '--words', 'w']);
  e.ok(['add', '--under', '4.1', '--class', 'critical']);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const neu = other(e, 'new');
  e.ok(['add', 'receipts', '--kind', 'requirement', '--plain', 'Receipts print.'], { cwd: neu });
  e.ok(['add', 'refunds', '--kind', 'requirement', '--plain', 'Refunds work.'], { cwd: neu });
  assert.match(e.ok(['requirements', 'import', dir, '--words', 'move'], { cwd: neu }), /^numbers, there → here: 1 → 7, 2 → 8, 3 → 3, 4 → 4, 5 → 5, 6 → 6$/m);
  const show = (no) => e.ok(['show', String(no)], { cwd: neu });
  assert.match(show(3), /^after: 8$/m);
  assert.match(show(4), /^related: 8\b/m);
  assert.match(show(5), /criterion 1 of requirement 8\b/);
  assert.match(JSON.stringify(e.json(['show', '6'], { cwd: neu }).brings), /"requirement":4/);
}));

test('a text put in force by a change that brings a new requirement carries the words of the yes to that requirement', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Tax.', '--c', '[see] an invoice shows the tax', '--words', 'the tax everywhere']);
  e.ok(['add', 'the rate', '--from', '1', '--plain', 'Rate.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--plain', 'Receipts.', '--c', '[see] a receipt prints', '--with', '2']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--in', 'C1']);
  e.ok(['accept', '3', '--words', 'yes to receipts and the rate together']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'rate.txt', 'x\n', 'the rate');
  e.ok(['land', '--here', '2', '--since', start]);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  assert.match(fs.readFileSync(path.join(dir, '1 invoices show the tax.md'), 'utf8'), /"the tax everywhere"\n- \d{4}-\d\d-\d\d "yes to receipts and the rate together"$/m);
}));

test('a requirement edited after the owner\'s yes arrives proposed, his yes not standing on the edited text', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'invoices show the rate', '--kind', 'requirement', '--plain', 'The rate is shown.', '--c', '[see] an invoice shows the rate', '--words', 'the rate on every invoice']);
  e.ok(['edit', '1', '--add-c', '[see] the rate has two digits']);
  const dir = path.join(e.dir, 'tree');
  e.ok(['requirements', 'export', dir]);
  const neu = other(e, 'new');
  assert.match(e.ok(['requirements', 'import', dir, '--words', 'move'], { cwd: neu }), /changed on board \w+ since the owner agreed it, so it arrives proposed/);
  const shown = e.ok(['show', '1'], { cwd: neu });
  assert.match(shown, /the rate has two digits/);
  assert.doesNotMatch(shown, /the rate on every invoice|^accepted: /m);
}));
