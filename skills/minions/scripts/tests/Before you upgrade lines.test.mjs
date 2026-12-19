import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git } from './helpers.mjs';

// the surface command prints the items that the surface file of the folder it runs in lists, one per line
const PRINTER = "import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync('surface.txt', 'utf8'));\n";

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'surface.cmd', script(e, 'surface.mjs', PRINTER), '--words', 'w']);
}

// a version written, committed and tagged, with the surface of its commit
function release(e, version, date, items) {
  commitFile(e.dir, 'surface.txt', `${items.join('\n')}\n`, `the surface of ${version}`);
  e.ok(['release', version, '--date', date, '--write', '--words', 'yes']);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', `release ${version}`);
  git(e.dir, 'tag', `v${version}`);
}

const changelog = (e) => fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8');

// writes the surface of the next version and returns the upgrade part of its release preview
function upgradeAfter(e, items) {
  commitFile(e.dir, 'surface.txt', `${items.join('\n')}\n`, 'the surface of the next version');
  return e.json(['release', '0.3.0', '--date', '2026-12-07']).upgrade;
}

test('a version section opens with Before you upgrade, naming each surface item the last version printed that this one renames or drops, with what to use instead; the first release names nothing', withEnv({}, (e) => {
  board(e);
  release(e, '0.2.0', '2026-12-05', ['run', 'run --cmd', 'runs', 'pr.visit.max', 'page /state']);
  assert.equal(changelog(e), '# Changelog\n\n## 0.2.0 (2026-12-05)\n');

  commitFile(e.dir, 'surface.txt', 'run\nrun --command\nruns\npr.visit.max\n', 'the surface of 0.3.0');
  const text = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(text, /^before you upgrade: 2 surface items gone or renamed since 0\.2\.0$/m);
  const out = e.json(['release', '0.3.0', '--date', '2026-12-07']);
  assert.deepEqual(out.upgrade, {
    from: '0.2.0',
    tag: 'v0.2.0',
    measured: true,
    why: null,
    lines: [
      '`run --cmd` is now `run --command`: anything that uses the old name breaks; use `run --command` instead.',
      '`page /state` is gone: anything that uses it breaks, and this version prints no item that takes its place, so stop using it.',
    ],
  });
  assert.equal(out.section, [
    '## 0.3.0 (2026-12-07)',
    '',
    '### Before you upgrade',
    '',
    ...out.upgrade.lines.map((l) => `- ${l}`),
    '',
  ].join('\n'));

  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes']);
  const written = changelog(e);
  assert.equal(written, `# Changelog\n\n## 0.3.0 (2026-12-07)\n\n### Before you upgrade\n\n${out.upgrade.lines.map((l) => `- ${l}`).join('\n')}\n\n## 0.2.0 (2026-12-05)\n`);
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'yes']);
  assert.equal(changelog(e), written, 'the same text when written again');
}));

test('a surface item whose one-word-off new name is one word off another item gone too is gone, and names that new item as what it may have become', withEnv({}, (e) => {
  board(e);
  release(e, '0.2.0', '2026-12-05', ['run', 'run --cmd', 'run --cmx', 'runs']);
  assert.deepEqual(upgradeAfter(e, ['run', 'run --command', 'runs']).lines, [
    '`run --cmd` is gone: anything that uses it breaks; the new items it may have become are `run --command`.',
    '`run --cmx` is gone: anything that uses it breaks; the new items it may have become are `run --command`.',
  ]);
}));

test('a surface item with two new names one word off it is gone and names both', withEnv({}, (e) => {
  board(e);
  release(e, '0.2.0', '2026-12-05', ['run', 'run --cmd', 'runs']);
  assert.deepEqual(upgradeAfter(e, ['run', 'run --command', 'run --json', 'runs']).lines, [
    '`run --cmd` is gone: anything that uses it breaks; the new items it may have become are `run --command`, `run --json`.',
  ]);
}));

test('without a tag for the last version its surface is not measured, and the section names nothing', withEnv({}, (e) => {
  board(e);
  commitFile(e.dir, 'surface.txt', 'run\n', 'the surface of 0.2.0');
  e.ok(['release', '0.2.0', '--date', '2026-12-05', '--write', '--words', 'yes']);
  const out = upgradeAfter(e, ['run', 'run --command']);
  assert.deepEqual(out, {
    from: '0.2.0',
    tag: null,
    measured: false,
    why: 'no tag v0.2.0 or 0.2.0 marks version 0.2.0 in this repository',
    lines: [],
  });
}));

test('without a surface command the release says the surface is not measured', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['release', '0.2.0', '--date', '2026-12-05', '--write', '--words', 'yes']);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'release 0.2.0');
  git(e.dir, 'tag', 'v0.2.0');
  const text = e.ok(['release', '0.3.0', '--date', '2026-12-07']);
  assert.match(text, /^before you upgrade: not measured, no surface command is set \(surface\.cmd\)$/m);
}));
