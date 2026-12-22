import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, linkTool, askTheRealDocker } from './helpers.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform === 'win32' && 'the script is sh';
const LINUX = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

function standIn(dir, name, code) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${code}\n`, { mode: 0o755 });
}

// node --test is only logged here: a test must not run the suite, and a run of it here would be one
function setup(e) {
  const bin = path.join(e.base, 'stand-ins');
  const calls = path.join(e.base, 'calls');
  fs.mkdirSync(path.join(e.dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(e.dir, '.devcontainer'), { recursive: true });
  for (const f of ['test.sh', 'left-agents.mjs', 'dev-image.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(e.dir, 'scripts', f));
  linkTool(e.dir);
  fs.writeFileSync(path.join(e.dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  standIn(bin, 'docker', `echo "docker $*" >> ${quote(calls)}
case "$1 $2" in
  "ps -q") echo c1 ;;
  "inspect -f") case "$3" in *Source*) pwd -P ;; esac ;;
esac
exit 0`);
  standIn(bin, 'devcontainer', `echo "devcontainer $*" >> ${quote(calls)}
[ "$1" != up ] || exit 0
shift
while [ "\${1#--}" != "$1" ]; do shift 2; done
case "$*" in *"node --test"*) exit 0 ;; esac
exec "$@"`);
  return (args, env = {}) => {
    fs.writeFileSync(calls, '');
    const r = spawnSync('sh', [path.join(e.dir, 'scripts', 'test.sh'), ...args], {
      cwd: e.dir,
      encoding: 'utf8',
      env: e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), MINIONS_DEV_CONTAINER: undefined, GITHUB_ACTIONS: undefined, ...env }),
    });
    const log = fs.readFileSync(calls, 'utf8').trim();
    return { code: r.status, all: r.stdout + r.stderr, calls: log ? log.split('\n') : [] };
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
