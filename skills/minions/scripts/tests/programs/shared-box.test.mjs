import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, git, linkTool, until, askTheRealDocker } from '../board.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { ownerOf } from '../../lib/marks.mjs';

askTheRealDocker();

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';

// both stand-ins keep the containers in one file each: a container holds the labels and mounts it was made with, and sees only what lies in them
const COMMON = `const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const state = STATE;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(state, 'calls'), [NAME, ...args].join(' ') + '\\n');
const boxes = path.join(state, 'boxes');
const all = () => fs.readdirSync(boxes).sort().map((id) => JSON.parse(fs.readFileSync(path.join(boxes, id), 'utf8')));
const save = (box) => fs.writeFileSync(path.join(boxes, box.id), JSON.stringify(box));
const images = path.join(state, 'images');
const valuesOf = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
const run = (cmd) => process.exit(spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' }).status ?? 1);
`;

const DOCKER = `
const things = fs.readFileSync(path.join(state, 'things'), 'utf8').split('\\n').filter(Boolean).map((l) => l.split(' '));
const box = all().find((b) => args.includes(b.id));
if (args[0] === 'image') process.exit(args[2].startsWith('registry.example/') || fs.existsSync(path.join(images, args[2])) ? 0 : 1);
else if (args[0] === 'ps' && args.some((a) => a.startsWith('label=suite-run'))) {
  const of = valuesOf('--filter')[0].split('=')[2];
  for (const [kind, id, , , made] of things) if (kind === 'container' && made && (!of || made === of)) console.log(id);
} else if (args[0] === 'images' && args.includes('-q')) {
} else if (args[0] === 'ps' && args.includes('--filter')) {
  const labels = valuesOf('--filter').filter((f) => f.startsWith('label=')).map((f) => f.slice(6));
  const id = valuesOf('--filter').find((f) => f.startsWith('id='))?.slice(3);
  for (const b of all()) {
    if ((id && b.id !== id) || !labels.every((l) => b.labels.includes(l)) || (!args.includes('-a') && !b.running)) continue;
    const content = b.labels.find((l) => l.startsWith('minions.dev-box.content='))?.split('=')[1] ?? '';
    console.log(args.includes('-q') ? b.id : [b.id, b.running ? 'running' : 'exited', content].join('\\t'));
  }
} else if (args[0] === 'ps') {
  for (const t of things) if (t[0] === 'container') console.log(t.slice(0, 4).join(' '));
} else if (args[0] === 'inspect') {
  if (args[2].includes('Image')) console.log(box.image);
  else if (args[2].includes('Source')) console.log(box.mounts.join('\\n'));
  else console.log('2999-01-01T00:00:00Z');
} else if (args[0] === 'start') save({ ...box, running: true });
else if (args[0] === 'exec' && args[4].includes('SUITE_RUN')) run(args.slice(2));
else if (args[0] === 'exec') process.exit(args.slice(6).every((p) => fs.existsSync(p) && box.mounts.some((m) => p === m || p.startsWith(m + '/'))) ? 0 : 1);
else if (args[0] === 'rm' && box) fs.rmSync(path.join(boxes, box.id));
else if (args[0] === 'rm') fs.writeFileSync(path.join(state, 'things'), things.filter((t) => !args.includes(t[1])).map((t) => t.join(' ') + '\\n').join(''));
else if (args[0] === 'top') {
  console.log('UID PID CMD\\nroot 1 sleep 1');
  if (fs.existsSync(path.join(state, 'busy-' + box.id))) console.log('me 42 node --test');
}
`;

