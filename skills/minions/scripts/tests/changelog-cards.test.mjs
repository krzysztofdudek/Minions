import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf, makeRepo, codeOf } from './helpers.mjs';
import { writeRelease } from '../lib/changelog.mjs';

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
const lastNo = (e) => e.events().filter((x) => x.do === 'card.add').sort((x, y) => x.n - y.n).at(-1).no;

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, 'CHANGELOG.md', OLD, 'changelog');
}

function add(e, title, ...more) {
  e.older(['add', title, '--plain', 'What you get.', ...more, ...words]);
  return lastNo(e);
}

function finish(e, no) {
  e.ok(['done', String(no), '--note', 'built']);
  e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
}

// a requirement under the one top branch, agreed, with nothing built yet
function leaf(e, top, title, ...more) {
  return add(e, title, '--kind', 'requirement', '--from', String(top), '--c', `[see] ${title} works`, ...more);
}

function cutDone(e, req) {
  e.ok(['cut', String(req), '--finished', '--note', 'all of it']);
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
}

// a requirement and the card that builds it, in the product
function built(e, top, title, ...more) {
  const req = leaf(e, top, title, ...more);
  const card = add(e, `build: ${title}`, '--from', String(req), '--c', '[see] ok', ...more);
  finish(e, card);
  cutDone(e, req);
  return req;
}

test("a batch lands without touching CHANGELOG.md, and the release prints its section and the requirements it holds without writing, writes it only with the owner's yes, and writes the same text again", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const req = leaf(e, top, 'The list exports as CSV');
  const card = add(e, 'export', '--from', String(req), '--c', '[see] it exports');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /Never edit CHANGELOG\.md: the landing refuses a batch that does/);
  commitFile(wt, 'export.txt', 'csv\n', 'export');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'export.txt' } } }) }), /B1 landed at/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  cutDone(e, req);

  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, /^## 0\.3\.0 \(2026-12-07\)$/m);
  assert.match(preview, new RegExp(`^1 requirement gives a line: ${req}; the section starts from what CHANGELOG\\.md holds under Unreleased$`, 'm'));
  assert.match(preview, new RegExp(`^  ${req} · added · The list exports as CSV · by ${card}$`, 'm'));
  assert.match(preview, /nothing is written/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  const before = e.events().length;
  assert.equal(e.run(['release', '0.3.0', '--write']).code, 1);
  assert.equal(e.events().length, before);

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
  assert.equal(e.events().filter((x) => x.do === 'release').length, 1);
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
  const partly = leaf(e, top, 'The list exports as a sheet');
  finish(e, add(e, 'half of the sheet', '--from', String(partly), '--c', '[see] ok'));
  add(e, 'the other half', '--from', String(partly), '--c', '[see] ok');
  const rate = add(e, 'the rate', '--from', String(tax), '--c', '[see] ok');
  e.ok(['edit', String(tax), '--title', 'An invoice shows the tax and its rate', '--with', String(rate), ...words]);
  e.ok(['retire', String(old), '--in', 'C1', '--into', String(total), ...words]);
  finish(e, rate);
  for (const t of ['off by a cent', 'off by two cents']) finish(e, add(e, t, '--kind', 'defect', '--from', String(total), '--c', '[see] ok'));
  finish(e, add(e, 'tidy the receipt', '--from', String(quiet), '--c', '[see] ok'));
  e.ok(['drop', String(gone), '--why', 'nobody faxes', ...words]);
  e.ok(['drop', String(unbuilt), '--why', 'nobody wants it', ...words]);
  const told = leaf(e, top, 'A refund is paid the same day');
  e.ok(['cut', String(told), '--finished', '--note', 'the product does it today: no card is cut from it']);
  finish(e, add(e, 'a refund came late', '--kind', 'defect', '--from', String(told), '--c', '[see] ok'));
  const named = leaf(e, top, 'A voucher works in every shop');
  const voucher = add(e, 'vouchers', '--from', String(named), '--c', '[see] ok');
  e.ok(['edit', String(named), '--title', `A voucher works in all 2 shops, see card ${top}, ${voucher}`, ...words]);
  finish(e, voucher);
  cutDone(e, named);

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

test("a title mended after the requirement was built gives its line as mended under the group it had, until new work is cut from it", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const told = leaf(e, top, 'A refund is paid');
  e.ok(['cut', String(told), '--finished', '--note', 'the product does it today']);
  release(e, '0.3.0');
  const total = built(e, top, 'A total adds up');
  const late = leaf(e, top, 'A voucher works');
  e.ok(['cut', String(late), '--finished', '--note', 'the product does it today']);
  finish(e, add(e, 'a voucher fails', '--kind', 'defect', '--from', String(late), '--c', '[see] ok'));
  for (const title of ['A total adds up to a cent', 'A total adds up to the cent']) e.ok(['edit', String(total), '--title', title, ...words]);
  e.ok(['edit', String(late), '--title', 'A voucher works in every shop', ...words]);
  const mended = section(e, '0.4.0');
  assert.match(group(mended, 'Added'), /^Added\n\n- A total adds up to the cent\n/);
  assert.match(group(mended, 'Fixed'), /- A voucher works in every shop\n/);
  assert.doesNotMatch(group(mended, 'Added'), /voucher/);
  e.ok(['cut', String(late), '--finished', '--note', 'nothing more']);
  assert.equal(section(e, '0.4.0'), mended);

  add(e, 'a cent is lost', '--kind', 'defect', '--from', String(total), '--c', '[see] ok');
  assert.match(section(e, '0.4.0'), /- A total adds up to the cent\n/);
  add(e, 'totals in two currencies', '--from', String(total), '--c', '[see] ok');
  assert.doesNotMatch(section(e, '0.4.0'), /A total adds up/);
}));

