import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf } from './helpers.mjs';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function reviewed(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, 'CHANGELOG.md', '# Changelog\n\n## Unreleased\n', 'changelog');
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } }) });
  return codeOf(e.ok(['review', 'B1']));
}

test('a finding that reads the changelog is refused with nothing recorded, and the refusal says what writes the line', withEnv({}, (e) => {
  const code = reviewed(e);
  const before = e.events().length;
  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', where: 'CHANGELOG.md:3', blocks: false, about: 1, done: ['[see] the line says what changed'] }], covered: 'all' });
  const refused = e.run(['verdict', 'V1', '--code', code]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /reads CHANGELOG\.md: a remark on CHANGELOG\.md is no finding: each line of a version's section is the title of a requirement .*; nothing is recorded/);
  assert.equal(e.events().length, before);

  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', blocks: false, about: 1, probe: 'grep -q cent CHANGELOG.md', done: ['[run] the line names the cent'] }], covered: 'all' });
  assert.equal(e.run(['verdict', 'V1', '--code', code]).code, 1);
  assert.equal(e.events().length, before);

  inbox(e, 'V1', { findings: [], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1/m);
}));
