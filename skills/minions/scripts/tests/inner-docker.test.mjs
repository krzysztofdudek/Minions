import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, POSIX_SHELL, withEnv, git, linkTool, askTheRealDocker } from './helpers.mjs';
import { probeBox, probeFolderOf, probeRun, probesDir } from '../lib/runs.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

function standIn(dir, name, code) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${code}\n`, { mode: 0o755 });
}

// docker answers for both: the machine's (the dev container of the folder, made at `created`) and, through devcontainer exec, the dev container's own
function setup(e, { created = '2000-01-01T00:00:00.123456789Z', inner = [], dir = e.dir, inside = false, holds = null } = {}) {
  const bin = path.join(e.base, 'stand-ins');
  const calls = path.join(e.base, 'calls');
  const things = path.join(e.base, 'inner');
  const busy = path.join(e.base, 'busy');
  fs.writeFileSync(things, inner.map((x) => `${x}\n`).join(''));
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.devcontainer'), { recursive: true });
  for (const f of ['test.sh', 'left-agents.mjs', 'dev-image.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  linkTool(dir);
  fs.writeFileSync(path.join(dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  standIn(bin, 'docker', `echo "docker $*" >> ${quote(calls)}
case "$1 $2" in
  "ps -q") echo c1 ;;
  "ps -a") sed -n 's/^container /container /p' ${quote(things)} ;;
  "images -a") sed -n 's/^image /image /p' ${quote(things)} ;;
  "inspect -f") case "$3" in *Source*) ${holds ? `echo ${quote(holds)}` : 'pwd -P'} ;; *) echo ${quote(created)} ;; esac ;;
  "top c1") echo 'UID PID PPID C STIME TTY TIME CMD'; echo 'root 1 0 0 10:00 ? 00:00:00 sleep 1'; if [ -f ${quote(busy)} ]; then echo 'me 42 1 0 10:01 ? 00:00:00 node --test'; fi ;;
esac`);
  standIn(bin, 'devcontainer', `echo "devcontainer $1" >> ${quote(calls)}
[ "$1" != up ] || echo "$*" >> ${quote(calls + '-up')}
[ "$1" != exec ] || echo "$2 $3" >> ${quote(calls + '-exec')}
what=$1; shift; while [ "\${1#--}" != "$1" ]; do shift 2; done; [ "$what" = up ] || exec "$@"`);
  const run = (code = '') => {
    fs.writeFileSync(path.join(dir, 'a.test.mjs'), code);
    fs.writeFileSync(calls, '');
    fs.writeFileSync(calls + '-up', '');
    fs.writeFileSync(calls + '-exec', '');
    const r = spawnSync('sh', [path.join(dir, 'scripts', 'test.sh'), 'a.test.mjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_TEST_CONTEXT: undefined, MINIONS_DEV_CONTAINER: inside ? '1' : undefined }),
    });
    return { code: r.status, all: r.stdout + r.stderr, calls: fs.readFileSync(calls, 'utf8').trim().split('\n'), ups: fs.readFileSync(calls + '-up', 'utf8').trim().split('\n'), execs: fs.readFileSync(calls + '-exec', 'utf8').trim().split('\n').filter(Boolean) };
  };
  return { run, things, busy };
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
  const old = setup(e, { created: '2000-01-01T00:00:00.123456789Z' }).run();
  assert.equal(old.code, 0, old.all);
  assert.match(old.all, /^the dev container was made before \.devcontainer\/Dockerfile changed: making it again$/m);
  const rm = old.calls.indexOf('docker rm -f -v c1');
  assert.ok(rm > old.calls.indexOf('devcontainer up'), old.all);
  assert.equal(old.calls[rm + 1], 'devcontainer up', old.calls.join('\n'));

  const fresh = setup(e, { created: '2999-01-01T00:00:00Z' }).run();
  assert.equal(fresh.code, 0, fresh.all);
  assert.doesNotMatch(fresh.all, /making it again/);
  assert.deepEqual(fresh.calls.filter((c) => /^docker rm|^devcontainer up/.test(c)), ['devcontainer up']);
}));

test('scripts/test.sh: a dev container made before a file of .devcontainer changed is kept while a process of its user runs in it, and the run stops before its tests; once that process ends, it is made again', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const { run, busy } = setup(e);
  const ran = path.join(e.base, 'ran');
  const mark = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'x');\n`;
  fs.writeFileSync(busy, '');
  const during = run(mark);
  assert.equal(during.code, 1, during.all);
  assert.match(during.all, /^the dev container was made before \.devcontainer\/Dockerfile changed, but a process of the dev container's user runs in it: it is not made again while that process runs$/m);
  assert.ok(during.calls.includes('docker top c1'), during.calls.join('\n'));
  assert.deepEqual(during.calls.filter((c) => /^docker rm|^devcontainer up/.test(c)), ['devcontainer up'], during.calls.join('\n'));
  assert.equal(fs.existsSync(ran), false, 'the tests ran');

  fs.rmSync(busy);
  const after = run(mark);
  assert.equal(after.code, 0, after.all);
  assert.ok(after.calls.includes('docker rm -f -v c1'), after.calls.join('\n'));
  assert.equal(fs.existsSync(ran), true, 'the tests did not run');
}));

