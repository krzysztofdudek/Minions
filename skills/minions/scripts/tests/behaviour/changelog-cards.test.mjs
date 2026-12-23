import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf, makeRepo, codeOf, probeScript } from '../board.mjs';
import { writeRelease } from '../../lib/changelog.mjs';

const OLD = `# Changelog

What changed between versions.

## Unreleased

### Fixed

- A fix written before cards carried their lines.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`;

const words = ['--words', 'tak'];
const section = (e, version, ...more) => e.json(['release', version, ...more]).section;
// the record's entries, newest first
const acts = (e) => [...e.state().record].reverse();
const releases = (e) => acts(e).filter((x) => x.do === 'release').length;

function board(e) {
  e.board('g');
  commitFile(e.dir, 'CHANGELOG.md', OLD, 'changelog');
}

const filed = (e, args) => Number(e.ok(['add', ...args, ...words]).match(/^(\d+) /m)[1]);
const add = (e, title, ...more) => filed(e, [title, '--plain', 'What you get.', ...more]);
// a card that brings the code to the requirement; a second one of the same requirement reads the same
const work = (e, req, ...more) => filed(e, ['--under', `${req}.1`, '--again', ...more]);
const defect = (e, req) => filed(e, ['--kind', 'defect', '--under', `${req}.1`, '--again', '--probe', probeScript(e, 'broken.mjs', 'process.exit(1)\n')]);

function finish(e, no) {
  e.ok(['done', String(no), '--note', 'built']);
  e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
}

// a requirement under the one top branch, agreed, with nothing built yet
function leaf(e, top, title, ...more) {
  return add(e, title, '--kind', 'requirement', '--from', String(top), '--c', `[see] ${title} works`, ...more);
}

function proven(e, req) {
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
}

// a requirement and the card that builds it, in the product
function built(e, top, title, ...more) {
  const req = leaf(e, top, title, ...more);
  const card = work(e, req, ...more);
  finish(e, card);
  proven(e, req);
  return req;
}

test("a batch lands without touching CHANGELOG.md, and the release prints its section and the requirements it holds without writing, writes it only with the owner's yes, and writes the same text again", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const req = leaf(e, top, 'The list exports as CSV');
  const card = work(e, req);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /Never edit CHANGELOG\.md: the landing refuses a batch that does/);
  commitFile(wt, 'export.txt', 'csv\n', 'export');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'export.txt' } } }) }), /B1 landed at/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  proven(e, req);

  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, /^## 0\.3\.0 \(2026-12-07\)$/m);
  assert.match(preview, new RegExp(`^1 requirement gives a line: ${req}; the section starts from what CHANGELOG\\.md holds under Unreleased$`, 'm'));
  assert.match(preview, new RegExp(`^  ${req} · added · The list exports as CSV · by ${card}$`, 'm'));
  assert.match(preview, /nothing is written/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  assert.equal(e.wrote(() => assert.equal(e.run(['release', '0.3.0', '--write']).code, 1)), false);

  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  const text = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');
  assert.equal(text, `# Changelog

What changed between versions.

## 0.3.0 (2026-12-07)

### Added

- The list exports as CSV

### Fixed

- A fix written before cards carried their lines.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`);
  assert.equal(releases(e), 1);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'again']);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), text);
  assert.match(e.ok(['release', '0.4.0', '--date', '2026-12-08']), /^0 requirements give a line: none$/m);
}));

