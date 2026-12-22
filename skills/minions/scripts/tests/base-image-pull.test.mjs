import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, linkTool, askTheRealDocker } from './helpers.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const IMAGE = 'registry.example/base:1';
const SKIP = process.platform === 'win32' && 'the stand-ins are shell scripts';
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

function standIn(dir, name, code) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${code}\n`, { mode: 0o755 });
}

function runScript(e, { present, failing }) {
  const bin = path.join(e.base, 'stand-ins');
  const calls = path.join(e.base, 'calls');
  const pulls = path.join(e.base, 'pulls');
  fs.mkdirSync(path.join(e.dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(e.dir, '.devcontainer'), { recursive: true });
  for (const f of ['test.sh', 'dev-image.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(e.dir, 'scripts', f));
  linkTool(e.dir);
  fs.writeFileSync(path.join(e.dir, '.devcontainer', 'Dockerfile'), `FROM ${IMAGE}\nRUN true\n`);
  standIn(bin, 'docker', `echo "docker $*" >> ${quote(calls)}
case "$1" in
  ps) echo c1 ;;
  inspect) pwd -P ;;
  image) exit ${present ? 0 : 1} ;;
  pull)
    n=$(cat ${quote(pulls)} 2>/dev/null || echo 0)
    n=$((n + 1))
    echo "$n" > ${quote(pulls)}
    if [ "$n" -le ${failing} ]; then echo 'Get https://registry.example/v2/: net/http: TLS handshake timeout' >&2; exit 1; fi
    ;;
esac`);
  standIn(bin, 'devcontainer', `echo "devcontainer $1" >> ${quote(calls)}`);
  standIn(bin, 'sleep', `echo "sleep $1" >> ${quote(calls)}`);
  const r = spawnSync('sh', [path.join(e.dir, 'scripts', 'test.sh'), 'a.test.mjs'], {
    cwd: e.dir,
    encoding: 'utf8',
    env: e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), MINIONS_DEV_CONTAINER: undefined, GITHUB_ACTIONS: undefined }),
  });
  const log = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [];
  return { code: r.status, all: r.stdout + r.stderr, calls: log };
}

test('scripts/test.sh: a base image the machine has is never pulled', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: true, failing: 0 });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(r.calls.filter((c) => /^(docker pull|sleep)/.test(c)), []);
  assert.ok(r.calls.includes('devcontainer up'), r.all);
}));

test('scripts/test.sh: a base image the machine lacks is pulled before the dev container comes up; a failed pull is tried again and its error is shown', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: false, failing: 1 });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(r.calls.slice(0, 4), [`docker image inspect ${IMAGE}`, `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`]);
  assert.ok(r.calls.indexOf('devcontainer up') > 3, r.all);
  assert.match(r.all, /^Get https:\/\/registry\.example\/v2\/: net\/http: TLS handshake timeout$/m);
  assert.match(r.all, /^pulling registry\.example\/base:1 failed, trying again in 10 seconds$/m);
}));

test('scripts/test.sh: a base image that no try pulls stops the run after three tries, naming the image, before the dev container comes up', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: false, failing: 3 });
  assert.equal(r.code, 1, r.all);
  assert.deepEqual(r.calls, [`docker image inspect ${IMAGE}`, `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`]);
  assert.match(r.all, /^cannot pull the base image registry\.example\/base:1 of the dev container, after 3 tries$/m);
}));
