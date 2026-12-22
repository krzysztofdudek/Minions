import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf } from '../board.mjs';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function reviewed(e) {
  e.board('g');
  commitFile(e.dir, 'CHANGELOG.md', '# Changelog\n\n## Unreleased\n', 'changelog');
  const totals = e.card('totals', '[see] totals add up', ['--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'totals.txt', 'right\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [totals]: { state: 'done', proof: 'totals.txt' } } }) });
  return { code: codeOf(e.ok(['review', 'B1'])), totals };
}

test('a finding that reads the changelog is refused with nothing recorded, and the refusal says what writes the line', withEnv({}, (e) => {
  const { code, totals } = reviewed(e);
  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', where: 'CHANGELOG.md:3', blocks: false, about: totals, done: ['[see] the line says what changed'] }], covered: 'all' });
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['verdict', 'V1', '--code', code]); }), false);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /reads CHANGELOG\.md: a remark on CHANGELOG\.md is no finding: each line of a version's section is the title of a requirement .*; nothing is recorded/);

  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', blocks: false, about: totals, probe: 'grep -q cent CHANGELOG.md', done: ['[run] the line names the cent'] }], covered: 'all' });
  assert.equal(e.wrote(() => assert.equal(e.run(['verdict', 'V1', '--code', code]).code, 1)), false);

  inbox(e, 'V1', { findings: [], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1/m);
}));
