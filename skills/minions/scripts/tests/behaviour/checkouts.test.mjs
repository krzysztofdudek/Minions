import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, imageOf } from '../board.mjs';
import { removeWorktree, releaseBatchEnvironment } from '../../lib/batches.mjs';

function setup(e) {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  return e.card('make it', '[see] it works', ['--words', 'w']);
}

function checkout(e, name, { branch = null } = {}) {
  const dir = path.join(e.base, 'Worktrees', name);
  git(e.dir, 'worktree', 'add', '-q', ...(branch ? ['-b', branch] : ['--detach']), dir, 'main');
  return fs.realpathSync.native(dir);
}

test('health: lists the T3 checkouts that no batch names, with whether each holds changes that exist nowhere else, and removes none', withEnv({}, (e) => {
  const card = setup(e);
  const clean = checkout(e, 't3-aaaaaaaa-0000000000000001');
  const dirty = checkout(e, 't3-aaaaaaaa-0000000000000002');
  fs.writeFileSync(path.join(dirty, 'notes.txt'), 'half a thought\n');
  const loose = checkout(e, 't3-aaaaaaaa-0000000000000003');
  commitFile(loose, 'made.txt', 'x\n', 'a commit only this checkout holds');
  const kept = checkout(e, 't3-aaaaaaaa-0000000000000004', { branch: 'feat/kept' });
  commitFile(kept, 'made.txt', 'x\n', 'a commit on its own branch');
  const named = checkout(e, 't3-aaaaaaaa-0000000000000005', { branch: 'feat/named' });
  e.ok(['dispatch', String(card), '--bring']);
  e.ok(['brief', 'B1'], { cwd: named });
  const plain = checkout(e, 'plain-checkout', { branch: 'feat/plain' });

  const out = e.ok(['health', 'checkouts']);
  assert.ok(out.includes(`${clean} · no branch · holds no changes that exist nowhere else`), out);
  assert.ok(out.includes(`${dirty} · no branch · holds changes that exist nowhere else: 1 changed file`), out);
  assert.ok(out.includes(`${loose} · no branch · holds changes that exist nowhere else: 1 commit`), out);
  assert.ok(out.includes(`${kept} · branch feat/kept · holds changes that exist nowhere else: 1 commit`), out);
  assert.ok(!out.includes(named) && !out.includes(plain), out);
  assert.match(e.ok(['health']), /^T3 checkouts with no batch: 4 +→ minions health checkouts$/m);

  const d = e.json(['health', 'checkouts']);
  assert.equal(d.indicator.value, 4);
  const item = (p) => d.items.find((x) => x.label === p);
  assert.deepEqual([item(clean).changedFiles, item(clean).commits], [0, 0]);
  assert.deepEqual([item(dirty).changedFiles, item(dirty).commits], [1, 0]);
  assert.deepEqual([item(loose).changedFiles, item(loose).commits], [0, 1]);
  assert.deepEqual([item(kept).changedFiles, item(kept).commits], [0, 1]);

  assert.ok(fs.existsSync(path.join(dirty, 'notes.txt')));
  for (const dir of [clean, dirty, loose, kept, named]) assert.ok(fs.existsSync(dir), dir);
}));