test("the release section holds one line for each requirement the version's work added, changed, fixed or retired, under its group and with no card or board number", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const tax = built(e, top, 'An invoice shows the tax');
  const total = built(e, top, 'A total adds up to the cent');
  const quiet = built(e, top, 'A receipt shows the date');
  const old = built(e, top, 'The old totals screen sums the invoices');
  const gone = built(e, top, 'The fax number is printed');
  const unbuilt = leaf(e, top, 'An idea nobody built');
  built(e, top, 'A price shows its currency');
  assert.match(section(e, '0.3.0'), /### Added\n\n- An invoice shows the tax\n- A total adds up to the cent\n- A receipt shows the date\n- The old totals screen sums the invoices\n- The fax number is printed\n- A price shows its currency\n/);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', ...words]);

  const export_ = built(e, top, 'The list exports as CSV');
  const partly = leaf(e, top, 'The list exports as a sheet', '--c', '[see] the sheet holds every column');
  finish(e, work(e, partly));
  filed(e, ['--under', `${partly}.2`]);
  const rate = work(e, tax);
  e.ok(['edit', String(tax), '--title', 'An invoice shows the tax and its rate', '--with', String(rate)]);
  e.ok(['retire', String(old), '--in', 'C1', '--into', String(total)]);
  e.ok(['change', 'agree', 'C1', ...words]);
  finish(e, rate);
  for (let i = 0; i < 2; i++) finish(e, defect(e, total));
  finish(e, work(e, quiet));
  e.ok(['drop', String(gone), '--why', 'nobody faxes', ...words]);
  e.ok(['drop', String(unbuilt), '--why', 'nobody wants it', ...words]);
  const told = leaf(e, top, 'A refund is paid the same day');
  proven(e, told);
  finish(e, defect(e, told));
  const named = leaf(e, top, 'A voucher works in every shop');
  const voucher = work(e, named);
  e.ok(['edit', String(named), '--title', `A voucher works in all 2 shops, see card ${top}, ${voucher}`, ...words]);
  finish(e, voucher);
  proven(e, named);

  const out = e.json(['release', '0.4.0', '--date', '2026-12-08']);
  assert.equal(out.section.trimEnd(), `## 0.4.0 (2026-12-08)

### Added

- The list exports as CSV
- A voucher works in all 2 shops, see

### Changed

- An invoice shows the tax and its rate

### Fixed

- A total adds up to the cent
- A refund is paid the same day

### Removed

- The old totals screen sums the invoices
- The fax number is printed`);
  assert.deepEqual(out.leaves.map((x) => x.no), [tax, total, old, gone, export_, told, named]);
}));

const group = (text, name) => text.split('### ').find((x) => x.startsWith(`${name}\n`)) ?? '';
const release = (e, version, ...more) => e.ok(['release', version, '--date', '2026-12-07', '--write', ...words, ...more]);

test("a title mended after the requirement was built gives its line as mended under the group it had, whatever work is cut from it later", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const told = leaf(e, top, 'A refund is paid');
  proven(e, told);
  release(e, '0.3.0');
  const total = built(e, top, 'A total adds up');
  const late = leaf(e, top, 'A voucher works');
  proven(e, late);
  finish(e, defect(e, late));
  for (const title of ['A total adds up to a cent', 'A total adds up to the cent']) e.ok(['edit', String(total), '--title', title, ...words]);
  e.ok(['edit', String(late), '--title', 'A voucher works in every shop', ...words]);
  const mended = section(e, '0.4.0');
  assert.match(group(mended, 'Added'), /^Added\n\n- A total adds up to the cent\n/);
  assert.match(group(mended, 'Fixed'), /- A voucher works in every shop\n/);
  assert.doesNotMatch(group(mended, 'Added'), /voucher/);

  defect(e, total);
  assert.match(section(e, '0.4.0'), /- A total adds up to the cent\n/);
  work(e, total);
  assert.match(section(e, '0.4.0'), /- A total adds up to the cent\n/, 'what its criteria say is proven, whatever cards are cut for it');
}));

test("a requirement whose criteria change after it was built gives no line with the new words until the new text is built, and then stands in Changed", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const total = built(e, top, 'A total adds up');
  release(e, '0.3.0');
  finish(e, defect(e, total));
  e.ok(['edit', String(total), '--title', 'A total adds up with tax', '--replace-c', '[see] the tax is in the total', ...words]);
  assert.match(group(section(e, '0.4.0'), 'Fixed'), /- A total adds up\n/);
  assert.doesNotMatch(section(e, '0.4.0'), /with tax/);
  release(e, '0.4.0');
  finish(e, work(e, total));
  proven(e, total);
  assert.match(group(section(e, '0.5.0'), 'Changed'), /- A total adds up with tax\n/);
}));

