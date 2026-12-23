import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, POSIX_SHELL, withEnv, git, linkTool, askTheRealDocker } from './helpers.mjs';
import { containerStandIns } from './container-stand-ins.mjs';
import { probeBox, probeFolderOf, probeRun, probesDir } from '../lib/runs.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';

// docker answers for both: the machine's and, through devcontainer exec, the dev container's own
function setup(e, { inner = [], dir = e.dir, inside = false } = {}) {
  const stand = containerStandIns(path.join(e.base, 'containers'));
  const things = path.join(stand.state, 'things');
  stand.set('things', inner.map((x) => `${x}\n`).join(''));
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.devcontainer'), { recursive: true });
  for (const f of ['test.sh', 'left-agents.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  linkTool(dir);
  if (!fs.existsSync(path.join(dir, '.devcontainer', 'Dockerfile'))) fs.writeFileSync(path.join(dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  const run = (code = '') => {
    fs.writeFileSync(path.join(dir, 'a.test.mjs'), code);
    stand.forget();
    const r = spawnSync('sh', [path.join(dir, 'scripts', 'test.sh'), 'a.test.mjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: e.env({ PATH: stand.PATH, NODE_TEST_CONTEXT: undefined, MINIONS_DEV_CONTAINER: inside ? '1' : undefined }),
    });
    const execs = stand.calls(/^devcontainer exec/).map((c) => c.split(' ').slice(2, 4).join(' '));
    return { code: r.status, all: r.stdout + r.stderr, calls: stand.calls(), ups: stand.calls(/^devcontainer up/), execs };
  };
  const change = () => fs.writeFileSync(path.join(dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:2\n');
  return { run, things, change, stand };
}

const leave = (things, line) => `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(things)}, ${JSON.stringify(`${line}\n`)});\n`;

const leftInDocker = (inside) => withEnv({ git: false }, (e) => {
  const { run, things } = setup(e, { inside, inner: ['container 1aa minions-touch-probe early', 'image 2bb minions-touch-probe:latest'] });
  const clean = run();
  assert.equal(clean.code, 0, clean.all);
  assert.doesNotMatch(clean.all, /still in the Docker/);

  const box = run(leave(things, 'container 3cc busybox left-box'));
  assert.equal(box.code, 1, box.all);
  assert.match(box.all, /^containers or images started by this run are still in the Docker of the dev container:\ncontainer 3cc busybox left-box$/m);
  assert.doesNotMatch(box.all, /early|2bb/);

  const image = run(leave(things, 'image 4dd made-by-a-test:latest'));
  assert.equal(image.code, 1, image.all);
  assert.match(image.all, /^containers or images started by this run are still in the Docker of the dev container:\nimage 4dd made-by-a-test:latest$/m);
  assert.doesNotMatch(image.all, /3cc/);
  if (inside) assert.deepEqual(image.calls.filter((c) => /^devcontainer|^docker (ps -q|image |pull|inspect|rm)/.test(c)), []);
});

test('scripts/test.sh: a container or an image the run leaves in the dev container\'s own Docker turns it red and is listed; one there before the run does not', { skip: SKIP }, leftInDocker(false));

test('scripts/test.sh run inside the dev container: a container or an image the run leaves in its own Docker turns it red and is listed; one there before the run does not', { skip: SKIP }, leftInDocker(true));

test('scripts/test.sh: a dev container made before a file of .devcontainer changed is removed with its volumes and made again; a newer one is kept', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const { run, change } = setup(e);
  assert.equal(run().code, 0);
  const fresh = run();
  assert.equal(fresh.code, 0, fresh.all);
  assert.doesNotMatch(fresh.all, /making it again/);
  assert.deepEqual(fresh.calls.filter((c) => /^docker rm|^devcontainer up/.test(c)), []);

  change();
  const old = run();
  assert.equal(old.code, 0, old.all);
  assert.match(old.all, /^the dev container was made before the files that set it changed: making it again$/m);
  assert.ok(old.calls.includes('docker rm -f -v c1'), old.calls.join('\n'));
  assert.equal(old.ups.length, 1, old.calls.join('\n'));
}));

test('scripts/test.sh: a dev container made before a file of .devcontainer changed is kept while a process of its user runs in it, and the run stops before its tests; once that process ends, it is made again', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const { run, change, stand } = setup(e);
  assert.equal(run().code, 0);
  const ran = path.join(e.base, 'ran');
  const mark = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'x');\n`;
  change();
  stand.set('busy-c1');
  const during = run(mark);
  assert.equal(during.code, 1, during.all);
  assert.match(during.all, /^the dev container was made before the files that set it changed, but a run or a process of the dev container's user is in it: it is not made again until that ends$/m);
  assert.ok(during.calls.includes('docker top c1'), during.calls.join('\n'));
  assert.deepEqual(during.calls.filter((c) => /^docker rm|^devcontainer up/.test(c)), [], during.calls.join('\n'));
  assert.equal(fs.existsSync(ran), false, 'the tests ran');

  stand.unset('busy-c1');
  const after = run(mark);
  assert.equal(after.code, 0, after.all);
  assert.ok(after.calls.includes('docker rm -f -v c1'), after.calls.join('\n'));
  assert.equal(fs.existsSync(ran), true, 'the tests did not run');
}));

test('scripts/test.sh: a dev container found for the checkout that holds another folder runs none of its tests and says so; every call of a run goes to the one container that holds the checkout', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const ran = path.join(e.base, 'ran');
  const mark = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'x');\n`;
  const { run, stand } = setup(e);
  stand.set('mounts-nothing');
  const other = run(mark);
  assert.equal(other.code, 1, other.all);
  assert.match(other.all, /^no running dev container holds this checkout, .+: what runs there would work on another folder's copy of the code, so it does not run$/m);
  assert.deepEqual(other.execs, []);
  assert.equal(fs.existsSync(ran), false, 'the tests ran');

  stand.unset('mounts-nothing');
  const own = run(mark);
  assert.equal(own.code, 0, own.all);
  assert.equal(fs.existsSync(ran), true, 'the tests did not run');
  assert.ok(own.execs.length > 0, own.calls.join('\n'));
  assert.equal(new Set(own.execs).size, 1, own.calls.join('\n'));
  assert.match(own.execs[0], /^--container-id c\d+$/);
}));

test('scripts/test.sh: a dev container whose own Docker does not answer stops the run before the tests, saying so', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const { run, stand } = setup(e);
  stand.set('info-fails');
  fs.writeFileSync(path.join(stand.bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const r = run(`import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(e.base, 'ran'))}, 'x');\n`);
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, /^the end of \/tmp\/dockerd\.log, the log of the dev container's Docker:$/m);
  assert.match(r.all, /^the Docker of the dev container does not answer$/m);
  assert.equal(fs.existsSync(path.join(e.base, 'ran')), false, 'the tests ran');
}));

// a checkout with a commit, and a working copy of it in a folder that is not shared, each with its own dev container
function checkoutAndCopy(e, repo, wt) {
  fs.mkdirSync(path.join(repo, '.devcontainer'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.devcontainer', 'devcontainer.json'), '{ "name": "test checkout" }\n');
  fs.writeFileSync(path.join(repo, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '.devcontainer');
  git(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start');
  git(repo, 'worktree', 'add', '-q', '-b', 'side', wt);
  return fs.realpathSync.native(path.join(repo, '.git'));
}

test('scripts/test.sh: the dev container of a worktree is made with its repository\'s git folder at the same path, so git works in it; a checkout that holds its own is made without', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const repo = path.join(e.base, 'a repo');
  const wt = path.join(e.base, 'a worktree');
  fs.mkdirSync(repo);
  const common = checkoutAndCopy(e, repo, wt);
  const mount = `--mount type=bind,source=${common},target=${common}`;
  const inWorktree = setup(e, { dir: wt }).run();
  assert.equal(inWorktree.code, 0, inWorktree.all);
  assert.ok(inWorktree.ups[0].includes(mount), inWorktree.ups[0]);

  const own = setup(e, { dir: repo }).run();
  assert.equal(own.code, 0, own.all);
  assert.ok(!own.ups[0].includes(mount), own.ups[0]);
}));

test('scripts/test.sh: the dev container it makes of a worktree holds the board\'s folders at their own paths, so a probe that runs there after finds them and passes', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const repo = e.dir;
  fs.mkdirSync(path.join(repo, '.minions', 'events'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.minions', 'probes', 'B1'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.minions', 'probes', 'B1', 'a.mjs'), 'console.log("probe ran");\n');
  const wt = path.join(e.base, 'worktree');
  checkoutAndCopy(e, repo, wt);
  const { run, stand } = setup(e, { dir: wt });
  const r = run();
  assert.equal(r.code, 0, r.all);
  const board = fs.realpathSync.native(repo);
  const { mounts } = stand.box('c1');
  for (const folder of [fs.realpathSync.native(wt), board, path.join(board, '.git')]) assert.ok(mounts.some((m) => folder === m || folder.startsWith(`${m}${path.sep}`)), mounts.join(' '));

  const saved = process.env.PATH;
  process.env.PATH = stand.PATH;
  try {
    stand.forget();
    const probe = await probeRun(probeBox(repo, wt, probesDir(repo), { inside: false }), 'node {probes}/B1/a.mjs', {}, 60);
    try {
      const ran = spawnSync(POSIX_SHELL, ['-c', probe.cmd], { encoding: 'utf8', env: { ...process.env } });
      assert.equal(ran.status, 0, ran.stderr);
      assert.equal(ran.stdout.trim(), 'probe ran');
    } finally {
      if (probe.folder) fs.rmSync(probeFolderOf(probe.folder.tag), { recursive: true, force: true });
    }
    assert.deepEqual(stand.calls(/^devcontainer (up|build)/), [], 'the probe runs in the container the test run made');
  } finally {
    process.env.PATH = saved;
  }
}));
