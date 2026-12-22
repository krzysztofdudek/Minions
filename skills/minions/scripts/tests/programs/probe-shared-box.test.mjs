import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, POSIX_SHELL } from '../board.mjs';
import { containerStandIns } from '../container-stand-ins.mjs';
import { probeBox, probeRun, endProbeRun } from '../../lib/runs.mjs';

const SKIP = process.platform === 'win32' && 'dev-container probes are not supported on Windows';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const folder = (name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `probe-shared-${name}-`));
  made.push(dir);
  return fs.realpathSync(dir);
};

// a committed checkout with a dev container, a board outside it whose probe says where it ran, and a machine whose docker and devcontainer are stand-ins
function scene(settings = '{ "name": "probe box" }\n') {
  const dir = folder('checkout');
  const root = folder('board');
  const probes = path.join(root, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), 'import fs from "node:fs";\nconsole.log(JSON.stringify({ dir: process.env.MINIONS_DIR, board: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\n');
  git(dir, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(dir, '.devcontainer'));
  fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), settings);
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start');
  const stand = containerStandIns(folder('machine'));
  const probed = (checkout) => {
    const saved = process.env.PATH;
    process.env.PATH = stand.PATH;
    try {
      const run = probeRun(probeBox(root, checkout, probes, { inside: false }), 'node {probes}/B1/a.mjs', {}, 60);
      const ran = spawnSync(POSIX_SHELL, ['-c', run.cmd], { encoding: 'utf8' });
      if (run.folder) endProbeRun(run.folder);
      assert.equal(ran.status, 0, ran.stderr);
      return JSON.parse(ran.stdout);
    } finally {
      process.env.PATH = saved;
    }
  };
  return { dir, root, stand, probed };
}

test('the dev container of a checkout holds the checkout and the board at their own paths, and the probe runs there on the checkout\'s code', { skip: SKIP }, () => {
  const { dir, root, stand, probed } = scene();
  assert.deepEqual(probed(dir), { dir, board: true });
  for (const held of [dir, root]) assert.ok(stand.box('c1').mounts.includes(held), stand.box('c1').mounts.join(' '));
});

test('probes of two working copies of a repository run in one dev container, made once from the image of its settings, each on its own checkout', { skip: SKIP }, () => {
  const { dir, stand, probed } = scene();
  const copies = path.join(folder('copies'), 'copies');
  for (const name of ['one', 'two']) {
    const copy = path.join(copies, name);
    git(dir, 'worktree', 'add', '-q', '-b', name, copy);
    assert.equal(probed(copy).dir, copy);
  }
  assert.equal(stand.calls(/^devcontainer up/).length, 1);
  assert.equal(stand.calls(/^devcontainer build/).length, 1);
  assert.deepEqual(stand.boxes(), ['c1']);
});

test('settings an image carries no trace of bring the dev container up from the checkout\'s own settings, with no image built', { skip: SKIP }, () => {
  const { dir, stand, probed } = scene('{ "name": "compose", "dockerComposeFile": "compose.yml" }\n');
  probed(dir);
  assert.deepEqual(stand.calls(/^devcontainer build/), []);
  assert.doesNotMatch(stand.calls(/^devcontainer up/)[0], /--override-config/);
});
