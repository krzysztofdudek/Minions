import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir, git } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const ADDED = '### Added\n\n';

test('two batches that each add a different line under Unreleased in the changelog land one after the other without a conflict, and both lines stay', () => {
  const dir = tmpDir('minions-changelog-union-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Test');
  fs.copyFileSync(path.join(REPO, '.gitattributes'), path.join(dir, '.gitattributes'));
  fs.copyFileSync(path.join(REPO, 'CHANGELOG.md'), path.join(dir, 'CHANGELOG.md'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');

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