const DEVCONTAINER = `
if (args[0] === 'build') {
  const hang = path.join(state, 'silent-builds');
  const left = fs.existsSync(hang) ? Number(fs.readFileSync(hang, 'utf8')) : 0;
  const end = () => fs.writeFileSync(path.join(images, valuesOf('--image-name')[0]), '');
  if (left > 0) {
    fs.writeFileSync(hang, String(left - 1));
    fs.appendFileSync(path.join(state, 'hanging'), process.pid + '\\n');
    setInterval(() => {}, 1000);
  } else if (fs.existsSync(path.join(state, 'hold-build'))) {
    const t = setInterval(() => {
      if (fs.existsSync(path.join(state, 'hold-build'))) return void process.stderr.write('building\\n');
      clearInterval(t);
      end();
    }, 50);
  } else end();
} else if (args[0] === 'up') {
  // the real command leaves the client that started the container, which ends by no other signal than a kill
  const client = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { detached: true, stdio: 'ignore' });
  client.unref();
  fs.appendFileSync(path.join(state, 'clients'), client.pid + '\\n');
  const folder = fs.realpathSync(valuesOf('--workspace-folder')[0]);
  const given = valuesOf('--id-label');
  const labels = given.length ? given : ['devcontainer.local_folder=' + folder];
  if (!all().some((b) => labels.every((l) => b.labels.includes(l)))) {
    const id = 'c' + (fs.readFileSync(path.join(state, 'calls'), 'utf8').match(/^devcontainer up/gm).length);
    save({ id, image: 'image-of-' + id, labels, running: true, mounts: [folder, ...valuesOf('--mount').map((m) => m.split('source=')[1].split(',')[0])] });
  }
} else {
  let i = 1;
  while (args[i].startsWith('--')) i += 2;
  run(args.slice(i));
}
`;

