import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { git, POSIX_SHELL, until } from '../board.mjs';
import { containerStandIns } from '../container-stand-ins.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { settingsAllow, setsCheckoutUp } from '../../lib/box-settings.mjs';
import { enterBox } from '../../lib/shared-box.mjs';
import { probeBox, probeRun, endProbeRun, CONTAINER_DOWN, CONTAINER_FAILED } from '../../lib/runs.mjs';

const LINUX = process.platform !== 'linux' && 'the run reads /proc';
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
  const onMachine = async (act) => {
    const saved = process.env.PATH;
    process.env.PATH = stand.PATH;
    try {
      return await act();
    } finally {
      process.env.PATH = saved;
    }
  };
  const ran = (checkout, cmd) => onMachine(async () => {
    const run = await probeRun(probeBox(root, checkout, probes, { inside: false }), cmd, {}, 60);
    const r = spawnSync(POSIX_SHELL, ['-c', run.cmd], { encoding: 'utf8' });
    if (run.folder) endProbeRun(run.folder);
    return r;
  });
  const probed = async (checkout) => {
    const r = await ran(checkout, 'node {probes}/B1/a.mjs');
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  // working copies in a folder of their own
  const copies = path.join(folder('copies'), 'copies');
  const copy = (name) => {
    git(dir, 'worktree', 'add', '-q', '-b', name, path.join(copies, name));
    return path.join(copies, name);
  };
  // a process that runs commands as the tool's own process does, all of them in it at once; `limits` go to its environment
  const jobs = (list, { limits = {}, byShell = false } = {}) => {
    const place = folder('jobs');
    const made = list.map(([checkout, cmd], i) => {
      const at = (x) => path.join(place, `${i}.${x}`);
      fs.writeFileSync(at('log'), '');
      fs.writeFileSync(at('json'), JSON.stringify({ cmd, cwd: checkout, set: { MINIONS_ROOT: root }, log: at('log'), result: at('result.json'), timeout: 60, check: 'probe', boxed: { root, probes, cmd, env: {}, timeout: 60, inside: false } }));
      return { file: at('json'), result: at('result.json'), log: at('log'), alone: false };
    });
    fs.writeFileSync(path.join(place, 'many.json'), JSON.stringify({ limit: list.length, jobs: made }));
    // started by a shell, it takes that shell for the one that waits for it
    const starter = byShell ? "const fs = await import('node:fs'); const spec = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')); fs.writeFileSync(process.argv[1], JSON.stringify({ ...spec, parent: process.ppid })); " : '';
    const code = `${starter}const { execManyMain } = await import(${JSON.stringify(new URL('../../lib/runs.mjs', import.meta.url).href)}); await execManyMain(process.argv[1]);`;
    const argv = [process.execPath, '--input-type=module', '-e', code, path.join(place, 'many.json')];
    const child = spawn(...(byShell ? ['sh', ['-c', '"$@"; :', 'sh', ...argv]] : [argv[0], argv.slice(1)]), { stdio: 'ignore', env: { ...process.env, PATH: stand.PATH, ...limits } });
    const ended = new Promise((done) => { child.on('close', done); });
    const exitOf = (i) => JSON.parse(fs.readFileSync(made[i].result, 'utf8')).exit;
    return { child, ended, made, exitOf };
  };
  const hanging = () => (fs.existsSync(path.join(stand.state, 'hanging')) ? fs.readFileSync(path.join(stand.state, 'hanging'), 'utf8').trim().split('\n').map(Number) : []);
  return { dir, root, stand, onMachine, ran, probed, copy, jobs, hanging };
}

test('the dev container of a checkout holds the checkout and the board at their own paths, and the probe runs there on the checkout\'s code', { skip: SKIP }, async () => {
  const { dir, root, stand, probed } = scene();
  assert.deepEqual(await probed(dir), { dir, board: true });
  for (const held of [dir, root]) assert.ok(stand.box('c1').mounts.includes(held), stand.box('c1').mounts.join(' '));
});

