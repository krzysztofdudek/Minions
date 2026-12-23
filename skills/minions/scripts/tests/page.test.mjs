import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo, parts, oneLocalDay } from './helpers.mjs';

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('the state counts from the start of today what changed, and health shows the details behind a changed protection, a default and the debt', oneLocalDay(withEnv({}, (e) => {
  e.ok(['init', 'show it', '--words', 'go']);
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', '[see] ok', '--area', 'api', '--words', 'w']);
  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.js', 'test(1)\n', '1: fewer tests');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const state = e.json(['board']);
  assert.deepEqual([state.since.cards, state.since.batches, state.since.words], [1, 1, 4]);
  assert.equal(state.board.since, state.since.at);
  assert.equal(state.today.landed, 1);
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
  e.ok(['init', 'two repositories', '--words', 'go']);
  e.ok(['repo', 'add', 'other', other]);
  e.ok(['add', 'theirs', '--c', '[see] looks right', '--repo', 'other', '--words', 'w']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'repos.json'));
  assert.deepEqual(e.json(['board']).away.map((x) => [x.repo, x.cards]), [['other', [1]]]);
  e.ok(['repo', 'add', 'other', other]);
  assert.match(e.ok(['repo']), /other/);
  assert.deepEqual(e.json(['board']).away, []);
}));

test('a card names the repository it belongs to in the board and in show --json; a card of this record names none', withEnv({}, (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['init', 'two repositories', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'product', 'none']);
  e.ok(['repo', 'add', 'other', other]);
  e.ok(['add', 'theirs', '--c', '[see] looks right', '--area', 'b', '--repo', 'other', '--words', 'w']);
  e.ok(['add', 'mine', '--c', '[see] looks right', '--area', 'a', '--words', 'w']);
  assert.equal(e.json(['show', '1']).repo, 'other');
  assert.equal(e.json(['show', '2']).repo, null);
  const ready = e.json(['board']).columns.ready;
  assert.equal(ready.find((c) => c.no === 1).repo, 'other');
  assert.equal(ready.find((c) => c.no === 2).repo, null);
}));

test('the state carries what a pull request to merge needs to be named and opened', () => {
  const views = fs.readFileSync(new URL('../lib/views.mjs', import.meta.url), 'utf8');
  assert.match(views, /kind === 'merge' \? \{ url, base, look, lookParts: seen \} : \{\}/);
  assert.match(views, /const outputKey = \(role\) => `runner\.\$\{role === 'visit' \? 'worker' : role\}\.output`;/, 'a visit\'s last line is read as its worker runner\'s output');
});