function setup(e) {
  const state = path.join(e.base, 'state');
  const bin = path.join(e.base, 'stand-ins');
  for (const d of [bin, path.join(state, 'boxes'), path.join(state, 'images')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(state, 'things'), '');
  fs.writeFileSync(path.join(state, 'calls'), '');
  for (const [name, code] of [['docker', DOCKER], ['devcontainer', DEVCONTAINER]]) {
    fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\n${COMMON.replace('STATE', JSON.stringify(state)).replace('NAME', JSON.stringify(name))}${code}`, { mode: 0o755 });
  }

  const main = path.join(fs.realpathSync(e.base), 'product', 'main');
  fs.mkdirSync(path.join(main, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(main, '.devcontainer'));
  for (const f of ['test.sh', 'left-agents.mjs', 'dev-image.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(main, 'scripts', f));
  fs.writeFileSync(path.join(main, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  // a test that says where it ran and what git answers there
  fs.writeFileSync(path.join(main, 'where.test.mjs'), "import { execFileSync } from 'node:child_process';\nconsole.log(`ran in ${process.cwd()} on ${execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim()}.`);\n");
  linkTool(main);
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'add', '-A');
  git(main, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start');

  const copies = path.join(fs.realpathSync(e.base), 'copies');
  const copy = (name, dir = path.join(copies, name)) => {
    git(main, 'worktree', 'add', '-q', '-b', name, dir);
    return dir;
  };
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_TEST_CONTEXT: undefined, MINIONS_DEV_CONTAINER: undefined, GITHUB_ACTIONS: undefined });
  const run = (dir, args = ['where.test.mjs'], started = () => {}, more = {}) => new Promise((done) => {
    const child = spawn('sh', [path.join(dir, 'scripts', 'test.sh'), ...args], { cwd: dir, env: { ...env, ...more } });
    started(child);
    let all = '';
    child.stdout.on('data', (d) => { all += d; });
    child.stderr.on('data', (d) => { all += d; });
    child.on('close', (code) => done({ code, all }));
  });
  const calls = (re) => fs.readFileSync(path.join(state, 'calls'), 'utf8').split('\n').filter((c) => re.test(c));
  const boxes = () => fs.readdirSync(path.join(state, 'boxes')).sort();
  const uses = () => {
    const dir = path.join(main, '.git', 'minions-dev-box-uses');
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  };
  return { state, main, copies, copy, run, calls, boxes, uses };
}

const change = (dir) => fs.writeFileSync(path.join(dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:2\n');

test('scripts/test.sh: the main checkout and its working copies run in one dev container, each in its own folder with git at work, also a copy made after the container started', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { main, copies, copy, run, calls, boxes, uses } = setup(e);
  const first = copy('first');
  const a = await run(first);
  assert.equal(a.code, 0, a.all);
  assert.match(a.all, new RegExp(`ran in ${first} on first\\.`));

  const later = copy('later');
  for (const [dir, branch] of [[later, 'later'], [main, 'main']]) {
    const r = await run(dir);
    assert.equal(r.code, 0, r.all);
    assert.ok(r.all.includes(`ran in ${dir} on ${branch}.`), r.all);
  }
  assert.deepEqual(boxes(), ['c1']);
  assert.equal(calls(/^devcontainer build/).length, 1);
  const [up, ...more] = calls(/^devcontainer up/);
  assert.deepEqual(more, []);
  assert.ok(up.endsWith(`--mount type=bind,source=${copies},target=${copies} --mount type=bind,source=${main},target=${main}`), up);
  assert.deepEqual(uses(), [], 'an ended run still counts as one that uses the container');
}));

test('scripts/test.sh: two runs that start at once in two working copies make one dev container and both pass', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { copy, run, calls } = setup(e);
  const dirs = [copy('one'), copy('two')];
  const ended = await Promise.all(dirs.map((d) => run(d)));
  ended.forEach((r, i) => {
    assert.equal(r.code, 0, r.all);
    assert.ok(r.all.includes(`ran in ${dirs[i]} `), r.all);
  });
  assert.equal(calls(/^devcontainer up/).length, 1);
}));

test('scripts/test.sh: a clone, and a working copy whose folder holds more than working copies, keep a dev container of their own', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { main, copy, run, calls } = setup(e);
  const alone = await run(main);
  assert.equal(alone.code, 0, alone.all);
  const beside = copy('beside', path.join(path.dirname(main), 'beside'));
  const r = await run(beside);
  assert.equal(r.code, 0, r.all);
  assert.equal(calls(/^devcontainer up/).length, 2);
  assert.equal(calls(/^devcontainer build/).length, 1);
  assert.deepEqual(calls(/^devcontainer up .*--id-label/), []);
}));

test('scripts/test.sh: a working copy whose .devcontainer changed gets a dev container of that content; the one no checkout needs any more goes with its volumes and image, never while a run or a process of its user is in it', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, copy, run, calls, boxes } = setup(e);
  const one = copy('one');
  const two = copy('two');
  assert.equal((await run(one)).code, 0);
  change(two);
  const changed = await run(two);
  assert.equal(changed.code, 0, changed.all);
  assert.deepEqual(boxes(), ['c1', 'c2'], 'a checkout still has the earlier content');

  change(one);
  change(main);
  fs.writeFileSync(path.join(state, 'busy-c1'), '');
  assert.equal((await run(one)).code, 0);
  assert.deepEqual(boxes(), ['c1', 'c2'], 'removed under a process of its user');

  fs.rmSync(path.join(state, 'busy-c1'));
  const note = path.join(main, '.git', 'minions-dev-box-uses', `c1.${process.pid}`);
  fs.writeFileSync(note, '');
  assert.equal((await run(one)).code, 0);
  assert.deepEqual(boxes(), ['c1', 'c2'], 'removed under a run between two of its commands');

  fs.rmSync(note);
  assert.equal((await run(one)).code, 0);
  assert.deepEqual(boxes(), ['c2']);
  assert.deepEqual(calls(/^docker rm /), ['docker rm -f -v c1']);
  assert.ok(calls(/^docker rmi /).includes('docker rmi image-of-c1'));
}));

test('scripts/test.sh: a shared dev container that does not hold the checkout is made again; while a process of its user runs in it the run stops before its tests and says so', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, copy, run, calls, boxes } = setup(e);
  const one = copy('one');
  assert.equal((await run(one)).code, 0);
  const file = path.join(state, 'boxes', 'c1');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), mounts: [main] }));
  fs.writeFileSync(path.join(state, 'busy-c1'), '');
  const stopped = await run(one);
  assert.equal(stopped.code, 1, stopped.all);
  assert.match(stopped.all, /^the shared dev container does not hold .+\/copies\/one or a folder its tests need, but a run or a process of the dev container's user is in it: it is not made again until that ends$/m);
  assert.doesNotMatch(stopped.all, /ran in/);

  fs.rmSync(path.join(state, 'busy-c1'));
  const again = await run(one);
  assert.equal(again.code, 0, again.all);
  assert.match(again.all, /ran in /);
  assert.deepEqual(calls(/^docker rm /), ['docker rm -f -v c1']);
  assert.deepEqual(boxes(), ['c2']);
}));

test('scripts/test.sh: a shared dev container that was stopped is started again, not made again', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, copy, run, calls } = setup(e);
  const one = copy('one');
  assert.equal((await run(one)).code, 0);
  const file = path.join(state, 'boxes', 'c1');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), running: false }));
  const r = await run(one);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(calls(/^docker start/), ['docker start c1']);
  assert.equal(calls(/^devcontainer up/).length, 1);
}));

test('scripts/test.sh: a container another run leaves in the shared Docker is not counted as this run\'s; its own is, and turns it red', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, copy, run } = setup(e);
  const one = copy('one');
  const leave = (made) => fs.writeFileSync(path.join(one, 'leave.test.mjs'), `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(path.join(state, 'things'))}, \`container ${made}\\n\`);\n`);
  leave('3cc busybox theirs another-run');
  const theirs = await run(one, ['leave.test.mjs']);
  assert.equal(theirs.code, 0, theirs.all);

  leave('4dd busybox ours ${process.env.SUITE_RUN}');
  const ours = await run(one, ['leave.test.mjs']);
  assert.equal(ours.code, 1, ours.all);
  assert.match(ours.all, /^containers or images started by this run are still in the Docker of the dev container:\ncontainer 4dd busybox ours$/m);
}));

