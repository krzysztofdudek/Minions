import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, stubDocker, askTheRealDocker } from './helpers.mjs';
import { imageTagsOf } from '../lib/containers.mjs';

askTheRealDocker();

const setup = (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box', '--words', 'w']);
};

// a probe's command runs in the host's shell, which on Windows is cmd.exe: that shell has no /dev/null, so no command here names one
test('a probe that builds an image leaves none behind when it ends, and an image the probe did not make stays', withEnv({}, (e) => {
  setup(e);
  const docker = stubDocker(e, {}, { 'minions-other-image:latest': true });
  e.run(['probe', '1', 'docker build -q -t minions-test-built . && docker run --rm minions-test-built'], { env: { PATH: docker.PATH } });
  assert.equal(docker.calls('build').length, 1, 'the probe built its image');
  assert.deepEqual(docker.imagesLeft(), { 'minions-other-image:latest': true });
}));

test('a probe that builds an image and then fails leaves none behind either', withEnv({}, (e) => {
  setup(e);
  const docker = stubDocker(e, {}, {});
  e.run(['probe', '1', 'docker build -q -t minions-test-failed . && exit 1'], { env: { PATH: docker.PATH } });
  assert.equal(docker.calls('build').length, 1, 'the probe built its image');
  assert.deepEqual(docker.imagesLeft(), {});
}));

test('a probe that runs an image without building it leaves that image alone', withEnv({}, (e) => {
  setup(e);
  const docker = stubDocker(e, {}, { 'minions-touch-probe:latest': true });
  e.run(['probe', '1', 'docker run -t --rm minions-touch-probe:latest'], { env: { PATH: docker.PATH } });
  assert.deepEqual(docker.imagesLeft(), { 'minions-touch-probe:latest': true });
}));

test('the image tags of a probe are the ones its docker build names', () => {
  assert.deepEqual(imageTagsOf('docker build -q -t minions-touch-probe .devcontainer >/dev/null'), ['minions-touch-probe']);
  assert.deepEqual(imageTagsOf('docker image inspect minions-touch-probe >/dev/null 2>&1 || docker build -q -t minions-touch-probe .devcontainer >/dev/null || exit 2; exec docker run --rm minions-touch-probe node /s.cjs'), ['minions-touch-probe']);
  assert.deepEqual(imageTagsOf('docker buildx build --tag=x:1 . && docker build -q --tag y .'), ['x:1', 'y']);
  assert.deepEqual(imageTagsOf('docker run -t --rm minions-touch-probe'), []);
  assert.deepEqual(imageTagsOf('docker build -t "$t" .'), []);
  assert.deepEqual(imageTagsOf('docker build -t vsc-folder-1-uid .'), []);
});
