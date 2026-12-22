import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { boxedProbeRun, probeFolderOf } from '../lib/runs.mjs';
import { git, POSIX_SHELL, shellPath } from './helpers.mjs';
import { containerStandIns } from './container-stand-ins.mjs';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const PROBE = 'import fs from "node:fs";\nconsole.log(JSON.stringify({ probes: process.env.MINIONS_PROBES, dir: process.env.MINIONS_DIR, root: process.env.MINIONS_ROOT, file: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\nprocess.exit(Number(process.env.EXIT ?? 0));\n';

const CONTAINER_PROBES = process.platform === 'win32' && 'dev-container probes are not supported on Windows';

// a checkout whose commit holds a dev container, and a check copy of it made as a check is: a folder of its own, not there before
function copyOf({ devcontainer = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-copy-checkout-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-copy-board-'));
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-copy-place-'));
  made.push(dir, root, place);
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'README.md'), 'a checkout\n');
  if (devcontainer) {
    fs.mkdirSync(path.join(dir, '.devcontainer'));
    fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), '{ "name": "probe copy" }\n');
  }
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=Minions', '-c', 'user.email=minions@example.test', 'commit', '-q', '-m', 'the checkout');
  const probes = path.join(root, '.minions', 'probes');
  fs.mkdirSync(path.join(probes, 'B1'), { recursive: true });
  fs.writeFileSync(path.join(probes, 'B1', 'a.mjs'), PROBE);
  const wt = path.join(place, 'copy');
  git(dir, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  return { dir, root, probes, wt, place, probeOnCopy: { root, probes, cmd: 'node {probes}/B1/a.mjs', env: {}, timeout: 60 } };
}

test('a probe of a check copy runs in a dev container that holds the copy\'s own folder, found once the folder exists, and the probe runs there', { skip: CONTAINER_PROBES }, async () => {
  const { probes, wt, place, probeOnCopy } = copyOf();
  const stand = containerStandIns(place);
  const saved = process.env.PATH;
  process.env.PATH = stand.PATH;
  let copied;
  let run;
  try {
    copied = await boxedProbeRun(probeOnCopy, wt, { inside: false });
    assert.ok(copied?.folder, 'a copy of a checkout with a dev container gets a box');
    made.push(probeFolderOf(copied.folder.tag));
    run = spawnSync(POSIX_SHELL, ['-c', copied.cmd], { encoding: 'utf8', env: { ...process.env, EXIT: '0' } });
  } finally {
    process.env.PATH = saved;
  }
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.dir, shellPath(fs.realpathSync.native(wt)));
  assert.equal(out.probes, shellPath(fs.realpathSync.native(probes)));
  assert.equal(out.file, true);
  assert.ok(stand.box('c1').mounts.some((m) => fs.realpathSync(wt).startsWith(`${m}${path.sep}`) || m === fs.realpathSync(wt)), stand.box('c1').mounts.join(' '));
});

test('a copy has no box while its folder is not there, and none where the checkout has no dev container or inside a container', async () => {
  const { place, probeOnCopy, wt } = copyOf();
  assert.equal(await boxedProbeRun(probeOnCopy, path.join(place, 'not-yet'), { inside: false }), null, 'the folder of the copy does not exist yet');
  assert.equal(await boxedProbeRun(probeOnCopy, wt, { inside: true }), null, 'inside a container');
  const bare = copyOf({ devcontainer: false });
  assert.equal(await boxedProbeRun(bare.probeOnCopy, bare.wt, { inside: false }), null, 'a copy of a checkout with no dev container');
});
