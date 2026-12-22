import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, withEnv, git, linkTool } from '../helpers.mjs';

const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');
const SKIP = process.platform !== 'linux' && 'the run reads /proc, as in the dev container';

// both stand-ins keep the containers in one file each: a container holds the labels and mounts it was made with, and sees only what lies in them
const COMMON = `const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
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
else if (args[0] === 'exec') process.exit(args.slice(6).every((p) => fs.existsSync(p) && box.mounts.some((m) => p === m || p.startsWith(m + '/'))) ? 0 : 1);
else if (args[0] === 'rm') fs.rmSync(path.join(boxes, box.id));
else if (args[0] === 'top') {
  console.log('UID PID CMD\\nroot 1 sleep 1');
  if (fs.existsSync(path.join(state, 'busy-' + box.id))) console.log('me 42 node --test');
}
`;

const DEVCONTAINER = `
if (args[0] === 'build') fs.writeFileSync(path.join(images, valuesOf('--image-name')[0]), '');
else if (args[0] === 'up') {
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
  for (const f of ['test.sh', 'left-agents.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(main, 'scripts', f));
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
  const run = (dir, args = ['where.test.mjs']) => new Promise((done) => {
    const child = spawn('sh', [path.join(dir, 'scripts', 'test.sh'), ...args], { cwd: dir, env });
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
  assert.deepEqual(calls(/^devcontainer (build|up .*--id-label)/), []);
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