test('scripts/test.sh: a dev container found for the checkout that holds another folder runs none of its tests and says so; every call of a run goes to the one container that holds the checkout', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const ran = path.join(e.base, 'ran');
  const mark = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'x');\n`;
  const other = setup(e, { created: '2999-01-01T00:00:00Z', holds: path.join(e.base, 'another checkout') }).run(mark);
  assert.equal(other.code, 1, other.all);
  assert.match(other.all, /^no running dev container holds this checkout, .+: its tests would run on another folder's copy of the code, so they do not run$/m);
  assert.deepEqual(other.execs, []);
  assert.equal(fs.existsSync(ran), false, 'the tests ran');

  const own = setup(e, { created: '2999-01-01T00:00:00Z' }).run(mark);
  assert.equal(own.code, 0, own.all);
  assert.equal(fs.existsSync(ran), true, 'the tests did not run');
  assert.ok(own.execs.length > 0, own.calls.join('\n'));
  assert.deepEqual([...new Set(own.execs)], ['--container-id c1']);
}));

test('scripts/test.sh: a dev container whose own Docker does not answer stops the run before the tests, saying so', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const { run } = setup(e);
  const bin = path.join(e.base, 'stand-ins');
  const docker = fs.readFileSync(path.join(bin, 'docker'), 'utf8');
  fs.writeFileSync(path.join(bin, 'docker'), docker.replace('case "$1 $2" in', 'case "$1 $2" in\n  "info "*) exit 1 ;;'));
  standIn(bin, 'sleep', 'exit 0');
  const r = run(`import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(e.base, 'ran'))}, 'x');\n`);
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, /^the end of \/tmp\/dockerd\.log, the log of the dev container's Docker:$/m);
  assert.match(r.all, /^the Docker of the dev container does not answer$/m);
  assert.equal(fs.existsSync(path.join(e.base, 'ran')), false, 'the tests ran');
}));

// the file that names the image is made for each run
const noImage = (up) => up.replace(/ --override-config \S+\/devcontainer\.json/, '');

test('scripts/test.sh: the dev container of a worktree is made with its repository\'s git folder at the same path, so git works in it; a checkout that holds its own is made without', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const repo = path.join(e.base, 'a repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'start');
  const wt = path.join(e.base, 'a worktree');
  git(repo, 'worktree', 'add', '-q', '-b', 'side', wt);
  const common = fs.realpathSync.native(path.join(repo, '.git'));
  const inWorktree = setup(e, { dir: wt, created: '2999-01-01T00:00:00Z' }).run();
  assert.equal(inWorktree.code, 0, inWorktree.all);
  assert.deepEqual(inWorktree.ups.map(noImage), [`up --workspace-folder . --mount type=bind,source=${common},target=${common}`]);

  const own = setup(e, { dir: repo, created: '2000-01-01T00:00:00Z' }).run();
  assert.equal(own.code, 0, own.all);
  assert.deepEqual(own.ups.map(noImage), ['up --workspace-folder .', 'up --workspace-folder .']);
}));

test('scripts/test.sh: the dev container it makes of a worktree holds the board\'s folders at their own paths, so a probe that runs there after finds them and passes', { skip: SKIP }, withEnv({ git: false }, (e) => {
  const repo = e.dir;
  fs.mkdirSync(path.join(repo, '.minions', 'events'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.minions', 'probes', 'B1'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.minions', 'probes', 'B1', 'a.mjs'), 'console.log("probe ran");\n');
  fs.mkdirSync(path.join(repo, '.devcontainer'));
  fs.writeFileSync(path.join(repo, '.devcontainer', 'devcontainer.json'), '{ "name": "test checkout" }\n');
  fs.writeFileSync(path.join(repo, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '.devcontainer');
  git(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start');
  const wt = path.join(e.base, 'worktree');
  git(repo, 'worktree', 'add', '-q', '-b', 'side', wt);
  fs.mkdirSync(path.join(wt, 'scripts'));
  for (const f of ['test.sh', 'left-agents.mjs', 'dev-image.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(wt, 'scripts', f));
  linkTool(wt);
  fs.writeFileSync(path.join(wt, 'a.test.mjs'), '');

  // the mounts of the container are written when it is made: an up that finds it starts it as it is
  const bin = path.join(e.base, 'stand-ins');
  const calls = path.join(e.base, 'calls');
  const made = path.join(e.base, 'container');
  standIn(bin, 'docker', `echo "docker $*" >> ${quote(calls)}