test("a requirement first built by a card filed in place of a dropped one stands in Added", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const csv = leaf(e, top, 'The list exports as CSV');
  const first = work(e, csv);
  e.ok(['drop', String(first), '--why', 'built another way', ...words]);
  release(e, '0.3.0');
  finish(e, work(e, csv));
  assert.match(group(section(e, '0.4.0'), 'Added'), /- The list exports as CSV\n/);
}));

test("a requirement in the product at the last version with a defect open under it then is not new: retired it stands in Removed, repaired in Fixed", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const fax = built(e, top, 'The fax number is printed');
  const total = built(e, top, 'A total adds up');
  const never = leaf(e, top, 'A telex is sent');
  const telex = work(e, never);
  release(e, '0.3.0');
  const cut = defect(e, fax);
  const cent = defect(e, total);
  release(e, '0.4.0');
  for (const no of [cut, telex, fax, never]) e.ok(['drop', String(no), '--why', 'nobody uses it', ...words]);
  finish(e, cent);
  assert.equal(section(e, '0.5.0', '--date', '2026-12-08').trimEnd(), `## 0.5.0 (2026-12-08)

### Fixed

- A total adds up

### Removed

- The fax number is printed`);
}));

test("a retired requirement gives its Removed line in the repository whose cards built it, and in no other", withEnv({}, (e) => {
  board(e);
  e.ok(['repo', 'add', 'other', makeRepo(path.join(e.base, 'other'))]);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const page = leaf(e, top, 'The other page opens');
  finish(e, work(e, page, '--repo', 'other'));
  proven(e, page);
  const told = leaf(e, top, 'A receipt is printed');
  proven(e, told);
  release(e, '0.3.0', '--repo', 'other');
  release(e, '0.3.0');
  for (const no of [page, told]) e.ok(['drop', String(no), '--why', 'it goes', ...words]);
  assert.match(group(section(e, '0.4.0', '--repo', 'other'), 'Removed'), /^Removed\n\n- The other page opens\n*$/);
  assert.match(group(section(e, '0.4.0'), 'Removed'), /^Removed\n\n- A receipt is printed\n*$/);
}));

test('a batch that edits CHANGELOG.md is refused at its report, and lands once the change is taken out; a release written in its checkout lands', withEnv({}, (e) => {
  board(e);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const releasing = e.card('release', '[see] released', ['--area', 'r']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(wt, 'CHANGELOG.md', `${OLD}\n- one more\n`, '1: changelog');
  const input = JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^minions: B1 edits CHANGELOG\.md, and a batch does not: the release writes CHANGELOG\.md once, from the requirements the version's work added, changed, fixed or retired; nothing is recorded$/m);
  assert.match(r.err, /^do: take the change to CHANGELOG\.md out of .* \(git checkout main -- CHANGELOG\.md, then commit\)/m);
  assert.equal(e.thing('B1').state, 'open');
  git(wt, 'checkout', 'main', '--', 'CHANGELOG.md');
  git(wt, 'commit', '-q', '-m', '1: no changelog');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /B1 landed at/);

  const wt2 = wtOf(e.ok(['dispatch', String(releasing)]));
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--batch', 'B2', '--write', '--words', 'yes']);
  git(wt2, 'commit', '-q', '-am', '2: version 0.3.0');
  assert.match(e.ok(['report', 'B2', '--done', 'all', '--note', 'released'], { cwd: wt2 }), /B2 landed at/);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /## 0\.3\.0 \(2026-12-07\)\n\n### Added\n\n- totals\n\n### Fixed\n\n- A fix written before cards carried their lines\.\n/);
}));

