import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo, parts, oneLocalDay } from '../board.mjs';

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('health shows the details behind a changed protection, a default and the debt', oneLocalDay(withEnv({}, (e) => {
  e.board('show it');
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  const loosen = e.card('loosen', '[see] ok', ['--area', 'ui']);
  e.card('later', '[see] ok', ['--area', 'api']);
  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  const wt = worktreeOf(e.ok(['dispatch', String(loosen)]));
  commitFile(wt, 'tests/a.test.js', 'test(1)\n', `${loosen}: fewer tests`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const state = e.state();
  assert.deepEqual(state.health.debt.limit, { cards: null, lines: null });
  assert.equal(state.health.protection.value, 1);
  const detail = (key) => e.json(['health', key]);
  const [change] = detail('protection').items;
  assert.deepEqual([change.label, change.fine, change.files[0].lines, change.files[0].path], ['B1', false, ['test(2)', 'test(3)'], 'tests/a.test.js']);
  assert.deepEqual(detail('defaults').items.map((x) => [x.label, x.default]), [['Q1', 'gold']]);
  assert.deepEqual(detail('debt').items.map((x) => x.label), ['B1']);
  assert.equal(e.run(['health', 'nothing']).code, 1);
})));

test('a repository whose checkout lies here again, told by repo add, drops its card from what waits for a checkout', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  e.board('two repositories');
  e.ok(['repo', 'add', 'other', other]);
  const theirs = e.card('theirs', '[see] looks right', ['--repo', 'other']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'repos.json'));
  assert.deepEqual(e.state().away.map((x) => [x.repo, x.cards]), [['other', [theirs]]]);
  e.ok(['repo', 'add', 'other', other]);
  assert.match(e.ok(['repo']), /other/);
  assert.deepEqual(e.state().away, []);
}));

test('a card names the repository it belongs to in the board and in show --json; a card of this record names none', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  e.board('two repositories', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['repo', 'add', 'other', other]);
  const theirs = e.card('theirs', '[see] looks right', ['--area', 'b', '--repo', 'other']);
  const mine = e.matter('mine', ['--c', '[see] looks right', '--area', 'a']);
  assert.equal(e.json(['show', String(theirs)]).repo, 'other');
  assert.equal(e.json(['show', String(mine)]).repo, null);
  const ready = e.state().columns.ready;
  assert.equal(ready.find((c) => c.no === theirs).repo, 'other');
  assert.equal(ready.find((c) => c.no === mine).repo, null);
}));