test("a requirement whose criteria change after it was built gives no line until the new text is built, and then stands in Changed", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const total = built(e, top, 'A total adds up');
  release(e, '0.3.0');
  finish(e, add(e, 'off by a cent', '--kind', 'defect', '--from', String(total), '--c', '[see] ok'));
  e.ok(['edit', String(total), '--title', 'A total adds up with tax', '--replace-c', '[see] the tax is in the total', ...words]);
  assert.doesNotMatch(section(e, '0.4.0'), /A total adds up/);
  release(e, '0.4.0');
  finish(e, add(e, 'tax in the total', '--from', String(total), '--c', '[see] ok'));
  cutDone(e, total);
  assert.match(group(section(e, '0.5.0'), 'Changed'), /- A total adds up with tax\n/);
}));

test("a requirement first built by a card filed after cutting finished, in place of a dropped one, stands in Added", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const csv = leaf(e, top, 'The list exports as CSV');
  const first = add(e, 'export', '--from', String(csv), '--c', '[see] ok');
  e.ok(['cut', String(csv), '--finished', '--note', 'all of it']);
  e.ok(['drop', String(first), '--why', 'built another way', ...words]);
  release(e, '0.3.0');
  finish(e, add(e, 'export, built another way', '--from', String(csv), '--c', '[see] ok'));
  assert.match(group(section(e, '0.4.0'), 'Added'), /- The list exports as CSV\n/);
}));

test("a requirement in the product at the last version with a defect open under it then is not new: retired it stands in Removed, repaired in Fixed", withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const fax = built(e, top, 'The fax number is printed');
  const total = built(e, top, 'A total adds up');
  const never = leaf(e, top, 'A telex is sent');
  const telex = add(e, 'telex', '--from', String(never), '--c', '[see] ok');
  e.ok(['cut', String(never), '--finished', '--note', 'all of it']);
  release(e, '0.3.0');
  const cut = add(e, 'the fax number is cut off', '--kind', 'defect', '--from', String(fax), '--c', '[see] ok');
  const cent = add(e, 'off by a cent', '--kind', 'defect', '--from', String(total), '--c', '[see] ok');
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
  finish(e, add(e, 'the page', '--from', String(page), '--c', '[see] ok', '--repo', 'other'));
  cutDone(e, page);
  const told = leaf(e, top, 'A receipt is printed');
  e.ok(['cut', String(told), '--finished', '--note', 'the product does it today']);
  release(e, '0.3.0', '--repo', 'other');
  release(e, '0.3.0');
  for (const no of [page, told]) e.ok(['drop', String(no), '--why', 'it goes', ...words]);
  assert.match(group(section(e, '0.4.0', '--repo', 'other'), 'Removed'), /^Removed\n\n- The other page opens\n*$/);
  assert.match(group(section(e, '0.4.0'), 'Removed'), /^Removed\n\n- A receipt is printed\n*$/);
}));

test('a batch that edits CHANGELOG.md is refused at its report, and lands once the change is taken out; a release written in its checkout lands', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'release', '--plain', 'Version 0.3.0 goes out.', '--c', '[see] released', '--area', 'r', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(wt, 'CHANGELOG.md', `${OLD}\n- one more\n`, '1: changelog');
  const input = JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^minions: B1 edits CHANGELOG\.md, and a batch does not: the release writes CHANGELOG\.md once, from the requirements the version's work added, changed, fixed or retired; nothing is recorded$/m);
  assert.match(r.err, /^do: take the change to CHANGELOG\.md out of .* \(git checkout main -- CHANGELOG\.md, then commit\)/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  git(wt, 'checkout', 'main', '--', 'CHANGELOG.md');
  git(wt, 'commit', '-q', '-m', '1: no changelog');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /B1 landed at/);

  const wt2 = wtOf(e.ok(['dispatch', '2']));
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--batch', 'B2', '--write', '--words', 'yes']);
  git(wt2, 'commit', '-q', '-am', '2: version 0.3.0');
  assert.match(e.ok(['report', 'B2', '--done', 'all', '--note', 'released'], { cwd: wt2 }), /B2 landed at/);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /## 0\.3\.0 \(2026-12-07\)\n\n### Fixed\n\n- A fix written before cards carried their lines\.\n/);
}));