test('scripts/test.sh --program: a program of the repository runs in the same dev container, in the folder of its checkout, with its arguments and exit code; a file outside the repository is refused', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { copy, run, calls } = setup(e);
  const one = copy('one');
  fs.writeFileSync(path.join(one, 'scripts', 'A program.mjs'), 'console.log(`${process.cwd()} ${process.argv.slice(2).join("|")}`);\nprocess.exitCode = 3;\n');
  const r = await run(one, ['--program', 'scripts/A program.mjs', 'a b', '--c']);
  assert.equal(r.code, 3, r.all);
  assert.ok(r.all.includes(`${one} a b|--c`), r.all);
  assert.equal(calls(/^devcontainer up/).length, 1);

  for (const args of [['--program'], ['--program', path.join(one, 'scripts', 'A program.mjs')], ['--program', '../one/scripts/A program.mjs'], ['--program', 'scripts/none.mjs']]) {
    const refused = await run(one, args);
    assert.equal(refused.code, 2, refused.all);
    assert.match(refused.all, /^usage: scripts\/test\.sh --program /m);
  }
}));

// a test that leaves a process of its own beside it and waits until the file `go` is there
const HANGS = `import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

test('hangs', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  fs.writeFileSync('started.part', JSON.stringify({ run: process.env.SUITE_RUN, folder: process.env.TMPDIR, pids: [process.pid, child.pid] }));
  fs.renameSync('started.part', 'started');
  while (!fs.existsSync('go')) await new Promise((r) => setTimeout(r, 50));
  child.kill();
});
`;

test('scripts/test.sh: the processes, the containers and the temporary folder of a run that was killed outright end with the next run in the shared dev container, and a run that still goes keeps its own', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, copy, run, uses } = setup(e);
  const [killed, going, next] = ['killed', 'going', 'next'].map((n) => copy(n));
  const startedIn = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'started'), 'utf8'));
  for (const dir of [killed, going]) fs.writeFileSync(path.join(dir, 'hangs.test.mjs'), HANGS);
  let shell;
  const pids = [];
  try {
    run(killed, ['hangs.test.mjs'], (child) => { shell = child; });
    const goes = run(going, ['hangs.test.mjs']);
    for (const dir of [killed, going]) {
      await until(`the test in ${dir}`, () => fs.existsSync(path.join(dir, 'started')));
      pids.push(...startedIn(dir).pids);
    }
    const [dead, living] = [startedIn(killed), startedIn(going)];
    fs.writeFileSync(path.join(state, 'things'), `container 5ee busybox dead ${dead.run}\ncontainer 6ff busybox living ${living.run}\n`);
    shell.kill('SIGKILL');
    await until('the end of the shell', () => !pidAlive(shell.pid));
    assert.ok(dead.pids.every(pidAlive), 'the processes ended with the shell, so this test shows nothing');

    const r = await run(next);
    assert.equal(r.code, 0, r.all);
    await until('the end of the killed run', () => !dead.pids.some(pidAlive));
    assert.equal(fs.existsSync(dead.folder), false, dead.folder);
    assert.ok(living.pids.every(pidAlive), 'a process of the run that goes was ended');
    assert.ok(fs.existsSync(living.folder));
    assert.deepEqual(fs.readFileSync(path.join(state, 'things'), 'utf8'), `container 6ff busybox living ${living.run}\n`);
    assert.equal(uses().length, 1, main);

    fs.writeFileSync(path.join(state, 'things'), '');
    fs.writeFileSync(path.join(going, 'go'), '');
    const ended = await goes;
    assert.equal(ended.code, 0, ended.all);
  } finally {
    for (const pid of pids.filter(pidAlive)) process.kill(pid, 'SIGKILL');
  }
}));

