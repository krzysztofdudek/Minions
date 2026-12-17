#!/usr/bin/env node
// Runs only the named tests of the suite, in the dev container through scripts/test.sh, and writes their outcomes as a JUnit report:
//   node "scripts/Run chosen tests.mjs" <test name>...
// Only the test files that declare one of the names run, each name matched whole. A name that no test file declares, or that the run's report
// does not list, fails the run: a check of chosen tests never passes on a test that did not run.
// Exit codes: the exit code of the tests, 1 when a name matches no test or the report cannot be read, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPORT = 'junit-chosen.xml';
const USAGE = 'usage: node "scripts/Run chosen tests.mjs" <test name>...';
const DECLARATION = /\b(?:test|it)(?:\.only|\.skip|\.todo)?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/g;

const fail = (line, code = 1) => {
  console.error(line);
  return code;
};

export function declaredTests(text) {
  return [...String(text).matchAll(DECLARATION)].map((m) => m[2].replace(/\\(.)/g, '$1'));
}

export function filesHolding(names, root = ROOT) {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-z', '--', '*.test.mjs'], { encoding: 'utf8' });
  if (listed.error || listed.status !== 0) {
    throw new Error(`cannot list the test files of the repository: ${(listed.stderr || listed.error?.message || '').trim()}`);
  }
  const files = [];
  const found = new Set();
  for (const file of listed.stdout.split('\0').filter(Boolean)) {
    const declared = new Set(declaredTests(fs.readFileSync(path.join(root, file), 'utf8')));
    const held = names.filter((name) => declared.has(name));
    if (!held.length) continue;
    files.push(file);
    held.forEach((name) => found.add(name));
  }
  return { files, unknown: names.filter((name) => !found.has(name)) };
}

export const patternOf = (name) => `^${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`;

export function testArgs(names, files) {
  return [
    '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${REPORT}`,
    ...names.map((name) => `--test-name-pattern=${patternOf(name)}`), ...files,
  ];
}

export function unlisted(names, reportText) {
  const tests = parseJunit(reportText);
  return names.filter((name) => !tests.some((t) => t.name === name || t.name.endsWith(` > ${name}`)));
}

function main(names) {
  if (!names.length || names.some((name) => !name.trim())) return fail(USAGE, 2);
  let chosen;
  try {
    chosen = filesHolding(names);
  } catch (error) {
    return fail(error.message);
  }
  if (chosen.unknown.length) return fail(`no test of the suite is named ${chosen.unknown.map((name) => `"${name}"`).join(', ')}: nothing runs`);
  const report = path.join(ROOT, REPORT);
  fs.rmSync(report, { force: true });
  const run = spawnSync('sh', [path.join('scripts', 'test.sh'), ...testArgs(names, chosen.files)], { cwd: ROOT, stdio: 'inherit' });
  if (run.error) return fail(`cannot start scripts/test.sh: ${run.error.message}`);
  const status = run.status ?? 1;
  let text;
  try {
    text = fs.readFileSync(report, 'utf8');
  } catch {
    return fail(`the run wrote no report ${REPORT}`, status || 1);
  }
  const missing = unlisted(names, text);
  if (missing.length) return fail(`the run did not run ${missing.map((name) => `"${name}"`).join(', ')}`, status || 1);
  return status;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
