#!/usr/bin/env node
// Runs test files of the tool with every board they make on the new form of the record, the one that holds only what stands now, and holds what fails against
// the list in "Record trial list.mjs":
//   node "scripts/Record trial.mjs" <test file> …        here, in the dev container through scripts/test.sh
//   node "scripts/Long run.mjs" <name> <tip> record <test file> … | all        on GitHub
// Exit codes: 0 when the tests that fail are those of the list; 1 when a test fails and is not on it, passes and is still on it, or did not run; 2 on a wrong call.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIST } from './Record trial list.mjs';
import { TRIAL } from '../skills/minions/scripts/lib/trial.mjs';

const HERE = fileURLToPath(import.meta.url);
export const TESTS = 'skills/minions/scripts/tests/';
// the name a failure stands under that is no test's: the file could not be read, or its process ended red after its tests
export const FILE_ITSELF = '(the file itself)';
const MARK = 'record-trial ';

// the reporter of node --test for these runs: one line for each test of the first level, whose outcome takes in the tests inside it
export default async function* report(events) {
  for await (const { type, data } of events) {
    if (!['test:pass', 'test:fail'].includes(type) || data.nesting) continue;
    const file = data.file ?? data.name;
    const itself = path.resolve(data.name) === path.resolve(file);
    // a file that ran is reported by its tests, and passes by them
    if (itself && type === 'test:pass') continue;
    const error = data.details?.error;
    const said = String(error?.cause?.message ?? error?.message ?? '').split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 3).join(' | ').slice(0, 400);
    yield `${MARK}${JSON.stringify({ file: path.relative(process.cwd(), path.resolve(file)).split(path.sep).join('/'), name: itself ? FILE_ITSELF : data.name, failed: type === 'test:fail' && data.todo === undefined, ...(type === 'test:fail' ? { said } : {}) })}\n`;
  }
}

export const outcomesIn = (text) => text.split('\n').filter((line) => line.startsWith(MARK)).map((line) => JSON.parse(line.slice(MARK.length)));

// what the list says of a file: test, its area and its reason
export const listedOf = (list, file) => Object.entries(list).flatMap(([area, files]) => Object.entries(files[file.slice(TESTS.length)] ?? {}).map(([name, reason]) => ({ file, name, area, reason })));

// the tests of these files against the list: each line is one that has to change, and none says that the list is right
export function judge(files, outcomes, list = LIST) {
  const lines = [];
  for (const file of files) {
    const ran = outcomes.filter((o) => o.file === file);
    const failed = new Map(ran.filter((o) => o.failed).map((o) => [o.name, o]));
    const listed = listedOf(list, file);
    const names = new Set(listed.map((x) => x.name));
    if (!ran.length) lines.push(`did not run: ${file}`);
    for (const [name, { said }] of failed) if (!names.has(name)) lines.push(`fails and is not on the list: ${file} · ${name} · ${said}`);
    if (!ran.length) continue;
    for (const { name, area, reason } of listed) {
      if (failed.has(name)) continue;
      if (name === FILE_ITSELF || ran.some((o) => o.name === name)) lines.push(`passes and is still on the list (${area}, ${reason}): ${file} · ${name}`);
      else lines.push(`is on the list and did not run (${area}, ${reason}): ${file} · ${name}`);
    }
  }
  return lines;
}

// how many tests fail as the list says, by area and reason
export function counted(files, list = LIST) {
  const counts = new Map();
  for (const { area, reason } of files.flatMap((file) => listedOf(list, file))) counts.set(`${area}, ${reason}`, (counts.get(`${area}, ${reason}`) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([what, count]) => `listed as failing (${what}): ${count}`);
}

export const optionsOf = () => [`--test-reporter=${pathToFileURL(HERE)}`, '--test-reporter-destination=stdout'];
export const trialEnv = { [TRIAL]: '1' };

export function answer(files, stdout) {
  const outcomes = outcomesIn(stdout);
  const wrong = judge(files, outcomes);
  const failed = outcomes.filter((o) => o.failed).length;
  const lines = [...wrong, ...counted(files), `${files.length} files on the new record: ${outcomes.length - failed} tests pass, ${failed} fail, ${wrong.length} not as the list says`];
  return { code: wrong.length ? 1 : 0, stdout: `${lines.join('\n')}\n` };
}

function main(words) {
  const root = path.resolve(path.dirname(HERE), '..');
  const files = words.map((word) => path.relative(root, path.resolve(word)).split(path.sep).join('/'));
  if (!files.length || files.some((file) => !file.startsWith(TESTS) || !file.endsWith('.test.mjs'))) {
    console.error('usage: node "scripts/Record trial.mjs" <test file of the tool> …');
    return 2;
  }
  const ran = spawnSync('scripts/test.sh', [...optionsOf(), ...files], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...trialEnv }, stdio: ['ignore', 'pipe', 'inherit'] });
  const { code, stdout } = answer(files, ran.stdout ?? '');
  process.stdout.write(stdout);
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === HERE) process.exitCode = main(process.argv.slice(2));