test('a landing sends back a batch whose merge changes CHANGELOG.md against the target\'s tip, and the target stays where it was', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(e.dir, 'CHANGELOG.md', `${OLD}\n- one more\n`, 'release fix');
  git(wt, 'merge', '-q', '-m', '1: catch up with main', 'main');
  const input = JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } });
  assert.doesNotMatch(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /landed at/);
  git(e.dir, 'update-ref', 'refs/heads/main', start);
  const back = e.run(['land', 'B1']);
  assert.match(back.all, /^B1 back to you: B1 edits CHANGELOG\.md, and a batch does not: .*; main was not touched$/m);
  assert.match(back.all, /^do: take the change to CHANGELOG\.md out of .* \(git checkout main -- CHANGELOG\.md, then commit\)/m);
  assert.doesNotMatch(back.all, /landed at/);
  assert.equal(git(e.dir, 'rev-parse', 'refs/heads/main'), start);
  assert.equal(e.events().find((x) => x.do === 'batch.fail').kind, 'changelog');
}));

test('a release-note line given for a card in a report, whatever it holds, is refused with nothing recorded, and no command records one', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt }), /"changelog"/);
  const before = e.events().length;
  for (const changelog of [{ group: 'fixed', line: 'Totals add up.' }, 'fixed: Totals add up.', ['fixed: Totals add up.', 'added: Cents.'], 'none', []]) {
    for (const state of ['done', 'stuck']) {
      const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state, note: 'which total do they mean', changelog } } }) });
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, /card 1: no card carries a line for CHANGELOG\.md: the release writes each line from a requirement .*; take "changelog" out of the report; nothing is recorded/);
    }
  }
  assert.notEqual(e.run(['changelog', '1', 'fixed: Totals add up.']).code, 0);
  assert.equal(e.events().length, before);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } }) }), /B1 landed at/);
  assert.doesNotMatch(e.ok(['show', '1']), /^changelog/m);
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
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } }) }), /waits for a review/);
  const code = codeOf(e.ok(['review', 'B1']));
  assert.doesNotMatch(e.ok(['brief', 'V1']), /changelog|release note/i);
  const before = e.events().length;
  for (const changelog of [{ 1: 'fixed: Totals add up.' }, { 1: null }]) {
    const r = e.run(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'totals.txt', changelog }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /"changelog" in the verdict: no card carries a line for CHANGELOG\.md: .*; nothing is recorded/);
  }
  assert.equal(e.events().length, before);
  assert.match(e.ok(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'totals.txt' }) }), /^V1 approve: B1/m);
}));

test('a batch that edited CHANGELOG.md lands once it takes the file back as the target holds it now, even when the target changed it after the batch parted', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(wt, 'CHANGELOG.md', `${OLD}\n- mine\n`, '1: changelog');
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('Something old.', 'Something old, said better.'), 'release fix');
  const input = JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } });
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
  e.ok(['add', 'ideas', '--plain', 'The owner command lists ideas again.', '--c', '[see] ideas stay out of the list', '--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'tidy', '--plain', 'Nothing you see changes.', '--c', '[see] tidy', '--area', 'b', '--words', 'w']);
  e.ok(['probe', '1', 'grep -q "Ideas stay out of the owner command" CHANGELOG.md']);
  const refused = e.run(['dispatch', '1']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /^minions: card 1 waits for the release: a probe reads CHANGELOG\.md, and a batch may not edit that file/m);
  assert.match(e.ok(['show', '1']), /^blocked by: the release \(a probe reads CHANGELOG\.md\)$/m);
  assert.match(e.ok(['show', '1']), /^held by: the release$/m);
  assert.match(e.ok(['board']), /^.*\b1\b.*\(waits for the release\)$/m);
  assert.doesNotMatch(e.ok(['next']), /dispatch 1\b/);
  assert.equal(e.events().filter((x) => x.do === 'lead.open').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'batch.open').length, 0);
  wtOf(e.ok(['dispatch', '2']));
  assert.equal(e.events().filter((x) => x.do === 'lead.open').length, 0);
}));

