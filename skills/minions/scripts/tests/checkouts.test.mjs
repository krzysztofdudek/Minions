import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';
import { removeWorktree } from '../lib/batches.mjs';

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'make it', '--c', 'it works', '--words', 'w']);
}

function checkout(e, name, { branch = null } = {}) {
  const dir = path.join(e.base, 'Worktrees', name);
  git(e.dir, 'worktree', 'add', '-q', ...(branch ? ['-b', branch] : ['--detach']), dir, 'main');
  return fs.realpathSync.native(dir);
}

test('health: lists the T3 checkouts that no batch names, with whether each holds changes that exist nowhere else, and removes none', withEnv({}, (e) => {
  setup(e);
  const clean = checkout(e, 't3-aaaaaaaa-0000000000000001');
  const dirty = checkout(e, 't3-aaaaaaaa-0000000000000002');
  fs.writeFileSync(path.join(dirty, 'notes.txt'), 'half a thought\n');
  const loose = checkout(e, 't3-aaaaaaaa-0000000000000003');
  commitFile(loose, 'made.txt', 'x\n', 'a commit only this checkout holds');
  const kept = checkout(e, 't3-aaaaaaaa-0000000000000004', { branch: 'feat/kept' });
  commitFile(kept, 'made.txt', 'x\n', 'a commit on its own branch');
  const named = checkout(e, 't3-aaaaaaaa-0000000000000005', { branch: 'feat/named' });
  e.ok(['dispatch', '1', '--bring']);
  e.ok(['brief', 'B1'], { cwd: named });
  const plain = checkout(e, 'plain-checkout', { branch: 'feat/plain' });

  const out = e.ok(['health', 'checkouts']);
  assert.ok(out.includes(`${clean} · no branch · holds no changes that exist nowhere else`), out);
  assert.ok(out.includes(`${dirty} · no branch · holds changes that exist nowhere else: 1 changed file`), out);
  assert.ok(out.includes(`${loose} · no branch · holds changes that exist nowhere else: 1 commit`), out);
  assert.ok(out.includes(`${kept} · branch feat/kept · holds no changes that exist nowhere else`), out);
  assert.ok(!out.includes(named) && !out.includes(plain), out);
  assert.match(e.ok(['health']), /^T3 checkouts with no batch: 4 +→ minions health checkouts$/m);

  const d = e.json(['health', 'checkouts']);
  assert.equal(d.indicator.value, 4);
  const item = (p) => d.items.find((x) => x.label === p);
  assert.deepEqual([item(clean).changedFiles, item(clean).commits], [0, 0]);
  assert.deepEqual([item(dirty).changedFiles, item(dirty).commits], [1, 0]);
  assert.deepEqual([item(loose).changedFiles, item(loose).commits], [0, 1]);
  assert.deepEqual([item(kept).changedFiles, item(kept).commits], [0, 0]);

  assert.ok(fs.existsSync(path.join(dirty, 'notes.txt')));
  for (const dir of [clean, dirty, loose, kept, named]) assert.ok(fs.existsSync(dir), dir);
}));

// stands in for docker: `ps` lists the containers whose folder label matches, `rm` removes the ones named, and each call is logged
function stubDocker(e, containers) {
  const bin = path.join(e.base, 'docker-bin');
  const state = path.join(e.base, 'containers.json');
  const log = path.join(e.base, 'docker.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(state, JSON.stringify(containers));
  fs.writeFileSync(path.join(bin, 'docker'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
if (args[0] === 'ps') {
  const label = args.find((a) => a.startsWith('label=devcontainer.local_folder=')).slice('label=devcontainer.local_folder='.length);
  for (const [id, dir] of Object.entries(all)) if (dir === label) console.log(id);
}
if (args[0] === 'rm') {
  for (const id of args.slice(1).filter((a) => !a.startsWith('-'))) delete all[id];
  fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(all));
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

test('a checkout that git cannot remove keeps its dev container', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const docker = stubDocker(e, { id1: e.dir });
  const warn = docker.run(() => removeWorktree({ inside: () => false }, e.dir, e.dir, null));
  assert.match(warn, /stays/);
  assert.match(warn, /the dev container id1 of the checkout/);
  assert.ok(fs.existsSync(e.dir));
  assert.deepEqual(docker.calls('rm'), []);
  assert.deepEqual(docker.left(), { id1: e.dir });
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
