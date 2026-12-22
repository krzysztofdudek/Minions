#!/usr/bin/env node
// Prints the test files of one CI shard, NUL-separated:
//   node "scripts/Shard tests.mjs" <linux|macos|windows> <shard>/<count>
// The files are cut by the seconds each took on that system ("Test times per file.csv"): the slowest first, each to the shard with the least
// time so far. A test file that moved to another folder keeps the time of its name, and one the list does not name takes the median of its system. Two test files run in jobs of their own and are not cut.
// Exit codes: 0 when the shard is printed, 1 when the files cannot be cut, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SYSTEMS = ['linux', 'macos', 'windows'];
export const SEPARATE_JOBS = ['skills/minions/scripts/tests/state-worker.test.mjs', 'skills/minions/scripts/tests/lawcheck-law.test.mjs'];
const HEADER = 'file,linux,macos,windows';
const USAGE = 'usage: node "scripts/Shard tests.mjs" <linux|macos|windows> <shard>/<count>';

const fail = (line, code = 1) => {
  console.error(line);
  return code;
};

export function readTimes(text) {
  const rows = text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.startsWith('#'));
  if (rows[0] !== HEADER) throw new Error(`the times file must start with the line ${HEADER}`);
  const times = new Map();
  for (const row of rows.slice(1)) {
    const [file, ...seconds] = row.split(',');
    if (seconds.length !== SYSTEMS.length || seconds.some((s) => !/^\d+(\.\d+)?$/.test(s))) {
      throw new Error(`a row of the times file is not a file and three times: ${row}`);
    }
    if (times.has(file)) throw new Error(`the times file lists ${file} twice`);
    times.set(file, Object.fromEntries(SYSTEMS.map((system, i) => [system, Number(seconds[i])])));
  }
  return times;
}

export function testFiles(root = ROOT) {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-z', '--', '*.test.mjs'], { encoding: 'utf8' });
  if (listed.error || listed.status !== 0) {
    throw new Error(`cannot list the test files of the repository: ${(listed.stderr || listed.error?.message || '').trim()}`);
  }
  return listed.stdout.split('\0').filter((file) => file !== '' && !SEPARATE_JOBS.includes(file));
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function coverage(shards, files) {
  const seen = new Map();
  for (const shard of shards) for (const file of shard) seen.set(file, (seen.get(file) ?? 0) + 1);
  const expected = new Set(files);
  return {
    missing: files.filter((file) => !seen.has(file)),
    repeated: [...seen].filter(([, count]) => count > 1).map(([file]) => file),
    unknown: [...seen.keys()].filter((file) => !expected.has(file)),
  };
}

export function cutShards(files, times, system, count) {
  if (!SYSTEMS.includes(system)) throw new Error(`no such system: ${system}`);
  if (times.size === 0) throw new Error('the times file names no test file');
  const fallback = median([...times.values()].map((seconds) => seconds[system]));
  const byName = new Map([...times].map(([file, seconds]) => [path.posix.basename(file), seconds]));
  const weighted = files.map((file) => ({ file, seconds: (times.get(file) ?? byName.get(path.posix.basename(file)))?.[system] ?? fallback }));
  weighted.sort((a, b) => b.seconds - a.seconds || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));
  for (const { file, seconds } of weighted) {
    const least = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
    least.files.push(file);
    least.seconds += seconds;
  }
  const cut = shards.map((shard) => shard.files);
  const { missing, repeated, unknown } = coverage(cut, files);
  if (missing.length || repeated.length || unknown.length) {
    throw new Error(`the shards do not hold each test file once; missing: ${missing.join(', ') || 'none'}; repeated: ${repeated.join(', ') || 'none'}`);
  }
  return cut;
}

export function shardOf({ root = ROOT, system, shard, count }) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, 'scripts', 'Test times per file.csv'), 'utf8');
  } catch (error) {
    throw new Error(`cannot read the times file: ${error.message}`);
  }
  return cutShards(testFiles(root), readTimes(text), system, count)[shard - 1];
}

function main(args) {
  const [system, spec, ...rest] = args;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(spec ?? '');
  if (!SYSTEMS.includes(system) || !match || rest.length) return fail(USAGE, 2);
  const shard = Number(match[1]);
  const count = Number(match[2]);
  if (shard > count) return fail(`${USAGE}: the shard is at most the count`, 2);
  try {
    process.stdout.write(shardOf({ system, shard, count }).join('\0'));
    return 0;
  } catch (error) {
    return fail(error.message);
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
