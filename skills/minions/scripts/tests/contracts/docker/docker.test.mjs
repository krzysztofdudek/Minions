import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { containersHolding, devContainersOf, devImagesOf } from '../../../lib/containers.mjs';
import { tmpDir } from '../../helpers.mjs';
import { realDocker, simulatedDocker, withoutSimulatedDocker } from '../../sim/docker/docker.mjs';

const SKIP = process.platform === 'win32' && 'did not run: the simulated Docker is a shell script';

// a checkout the machine's Docker holds nothing of: it was made just now
function checkout(t) {
  const dir = tmpDir('docker-contract-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// what the tool reads of a checkout, and the two commands it reads it with, on the docker that stands first on PATH
function check(PATH, dir) {
  const was = process.env.PATH;
  process.env.PATH = PATH;
  try {
    const docker = (...args) => {
      const r = spawnSync('docker', args, { encoding: 'utf8', timeout: 120000 });
      assert.equal(r.status, 0, `docker ${args.join(' ')}: ${r.stderr || r.error?.message}`);
      return r.stdout.split('\n').filter(Boolean);
    };
    assert.deepEqual(docker('ps', '-aq', '--filter', `label=devcontainer.local_folder=${dir}`), []);
    for (const id of docker('ps', '-aq')) assert.match(id, /^[0-9a-f]{12,64}$/);
    for (const ref of docker('images', '--format', '{{.Repository}}:{{.Tag}}')) assert.match(ref, /^\S+:\S+$/);
    assert.deepEqual(devContainersOf(dir), []);
    assert.deepEqual(containersHolding([dir]), []);
    assert.deepEqual(devImagesOf([dir]), []);
  } finally {
    process.env.PATH = was;
  }
}

function simulated(t, lists) {
  const sim = simulatedDocker(path.join(checkout(t), 'bin'), lists);
  return [sim.dir, withoutSimulatedDocker()].join(path.delimiter);
}

test('the simulated Docker answers that nothing of a checkout is there', { skip: SKIP }, (t) => check(simulated(t), checkout(t)));

test('the real Docker answers each question as the simulated one does', { skip: SKIP }, (t) => {
  const PATH = withoutSimulatedDocker();
  const real = realDocker(PATH);
  if (!real || spawnSync(real, ['ps', '-aq'], { timeout: 120000 }).status !== 0) return t.skip('did not run: no Docker answers here');
  check(PATH, checkout(t));
});

test('a fault planted in the containers or the images the simulated Docker lists is caught', { skip: SKIP }, (t) => {
  const dir = checkout(t);
  assert.throws(() => check(simulated(t, { ps: '0123456789ab' }), dir), assert.AssertionError);
  const image = `vsc-checkout-${createHash('sha256').update(dir).digest('hex')}:latest`;
  assert.throws(() => check(simulated(t, { images: image }), dir), assert.AssertionError);
});
