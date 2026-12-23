import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judge, read } from './Test costs.mjs';

const limits = { git: 100, node: 10, docker: 3 };
const counts = (entries) => new Map(Object.entries(entries));

test('a file within the common limits, and a costly one within its own, pass', () => {
  const of = counts({ 'a.test.mjs': { git: 100, node: 10, docker: 3 }, 'tests/costly.test.mjs': { git: 900, node: 10, docker: 3 } });
  assert.deepEqual(judge({ counts: of, processes: false, limits, costly: { 'costly.test.mjs': { git: 900 } } }), []);
});

test('a file above a limit is red with its name, its count and the limit', () => {
  const of = counts({ 'a.test.mjs': { git: 101, node: 10, docker: 4 }, 'costly.test.mjs': { git: 901, node: 0, docker: 0 } });
  assert.deepEqual(judge({ counts: of, processes: false, limits, costly: { 'costly.test.mjs': { git: 900 } } }), [
    'a.test.mjs started git 101 times, above its limit of 100',
    'a.test.mjs started docker 4 times, above its limit of 3',
    'costly.test.mjs started git 901 times, above its limit of 900',
  ]);
});

test('where every command is a process the starts of Node are not held', () => {
  assert.deepEqual(judge({ counts: counts({ 'a.test.mjs': { git: 1, node: 9000, docker: 0 } }), processes: true, limits, costly: {} }), []);
});

test('the lines the run wrote are counted by the test file each names, and one that names none counts for no file', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'test-costs-'));
  try {
    fs.writeFileSync(path.join(folder, 'git'), 'a.test.mjs\n\na.test.mjs\nb.test.mjs\n');
    fs.writeFileSync(path.join(folder, 'node'), 'b.test.mjs\n');
    const got = read(folder);
    assert.deepEqual(got.counts.get('a.test.mjs'), { git: 2, node: 0, docker: 0 });
    assert.deepEqual(got.counts.get('b.test.mjs'), { git: 1, node: 1, docker: 0 });
    assert.deepEqual(got.totals, { git: 4, node: 1, docker: 0 });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