test('a landing sends back a batch whose merge changes CHANGELOG.md against the target\'s tip, and the target stays where it was', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(e.dir, 'CHANGELOG.md', `${OLD}\n- one more\n`, 'release fix');
  git(wt, 'merge', '-q', '-m', '1: catch up with main', 'main');
  const input = JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } });
  assert.doesNotMatch(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /landed at/);
  git(e.dir, 'update-ref', 'refs/heads/main', start);
  const back = e.run(['land', 'B1']);
  assert.match(back.all, /^B1 back to you: B1 edits CHANGELOG\.md, and a batch does not: .*; main was not touched$/m);
  assert.match(back.all, /^do: take the change to CHANGELOG\.md out of .* \(git checkout main -- CHANGELOG\.md, then commit\)/m);
  assert.doesNotMatch(back.all, /landed at/);
  assert.equal(git(e.dir, 'rev-parse', 'refs/heads/main'), start);
  assert.equal(e.thing('B1').fails[0].kind, 'changelog');
}));

test('a release-note line given for a card in a report, whatever it holds, is refused with nothing recorded, and no command records one', withEnv({}, (e) => {
  board(e);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt }), /"changelog"/);
  assert.equal(e.wrote(() => {
  for (const changelog of [{ group: 'fixed', line: 'Totals add up.' }, 'fixed: Totals add up.', ['fixed: Totals add up.', 'added: Cents.'], 'none', []]) {
    for (const state of ['done', 'stuck']) {
      const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [totals]: { state, note: 'which total do they mean', changelog } } }) });
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, new RegExp(`card ${totals}: no card carries a line for CHANGELOG\.md: the release writes each line from a requirement .*; take "changelog" out of the report; nothing is recorded`));
    }
  }
  assert.notEqual(e.run(['changelog', String(totals), 'fixed: Totals add up.']).code, 0);
  }), false);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } }) }), /B1 landed at/);
  assert.doesNotMatch(e.ok(['show', String(totals)]), /^changelog/m);
}));

test('the release section keeps what the file held, puts the groups in the order of the changelog rules and adds a line once', () => {
  const entries = [{ group: 'upgrade', line: 'Run the new command.' }, { group: 'fixed', line: 'B fixed.' }, { group: 'fixed', line: 'A fixed.' }];
  const first = writeRelease('# Changelog\n\n## Unreleased\n\nA word first.\n\n### Notes\n\n- kept\n\n### Fixed\n\n- A fixed.\n', '1.0.0', '2026-01-02', entries);
  assert.equal(first.text, '# Changelog\n\n## 1.0.0 (2026-01-02)\n\nA word first.\n\n### Before you upgrade\n\n- Run the new command.\n\n### Fixed\n\n- A fixed.\n- B fixed.\n\n### Notes\n\n- kept\n');
  assert.equal(writeRelease(first.text, '1.0.0', '2026-01-02', entries).text, first.text);
  assert.equal(writeRelease('', '0.1.0', '2026-01-02', [{ group: 'added', line: 'All of it.' }]).text, '# Changelog\n\n## 0.1.0 (2026-01-02)\n\n### Added\n\n- All of it.\n');
});

test("the reviewer's brief asks nothing about a release-note line, and a verdict that gives one is refused with nothing recorded", withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'review.standard', 'before', '--words', 'review all']);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } }) }), /waits for a review/);
  const code = codeOf(e.ok(['review', 'B1']));
  assert.doesNotMatch(e.ok(['brief', 'V1']), /changelog|release note/i);
  assert.equal(e.wrote(() => {
  for (const changelog of [{ 1: 'fixed: Totals add up.' }, { 1: null }]) {
    const r = e.run(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'totals.txt', changelog }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /"changelog" in the verdict: no card carries a line for CHANGELOG\.md: .*; nothing is recorded/);
  }
  }), false);
  assert.match(e.ok(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'totals.txt' }) }), /^V1 approve: B1/m);
}));

