import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from './Test costs.mjs';

const limits = { git: 100, node: 10, docker: 3 };
const within = { git: 100, node: 10, docker: 3 };

test('a job within its limits of starts and of processor time per file passes', () => {
  assert.deepEqual(judge({ starts: within, seconds: [['a.test.mjs', 30], ['tests/slow.test.mjs', 90]], jobs: 3, processes: false, limits, slow: { 'slow.test.mjs': 'why' } }), []);
});

test('a job above a limit of starts, or with a file above 30 s of processor time that is not named, is red', () => {
  const over = judge({ starts: { git: 101, node: 11, docker: 4 }, seconds: [['a.test.mjs', 30.5]], jobs: 3, processes: false, limits, slow: {} });
  assert.equal(over.length, 4);
  assert.match(over[0], /^git was started 101 times in this job, above its limit of 100$/);
  assert.match(over[3], /^a\.test\.mjs took 30\.5 s of processor time/);
});

test('one job that holds the whole set has the limits of the three together', () => {
  assert.deepEqual(judge({ starts: { git: 300, node: 30, docker: 9 }, seconds: [], jobs: 1, processes: false, limits, slow: {} }), []);
});

test('where every command is a process only git and docker are held', () => {
  const over = judge({ starts: { git: 101, node: 9000, docker: 3 }, seconds: [['a.test.mjs', 90]], jobs: 3, processes: true, limits, slow: {} });
  assert.deepEqual(over, ['git was started 101 times in this job, above its limit of 100']);
});

test('a job that counted no start of git or Node holds nothing and is red', () => {
  assert.equal(judge({ starts: { git: 0, node: 0, docker: 0 }, seconds: [], jobs: 3, processes: false, limits, slow: {} }).length, 1);
});
