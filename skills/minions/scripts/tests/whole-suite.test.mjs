import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, linkTool, askTheRealDocker, git } from './helpers.mjs';
import { containerStandIns } from './container-stand-ins.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform === 'win32' && 'the script is sh';
const LINUX = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';

// node --test is only logged here: a test must not run the suite, and a run of it here would be one
function setup(e) {
  const stand = containerStandIns(path.join(e.base, 'containers'));
  fs.mkdirSync(path.join(e.dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(e.dir, '.devcontainer'), { recursive: true });
  for (const f of ['test.sh', 'left-agents.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(e.dir, 'scripts', f));
  linkTool(e.dir);
  fs.writeFileSync(path.join(e.dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  stand.set('exec-skips', 'node --test');
  return (args, env = {}) => {
    stand.forget();
    const r = spawnSync('sh', [path.join(e.dir, 'scripts', 'test.sh'), ...args], {
      cwd: e.dir,
      encoding: 'utf8',
      env: e.env({ PATH: stand.PATH, MINIONS_DEV_CONTAINER: undefined, GITHUB_ACTIONS: undefined, ...env }),
    });
    return { code: r.status, all: r.stdout + r.stderr, calls: stand.calls() };
  };
}

test('scripts/test.sh: without test files it is refused on this machine at once; no dev container starts, and the answer says the whole suite runs on GitHub', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const run = setup(e);
  for (const args of [[], ['--test-concurrency=1']]) {
    const r = run(args);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.all, /the whole test suite runs on GitHub, not on this machine/, r.all);
    assert.match(r.all, /gh run view/, r.all);
    assert.deepEqual(r.calls, [], r.all);
  }
}));

test('scripts/test.sh: a flag and its value name no test file, so the run is refused here as the whole suite', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const run = setup(e);
  for (const args of [['--test-name-pattern', 'every request'], ['--test-reporter', 'spec'], ['--test-concurrency', '1']]) {
    const r = run(args);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.all, /the whole test suite runs on GitHub, not on this machine/, r.all);
    assert.deepEqual(r.calls, [], r.all);
  }
}));

test('scripts/test.sh: every test file of the checkout named one by one, or by patterns, is refused on this machine like the whole suite', { skip: SKIP }, withEnv({}, (e) => {
  const run = setup(e);
  const files = ['a.test.mjs', 'sub/b.test.mjs'];
  fs.mkdirSync(path.join(e.dir, 'sub'));
  for (const f of files) fs.writeFileSync(path.join(e.dir, f), '');
  for (const args of [files, [`./${files[0]}`, path.join(e.dir, files[1])], ['*.test.mjs'], ['--test-concurrency', '1', ...files, 'a.test.mjs']]) {
    const r = run(args);
    assert.notEqual(r.code, 0, `${args.join(' ')}\n${r.all}`);
    assert.match(r.all, /the whole test suite runs on GitHub, not on this machine/, r.all);
    assert.deepEqual(r.calls, [], r.all);
  }
  fs.writeFileSync(path.join(e.dir, 'gone.test.mjs'), '');
  git(e.dir, 'add', 'gone.test.mjs');
  fs.rmSync(path.join(e.dir, 'gone.test.mjs'));
  const without = run(files);
  assert.match(without.all, /the whole test suite runs on GitHub, not on this machine/, 'a file deleted and not committed yet is none of the checkout\'s');
  for (const [args, env] of [[[files[0]], {}], [files, { GITHUB_ACTIONS: 'true' }]]) {
    const r = run(args, env);
    assert.doesNotMatch(r.all, /the whole test suite runs on GitHub/, r.all);
  }
}));

test('scripts/test.sh: with named test files it runs them in the dev container, as before', { skip: LINUX }, withEnv({ git: false }, (e) => {
  const run = setup(e);
  const r = run(['--test-concurrency=1', 'a.test.mjs']);
  assert.equal(r.code, 0, r.all);
  assert.ok(r.calls.some((c) => c.startsWith('devcontainer up')), r.all);
  assert.ok(r.calls.some((c) => /^devcontainer exec .* node --test --test-concurrency=1 a\.test\.mjs$/.test(c)), r.all);
}));

test('scripts/test.sh: without test files in GitHub Actions (GITHUB_ACTIONS=true) it still runs the whole suite in the dev container', { skip: LINUX }, withEnv({ git: false }, (e) => {
  const run = setup(e);
  const r = run([], { GITHUB_ACTIONS: 'true' });
  assert.equal(r.code, 0, r.all);
  assert.ok(r.calls.some((c) => /^devcontainer exec .* node --test$/.test(c)), r.all);
}));