test('the release step lists the cards that wait for it, and runs their probes on the section it wrote', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'ideas', '--plain', 'The owner command lists ideas.', '--c', '[see] ideas are out', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'headers', '--plain', 'Exports have no headers.', '--c', '[see] headers come with exports', '--area', 'b', '--words', 'w']);
  e.ok(['probe', '1', 'grep -q "The owner command no longer lists ideas" CHANGELOG.md']);
  e.ok(['probe', '2', 'grep -q "Exports come with headers" CHANGELOG.md']);
  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, /^2 cards wait for the release \(a probe reads CHANGELOG\.md\): 1 2$/m);
  assert.match(preview, /^  1 · P1 · written by hand, not by the release$/m);
  assert.match(preview, /^  2 · P2 · written by hand, not by the release$/m);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('- A fix written before cards carried their lines.', '- A fix written before cards carried their lines.\n- The owner command no longer lists ideas.'), 'mend the line');
  const written = e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.match(written, /^P1 of card 1: green \(R\d+\)$/m);
  assert.match(written, /^P2 of card 2: RED \(R\d+\)$/m);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /## 0\.3\.0 \(2026-12-07\)\n\n### Fixed\n\n- A fix written before cards carried their lines\.\n- The owner command no longer lists ideas\.\n/);
}));

test('a card whose checks read the release notes is declared done by a release whose check passes on the section it wrote, and stays in ready with its reason when the check is red', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'ideas', '--plain', 'The owner command lists ideas.', '--c', '[see] ideas are out', '--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'headers', '--plain', 'Exports have no headers.', '--c', '[see] headers come with exports', '--area', 'b', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['probe', '1', 'grep -q "The owner command no longer lists ideas" CHANGELOG.md']);
  e.ok(['probe', '2', 'grep -q "Exports come with headers" CHANGELOG.md']);
  commitFile(e.dir, 'CHANGELOG.md', OLD.replace('- A fix written before cards carried their lines.', '- A fix written before cards carried their lines.\n- The owner command no longer lists ideas.'), 'mend the line');
  const written = e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.match(written, /^P1 of card 1: green \(R\d+\)$/m);
  assert.match(written, /^card 1 is declared done, as its check passed on the section written · now in checking$/m);
  assert.match(written, /^P2 of card 2: RED \(R\d+\)$/m);
  assert.match(e.ok(['show', '1']), /^checking · /m);
  assert.match(e.ok(['show', '2']), /^ready · /m);
  assert.doesNotMatch(e.ok(['board']), /^.*\b1\b.*\(waits for the release\)$/m);
  assert.match(e.ok(['board']), /^.*\b2\b.*\(waits for the release\)$/m);
  const events = e.events();
  const declared = events.map((x) => x.do).lastIndexOf('card.done');
  assert.ok(events.slice(declared + 1).some((x) => x.do === 'run' && x.exit === 0), 'a check ran green after card 1 was declared done');
}));

test("release with --repo writes the version into that repository's CHANGELOG.md, with only the lines of the requirements that repository's cards brought", withEnv({}, (e) => {
  board(e);
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other]);
  const top = add(e, 'the shop', '--kind', 'requirement');
  built(e, top, 'A total adds up to the cent');
  const page = leaf(e, top, 'The other page opens');
  finish(e, add(e, 'other page', '--from', String(page), '--c', '[see] ok', '--repo', 'other'));
  cutDone(e, page);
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

test("several release-note lines for a card are refused as one is, with nothing recorded: quoted or split words of a command, a list in a report and a list in a verdict", withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'review.standard', 'before', '--words', 'review all']);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const lines = ['fixed: A total adds up to the cent.', 'added: An invoice shows the cent.'];
  const refusedWhole = (args, opts) => {
    const before = e.events().length;
    const r = e.run(args, opts);
    assert.notEqual(r.code, 0, r.all);
    assert.equal(e.events().length, before);
    return r.err;
  };
  assert.match(refusedWhole(['changelog', '1', ...lines]), /unknown command changelog/);
  assert.match(refusedWhole(['changelog', '1', 'fixed:', 'A', 'total', 'adds', 'up.']), /unknown command changelog/);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  const report = (more) => ({ cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', ...more } } }) });
  assert.match(refusedWhole(['report', 'B1', '-'], report({ changelog: lines })), /no card carries a line for CHANGELOG\.md/);
  e.ok(['report', 'B1', '-'], report({}));
  const code = codeOf(e.ok(['review', 'B1']));
  assert.match(refusedWhole(['verdict', 'V1', '-', '--code', code], { input: JSON.stringify({ findings: [], covered: 'all', changelog: { 1: lines } }) }), /no card carries a line for CHANGELOG\.md/);
}));