case "$1" in
  info) exit 0 ;;
  ps) case "$2" in -q|-aq) [ -f ${quote(made)} ] && echo c1 ;; esac ;;
  inspect) case "$3" in *Source*) pwd -P ;; *Mounts*) cat ${quote(made)} ;; *) echo 2999-01-01T00:00:00Z ;; esac ;;
esac`);
  standIn(bin, 'devcontainer', `echo "devcontainer $*" >> ${quote(calls)}
case "$1" in
  up)
    if [ ! -f ${quote(made)} ]; then
      : > ${quote(made)}
      for a in "$@"; do case "$a" in type=bind,*) echo "\${a##*,target=}" >> ${quote(made)} ;; esac; done
    fi ;;
  exec) shift; [ "$1" = --container-id ] && shift 2; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;
esac`);
  const PATH = [bin, process.env.PATH].join(path.delimiter);
  const r = spawnSync('sh', [path.join(wt, 'scripts', 'test.sh'), 'a.test.mjs'], {
    cwd: wt,
    encoding: 'utf8',
    env: e.env({ PATH, NODE_TEST_CONTEXT: undefined, MINIONS_DEV_CONTAINER: undefined }),
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const board = fs.realpathSync.native(repo);
  assert.deepEqual(fs.readFileSync(made, 'utf8').trim().split('\n'), [board, path.join(board, '.minions', 'probes'), path.join(board, '.git')]);

  const saved = process.env.PATH;
  process.env.PATH = PATH;
  try {
    const box = probeBox(repo, wt, probesDir(repo), { inside: false });
    const run = probeRun(box, 'node {probes}/B1/a.mjs', {}, 60);
    try {
      const probe = spawnSync(POSIX_SHELL, ['-c', run.cmd], { encoding: 'utf8', env: { ...process.env } });
      assert.equal(probe.status, 0, probe.stderr);
      assert.equal(probe.stdout.trim(), 'probe ran');
    } finally {
      if (run.folder) fs.rmSync(probeFolderOf(run.folder.tag), { recursive: true, force: true });
    }
  } finally {
    process.env.PATH = saved;
  }
}));
