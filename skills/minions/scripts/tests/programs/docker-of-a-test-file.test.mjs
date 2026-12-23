import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withEnv, markRunnable, SCRIPT } from '../board.mjs';
import { withoutSimulatedDocker } from '../sim/docker/docker.mjs';

const HELPER = pathToFileURL(path.join(path.dirname(SCRIPT), 'tests', 'board.mjs')).href;

// a test file of its own, run with a stand-in for the machine's Docker: what it asked of that one, and how the file ended
function testFile(e, lines) {
  const bin = path.join(e.base, 'machine-bin');
  const log = path.join(e.base, 'machine-docker.log');
  const file = path.join(e.base, 'about containers.test.mjs');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\necho "$*" >> '${log}'\n`);
  markRunnable(path.join(bin, 'docker'));
  fs.rmSync(log, { force: true });
  fs.writeFileSync(file, [
    "import { test } from 'node:test';",
    "import { spawnSync } from 'node:child_process';",
    `import { askTheRealDocker } from ${JSON.stringify(HELPER)};`,
    ...lines,
  ].join('\n'));
  const env = e.env({ PATH: [bin, withoutSimulatedDocker()].join(path.delimiter), NODE_TEST_CONTEXT: undefined });
  const r = spawnSync(process.execPath, ['--test', file], { env, encoding: 'utf8', timeout: 120000 });
  return { code: r.status, out: r.stdout + r.stderr, asked: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [] };
}

const ASKS = "test('asks', () => { for (const args of [['ps', '-aq'], ['images'], ['info']]) spawnSync('docker', args); });";
const MAKES = "test('makes a container and finds none', () => { spawnSync('docker', ['run', '-d', 'registry.example/base:1']); spawnSync('docker', ['ps', '-aq']); });";

test('a test file asks the machine\'s Docker about containers and images only when it says so', { skip: process.platform === 'win32' && 'the simulated Docker is a shell script' }, withEnv({ git: false }, (e) => {
  const plain = testFile(e, [ASKS]);
  assert.equal(plain.code, 0, plain.out);
  assert.deepEqual(plain.asked, ['info']);
  const real = testFile(e, ['askTheRealDocker();', ASKS]);
  assert.equal(real.code, 0, real.out);
  assert.deepEqual(real.asked, ['ps -aq', 'images', 'info']);
}));

test('a test file that makes a container and did not ask for the real Docker fails', { skip: process.platform === 'win32' && 'the simulated Docker is a shell script' }, withEnv({ git: false }, (e) => {
  const quiet = testFile(e, [MAKES]);
  assert.equal(quiet.code, 1, quiet.out);
  assert.match(quiet.out, /askTheRealDocker\(\)/);
  const real = testFile(e, ['askTheRealDocker();', MAKES]);
  assert.equal(real.code, 0, real.out);
}));

const OTHER_WAYS = [['--context', 'default', 'run', 'x'], ['-D', 'create', 'x'], ['pull', 'x'], ['load'], ['tag', 'x', 'y'], ['commit', 'x'], ['buildx', 'bake'], ['builder', 'build', '.'], ['image', 'pull', 'x']];

test('a test file fails also when it makes a container or an image with an option before the command or by another command that makes one', { skip: process.platform === 'win32' && 'the simulated Docker is a shell script' }, withEnv({ git: false }, (e) => {
  for (const args of OTHER_WAYS) {
    const quiet = testFile(e, [`test('makes', () => { spawnSync('docker', ${JSON.stringify(args)}); });`]);
    assert.equal(quiet.code, 1, `docker ${args.join(' ')}\n${quiet.out}`);
    assert.deepEqual(quiet.asked, [args.join(' ')]);
  }
}));
