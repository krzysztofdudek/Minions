import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf, makeRepo } from './helpers.mjs';
import { writeRelease, parseChangelog } from '../lib/changelog.mjs';

const OLD = `# Changelog

What changed between versions.

## Unreleased

### Fixed

- A fix written before cards carried their lines.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`;

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, 'CHANGELOG.md', OLD, 'changelog');
}

test('a batch that reports a card with a changelog line lands without touching CHANGELOG.md, and the release writes the version from the cards it carries', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'export', '--plain', 'You cannot export the list.', '--c', '[see] it exports', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'tidy', '--plain', 'Nothing you see changes.', '--c', '[see] tidy', '--area', 'c', '--words', 'w']);
  const brief = e.ok(['dispatch', '1']);
  const wt = wtOf(brief);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /Never edit CHANGELOG\.md: the landing refuses a batch that does/);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /"changelog": \{"group": "fixed", "line": "…"\}/);
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: { group: 'Fixed', line: 'A total on an invoice is no longer off by one cent.' } } } }) });
  assert.match(out, /B1 landed at/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  assert.match(e.ok(['show', '1']), /^changelog: Fixed: A total on an invoice is no longer off by one cent\. \(/m);
  const [{ by, ...shown }] = e.json(['show', '1']).changelog;
  assert.deepEqual(shown, { group: 'fixed', title: 'Fixed', line: 'A total on an invoice is no longer off by one cent.', released: null });
  assert.ok(by);

  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'export.txt', 'csv\n', '2: export');
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'export.txt', changelog: 'added: You can export the list as CSV.' } } }) });
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt3, 'tidy.txt', 't\n', '3: tidy');
  e.ok(['report', 'B3', '-'], { cwd: wt3, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'tidy.txt' } } }) });
  e.ok(['changelog', '1', 'fixed: A total on an invoice adds up to the cent.']);

  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, /^## 0\.3\.0 \(2026-12-07\)$/m);
  assert.match(preview, /^2 cards carry a line: 1 2; the section starts from what CHANGELOG\.md holds under Unreleased$/m);
  assert.match(preview, /nothing is written/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), OLD);
  assert.equal(e.run(['release', '0.3.0', '--write']).code, 1);

  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  const text = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');
  assert.equal(text, `# Changelog

What changed between versions.

## 0.3.0 (2026-12-07)

### Added

- You can export the list as CSV.

### Fixed

- A fix written before cards carried their lines.
- A total on an invoice adds up to the cent.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`);
  assert.match(e.ok(['show', '1']), /^changelog: Fixed: A total on an invoice adds up to the cent\. \(released in 0\.3\.0\)$/m);
  const mend = e.run(['changelog', '1', 'fixed: something else']);
  assert.equal(mend.code, 1);
  assert.match(mend.err, /card 1's line went out with version 0\.3\.0/);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'again']);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), text);
  assert.match(e.ok(['release', '0.4.0', '--date', '2026-12-08']), /^0 cards carry a line: none$/m);
}));

test('a batch that edits CHANGELOG.md is refused at its report, and lands once the change is taken out; a release written in its checkout lands', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'release', '--plain', 'Version 0.3.0 goes out.', '--c', '[see] released', '--area', 'r', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  commitFile(wt, 'CHANGELOG.md', `${OLD}\n- one more\n`, '1: changelog');
  const input = JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: { group: 'fixed', line: 'Totals add up.' } } } });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^minions: B1 edits CHANGELOG\.md, and a batch does not: a card's line for the changelog goes on the card, in the report .*; nothing is recorded$/m);
  assert.match(r.err, /^do: take the change to CHANGELOG\.md out of .* \(git checkout main -- CHANGELOG\.md, then commit\)/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  git(wt, 'checkout', 'main', '--', 'CHANGELOG.md');
  git(wt, 'commit', '-q', '-m', '1: no changelog');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /B1 landed at/);

  const wt2 = wtOf(e.ok(['dispatch', '2']));
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--batch', 'B2', '--write', '--words', 'yes']);
  git(wt2, 'commit', '-q', '-am', '2: version 0.3.0');
  assert.match(e.ok(['report', 'B2', '--done', 'all', '--note', 'released'], { cwd: wt2 }), /B2 landed at/);
  assert.match(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), /## 0\.3\.0 \(2026-12-07\)\n\n### Fixed\n\n- A fix written before cards carried their lines\.\n- Totals add up\.\n/);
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

test('a changelog line in a report is refused with nothing recorded when its group is not one of the changelog groups', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', changelog: { group: 'improved', line: 'Better.' } } } }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1: the changelog group is one of upgrade, added, changed, fixed, removed, deprecated, security, got "improved"; nothing is recorded/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
}));

