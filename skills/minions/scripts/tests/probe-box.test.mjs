import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { containerCommand } from '../lib/runs.mjs';
import { probeBox } from '../lib/probes.mjs';
import { git } from './helpers.mjs';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

// a checkout with a dev container, and a board's folder beside it holding one probe that reads its own environment
function setup({ devcontainer = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-checkout-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-board-'));
  made.push(dir, root);
  git(dir, 'init', '-q', '-b', 'main');
  if (devcontainer) {
    fs.mkdirSync(path.join(dir, '.devcontainer'));
    fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), '{ "name": "probe box" }\n');
  }
  const probes = path.join(root, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), 'import fs from "node:fs";\nconsole.log(JSON.stringify({ probes: process.env.MINIONS_PROBES, dir: process.env.MINIONS_DIR, file: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\nprocess.exit(Number(process.env.EXIT ?? 0));\n');
  return { dir, root, probes };
}

// a stand-in for the devcontainer command: up does nothing; exec runs the rest here, in the workspace folder, with the run's settings as its environment, its input and its exit code
function shimPath() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-box-bin-'));
  made.push(bin);
  const file = path.join(bin, 'devcontainer');
  fs.writeFileSync(file, '#!/bin/sh\ncase "$1" in\n  up) exit 0 ;;\n  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n');
  fs.chmodSync(file, 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}

test('a probe of a checkout with a dev container runs in it: its files go in, its command runs there and its verdict is kept', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, 'node {probes}/B1/a.mjs', dir, probes, { inside: false });
  assert.ok(box, 'a probe of such a checkout gets a box');
  const cmd = containerCommand(box, 'node {probes}/B1/a.mjs');
  const run = spawnSync('/bin/sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, PATH: shimPath(), EXIT: '3' } });
  assert.equal(run.status, 3, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(fs.realpathSync(out.dir), fs.realpathSync(dir));
  assert.equal(out.file, true);
  assert.equal(fs.existsSync(out.probes), false, 'the probe folder that went in is removed after the run');
});

test('a probe names its own environment as the quoting of its command keeps it: a quote in the command arrives unchanged', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, 'node {probes}/B1/a.mjs', dir, probes, { inside: false });
  const cmd = containerCommand(box, `node -e "console.log(\\"it's fine\\")" {probes}/B1/a.mjs`);
  const run = spawnSync('/bin/sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, PATH: shimPath(), EXIT: '0' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^it's fine$/m);
});

test('a probe runs here, not in a container, when it is already in one, names the board folder, Docker or the board root, reads the board environment, or its checkout has no dev container', () => {
  const { dir, root, probes } = setup();
  assert.equal(probeBox(root, 'node {probes}/B1/a.mjs', dir, probes, { inside: true }), null, 'inside a container');
  assert.equal(probeBox(root, 'node .minions/probes/B1/a.mjs', dir, probes, { inside: false }), null, 'the board folder');
  assert.equal(probeBox(root, 'node {probes}/B1/a.mjs {root}', dir, probes, { inside: false }), null, 'the board root');
  assert.equal(probeBox(root, 'docker run --rm node:22 true && node {probes}/B1/a.mjs', dir, probes, { inside: false }), null, 'Docker');
  assert.equal(probeBox(root, 'node {probes}/B1/a.mjs', null, probes, { inside: false }), null, 'no checkout');
  const bare = setup({ devcontainer: false });
  assert.equal(probeBox(bare.root, 'node {probes}/B1/a.mjs', bare.dir, bare.probes, { inside: false }), null, 'a checkout with no dev container');
  fs.writeFileSync(path.join(probes, 'B1', 'env.mjs'), 'console.log(process.env.MINIONS_ROOT);\n');
  assert.equal(probeBox(root, 'node {probes}/B1/env.mjs', dir, probes, { inside: false }), null, 'a probe that reads the board environment');
});

test('the box of a probe lists the probe files its command reads, with the helpers they import', () => {
  const { dir, root, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'helper.mjs'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(probes, 'B1', 'main.mjs'), 'import "./helper.mjs";\n');
  const box = probeBox(root, 'node {probes}/B1/main.mjs', dir, probes, { inside: false });
  assert.deepEqual(box.files.sort(), ['B1/helper.mjs', 'B1/main.mjs']);
  assert.equal(fs.realpathSync(box.top), fs.realpathSync(dir));
});

test('the settings of the run reach the probe in its container, but not the folders of this machine nor the code of a review', () => {
  const { dir, probes } = setup();
  fs.writeFileSync(path.join(probes, 'B1', 'settings.mjs'), 'console.log(JSON.stringify({ by: process.env.MINIONS_BY ?? null, root: process.env.MINIONS_ROOT ?? null, code: process.env.MINIONS_REVIEW_CODE ?? null }));\n');
  // the box is built by hand: probeBox sends a probe that names the board's root to this machine, so only what the command passes on is checked here
  const box = { top: dir, probes, files: ['B1/settings.mjs'], seconds: 60 };
  const cmd = containerCommand(box, 'node {probes}/B1/settings.mjs', { MINIONS_BY: 'A1409', MINIONS_ROOT: '/this/machine/board', MINIONS_REVIEW_CODE: 'not for the project' });
  const plain = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MINIONS_')));
  const run = spawnSync('/bin/sh', ['-c', cmd], { encoding: 'utf8', env: { ...plain, PATH: shimPath() } });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { by: 'A1409', root: null, code: null });
});

test('a probe whose file did not reach its container is not run: the setup fails with 125', () => {
  const { dir, root, probes } = setup();
  const box = probeBox(root, 'node {probes}/B1/a.mjs', dir, probes, { inside: false });
  const cmd = containerCommand({ ...box, files: ['B1/missing.mjs'] }, 'node {probes}/B1/a.mjs');
  const run = spawnSync('/bin/sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, PATH: shimPath(), EXIT: '0' } });
  assert.equal(run.status, 125, run.stderr);
  assert.equal(run.stdout, '', 'the probe did not run');
});