// stands in for docker: `ps` lists the containers whose folder label matches (with -q and no label, every id), `inspect` gives the mounts of
// a container, which is a { binds } entry when it has no label, `rm` removes the ones named, `images` lists the image references of `images`
// (a map from reference to true), `rmi` removes the ones named, and each call is logged
function stubDocker(e, containers, images = {}) {
  const bin = path.join(e.base, 'docker-bin');
  const state = path.join(e.base, 'containers.json');
  const imagesState = path.join(e.base, 'images.json');
  const log = path.join(e.base, 'docker.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(state, JSON.stringify(containers));
  fs.writeFileSync(imagesState, JSON.stringify(images));
  fs.writeFileSync(path.join(bin, 'docker'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
const imgs = JSON.parse(fs.readFileSync(${JSON.stringify(imagesState)}, 'utf8'));
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
if (args[0] === 'ps') {
  const label = args.find((a) => a.startsWith('label=devcontainer.local_folder='))?.slice('label=devcontainer.local_folder='.length);
  for (const [id, v] of Object.entries(all)) {
    const dir = typeof v === 'string' ? v : '';
    if (label === undefined) { if (args.some((a) => /^-[a-z]*q[a-z]*$/.test(a))) console.log(id); }
    else if (dir === label) console.log(id);
  }
}
if (args[0] === 'inspect' && args.some((a) => a.includes('json .Mounts'))) {
  for (const id of args.slice(args.findIndex((a) => a.includes('json .Mounts')) + 1)) {
    if (!(id in all)) continue;
    const dir = typeof all[id] === 'string' ? all[id] : null;
    const binds = dir ? [dir] : (all[id].binds ?? []);
    console.log([id, JSON.stringify(dir ? { 'devcontainer.local_folder': dir } : null), JSON.stringify(binds.map((s) => ({ Type: 'bind', Source: s, Destination: s })))].join('\\t'));
  }
}
if (args[0] === 'rm') {
  for (const id of args.slice(1).filter((a) => !a.startsWith('-'))) delete all[id];
  fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(all));
}
if (args[0] === 'images') for (const ref of Object.keys(imgs)) console.log(ref);
if (args[0] === 'rmi') {
  for (const ref of args.slice(1)) delete imgs[ref];
  fs.writeFileSync(${JSON.stringify(imagesState)}, JSON.stringify(imgs));
}
`, { mode: 0o755 });
  return {
    run: (fn) => {
      const was = process.env.PATH;
      process.env.PATH = `${bin}${path.delimiter}${was}`;
      try {
        return fn();
      } finally {
        process.env.PATH = was;
      }
    },
    calls: (verb) => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []).filter((c) => c.startsWith(`${verb} `)),
    left: () => JSON.parse(fs.readFileSync(state, 'utf8')),
    imagesLeft: () => JSON.parse(fs.readFileSync(imagesState, 'utf8')),
  };
}

test('removing a checkout removes the dev container started in it and no other', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const wt = path.join(e.base, 'checkouts', 'B1-landing');
  git(e.dir, 'worktree', 'add', '-q', '--detach', wt, 'main');
  const other = path.join(e.base, 'checkouts', 'B2-landing');
  const docker = stubDocker(e, { id1: wt, id2: other });
  assert.equal(docker.run(() => removeWorktree({ inside: () => false }, e.dir, wt, null)), null);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), { id2: other });
}));

test('the main checkout keeps its dev container when git cannot remove it', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const docker = stubDocker(e, { id1: e.dir });
  const warn = docker.run(() => removeWorktree({ inside: () => false }, e.dir, e.dir, null));
  assert.match(warn, /stays/);
  assert.match(warn, /the dev container id1 of the checkout/);
  assert.ok(fs.existsSync(e.dir));
  assert.deepEqual(docker.calls('rm'), []);
  assert.deepEqual(docker.left(), { id1: e.dir });
}));

test('a checkout that git cannot remove loses its dev container, as a group landing does', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const wt = path.join(e.base, 'checkouts', 'B1-landing');
  git(e.dir, 'worktree', 'add', '-q', '--detach', wt, 'main');
  git(e.dir, 'worktree', 'lock', wt);
  const other = path.join(e.base, 'checkouts', 'B2-landing');
  const docker = stubDocker(e, { id1: wt, id2: other });
  const warn = docker.run(() => removeWorktree({ inside: () => false }, e.dir, wt, null));
  assert.match(warn, /^the worktree .* stays: /);
  assert.doesNotMatch(warn, /the dev container/);
  assert.ok(fs.existsSync(wt));
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), { id2: other });
}));

test('the dev container of a checkout reached through a link is found by its real path', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const real = path.join(e.base, 'real');
  fs.mkdirSync(real);
  const link = path.join(e.base, 'link');
  fs.symlinkSync(real, link, 'dir');
  const wt = path.join(link, 'B1-landing');
  git(e.dir, 'worktree', 'add', '-q', '--detach', wt, 'main');
  const docker = stubDocker(e, { id1: path.join(real, 'B1-landing') });
  assert.equal(docker.run(() => removeWorktree({ inside: () => false }, e.dir, wt, null)), null);
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
}));

test('removing a checkout removes the images built for it, and no other', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const wt = path.join(e.base, 'B1-copy');
  git(e.dir, 'worktree', 'add', '-q', '--detach', wt, 'main');
  const other = path.join(e.base, 'B2-copy');
  const docker = stubDocker(e, {}, { [imageOf(wt)]: true, [imageOf(other)]: true, 'minions-touch-probe:latest': true });
  assert.equal(docker.run(() => removeWorktree({ inside: () => false }, e.dir, wt, null)), null);
  assert.deepEqual(docker.calls('rmi'), [`rmi ${imageOf(wt)}`]);
  assert.deepEqual(docker.imagesLeft(), { [imageOf(other)]: true, 'minions-touch-probe:latest': true });
}));

test('a checkout that git cannot remove keeps its images too', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const docker = stubDocker(e, {}, { [imageOf(e.dir)]: true });
  assert.match(docker.run(() => removeWorktree({ inside: () => false }, e.dir, e.dir, null)), /the worktree .* stays/);
  assert.deepEqual(docker.calls('rmi'), []);
  assert.deepEqual(docker.imagesLeft(), { [imageOf(e.dir)]: true });
}));

test('releasing a batch gives up its copy\'s dev container and images, unless another open batch works in the copy, an agent still runs on the batch, or the batch works here or in the main checkout', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const [one, two, three, four] = ['B1-copy', 'B2-copy', 'B3-copy', 'B4-copy'].map((name) => {
    const dir = path.join(e.base, name);
    fs.mkdirSync(dir);
    return dir;
  });
  const docker = stubDocker(e, { c1: one, c2: two, c3: three, c4: four, cmain: e.dir }, Object.fromEntries([one, two, three, four, e.dir].map((dir) => [imageOf(dir), true])));
  const batch = (no, state, worktree, extra = {}) => ({ id: `b${no}`, no, repo: null, state, worktree, here: false, ...extra });
  const release = (batches, agents, target) => {
    const board = {
      batches: new Map(batches.map((x) => [x.id, x])),
      agents: new Map(agents.map((a) => [a.id, a])),
      isOpenBatch: (x) => ['open', 'reported', 'back'].includes(x.state),
      openBatches: () => batches.filter((x) => ['open', 'reported', 'back'].includes(x.state)),
    };
    docker.run(() => releaseBatchEnvironment({ board: () => board, repoDir: () => e.dir }, target));
  };
  const landed = batch(1, 'landed', one);
  release([landed], [], landed);
  assert.deepEqual(docker.left(), { c2: two, c3: three, c4: four, cmain: e.dir });
  assert.deepEqual(docker.imagesLeft(), Object.fromEntries([two, three, four, e.dir].map((dir) => [imageOf(dir), true])));
  const shared = batch(2, 'landed', two);
  release([shared, batch(3, 'reported', two)], [], shared);
  assert.deepEqual(docker.left(), { c2: two, c3: three, c4: four, cmain: e.dir });
  const running = batch(4, 'cancelled', three);
  release([running], [{ id: 'w4', ref: 'b4', state: 'running' }], running);
  assert.deepEqual(docker.left(), { c2: two, c3: three, c4: four, cmain: e.dir });
  release([running], [{ id: 'w4', ref: 'b4', state: 'done' }], running);
  assert.deepEqual(docker.left(), { c2: two, c4: four, cmain: e.dir });
  release([batch(5, 'landed', four, { here: true })], [], batch(5, 'landed', four, { here: true }));
  release([batch(6, 'cancelled', e.dir)], [], batch(6, 'cancelled', e.dir));
  release([batch(7, 'reported', four)], [], batch(7, 'reported', four));
  assert.deepEqual(docker.left(), { c2: two, c4: four, cmain: e.dir });
  assert.deepEqual(docker.imagesLeft(), Object.fromEntries([two, four, e.dir].map((dir) => [imageOf(dir), true])));
}));

test('releasing a batch gives up the containers that mount its copy, labelled or not, and keeps the one that mounts another folder', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const [one, other] = ['B1-copy', 'B2-copy'].map((name) => {
    const dir = path.join(e.base, name);
    fs.mkdirSync(dir);
    return dir;
  });
  const docker = stubDocker(e, { c1: one, p1: { binds: [one] }, p2: { binds: [other] } });
  const landed = { id: 'b1', no: 1, repo: null, state: 'landed', worktree: one, here: false };
  const board = { batches: new Map([[landed.id, landed]]), agents: new Map(), isOpenBatch: () => false, openBatches: () => [] };
  docker.run(() => releaseBatchEnvironment({ board: () => board, repoDir: () => e.dir }, landed));
  assert.deepEqual(docker.left(), { p2: { binds: [other] } });
  assert.deepEqual(docker.calls('rm'), ['rm -f -v c1 p1']);
}));
