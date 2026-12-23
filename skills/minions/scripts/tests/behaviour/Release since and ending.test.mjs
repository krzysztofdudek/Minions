import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf, probeScript } from '../board.mjs';

const words = ['--words', 'tak'];
const LOG = `# Changelog

## 0.1.0 (2026-12-01)

### Added

- Something old.
`;

function board(e, flags = []) {
  e.board('g', flags);
  commitFile(e.dir, 'CHANGELOG.md', LOG, 'changelog');
}

function land(e, card, batch, file) {
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, file, `${file}\n`, file);
  e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: file, no_test: 'no test of the suite can show this fault' } } }) });
}

const section = (e, version) => e.json(['release', version, '--date', '2026-12-19']);

test('The last version of a release is the newest of the releases in the record and the version tags of the repository, and the section holds only what landed after it.', withEnv({}, (e) => {
  board(e);
  const early = e.leaf('The list exports as CSV');
  const first = e.ok(['add', '--under', `${early}.1`, ...words]).match(/^(\d+) /m)[1];
  land(e, first, 'B1', 'early.txt');
  e.ok(['see', String(early), '--note', 'looked', '--by', 'tester']);
  git(e.dir, 'tag', 'v0.2.0');
  git(e.dir, 'tag', 'v0.9.0-rc1');
  const late = e.leaf('An invoice shows the tax');
  const second = e.ok(['add', '--under', `${late}.1`, ...words]).match(/^(\d+) /m)[1];
  land(e, second, 'B2', 'late.txt');
  e.ok(['see', String(late), '--note', 'looked', '--by', 'tester']);

  const next = section(e, '0.3.0');
  assert.deepEqual(next.leaves.map((x) => x.no), [late]);
  assert.equal(next.upgrade.from, '0.2.0');
  assert.doesNotMatch(next.section, /CSV/);
  assert.deepEqual(section(e, '0.2.0').leaves.map((x) => x.no), [early, late], 'the version being written is no last version of its own');
}));

test('What a release names as come into force since the last version holds no leaf that was delivered at that version and has only been repaired since.', withEnv({}, (e) => {
  board(e, e.passing());
  const leaf = e.leaf('The list exports as CSV', '[run] the file has a header');
  const card = e.ok(['add', '--under', `${leaf}.1`, ...words]).match(/^(\d+) /m)[1];
  const defect = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--probe', probeScript(e, 'broken.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('mend.txt') ? 0 : 1);\n"), ...words]).match(/^(\d+) /m)[1];
  land(e, card, 'B1', 'export.txt');
  e.ok(['release', '0.2.0', '--date', '2026-12-18', '--write', ...words]);
  fs.writeFileSync(path.join(e.dir, 'scratch.txt'), '');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-m', 'release 0.2.0');
  land(e, defect, 'B2', 'mend.txt');
  assert.equal(e.thing(defect).column, 'done');

  const next = section(e, '0.3.0');
  assert.deepEqual(next.leaves.filter((x) => x.group !== 'fixed'), []);
}));

test('Making a release prints each rule that ends with its tag, before the owner\'s yes and again when the section is written.', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:0.6.0', ...words]);
  e.ok(['decide', 'the shop stays open', '--scope', 'all', ...words]);
  const ends = /^1 rule ends with it and no longer reaches any brief; one that should last moves to an area:\n {2}.*the release keeps its old api.*\n {4}.*decide .*--replaces D\d+/m;

  const preview = e.ok(['release', '0.6.0', '--date', '2026-12-19']);
  assert.match(preview, ends);
  assert.doesNotMatch(preview, /the shop stays open/);
  assert.match(e.ok(['release', '0.6.0', '--date', '2026-12-19', '--write', ...words]), ends);
  assert.doesNotMatch(e.ok(['release', '0.6.0', '--date', '2026-12-19']), /ends with it/);
}));

test('Showing a requirement marked as being about the form of the code says that a release gives it no line.', withEnv({}, (e) => {
  board(e);
  const leaf = e.leaf('Files are small');
  const said = /^about the form of the code: a release gives it no line$/m;
  assert.doesNotMatch(e.ok(['show', String(leaf)]), said);
  e.ok(['form', String(leaf), ...words]);
  assert.match(e.ok(['show', String(leaf)]), said);
  e.ok(['form', String(leaf), '--off', ...words]);
  assert.doesNotMatch(e.ok(['show', String(leaf)]), said);
}));

test('a release starts from the newest version below the one written, a pre-release coming before its own release', withEnv({}, (e) => {
  board(e);
  const tags = { none: null, plain: 'v0.4.0', 'pre-release': 'v0.5.0-rc.1', newer: 'v0.5.0' };
  const starts = [
    // recorded          no tag       v0.4.0   v0.5.0-rc.1  v0.5.0
    ['none', [], [null, '0.4.0', null, '0.5.0']],
    ['pre-release', ['0.4.0-rc.1'], ['0.4.0-rc.1', '0.4.0', '0.4.0-rc.1', '0.5.0']],
    // the pre-release stays recorded under it
    ['plain', ['0.4.0'], ['0.4.0', '0.4.0', '0.4.0', '0.5.0']],
  ];
  const since = (version) => section(e, version).upgrade.from;
  const under = (tag, ask) => {
    if (tag) git(e.dir, 'tag', tag);
    const said = ask();
    if (tag) git(e.dir, 'tag', '-d', tag);
    return said;
  };
  for (const [name, recorded, expected] of starts) {
    for (const version of recorded) e.ok(['release', version, '--date', '2026-12-18', '--write', ...words]);
    for (const written of ['0.6.0', '0.6.0-rc.1']) {
      const said = Object.values(tags).map((tag) => under(tag, () => since(written)));
      assert.deepEqual(said, expected, `writing ${written}, ${name} recorded`);
    }
  }

  assert.equal(under('v0.5.0', () => since('0.5.0-rc.1')), '0.4.0', 'the release of the version written is newer than it');
  for (const version of ['0.4.0-rc.10', '0.4.0-rc.9', '0.4.0-alpha.1']) e.ok(['release', version, '--date', '2026-12-18', '--write', ...words]);
  assert.equal(since('0.4.0'), '0.4.0-rc.10', 'the version written does not count, so the newest below it does');
  assert.equal(since('0.4.0-rc.11'), '0.4.0-rc.10');
  assert.equal(since('0.4.0-rc.10'), '0.4.0-rc.9');
  assert.equal(since('0.4.0-rc.1'), '0.4.0-alpha.1');
}));
