import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { withEnv, script, wtOf, stubDocker, imageOf, git, markRunnable, askTheRealDocker } from '../board.mjs';
import { ensureDevBox, notedDevBoxes } from '../../lib/containers.mjs';
import { probeBox } from '../../lib/runs.mjs';

askTheRealDocker();

test('leftovers: the dev image of a checkout whose folder is gone goes with its container, and the image of a checkout still there stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const first = e.card('one', '[see] works', ['--area', 'a', '--words', 'w']);
  const second = e.card('two', '[see] works', ['--area', 'b', '--words', 'w']);
  const gone = wtOf(e.ok(['dispatch', String(first)]));
  const there = wtOf(e.ok(['dispatch', String(second)]));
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

test('leftovers: the dev images of gone checkouts the record does not name go too, whether their container is still there or went earlier, and the image of a checkout still there stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const first = e.card('one', '[see] works', ['--area', 'a', '--words', 'w']);
  const there = fs.realpathSync(wtOf(e.ok(['dispatch', String(first)])));
  const withContainer = path.join(path.dirname(there), 't3-0a1b2c3d-gone-checkout');
  const withoutContainer = path.join(path.dirname(there), 't3-4e5f6a7b-gone-checkout');
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = stubDocker(e, { c1: withContainer }, { [imageOf(withContainer)]: true, [imageOf(withoutContainer)]: true, [imageOf(there)]: true });
  const out = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.match(out, /leftovers of ended work: removed 1 container, 2 images$/m, out);
  assert.deepEqual(docker.left(), {}, 'the container of the gone checkout goes');
  assert.deepEqual(docker.imagesLeft(), { [imageOf(there)]: true }, 'the images of both gone checkouts go, and the image of the checkout still there stays');
  assert.ok(fs.existsSync(there), 'the checkout still there is not touched');
}));

