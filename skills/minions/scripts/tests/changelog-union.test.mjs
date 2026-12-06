import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpDir, git } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const ADDED = '### Added\n\n';
const DRIVER = path.join(REPO, 'scripts', 'changelog-merge.mjs');

function repoWithChangelog(prefix, text) {
  const dir = tmpDir(prefix);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'merge.changelog.driver', `node ${JSON.stringify(DRIVER)} %O %A %B %L %S %X %Y`);
  fs.copyFileSync(path.join(REPO, '.gitattributes'), path.join(dir, '.gitattributes'));
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}

test('two batches that each add a different line under Unreleased in the changelog land one after the other without a conflict, and both lines stay', () => {
  const dir = repoWithChangelog('minions-changelog-union-', fs.readFileSync(path.join(REPO, 'CHANGELOG.md'), 'utf8'));

  const base = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(base.includes(ADDED), 'the changelog has an Added heading under Unreleased');
  const addLine = (text, line) => fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), base.replace(ADDED, `${ADDED}- ${line}\n`));

  git(dir, 'checkout', '-q', '-b', 'one');
  addLine(base, 'Alpha line from the first batch.');
  git(dir, 'commit', '-q', '-am', 'one');
  git(dir, 'checkout', '-q', '-b', 'two', 'main');
  addLine(base, 'Beta line from the second batch.');
  git(dir, 'commit', '-q', '-am', 'two');

  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'one');
  git(dir, 'checkout', '-q', 'two');
  git(dir, 'merge', '-q', '--no-edit', 'main');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'two');

  const result = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.doesNotMatch(result, /^(<{7}|={7}|>{7})/m);
  assert.match(result, /^- Alpha line from the first batch\.$/m);
  assert.match(result, /^- Beta line from the second batch\.$/m);
});

test('two batches that reword the same line of the changelog stop with a conflict that shows both versions once, and lines added beside it elsewhere still merge', () => {
  const base = '# Changelog\n\n## Unreleased\n\n### Added\n\n- Kept entry.\n\n### Fixed\n\n- The board page lost a rule when you replaced it.\n- Another entry stays as it is.\n\n## 0.2.0 (2026-12-05)\n\n- Older entry.\n';
  const dir = repoWithChangelog('minions-changelog-reword-', base);
  const old = '- The board page lost a rule when you replaced it.';
  const first = '- Replacing a rule on the board page dropped what it lets into Ready.';
  const second = '- Replacing a rule on the board page kept only one of the things it reaches.';
  const branch = (name, added, line) => {
    git(dir, 'checkout', '-q', '-b', name, 'main');
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), base.replace(ADDED, `${ADDED}- ${added}\n`).replace(old, line));
    git(dir, 'commit', '-q', '-am', name);
  };
  branch('one', 'Alpha line from the first batch.', first);
  branch('two', 'Beta line from the second batch.', second);

  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'one');
  git(dir, 'checkout', '-q', 'two');
  const merged = spawnSync('git', ['merge', '-q', '--no-edit', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(merged.status, 0, 'the merge stops');
  assert.match(git(dir, 'diff', '--name-only', '--diff-filter=U'), /^CHANGELOG\.md$/m);

  const result = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.match(result, /^- Beta line from the second batch\.\n- Alpha line from the first batch\.$/m);
  assert.equal(result.match(/^<{7}/gm)?.length, 1);
  const conflict = /^<{7}[^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7}/m.exec(result);
  assert.ok(conflict, 'one conflict, in the usual form');
  assert.equal(conflict[1], `${second}\n`);
  assert.equal(conflict[2], `${first}\n`);
  assert.doesNotMatch(result, /^\|{7}/m);
  assert.ok(result.includes('- Another entry stays as it is.\n'));
});
