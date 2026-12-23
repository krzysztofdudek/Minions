import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, linkTool, askTheRealDocker } from './helpers.mjs';
import { containerStandIns } from './container-stand-ins.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const IMAGE = 'registry.example/base:1';
const SKIP = process.platform === 'win32' && 'the stand-ins are shell scripts';
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

function runScript(e, { present, failing }) {
  const stand = containerStandIns(path.join(e.base, 'containers'));
  fs.mkdirSync(path.join(e.dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(e.dir, '.devcontainer'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts', 'test.sh'), path.join(e.dir, 'scripts', 'test.sh'));
  linkTool(e.dir);
  fs.writeFileSync(path.join(e.dir, '.devcontainer', 'Dockerfile'), `FROM ${IMAGE}\nRUN true\n`);
  fs.writeFileSync(path.join(stand.bin, 'sleep'), `#!/bin/sh\necho "sleep $1" >> ${quote(path.join(stand.state, 'calls'))}\n`, { mode: 0o755 });
  // nothing runs in the container: these tests are about what comes before it
  stand.set('exec-skips');
  if (!present) stand.set('no-base-image');
  stand.set('pulls-to-fail', failing);
  const r = spawnSync('sh', [path.join(e.dir, 'scripts', 'test.sh'), 'a.test.mjs'], {
    cwd: e.dir,
    encoding: 'utf8',
    env: e.env({ PATH: stand.PATH, MINIONS_DEV_CONTAINER: undefined, GITHUB_ACTIONS: undefined }),
  });
  return { code: r.status, all: r.stdout + r.stderr, calls: stand.calls(/^(docker (image|pull)|devcontainer up|sleep)/) };
}

test('scripts/test.sh: a base image the machine has is never pulled', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: true, failing: 0 });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(r.calls.filter((c) => /^(docker pull|sleep)/.test(c)), []);
  assert.ok(r.calls.some((c) => c.startsWith('devcontainer up ')), r.all);
}));

test('scripts/test.sh: a base image the machine lacks is pulled before the dev container comes up; a failed pull is tried again and its error is shown', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: false, failing: 1 });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(r.calls.slice(0, 4), [`docker image inspect ${IMAGE}`, `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`]);
  assert.ok(r.calls.findIndex((c) => c.startsWith('devcontainer up ')) > 3, r.all);
  assert.match(r.all, /^Get https:\/\/registry\.example\/v2\/: net\/http: TLS handshake timeout$/m);
  assert.match(r.all, /^pulling registry\.example\/base:1 failed, trying again in 10 seconds$/m);
}));

test('scripts/test.sh: a base image that no try pulls stops the run after three tries, naming the image, before the dev container comes up', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const r = runScript(e, { present: false, failing: 3 });
  assert.equal(r.code, 1, r.all);
  assert.deepEqual(r.calls, [`docker image inspect ${IMAGE}`, `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`, 'sleep 10', `docker pull ${IMAGE}`]);
  assert.match(r.all, /^cannot pull the base image registry\.example\/base:1 of the dev container, after 3 tries$/m);
}));