test('probes of two working copies of a repository run in one dev container, made once from the image of its settings, each on its own checkout', { skip: SKIP }, async () => {
  const { stand, probed, copy } = scene();
  for (const name of ['one', 'two']) {
    const at = copy(name);
    assert.equal((await probed(at)).dir, at);
  }
  assert.equal(stand.calls(/^devcontainer up/).length, 1);
  assert.equal(stand.calls(/^devcontainer build/).length, 1);
  assert.deepEqual(stand.boxes(), ['c1']);
});

test('settings an image carries no trace of bring the dev container up from the checkout\'s own settings, with no image built', { skip: SKIP }, async () => {
  const { dir, stand, probed } = scene('{ "name": "compose", "dockerComposeFile": "compose.yml" }\n');
  await probed(dir);
  assert.deepEqual(stand.calls(/^devcontainer build/), []);
  assert.doesNotMatch(stand.calls(/^devcontainer up/)[0], /--override-config/);
});

test('commands that run at once in one process each hold the dev container: it is not removed when the first of them ends, whoever their user is, and it can be made again when the last has ended', { skip: LINUX }, async () => {
  const { root, stand, onMachine, copy, jobs } = scene();
  const one = copy('one');
  const flags = folder('flags');
  const flag = (n) => path.join(flags, n);
  const both = jobs([
    [one, `touch ${flag('a')}; while [ ! -e ${flag('b')} ]; do sleep 0.05; done`],
    [one, `touch ${flag('b')}; while [ ! -e ${flag('stop')} ]; do sleep 0.05; done`],
  ]);
  const other = folder('other');
  const enter = () => onMachine(() => enterBox({ dir: one, root, extra: [other], pid: process.pid, run: 'aaaaaaaaaaaa' }));
  try {
    await until('the end of the first command', () => fs.existsSync(both.made[0].result));
    assert.equal(fs.existsSync(both.made[1].result), false, 'the second ended too, so this test shows nothing');
    await assert.rejects(enter, /a run or a process of the dev container's user is in it: it is not made again until that ends$/);
    assert.deepEqual(stand.boxes(), ['c1']);
  } finally {
    fs.writeFileSync(flag('stop'), '');
    await both.ended;
  }
  assert.deepEqual([both.exitOf(0), both.exitOf(1)], [0, 0]);
  const { id, note } = await enter();
  fs.rmSync(note);
  assert.deepEqual(stand.boxes(), [id]);
  assert.notEqual(id, 'c1');
});

test('a dev container whose setup fails is removed before the failure is told, and no later command runs in it', { skip: SKIP }, async () => {
  const { stand, ran, copy } = scene('{ "name": "x", "image": "x", "postCreateCommand": "false" }\n');
  const one = copy('one');
  stand.set('setup', 'false');
  for (const time of ['first', 'second']) {
    const r = await ran(one, 'echo it ran');
    assert.equal(r.status, CONTAINER_DOWN, `${time}: ${r.stderr}`);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(CONTAINER_FAILED), r.stderr);
    assert.deepEqual(stand.boxes(), [], time);
  }
  stand.set('setup', 'true');
  assert.equal((await ran(one, 'echo it ran')).stdout, 'it ran\n');
});

test('a dev container whose bringing up was killed with the process that did it is removed by the next command, with what that bringing up still runs', { skip: LINUX }, async () => {
  const { stand, ran, copy, jobs, hanging } = scene();
  const one = copy('one');
  stand.set('silent-up');
  const killed = jobs([[one, 'true']]);
  await until('the start of the container', () => hanging().length === 1);
  killed.child.kill('SIGKILL');
  await killed.ended;
  assert.deepEqual(stand.boxes(), ['c1']);
  assert.ok(hanging().every(pidAlive), 'the start ended with its process, so this test shows nothing');
  stand.unset('silent-up');
  const r = await ran(one, 'echo it ran');
  assert.equal(r.stdout, 'it ran\n', r.stderr);
  assert.deepEqual(stand.boxes(), ['c2']);
  await until('the end of the killed start', () => !hanging().some(pidAlive));
});