test('the release section keeps what the file held, puts the groups in the order of the changelog rules and adds a line once', () => {
  const entries = [{ group: 'upgrade', line: 'Run the new command.' }, { group: 'fixed', line: 'B fixed.' }, { group: 'fixed', line: 'A fixed.' }];
  const first = writeRelease('# Changelog\n\n## Unreleased\n\nA word first.\n\n### Notes\n\n- kept\n\n### Fixed\n\n- A fixed.\n', '1.0.0', '2026-01-02', entries);
  assert.equal(first.text, '# Changelog\n\n## 1.0.0 (2026-01-02)\n\nA word first.\n\n### Before you upgrade\n\n- Run the new command.\n\n### Fixed\n\n- A fixed.\n- B fixed.\n\n### Notes\n\n- kept\n');
  assert.equal(writeRelease(first.text, '1.0.0', '2026-01-02', entries).text, first.text);
  assert.equal(writeRelease('', '0.1.0', '2026-01-02', [{ group: 'added', line: 'All of it.' }]).text, '# Changelog\n\n## 0.1.0 (2026-01-02)\n\n### Added\n\n- All of it.\n');
  assert.deepEqual(parseChangelog('Before you upgrade: - Run it.'), { entry: { group: 'upgrade', line: 'Run it.' } });
  assert.deepEqual(parseChangelog(null), { entry: null });
  assert.match(parseChangelog('fixed:   ').error, /holds no words/);
});

test("the reviewer's brief shows each card's changelog line and asks to judge it", withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'review.standard', 'before', '--words', 'review all']);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: { group: 'fixed', line: 'Totals add up.' } } } }) }), /waits for a review/);
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /^   changelog line: Fixed: Totals add up\.$/m);
  assert.match(rb, /Judge each card's changelog line by the changelog rules/);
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

test('a card landed by hand is asked for its line for the release notes when it lands, and the release carries the line once it is given', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'export', '--plain', 'You cannot export the list.', '--c', '[see] it exports', '--area', 'b', '--words', 'w']);
  e.ok(['changelog', '2', 'added: You can export the list as CSV.']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'totals.txt', 'right\n', 'totals by hand');
  commitFile(e.dir, 'export.txt', 'csv\n', 'export by hand');
  const landed = e.ok(['land', '--here', '1', '2', '--since', start]);
  assert.match(landed, /^B1 landed at [0-9a-f]{7} · /m);
  assert.match(landed, /^card 1 has no changelog line, so the release notes will leave it out: minions changelog 1 "<group>: <line>", or minions changelog 1 --none if nobody using the product notices$/m);
  assert.doesNotMatch(landed, /^card 2 has no changelog line/m);
  assert.match(e.ok(['release', '0.3.0', '--date', '2026-12-07']), /^1 card carries a line: 2/m);
  e.ok(['changelog', '1', 'fixed: A total on an invoice adds up to the cent.']);
  assert.match(e.ok(['release', '0.3.0', '--date', '2026-12-07']), /^2 cards carry a line: 1 2/m);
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

test('the release step lists the cards that wait for it with what to mend, and runs their probes on the section it wrote', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'ideas', '--plain', 'The owner command lists ideas.', '--c', '[see] ideas are out', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'headers', '--plain', 'Exports have no headers.', '--c', '[see] headers come with exports', '--area', 'b', '--words', 'w']);
  e.ok(['probe', '1', 'grep -q "The owner command no longer lists ideas" CHANGELOG.md']);
  e.ok(['probe', '2', 'grep -q "Exports come with headers" CHANGELOG.md']);
  e.ok(['changelog', '1', 'fixed: The owner command no longer lists ideas.']);
  const preview = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(preview, /^2 cards wait for the release \(a probe reads CHANGELOG\.md\): 1 2$/m);
  assert.match(preview, /^  1 · P1 · written by hand, not by the release · to mend: Fixed: The owner command no longer lists ideas\.$/m);
  assert.match(preview, /^  2 · P2 · written by hand, not by the release · no line yet: minions changelog 2 "<group>: <line>"$/m);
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
  e.ok(['changelog', '1', 'fixed: The owner command no longer lists ideas.']);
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

