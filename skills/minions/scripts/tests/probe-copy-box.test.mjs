import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { copyProbeCommand } from '../lib/runs.mjs';
import { git, SH, withPath } from './helpers.mjs';

const made = [];
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const PROBE = 'import fs from "node:fs";\nconsole.log(JSON.stringify({ probes: process.env.MINIONS_PROBES, dir: process.env.MINIONS_DIR, root: process.env.MINIONS_ROOT, file: fs.existsSync(process.env.MINIONS_PROBES + "/B1/a.mjs") }));\nprocess.exit(Number(process.env.EXIT ?? 0));\n';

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

// a stand-in for the dev container command: it logs each folder it is asked to start a container for, whether that folder exists then, and runs what it is given in the folder
function shim(log) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-copy-bin-'));
  made.push(bin);
  const file = path.join(bin, 'devcontainer');
  fs.writeFileSync(file, `#!/bin/sh\ncase "$1" in\n  up) echo "up $3 $([ -d "$3" ] && echo there || echo missing)" >> ${JSON.stringify(log)}; exit 0 ;;\n  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n`);
  fs.chmodSync(file, 0o755);
  // the container has timeout(1), which a Mac lacks: the shim stands in for it in the container's own command
  const limit = path.join(bin, 'timeout');
  fs.writeFileSync(limit, '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n');
  fs.chmodSync(limit, 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}

test('a probe of a check copy runs in the dev container of the copy\'s own folder: that container is named by the folder, which exists by then, and the probe runs there', () => {
  const { probes, wt, place, probeOnCopy } = copyOf();
  const log = path.join(place, 'container.log');
  const PATH = shim(log);
  const saved = process.env.PATH;
  process.env.PATH = PATH;
  let cmd;
  try {
    cmd = copyProbeCommand(probeOnCopy, wt, { inside: false });
  } finally {
    process.env.PATH = saved;
  }
  assert.ok(cmd, 'a copy of a checkout with a dev container gets a box');
  const run = spawnSync(SH, ['-c', cmd], { encoding: 'utf8', env: withPath({ ...process.env, EXIT: '0' }, PATH) });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.dir, fs.realpathSync.native(wt));
  assert.equal(out.probes, fs.realpathSync.native(probes));
  assert.equal(out.file, true);
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.ok(calls.length, 'the container was not asked for');
  for (const c of calls) assert.equal(c, `up ${fs.realpathSync.native(wt)} there`, 'the container is the copy\'s, asked for once the copy is there');
});

test('a copy has no box while its folder is not there, and none where the checkout has no dev container or inside a container', () => {
  const { place, probeOnCopy, wt } = copyOf();
  assert.equal(copyProbeCommand(probeOnCopy, path.join(place, 'not-yet'), { inside: false }), null, 'the folder of the copy does not exist yet');
  assert.equal(copyProbeCommand(probeOnCopy, wt, { inside: true }), null, 'inside a container');
  const bare = copyOf({ devcontainer: false });
  assert.equal(copyProbeCommand(bare.probeOnCopy, bare.wt, { inside: false }), null, 'a copy of a checkout with no dev container');
});