test('a project whose dev container sets the checkout up gets a container for each working copy, from the one image of its settings, set up in that copy', { skip: SKIP }, async () => {
  const { stand, ran, copy } = scene('{ "name": "x", "image": "x", "postCreateCommand": "touch setup-ran" }\n');
  stand.set('setup', 'pwd > setup-ran');
  const copies = ['one', 'two'].map(copy);
  for (const at of copies) {
    const r = await ran(at, 'cat setup-ran');
    assert.equal(r.stdout.trim(), at, r.stderr);
  }
  assert.equal(stand.boxes().length, 2);
  assert.equal(stand.calls(/^devcontainer build/).length, 1);
  assert.equal(stand.calls(/^devcontainer up .*--override-config/).length, 2);
});

test('a setup command that a base image or a feature brings, which only the built image tells, keeps a container for each working copy as well', { skip: SKIP }, async () => {
  const { stand, ran, copy } = scene();
  stand.set('metadata', '[{"id":"a-feature"},{"postCreateCommand":"/usr/local/share/pull.sh"}]');
  for (const at of ['one', 'two'].map(copy)) assert.equal((await ran(at, 'true')).status, 0);
  assert.equal(stand.boxes().length, 2);
});

test('which settings of a dev container let working copies share it: only those an image carries whole and that need nothing of one checkout; an unknown one does not', () => {
  const dir = folder('settings');
  fs.mkdirSync(path.join(dir, '.devcontainer'));
  const allow = (text) => {
    fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), typeof text === 'string' ? text : JSON.stringify(text));
    return settingsAllow(dir);
  };
  const shared = { fromImage: true, shared: true };
  const eachFromImage = { fromImage: true, shared: false };
  const own = { fromImage: false, shared: false };
  assert.deepEqual(allow('{\n  // a comment with "postCreateCommand": in it\n  "image": "a//b", /* and\n more */ "mounts": [{ "type": "volume", "target": "/data" },],\n}\n'), shared);
  assert.deepEqual(allow({ build: { dockerfile: 'Dockerfile', context: '.' }, features: { './local': {}, 'ghcr.io/x/y:2': {} }, remoteEnv: { A: '${localEnv:A}' }, customizations: { vscode: { settings: { a: '${containerWorkspaceFolder}/a' } } } }), shared);
  for (const key of ['onCreateCommand', 'updateContentCommand', 'postCreateCommand', 'postStartCommand', 'postAttachCommand']) assert.deepEqual(allow({ image: 'x', [key]: 'npm ci' }), eachFromImage, key);
  assert.deepEqual(allow({ image: 'x', forwardPorts: [3000] }), eachFromImage, 'a server on a port of its own');
  for (const settings of [
    { initializeCommand: 'npm ci' }, { dockerComposeFile: 'compose.yml', service: 'app' }, { runArgs: ['--name', 'x'] }, { appPort: 3000 },
    { workspaceFolder: '/src' }, { workspaceMount: 'source=/a,target=/src,type=bind' }, { aSettingOfTomorrow: true },
    { mounts: ['source=${localWorkspaceFolder}/data,target=/data,type=bind'] }, { containerEnv: { ROOT: '${containerWorkspaceFolder}' } },
    { mounts: ['source=x-${devcontainerId},target=/data,type=volume'] }, { remoteEnv: { ROOT: '/workspaces/product' } },
    { build: { dockerfile: '../Dockerfile' } }, { build: { dockerfile: 'Dockerfile', context: '..' } }, { build: { dockerfile: 'Dockerfile', args: { A: '${localEnv:A}' } } },
  ]) assert.deepEqual(allow({ image: 'x', ...settings }), own, JSON.stringify(settings));
  assert.deepEqual(allow('not settings'), own);
  assert.deepEqual([setsCheckoutUp(''), setsCheckoutUp('{"remoteUser":"node"}'), setsCheckoutUp('{"postStartCommand":"x"}'), setsCheckoutUp('unreadable')], [false, false, true, true]);
});