// a process that belongs to the run `made`, with the note that run left; the owner of a run that is gone has the number of this process and another start
const idle = (made) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', env: { ...process.env, SUITE_RUN: made } });
const runNumber = (n) => `${process.pid}${process.hrtime.bigint()}-${n}`;
const noteOf = (main, pid, made, owner) => fs.writeFileSync(path.join(main, '.git', 'minions-dev-box-uses', `c1.${pid}`), JSON.stringify({ run: made, owner }));
const goneOwner = () => {
  const [ns, pid, start, boot] = ownerOf(process.pid).split('.');
  return [ns, pid, Number(start) + 1, boot].join('.');
};

test('scripts/test.sh: a run whose process cannot be seen from here, as one on another machine or in another container, keeps its processes, and the next run says so; a process number taken by another process since does not count as the run', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { main, copy, run, uses } = setup(e);
  const one = copy('one');
  assert.equal((await run(one)).code, 0);
  const [ns, pid, start, boot] = ownerOf(process.pid).split('.');
  const ended = spawnSync(process.execPath, ['-e', '']).pid;
  const unsure = [
    [1, [Number(ns) + 1, 1, start, boot].join('.')],
    [2, [ns, ended, start, 'another-boot'].join('.')],
    [ended, null],
  ].map(([number, owner], i) => ({ number, owner, made: runNumber(i) }));
  const taken = runNumber(9);
  const kept = unsure.map((x) => idle(x.made));
  const old = idle(taken);
  try {
    for (const x of unsure) noteOf(main, x.number, x.made, x.owner);
    noteOf(main, pid, taken, goneOwner());
    const r = await run(one);
    assert.equal(r.code, 0, r.all);
    await until('the end of the run whose number was taken', () => !pidAlive(old.pid));
    unsure.forEach((x, i) => {
      assert.ok(pidAlive(kept[i].pid), `a process of a run that may live was ended: ${x.owner}`);
      assert.ok(r.all.includes(`cannot tell whether run ${x.made} still goes in the shared dev container: its processes are left alone`), r.all);
    });
    assert.deepEqual(uses(), ['c1.1', 'c1.2']);
  } finally {
    for (const child of [...kept, old]) child.kill('SIGKILL');
  }
}));

test('scripts/test.sh: a folder of a killed run that cannot be removed is named and stops no later run', { skip: SKIP || (process.getuid?.() === 0 && 'root empties every folder') }, withEnv({ git: false }, async (e) => {
  const { main, copy, run, uses } = setup(e);
  const [one, two] = [copy('one'), copy('two')];
  assert.equal((await run(one)).code, 0);
  const made = runNumber(1);
  const folder = `/tmp/minions-suite-${made}`;
  const closed = path.join(folder, 'closed');
  fs.mkdirSync(closed, { recursive: true });
  fs.writeFileSync(path.join(closed, 'file'), '');
  fs.chmodSync(closed, 0o500);
  try {
    noteOf(main, process.pid, made, goneOwner());
    const first = await run(one);
    assert.equal(first.code, 0, first.all);
    assert.ok(first.all.includes(`the folder ${folder} of a killed run could not be removed: remove it by hand`), first.all);
    assert.deepEqual(uses(), []);
    const second = await run(two);
    assert.equal(second.code, 0, second.all);
    assert.doesNotMatch(second.all, /killed run/);
  } finally {
    fs.chmodSync(closed, 0o700);
    fs.rmSync(folder, { recursive: true, force: true });
  }
}));

