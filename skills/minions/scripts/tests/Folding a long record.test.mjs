import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile } from './helpers.mjs';
import { namedOutcomes } from '../lib/outcomes.mjs';
import { holdsCommit, anyBetween } from '../lib/git.mjs';

test('the outcome of a named test is the worst of the recorded tests whose whole name or last part it is', () => {
  const tests = [
    { name: 'board > pin', outcome: 'passed' }, { name: 'list > pin', outcome: 'skipped' }, { name: 'pin', outcome: 'passed' },
    { name: 'a > b > c', outcome: 'passed' }, { name: 'x > c', outcome: 'failed' }, { name: 'c', outcome: 'passed' }, { name: 'a > > d', outcome: 'passed' },
  ];
  const plainly = (name) => {
    const hits = tests.filter((t) => t.name === name || t.name.endsWith(` > ${name}`)).map((t) => t.outcome);
    return !hits.length ? 'missing' : hits.includes('failed') ? 'failed' : hits.every((o) => o === 'passed') ? 'passed' : 'skipped';
  };
  const names = ['pin', 'board > pin', 'c', 'b > c', 'a > b > c', 'd', '> d', 'a', 'in', 'b'];
  assert.deepEqual(namedOutcomes({ tests }, names), names.map((name) => ({ name, outcome: plainly(name) })));
  assert.deepEqual(namedOutcomes({ tests }, ['pin', 'c', 'b > c', 'in']).map((x) => x.outcome), ['skipped', 'failed', 'passed', 'missing']);
});

test('whether one commit holds another, and whether a stretch of history holds one of some commits, reads as git says it', withEnv({}, (e) => {
  const { dir } = e;
  const main = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  for (let i = 0; i < 3; i++) commitFile(dir, `a${i}.txt`, `${i}`);
  git(dir, 'checkout', '-q', '-b', 'side', 'HEAD~2');
  for (let i = 0; i < 2; i++) commitFile(dir, `b${i}.txt`, `${i}`);
  git(dir, 'checkout', '-q', main);
  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge the side', 'side');
  commitFile(dir, 'c.txt', 'c');
  git(dir, 'checkout', '-q', '-b', 'apart', 'HEAD~2');
  commitFile(dir, 'd.txt', 'd');
  git(dir, 'checkout', '-q', main);
  const list = (...args) => git(dir, 'rev-list', ...args).split('\n').filter(Boolean);
  const all = list('--all');
  assert.ok(all.length >= 8);
  const behind = new Map(all.map((c) => [c, new Set(list(c))]));
  for (const from of all) {
    for (const to of all) {
      assert.equal(holdsCommit(dir, from, to, main), behind.get(to).has(from), `${to} holds ${from}`);
      const between = new Set(list(to, `^${from}`));
      for (const c of all) assert.equal(anyBetween(dir, from, to, new Set([c]), main), between.has(c), `${from}..${to} holds ${c}`);
    }
  }
  const none = 'e'.repeat(40);
  assert.equal(holdsCommit(dir, none, all[0], main), false);
  assert.equal(holdsCommit(dir, all[0], none, main), false);
  assert.equal(anyBetween(dir, all[0], none, new Set(all), main), null);
  commitFile(dir, 'e.txt', 'e');
  const later = git(dir, 'rev-parse', 'HEAD').trim();
  assert.equal(holdsCommit(dir, all.at(-1), later, main), true, 'a commit made after the history was read');
}));
