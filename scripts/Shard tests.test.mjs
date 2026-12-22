import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, SEPARATE_JOBS, SYSTEMS, coverage, cutShards, readTimes, shardOf, testFiles } from './Shard tests.mjs';

const SCRIPT = path.join(ROOT, 'scripts', 'Shard tests.mjs');
const TIMES = path.join(ROOT, 'scripts', 'Test times per file.csv');

test('every test file of the repository is in exactly one shard, for every shard count from 1 to 8', () => {
  const files = testFiles(ROOT);
  const times = readTimes(fs.readFileSync(TIMES, 'utf8'));
  assert.ok(files.length > 0);
  for (const file of SEPARATE_JOBS) {
    assert.ok(!files.includes(file));
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} runs in a job of its own, so it moves together with its path in this script and in ci.yml`);
  }
  for (const system of SYSTEMS) {
    for (let count = 1; count <= 8; count++) {
      const shards = cutShards(files, times, system, count);
      assert.equal(shards.length, count);
      assert.deepEqual(coverage(shards, files), { missing: [], repeated: [], unknown: [] });
    }
  }
});

test('the command prints the files of its shard, NUL-separated, and refuses a wrong call', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'macos', '2/4'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, shardOf({ system: 'macos', shard: 2, count: 4 }).join('\0'));
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'amiga', '1/2'], { encoding: 'utf8' }).status, 2);
});

test('the slowest files start first, and each goes to the shard with the least time so far', () => {
  const times = readTimes('file,linux,macos,windows\na.test.mjs,10,10,10\nb.test.mjs,9,9,9\nc.test.mjs,1,1,1\n');
  const files = ['c.test.mjs', 'a.test.mjs', 'b.test.mjs'];
  assert.deepEqual(cutShards(files, times, 'linux', 2), [['a.test.mjs'], ['b.test.mjs', 'c.test.mjs']]);
  assert.deepEqual(cutShards(files, times, 'linux', 1), [['a.test.mjs', 'b.test.mjs', 'c.test.mjs']]);
});

test('a test file the times do not name takes the median time of its system', () => {
  const times = readTimes('file,linux,macos,windows\na.test.mjs,10,1,1\nb.test.mjs,20,1,1\nc.test.mjs,30,1,1\n');
  const files = ['a.test.mjs', 'new.test.mjs', 'c.test.mjs', 'b.test.mjs'];
  assert.deepEqual(cutShards(files, times, 'linux', 1), [['c.test.mjs', 'b.test.mjs', 'new.test.mjs', 'a.test.mjs']]);
});

test('a test file moved to another folder keeps the time of its name', () => {
  const times = readTimes('file,linux,macos,windows\ntests/a.test.mjs,10,1,1\ntests/b.test.mjs,20,1,1\ntests/c.test.mjs,30,1,1\n');
  const files = ['tests/a.test.mjs', 'tests/b.test.mjs', 'tests/programs/c.test.mjs'];
  assert.deepEqual(cutShards(files, times, 'linux', 1), [['tests/programs/c.test.mjs', 'tests/b.test.mjs', 'tests/a.test.mjs']]);
});

test('a test file that is in no shard, or in two, is reported', () => {
  assert.deepEqual(coverage([['a.test.mjs'], ['b.test.mjs']], ['a.test.mjs', 'b.test.mjs', 'c.test.mjs']).missing, ['c.test.mjs']);
  assert.deepEqual(coverage([['a.test.mjs'], ['a.test.mjs']], ['a.test.mjs']).repeated, ['a.test.mjs']);
});

test('no shard is cut without its times file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shard-tests-'));
  try {
    assert.throws(() => shardOf({ root, system: 'linux', shard: 1, count: 2 }), /cannot read the times file/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a row of the times file that does not hold three times is refused', () => {
  assert.throws(() => readTimes('file,linux,macos,windows\na.test.mjs,10,1\n'), /not a file and three times/);
});