test('a card carries several changelog lines: changelog takes each as its own quoted line, a report gives them as a list, and the release writes each under its group', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'export', '--plain', 'You cannot export the list.', '--c', '[see] it exports', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', '1: totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: [{ group: 'fixed', line: 'A total on an invoice is no longer off by one cent.' }, { group: 'added', line: 'An invoice shows the cent of its total.' }] } } }) });
  assert.deepEqual(e.json(['show', '1']).changelog.map((x) => [x.group, x.line]), [['fixed', 'A total on an invoice is no longer off by one cent.'], ['added', 'An invoice shows the cent of its total.']]);
  assert.match(e.ok(['show', '1']), /^changelog: Fixed: A total on an invoice is no longer off by one cent\. \(/m);
  assert.match(e.ok(['show', '1']), /^changelog: Added: An invoice shows the cent of its total\. \(/m);

  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'export.txt', 'csv\n', '2: export');
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'export.txt' } } }) });
  const set = e.ok(['changelog', '2', 'added: You can export the list as CSV.', 'upgrade: Run the export once to create its folder.']);
  assert.match(set, /^2 changelog: Added: You can export the list as CSV\.$/m);
  assert.match(set, /^2 changelog: Before you upgrade: Run the export once to create its folder\.$/m);
  assert.deepEqual(e.json(['show', '2']).changelog.map((x) => x.group), ['added', 'upgrade']);

  assert.match(e.ok(['release', '0.3.0', '--date', '2026-12-07']), /^2 cards carry a line: 1 2; the section starts from what CHANGELOG\.md holds under Unreleased$/m);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), `# Changelog

What changed between versions.

## 0.3.0 (2026-12-07)

### Before you upgrade

- Run the export once to create its folder.

### Added

- An invoice shows the cent of its total.
- You can export the list as CSV.

### Fixed

- A fix written before cards carried their lines.
- A total on an invoice is no longer off by one cent.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`);
  assert.match(e.ok(['show', '1']), /^changelog: Added: An invoice shows the cent of its total\. \(released in 0\.3\.0\)$/m);
}));

test('changelog keeps its single-line forms: words the shell split are one line again, and a malformed line among several is refused with nothing recorded', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['changelog', '1', 'fixed:', 'A', 'total', 'on', 'an', 'invoice', 'adds', 'up', 'to', 'the', 'cent.']);
  assert.deepEqual(e.json(['show', '1']).changelog.map((x) => [x.group, x.line]), [['fixed', 'A total on an invoice adds up to the cent.']]);
  const before = e.events().length;
  const bad = e.run(['changelog', '1', 'fixed: A total on an invoice adds up.', 'improved: Better.']);
  assert.equal(bad.code, 1, bad.all);
  assert.match(bad.err, /^minions: line 2 of 2: the changelog group is one of upgrade, added, changed, fixed, removed, deprecated, security, got "improved"; nothing is recorded$/m);
  assert.equal(e.events().length, before);
  assert.deepEqual(e.json(['show', '1']).changelog.map((x) => x.line), ['A total on an invoice adds up to the cent.']);
}));

test('release with --repo writes the version into that repository\'s CHANGELOG.md, with only the lines of that repository\'s cards', withEnv({}, (e) => {
  board(e);
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other]);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'other page', '--plain', 'The other page cannot be opened.', '--c', '[see] the page opens', '--area', 'b', '--repo', 'other', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'totals.txt', 'right\n', '1: totals');
  e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: { group: 'fixed', line: 'A total on an invoice is no longer off by one cent.' } } } }) });
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'page.txt', 'open\n', '2: other page');
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'page.txt', changelog: { group: 'fixed', line: 'The other page opens again.' } } } }) });
  const before = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');

  assert.match(e.ok(['release', '0.3.0', '--date', '2026-12-07', '--repo', 'other']), /^1 card carries a line: 2/m);
  assert.equal(fs.existsSync(path.join(other, 'CHANGELOG.md')), false);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--repo', 'other', '--write', '--words', 'yes, release it']);
  assert.equal(fs.readFileSync(path.join(other, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## 0.3.0 (2026-12-07)\n\n### Fixed\n\n- The other page opens again.\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), before);

  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes, release it']);
  const text = fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');
  assert.match(text, /^- A total on an invoice is no longer off by one cent\.$/m);
  assert.doesNotMatch(text, /The other page opens again/);
}));

test('changelog --none marks a card as having no line on purpose, so a card landed by hand is not asked for one', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'tidy', '--plain', 'Nothing you see changes.', '--c', '[see] tidy', '--area', 'b', '--words', 'w']);
  assert.match(e.ok(['changelog', '2', '--none']), /^2 carries no changelog line$/m);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'totals.txt', 'right\n', 'totals by hand');
  commitFile(e.dir, 'tidy.txt', 'tidy\n', 'tidy by hand');
  const landed = e.ok(['land', '--here', '1', '2', '--since', start]);
  assert.match(landed, /^card 1 has no changelog line, so the release notes will leave it out: /m);
  assert.doesNotMatch(landed, /^card 2 has no changelog line/m);
}));