test('a batch that edited CHANGELOG.md lands once it takes the file back as the target holds it now, even when the target changed it after the batch parted', withEnv({}, (e) => {
  board(e);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(wt, 'CHANGELOG.md', `${OLD}\n- mine\n`, '1: changelog');
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('Something old.', 'Something old, said better.'), 'release fix');
  const input = JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } });
  assert.match(e.run(['report', 'B1', '-'], { cwd: wt, input }).err, /B1 edits CHANGELOG\.md, and a batch does not/);
  git(wt, 'checkout', 'main', '--', 'CHANGELOG.md');
  git(wt, 'commit', '-q', '-m', '1: no changelog');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /^B1 main changed CHANGELOG\.md, which this checkout changes too: merge main into your branch/m);
  git(wt, 'merge', '-q', '-m', '1: catch up with main', 'main');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /B1 landed at/);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /Something old, said better\./);
}));

test('a card whose probe reads CHANGELOG.md is not dispatched: it is shown as waiting for the release, and no lead is raised for it', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const ideas = e.card('ideas', '[see] ideas stay out of the list', ['--area', 'a', '--tag', 'feature:work']);
  const tidy = e.card('tidy', '[see] tidy', ['--area', 'b']);
  e.ok(['probe', String(ideas), 'grep -q "Ideas stay out of the owner command" CHANGELOG.md']);
  const refused = e.run(['dispatch', String(ideas)]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, new RegExp(`^minions: card ${ideas} waits for the release: a probe reads CHANGELOG\\.md, and a batch may not edit that file`, 'm'));
  assert.match(e.ok(['show', String(ideas)]), /^blocked by: the release \(a probe reads CHANGELOG\.md\)$/m);
  assert.match(e.ok(['show', String(ideas)]), /^held by: the release$/m);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`dispatch ${ideas}\\b`));
  assert.equal(e.run(['show', 'L1']).code, 1);
  assert.equal(e.run(['show', 'B1']).code, 1);
  wtOf(e.ok(['dispatch', String(tidy)]));
  assert.equal(e.run(['show', 'L1']).code, 1);
}));

test('the release step lists the cards that wait for it, and runs their probes on the section it wrote', withEnv({}, (e) => {
  board(e);
  const ideas = e.card('ideas', '[see] ideas are out', ['--area', 'a']);
  const headers = e.card('headers', '[see] headers come with exports', ['--area', 'b']);
  e.ok(['probe', String(ideas), 'grep -q "The owner command no longer lists ideas" CHANGELOG.md']);
  e.ok(['probe', String(headers), 'grep -q "Exports come with headers" CHANGELOG.md']);
  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, new RegExp(`^2 cards wait for the release \\(a probe reads CHANGELOG\\.md\\): ${ideas} ${headers}$`, 'm'));
  assert.match(preview, new RegExp(`^  ${ideas} · P1 · written by hand, not by the release$`, 'm'));
  assert.match(preview, new RegExp(`^  ${headers} · P2 · written by hand, not by the release$`, 'm'));
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('- A fix written before cards carried their lines.', '- A fix written before cards carried their lines.\n- The owner command no longer lists ideas.'), 'mend the line');
  const written = e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.match(written, new RegExp(`^P1 of card ${ideas}: green \\(R\\d+\\)$`, 'm'));
  assert.match(written, new RegExp(`^P2 of card ${headers}: RED \\(R\\d+\\)$`, 'm'));
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /## 0\.3\.0 \(2026-12-07\)\n\n### Fixed\n\n- A fix written before cards carried their lines\.\n- The owner command no longer lists ideas\.\n/);
}));