test('a build of the dev container that gives no sign, and a start that never ends, are ended at their limit: the command is told as not run, and nothing of them stays', { skip: LINUX }, async () => {
  const { stand, copy, jobs, hanging } = scene();
  const one = copy('one');
  stand.set('silent-builds', 2);
  const build = jobs([[one, 'true']], { limits: { DEV_IMAGE_SILENCE_SECONDS: '1' } });
  await build.ended;
  assert.equal(build.exitOf(0), CONTAINER_DOWN);
  assert.match(fs.readFileSync(build.made[0].log, 'utf8'), /could not be built: 2 builds gave no sign$/m);
  stand.set('silent-up');
  const start = jobs([[one, 'true']], { limits: { DEV_BOX_START_SECONDS: '1' } });
  await start.ended;
  assert.equal(start.exitOf(0), CONTAINER_DOWN);
  assert.match(fs.readFileSync(start.made[0].log, 'utf8'), /could not be brought up in 1 seconds$/m);
  assert.deepEqual(stand.boxes(), []);
  assert.equal(hanging().length, 3);
  await until('the end of the builds and the start', () => !hanging().some(pidAlive));
});

test('a run waits for a dev container another run brings up for a limited time, and is then told as not run', { skip: LINUX }, async () => {
  const { stand, copy, jobs, hanging } = scene();
  const one = copy('one');
  stand.set('silent-up');
  const first = jobs([[one, 'true']]);
  try {
    await until('the start of the container', () => hanging().length === 1);
    const second = jobs([[one, 'true']], { limits: { DEV_BOX_WAIT_SECONDS: '1' } });
    await second.ended;
    assert.equal(second.exitOf(0), CONTAINER_DOWN);
    assert.match(fs.readFileSync(second.made[0].log, 'utf8'), /^the dev container is still being brought up after 1 seconds by the process \d+: .+ is held$/m);
  } finally {
    first.child.kill('SIGTERM');
    await first.ended;
  }
  await until('the end of the start with the process that was told to stop', () => !hanging().some(pidAlive));
});

test('a command whose starter is killed while its dev container is built ends the build and lets the lock go', { skip: LINUX }, async () => {
  const { stand, ran, copy, jobs, hanging } = scene();
  const one = copy('one');
  stand.set('silent-builds', 1);
  const run = jobs([[one, 'true']], { byShell: true });
  await until('the build', () => hanging().length === 1);
  assert.ok(hanging().every(pidAlive));
  run.child.kill('SIGKILL');
  await until('the end of the build', () => !hanging().some(pidAlive));
  await until('the end of the run', () => !fs.existsSync(run.made[0].log));
  assert.equal(fs.existsSync(run.made[0].result), false, 'a run nobody waits for writes no result');
  stand.set('silent-builds', 0);
  assert.equal((await ran(one, 'echo it ran')).stdout, 'it ran\n');
});

test('what a command writes to its home folder and what it leaves running, also as another user with another environment, is not there for the next command; what the image put into the home is', { skip: LINUX }, async () => {
  const { ran, copy } = scene();
  const home = folder('home');
  fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = of the image\n');
  fs.mkdirSync(path.join(home, '.tool'));
  fs.writeFileSync(path.join(home, '.tool', 'data'), 'of the image\n');
  const saved = { HOME: process.env.HOME, GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL };
  process.env.HOME = home;
  delete process.env.GIT_CONFIG_GLOBAL;
  let pid;
  try {
    const pids = path.join(folder('pids'), 'pid');
    const first = await ran(copy('one'), `git config --global user.name left; echo left > ~/left; echo left > ~/.tool/data; (env -i sleep 60 & echo $! > ${pids}; wait) > /dev/null 2>&1 & while [ ! -s ${pids} ]; do sleep 0.05; done; cat ~/left`);
    assert.equal(first.stdout, 'left\n', first.stderr);
    pid = Number(fs.readFileSync(pids, 'utf8'));
    assert.equal(pidAlive(pid), false, 'the process with an environment of its own goes on');
    const second = await ran(copy('two'), 'git config --global user.name; cat ~/.tool/data; ls ~');
    assert.equal(second.stdout, 'of the image\nof the image\n', second.stderr);
    assert.deepEqual(fs.readdirSync(home).sort(), ['.gitconfig', '.tool']);
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
    if (pid && pidAlive(pid)) process.kill(pid, 'SIGKILL');
  }
});