test('leftovers: a folder made by hand that the tool brought a dev container up for loses its container and images once it is gone; a noted folder still there keeps its image', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  const made = (name) => {
    const dir = path.join(e.base, 'scratch', name);
    fs.mkdirSync(path.join(dir, '.devcontainer'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), '{ "name": "by hand" }\n');
    git(dir, 'init', '-q', '-b', 'main');
    return fs.realpathSync.native(dir);
  };
  const gone = made('b1-red-abc1234');
  const there = made('still-here');
  const docker = stubDocker(e, {}, {});
  const bin = path.join(e.base, 'devcontainer-bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'devcontainer'), '#!/bin/sh\nexit 0\n');
  markRunnable(path.join(bin, 'devcontainer'));
  const was = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${docker.PATH}`;
  try {
    for (const dir of [gone, there]) assert.ok(ensureDevBox(probeBox(e.dir, dir, undefined, { inside: false })), dir);
  } finally {
    process.env.PATH = was;
  }
  const base = (folder) => imageOf(folder).replace('-uid:', ':');
  docker.set({ c1: gone });
  fs.writeFileSync(path.join(e.base, 'images.json'), JSON.stringify({ [imageOf(gone)]: true, [base(gone)]: true, [imageOf(there)]: true }));
  fs.rmSync(gone, { recursive: true, force: true });
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const out = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.match(out, /leftovers of ended work: removed 1 container, 2 images$/m, out);
  assert.deepEqual(docker.left(), {}, 'the container of the gone folder goes');
  assert.deepEqual(docker.imagesLeft(), { [imageOf(there)]: true }, 'only the images of the gone folder go');
  const rmi = docker.calls('rmi');
  assert.ok(rmi.some((c) => c.indexOf(imageOf(gone)) < c.indexOf(base(gone))), `the layer built on top goes first: ${rmi.join(' | ')}`);
  const again = e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.doesNotMatch(again, /removed/, 'a gone folder whose images are gone is no longer looked at');
}));

test('leftovers: a dev image named after an ended batch stays when its folder is not one this board made, gone or not; one named after an open batch stays', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const first = e.card('one', '[see] works', ['--area', 'a', '--words', 'w']);
  const second = e.card('two', '[see] works', ['--area', 'b', '--words', 'w']);
  e.ok(['dispatch', String(first)]);
  e.ok(['dispatch', String(second)]);
  e.ok(['cancel', 'B1', '--why', 'not now']);
  const hash = (s) => createHash('sha256').update(s).digest('hex');
  const ended = `vsc-b1-red-ec12bee-${hash('/nowhere/b1-red-ec12bee')}`;
  const open = `vsc-b2-before-${hash('/nowhere/b2-before')}`;
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = stubDocker(e, {}, { [`${ended}:latest`]: true, [`${ended}-uid:latest`]: true, [`${open}-uid:latest`]: true });
  e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.deepEqual(docker.imagesLeft(), { [`${ended}:latest`]: true, [`${ended}-uid:latest`]: true, [`${open}-uid:latest`]: true }, 'a name alone removes nothing, since the folder these images were built for is not one this board made');
}));

test('leftovers: a dev image named after an ended batch stays when its folder is another project folder still on disk', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const first = e.card('one', '[see] works', ['--area', 'a', '--words', 'w']);
  e.ok(['dispatch', String(first)]);
  e.ok(['cancel', 'B1', '--why', 'not now']);
  const shop = path.join(e.base, 'elsewhere', 'b1-shop');
  fs.mkdirSync(shop, { recursive: true });
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = stubDocker(e, {}, { [imageOf(shop)]: true });
  e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.deepEqual(docker.imagesLeft(), { [imageOf(shop)]: true }, 'the image of another project folder stays');
  assert.ok(fs.existsSync(shop), 'the folder is not touched');
}));

test('leftovers: the dev image of a gone check folder beside a checkout of this board goes once its batch has ended', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const first = e.card('one', '[see] works', ['--area', 'a', '--words', 'w']);
  const second = e.card('two', '[see] works', ['--area', 'b', '--words', 'w']);
  e.ok(['dispatch', String(first)]);
  const there = fs.realpathSync(wtOf(e.ok(['dispatch', String(second)])));
  e.ok(['cancel', 'B1', '--why', 'not now']);
  const check = path.join(path.dirname(there), 'b1-red-ec12bee');
  const tmp = path.join(e.base, 'tmp');
  fs.mkdirSync(tmp);
  const docker = stubDocker(e, {}, { [imageOf(check)]: true, [imageOf(there)]: true });
  e.ok(['_engine', '--once'], { env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp, PATH: docker.PATH } });
  assert.deepEqual(docker.imagesLeft(), { [imageOf(there)]: true }, 'the image of the gone check folder goes, and the image of the checkout still there stays');
  assert.ok(fs.existsSync(there), 'the checkout still there is not touched');
}));

test('dev boxes: a throwaway board removed after its dev box was brought up gets no dev-box note again, so no file appears under it', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const project = path.join(e.base, 'scratch', 'throwaway-project');
  fs.mkdirSync(path.join(project, '.devcontainer'), { recursive: true });
  fs.writeFileSync(path.join(project, '.devcontainer', 'devcontainer.json'), '{ "name": "throwaway" }\n');
  const top = fs.realpathSync.native(project);
  const board = path.join(e.base, 'throwaway-board');
  fs.mkdirSync(board);
  const docker = stubDocker(e, {}, {});
  const bin = path.join(e.base, 'devcontainer-bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'devcontainer'), '#!/bin/sh\nexit 0\n');
  markRunnable(path.join(bin, 'devcontainer'));
  const was = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${docker.PATH}`;
  try {
    assert.ok(ensureDevBox({ root: board, top, mounts: [] }), top);
    assert.equal(notedDevBoxes(board).length, 1, 'the dev box is noted while its board is there');
    fs.rmSync(board, { recursive: true, force: true });
    ensureDevBox({ root: board, top, mounts: ['/nowhere'] });
  } finally {
    process.env.PATH = was;
  }
  assert.equal(fs.existsSync(board), false, 'a later dev box of the removed board writes no file under it');
}));