test('a card whose checks read the release notes is declared done by a release whose check passes on the section it wrote, and stays in ready with its reason when the check is red', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const ideas = e.card('ideas', '[see] ideas are out', ['--area', 'a', '--tag', 'feature:work']);
  const headers = e.card('headers', '[see] headers come with exports', ['--area', 'b', '--tag', 'feature:work']);
  e.ok(['probe', String(ideas), 'grep -q "The owner command no longer lists ideas" CHANGELOG.md']);
  e.ok(['probe', String(headers), 'grep -q "Exports come with headers" CHANGELOG.md']);
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('- A fix written before cards carried their lines.', '- A fix written before cards carried their lines.\n- The owner command no longer lists ideas.'), 'mend the line');
  const written = e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.match(written, new RegExp(`^P1 of card ${ideas}: green \\(R\\d+\\)$`, 'm'));
  assert.match(written, new RegExp(`^card ${ideas} is declared done, as its check passed on the section written · now in checking$`, 'm'));
  assert.match(written, new RegExp(`^P2 of card ${headers}: RED \\(R\\d+\\)$`, 'm'));
  assert.match(e.ok(['show', String(ideas)]), /^checking · /m);
  assert.match(e.ok(['show', String(headers)]), /^ready · /m);
  assert.doesNotMatch(e.ok(['show', String(ideas)]), /^held by: the release$/m);
  assert.match(e.ok(['show', String(headers)]), /^held by: the release$/m);
  const since = acts(e);
  const declared = since.findIndex((x) => x.do === 'card.done');
  assert.ok(since.slice(0, declared).some((x) => x.do === 'run' && x.state === 'done' && x.exit === 0), 'a check ran green after card 1 was declared done');
}));

test("release with --repo writes the version into that repository's CHANGELOG.md, with only the lines of the requirements that repository's cards brought", withEnv({}, (e) => {
  board(e);
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other]);
  const top = add(e, 'the shop', '--kind', 'requirement');
  built(e, top, 'A total adds up to the cent');
  const page = leaf(e, top, 'The other page opens');
  finish(e, work(e, page, '--repo', 'other'));
  proven(e, page);
  const before = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');

  assert.match(e.ok(['release', '0.3.0', '--date', '2026-12-07', '--repo', 'other']), new RegExp(`^1 requirement gives a line: ${page}$`, 'm'));
  assert.equal(fs.existsSync(path.join(other, 'CHANGELOG.md')), false);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--repo', 'other', '--write', '--words', 'yes, release it']);
  assert.equal(fs.readFileSync(path.join(other, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## 0.3.0 (2026-12-07)\n\n### Added\n\n- The other page opens\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), before);

  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  const text = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');
  assert.match(text, /^- A total adds up to the cent$/m);
  assert.doesNotMatch(text, /The other page opens/);
}));

test('release refuses a date that is not in the form yyyy-mm-dd and records nothing', withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  built(e, top, 'A total adds up to the cent');
  for (const date of ['7 December 2026', '2026/12/07', '07-12-2026', '2026-12-7']) {
    let r;
    const wrote = e.wrote(() => (r = e.run(['release', '0.3.0', '--date', date, '--write', '--words', 'yes, release it'])));
    assert.equal(r.code, 2, date);
    assert.match(r.err, /--date is yyyy-mm-dd/, date);
    assert.equal(wrote, false, date);
  }
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
}));

test("several release-note lines for a card are refused as one is, with nothing recorded: quoted or split words of a command, a list in a report and a list in a verdict", withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'review.standard', 'before', '--words', 'review all']);
  const totals = e.card('totals', '[see] totals add up', ['--area', 'a']);
  const lines = ['fixed: A total adds up to the cent.', 'added: An invoice shows the cent.'];
  const refusedWhole = (args, opts) => {
    let r;
    const wrote = e.wrote(() => { r = e.run(args, opts); });
    assert.notEqual(r.code, 0, r.all);
    assert.equal(wrote, false);
    return r.err;
  };
  assert.match(refusedWhole(['changelog', '1', ...lines]), /unknown command changelog/);
  assert.match(refusedWhole(['changelog', '1', 'fixed:', 'A', 'total', 'adds', 'up.']), /unknown command changelog/);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  const report = (more) => ({ cwd: wt, input: JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt', ...more } } }) });
  assert.match(refusedWhole(['report', 'B1', '-'], report({ changelog: lines })), /no card carries a line for CHANGELOG\.md/);
  e.ok(['report', 'B1', '-'], report({}));
  const code = codeOf(e.ok(['review', 'B1']));
  assert.match(refusedWhole(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'all', changelog: { 1: lines } }) }), /no card carries a line for CHANGELOG\.md/);
}));