test('scripts/test.sh: the docker client that devcontainer up leaves behind ends with the start of the dev container, a shared one and one of its own', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, copy, run } = setup(e);
  assert.equal((await run(main)).code, 0);
  assert.equal((await run(copy('one'))).code, 0);
  const clients = fs.readFileSync(path.join(state, 'clients'), 'utf8').trim().split('\n').map(Number);
  assert.equal(clients.length, 2);
  await until('the end of the clients', () => !clients.some(pidAlive));
}));

// a content of .devcontainer that no other test has, so that its lock is this test's alone
const own = (main) => {
  fs.appendFileSync(path.join(main, '.devcontainer', 'Dockerfile'), `# ${main}\n`);
  git(main, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-a', '-m', 'own');
};
const cloneOf = (main, name) => {
  const dir = path.join(path.dirname(path.dirname(main)), name);
  git(main, 'clone', '-q', main, dir);
  linkTool(dir);
  return dir;
};

test('scripts/test.sh: clones that start at once need one image of the content of .devcontainer: one builds it, the other says it waits, and each keeps a dev container of its own', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, run, calls, boxes } = setup(e);
  own(main);
  const clones = ['first-clone', 'second-clone'].map((n) => cloneOf(main, n));
  fs.writeFileSync(path.join(state, 'hold-build'), '');
  let said = '';
  const ended = Promise.all(clones.map((d) => run(d, undefined, (child) => child.stderr.on('data', (x) => { said += x; }))));
  await until('the line of the run that waits', () => said.includes('waiting for the dev container image'));
  fs.rmSync(path.join(state, 'hold-build'));
  for (const r of await ended) assert.equal(r.code, 0, r.all);
  assert.match(said, /^waiting for the dev container image minions-dev-box:[0-9a-f]{32}, which another run builds \(pid \d+\), for at most 30 minutes$/m);
  assert.equal(calls(/^devcontainer build/).length, 1);
  assert.equal(boxes().length, 2);
  assert.equal(calls(/^devcontainer up .*--override-config /).length, 2);
}));

test('scripts/test.sh: a run waits for another build of its image for a limited time and then stops before its tests', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, run, calls } = setup(e);
  own(main);
  const [first, second] = ['first-clone', 'second-clone'].map((n) => cloneOf(main, n));
  fs.writeFileSync(path.join(state, 'hold-build'), '');
  const building = run(first);
  await until('the build of the first run', () => calls(/^devcontainer build/).length === 1);
  try {
    const r = await run(second, undefined, undefined, { DEV_IMAGE_WAIT_SECONDS: '1' });
    assert.equal(r.code, 1, r.all);
    assert.match(r.all, /^the dev container image minions-dev-box:[0-9a-f]{32} is still being built after 1 seconds by the process \d+: .+ is held$/m);
    assert.doesNotMatch(r.all, /ran in/);
  } finally {
    fs.rmSync(path.join(state, 'hold-build'));
    assert.equal((await building).code, 0);
  }
}));

test('scripts/test.sh: a build that gives no sign is ended and said so, and is tried once more', { skip: SKIP }, withEnv({ git: false }, async (e) => {
  const { state, main, run, calls } = setup(e);
  own(main);
  const short = { DEV_IMAGE_SILENCE_SECONDS: '2' };
  const hung = () => fs.readFileSync(path.join(state, 'hanging'), 'utf8').trim().split('\n').map(Number);
  fs.writeFileSync(path.join(state, 'silent-builds'), '2');
  const twice = await run(main, undefined, undefined, short);
  assert.equal(twice.code, 1, twice.all);
  assert.match(twice.all, /^the build of the dev container image \S+ gave no sign for 2 seconds and was ended: trying once more$/m);
  assert.match(twice.all, /^the dev container image \S+ could not be built: 2 builds gave no sign$/m);
  assert.doesNotMatch(twice.all, /ran in/);
  assert.equal(calls(/^devcontainer build/).length, 2);
  await until('the end of the silent builds', () => !hung().some(pidAlive));

  fs.writeFileSync(path.join(state, 'silent-builds'), '1');
  const once = await run(main, undefined, undefined, short);
  assert.equal(once.code, 0, once.all);
  assert.match(once.all, /ran in /);
  assert.equal(calls(/^devcontainer build/).length, 4);
}));
