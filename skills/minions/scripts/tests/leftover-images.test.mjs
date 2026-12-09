import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf, stubDocker, imageOf } from './helpers.mjs';

test('leftovers: the dev image of a checkout whose folder is gone goes with its container, and the image of a checkout still there stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const gone = wtOf(e.ok(['dispatch', '1']));
  const there = wtOf(e.ok(['dispatch', '2']));
  fs.rmSync(gone, { recursive: true, force: true });
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = stubDocker(e, { c1: gone }, { [imageOf(gone)]: true, [imageOf(there)]: true, 'minions-touch-probe:latest': true });
  const out = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.match(out, /leftovers of ended work: removed 1 container, 1 image$/m, out);
  assert.deepEqual(docker.left(), {}, 'the container of the gone checkout goes');
  assert.deepEqual(docker.imagesLeft(), { [imageOf(there)]: true, 'minions-touch-probe:latest': true }, 'only the image of the gone checkout goes');
  assert.ok(fs.existsSync(there), 'the checkout still there is not touched');
}));
