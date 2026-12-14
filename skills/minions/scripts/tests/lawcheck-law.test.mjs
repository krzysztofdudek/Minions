import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, tmpDir } from './helpers.mjs';

// Lawcheck needs Node 24: the dev container installs it beside its Node 22, and CI runs this file in a job of its own with Node 24
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const RULES = path.join(REPO, '.lawcheck', 'rules');

function lawcheck(cwd, args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const r = spawnSync('lawcheck', args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`lawcheck cannot start: ${r.error.message}; install Lawcheck 0.1.0 under Node 24 (the dev container has it)`);
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function json(r) {
  try {
    return JSON.parse(r.out);
  } catch {
    throw new Error(`lawcheck answered ${r.code} with no JSON:\n${r.out}\n${r.err}`);
  }
}

let copy;

function plant(file, text) {
  fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
  fs.writeFileSync(path.join(copy, file), text);
  return file;
}

before(() => {
  copy = tmpDir('lawcheck-law-');
  for (const file of git(REPO, 'ls-files', '-z').split('\0').filter(Boolean)) {
    fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    fs.copyFileSync(path.join(REPO, file), path.join(copy, file));
  }
  git(copy, 'init', '-q', '-b', 'main');
  git(copy, 'add', '-A');
  git(copy, 'commit', '-q', '-m', 'the repository as it is');
});

after(() => {
  if (copy) fs.rmSync(copy, { recursive: true, force: true });
});

test('the repository passes its Lawcheck law, and a change that breaks one of its four rules fails it', () => {
  // the change a CI job gives in LAWCHECK_BASE, else the last commit with what is not committed yet
  const base = process.env.LAWCHECK_BASE || 'HEAD^';
  const whole = lawcheck(REPO, ['check', '--full', '--base', base, '--json']);
  assert.equal(whole.code, 0, `lawcheck check --full --base ${base} fails on the repository:\n${whole.out}\n${whole.err}`);
  assert.equal(json(whole).result, 'pass');

  const breaches = {
    'english-only': plant('skills/minions/scripts/lib/planted-words.mjs', "export const word = 'zażółć';\n"),
    'one-clock': plant('skills/minions/scripts/lib/planted-clock.mjs', 'export const at = Date.now();\n'),
    'built-ins-only': plant('skills/minions/scripts/lib/planted-import.mjs', "import pad from 'left-pad';\nexport default pad;\n"),
    'known-place': plant('notes.txt', 'notes left behind\n'),
  };
  for (const [rule, file] of Object.entries(breaches)) {
    const tried = lawcheck(copy, ['try', rule, file, '--json']);
    assert.equal(tried.code, 1, `lawcheck try ${rule} ${file} does not fail:\n${tried.out}\n${tried.err}`);
    assert.equal(json(tried).summary.findings, 1, `lawcheck try ${rule} ${file}:\n${tried.out}`);
  }
  const change = lawcheck(copy, ['check', '--base', 'HEAD', '--json']);
  assert.equal(change.code, 1, `a change with the planted breaches passes:\n${change.out}\n${change.err}`);
  const found = json(change).findings.filter((f) => f.severity === 'error').map((f) => `${f.rule ?? f.code} ${f.file}`).sort();
  assert.deepEqual(found, Object.entries(breaches).map(([rule, file]) => `${rule} ${file}`).sort());
});

test('the Lawcheck law fails a change that makes one part of the repository use another it does not use today, and no rule of it calls a model', () => {
  const uses = [
    plant('skills/minions/scripts/lib/planted-use.mjs', "import '../tests/helpers.mjs';\n"),
    plant('scripts/planted-use.mjs', "import '../skills/minions/scripts/tests/helpers.mjs';\n"),
  ];
  const r = lawcheck(copy, ['check', ...uses, '--json']);
  assert.equal(r.code, 1, `the planted uses pass:\n${r.out}\n${r.err}`);
  const found = json(r).findings.filter((f) => f.severity === 'error').map((f) => `${f.rule ?? f.code} ${f.file}`).sort();
  assert.deepEqual(found, uses.map((file) => `forbidden-use ${file}`).sort());

  const whole = json(lawcheck(REPO, ['check', '--full', '--base', 'HEAD', '--json']));
  assert.equal(whole.reviews.calls_made, 0);
  const files = fs.readdirSync(RULES);
  assert.deepEqual(files.filter((f) => !f.endsWith('.mjs')), [], 'a rule file that is not a script is a rule a model judges');
  const named = Object.keys(fs.readFileSync(path.join(REPO, '.lawcheck', 'law.yaml'), 'utf8').match(/^rules:\n((?: {2}.*\n|\n)*)/m)[1].split('\n').reduce((all, line) => {
    const m = line.match(/^ {2}([\w-]+):/);
    if (m) all[m[1]] = true;
    return all;
  }, {}));
  assert.deepEqual(named.sort(), files.map((f) => f.replace(/\.mjs$/, '')).sort());
});
