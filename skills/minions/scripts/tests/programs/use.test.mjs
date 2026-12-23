import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, waitForGo, wtOf, SCRIPT, askTheRealDocker } from '../board.mjs';
import { machineName } from '../../lib/machine.mjs';
import { dirLock } from '../../lib/util.mjs';
import { containerEntry } from '../../lib/use.mjs';

askTheRealDocker();

const SENTENCE = 'loading or running a model';

// the tool writes the hour a use began, so it is the hour the test started in or the one it ends in
function hourWindow(hours) {
  const all = [...new Set([...hours, new Date().getHours()])].map((h) => String(h).padStart(2, '0'));
  return all.length === 1 ? all[0] : `(?:${all.join('|')})`;
}
const POSIX = process.platform !== 'win32';

// a command that writes when it starts and ends into the log, and ends only once its go file is there
function heavy(e, name) {
  const file = path.join(e.base, 'scripts', `${name}.mjs`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const log = path.join(e.base, 'order.log');
  fs.writeFileSync(file, `const fs = await import('node:fs');
fs.appendFileSync(${JSON.stringify(log)}, 'start ${name}\\n');
${waitForGo(path.join(e.base, `go-${name}`)).trim()}
fs.appendFileSync(${JSON.stringify(log)}, 'end ${name}\\n');
`);
  return [process.execPath, file];
}

const order = (e) => {
  const log = path.join(e.base, 'order.log');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
};
const go = (e, name) => fs.writeFileSync(path.join(e.base, `go-${name}`), '');
const table = (e) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'resources.json'), 'utf8'));
  } catch {
    return {};
  }
};
const waiting = (e, name = 'gpu') => table(e)[name]?.waiting?.length ?? 0;

function use(e, args, { cwd = e.dir, env = {}, input = null } = {}) {
  const child = track(spawn(process.execPath, [SCRIPT, 'use', ...args], { cwd, env: e.env(env), stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }));
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  if (input != null) child.stdin.end(input);
  const done = new Promise((r) => child.once('close', (code, signal) => r({ code, signal, out, err })));
  return { child, done, err: () => err };
}

function board(e, folder, goal) {
  fs.mkdirSync(folder, { recursive: true });
  e.board(goal, [], { cwd: folder });
}

test('use runs the command with the caller\'s input, output and folder and ends with its exit code; a second use from another board\'s folder waits, says once what uses the resource, and runs when the first ends', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const one = path.join(e.base, 'one');
  const two = path.join(e.base, 'two');
  board(e, one, 'first');
  board(e, two, 'second');
  const echo = path.join(e.base, 'echo.mjs');
  fs.writeFileSync(echo, `let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => { process.stdout.write(process.cwd() + '|' + input.trim() + '|' + process.argv[2] + '\\n'); process.exit(7); });
`);
  const plain = use(e, ['gpu', '--', process.execPath, echo, '--flag-of-the-command'], { cwd: one, input: 'what came in' });
  const r = await plain.done;
  assert.equal(r.code, 7, r.err);
  assert.equal(r.out.trim(), `${fs.realpathSync(one)}|what came in|--flag-of-the-command`);
  assert.equal(r.err, '', 'a use with nothing ahead says nothing');

  const first = use(e, ['gpu', '--', ...heavy(e, 'first')], { cwd: one });
  await until('the first command runs', () => order(e).includes('start first'));
  const second = use(e, ['gpu', '--', ...heavy(e, 'second')], { cwd: two });
  await until('the second use waits', () => waiting(e) === 1);
  await until('the second use says what it waits for', () => /waiting for gpu/.test(second.err()));
  await new Promise((d) => setTimeout(d, 1500));
  assert.deepEqual(order(e), ['start first'], 'the second command does not start while the first runs');
  go(e, 'first');
  go(e, 'second');
  const [a, b] = await Promise.all([first.done, second.done]);
  assert.equal(a.code, 0, a.err);
  assert.equal(b.code, 0, b.err);
  assert.deepEqual(order(e), ['start first', 'end first', 'start second', 'end second']);
  assert.equal(b.err.match(/waiting for gpu/g).length, 1, 'it says it once');
  assert.match(b.err, /^minions: waiting for gpu; used now by .*one on \S+ \(".*first\.mjs"\) since \d\d:\d\d$/m);
  assert.match(b.err, /^minions: waited \d+ s for gpu, and runs now$/m);
  assert.equal(a.err, '');
  assert.ok(!fs.existsSync(path.join(e.base, 'home', 'resources.json')), 'nothing stays in the table once the commands ended');
}));

test('three commands that wait for one resource run one at a time, in the order they came', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const holder = use(e, ['gpu', '--', ...heavy(e, 'holder')]);
  await until('the holder runs', () => order(e).includes('start holder'));
  const runs = [];
  for (const name of ['a', 'b', 'c']) {
    runs.push(use(e, ['gpu', '--', ...heavy(e, name)]));
    await until(`${name} waits`, () => waiting(e) === runs.length);
  }
  for (const name of ['c', 'b', 'a', 'holder']) go(e, name);
  const ends = await Promise.all([holder.done, ...runs.map((r) => r.done)]);
  for (const r of ends) assert.equal(r.code, 0, r.err);
  assert.deepEqual(order(e), ['start holder', 'end holder', 'start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
}));

test('a command from no board waits while a command from a board uses the resource, and when the process of that use is killed the next command starts at its next look', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const boardDir = path.join(e.base, 'board');
  board(e, boardDir, 'g');
  const nowhere = path.join(e.base, 'nowhere');
  fs.mkdirSync(nowhere);
  const first = use(e, ['gpu', '--', ...heavy(e, 'first')], { cwd: boardDir });
  await until('the first command runs', () => order(e).includes('start first'));
  const second = use(e, ['gpu', '--', ...heavy(e, 'second')], { cwd: nowhere });
  await until('the second use waits', () => waiting(e) === 1);
  go(e, 'second');
  first.child.kill('SIGKILL');
  await until('the second command starts once the first use is gone', () => order(e).includes('start second'), 5000);
  const r = await second.done;
  assert.equal(r.code, 0, r.err);
  go(e, 'first');
  // the killed use's command runs on and holds its pipes: they close when it ends. On Windows Node keeps what a process starts in a job that ends with it, so there the command ends with its use
  await first.done;
  if (POSIX) assert.ok(order(e).includes('end first'));
}));

test('an entry whose process lives while its beat stands still is taken over once the beat stood still for the limit, and never while the beat moves', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const file = path.join(e.base, 'home', 'resources.json');
  const lock = path.join(e.base, 'home', 'resources.lock');
  const entry = { id: 'other', machine: machineName(e.env()), pid: process.pid, folder: e.base, cmd: 'python trials.py', since: Date.now(), beat: 1 };
  let moving = true;
  let beat = 1;
  const edit = (fn) => {
    const release = dirLock(lock, { waitMs: 10000, staleMs: null, pidCheck: true });
    try {
      const t = table(e);
      fn(t);
      fs.writeFileSync(file, JSON.stringify(t));
    } finally {
      release();
    }
  };
  edit((t) => { t.gpu = { using: [entry], waiting: [] }; });
  const beater = setInterval(() => {
    if (!moving) return;
    beat++;
    edit((t) => {
      const x = t.gpu?.using.find((y) => y.id === 'other');
      if (x) x.beat = beat;
    });
  }, 100);
  try {
    // a beat of 0.2 s makes the limit 1.2 s
    const env = { MINIONS_RESOURCE_BEAT: '0.2' };
    const waiter = use(e, ['gpu', '--', ...heavy(e, 'waiter')], { env });
    await until('it waits for the other machine\'s command', () => /used now by .* \("python trials\.py"\)/.test(waiter.err()));
    await new Promise((d) => setTimeout(d, 4000));
    assert.deepEqual(order(e), [], 'while the beat moves nobody takes the place');
    moving = false;
    const stood = Date.now();
    await until('the place is taken over once the beat stood still', () => order(e).includes('start waiter'), 10000);
    assert.ok(Date.now() - stood >= 1000, `taken over after ${Date.now() - stood} ms, before the limit`);
    go(e, 'waiter');
    const r = await waiter.done;
    assert.equal(r.code, 0, r.err);
  } finally {
    clearInterval(beater);
  }
}));

test('use of a name the machine does not have is refused and runs nothing; under a use of the same resource it runs at once, and under a use of another one it is refused', withEnv({ git: false }, async (e) => {
  const marker = path.join(e.base, 'ran');
  const touch = [process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x')`];
  const unknown = await use(e, ['gpu', '--', ...touch]).done;
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /gpu is no resource of this machine: nothing ran/);
  assert.match(unknown.err, /hub resource gpu --what/);
  assert.ok(!fs.existsSync(marker), 'the command did not run');

  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['hub', 'resource', 'vpn', '--what', 'reaching the office network']);
  const holder = use(e, ['gpu', '--', ...heavy(e, 'holder')]);
  await until('the holder runs', () => order(e).includes('start holder'));
  const inner = await use(e, ['gpu', '--', ...touch], { env: { MINIONS_RESOURCE: 'gpu' } }).done;
  assert.equal(inner.code, 0, inner.err);
  assert.ok(fs.existsSync(marker), 'a use inside a use of the same resource runs at once');
  assert.equal(inner.err, '');
  fs.rmSync(marker);
  const crossed = await use(e, ['vpn', '--', ...touch], { env: { MINIONS_RESOURCE: 'gpu' } }).done;
  assert.equal(crossed.code, 2);
  assert.match(crossed.err, /this command runs under a use of gpu, and a use of vpn inside it is refused/);
  assert.ok(!fs.existsSync(marker), 'the crossed use ran nothing');
  go(e, 'holder');
  assert.equal((await holder.done).code, 0);

  const nested = path.join(e.base, 'nested.mjs');
  fs.writeFileSync(nested, `const { spawnSync } = await import('node:child_process');
const r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'use', 'gpu', '--', ...${JSON.stringify(touch)}], { stdio: 'inherit' });
process.exit(r.status);
`);
  const through = await use(e, ['gpu', '--', process.execPath, nested]).done;
  assert.equal(through.code, 0, through.err);
  assert.ok(fs.existsSync(marker), 'a command under use that runs use of the same resource is part of it');
}));

test('a use told to stop ends its command and what the command started, then frees the resource', { skip: !POSIX && 'signals' }, withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const pids = path.join(e.base, 'pids');
  const starter = path.join(e.base, 'starter.mjs');
  fs.writeFileSync(starter, `const fs = await import('node:fs');
const { spawn } = await import('node:child_process');
const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
kid.unref();
fs.writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + kid.pid);
setInterval(() => {}, 1000);
`);
  const held = use(e, ['gpu', '--', process.execPath, starter]);
  const [own, kid] = await until('the command started its own process', () => fs.existsSync(pids) && fs.readFileSync(pids, 'utf8').split(' ').map(Number));
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const next = use(e, ['gpu', '--', process.execPath, '-e', '0']);
  await until('the next use waits', () => waiting(e) === 1);
  held.child.kill('SIGTERM');
  const r = await held.done;
  assert.equal(r.code, 143, r.err);
  assert.ok(!alive(own), 'the command ended');
  if (process.platform === 'linux') assert.ok(!alive(kid), 'what the command started ended too');
  else try { process.kill(kid, 'SIGKILL'); } catch {}
  const n = await next.done;
  assert.equal(n.code, 0, n.err);
}));

// the stand-in keeps the container's side of a real docker exec: the job runs in a session of its own, with only the environment the client passes,
// which the machine's look does not read as the mark; a command run in the container sees that environment as its own
const DOCKER = `#!/bin/sh
shift
envs=
while [ $# -gt 0 ]; do case "$1" in -e) envs="$envs INNER_$2"; shift 2 ;; -u|-w) shift 2 ;; -*) shift ;; *) break ;; esac; done
shift
if [ "$1" = sh ] && [ "$2" = -c ]; then script=$(printf '%s' "$3" | sed 's/MINIONS_RUN=/INNER_MINIONS_RUN=/g'); shift 3; exec sh -c "$script" "$@"; fi
setsid env -i PATH="$PATH" $envs "$@" </dev/null >/dev/null 2>&1 &
wait $!
`;

test('a use told to stop ends the job its docker exec started inside the container, then frees the resource', { skip: process.platform !== 'linux' && 'reads /proc' }, withEnv({ git: false }, async (e) => {
  const entry = containerEntry(['devcontainer', 'exec', '--workspace-folder', '/w', '--mount-workspace-git-root', 'false', 'python', 'trials.py'], 'm');
  assert.deepEqual(entry.argv, ['devcontainer', 'exec', '--remote-env', 'MINIONS_RUN=m', '--workspace-folder', '/w', '--mount-workspace-git-root', 'false', 'python', 'trials.py']);
  assert.deepEqual(entry.reaper, ['devcontainer', 'exec', '--workspace-folder', '/w', '--mount-workspace-git-root', 'false']);
  assert.deepEqual(containerEntry(['docker', '--context', 'far', 'exec', '-it', '-uroot', '--workdir', '/x', 'box', 'python'], 'm').reaper, ['docker', '--context', 'far', 'exec', '-u', 'root', 'box']);
  assert.equal(containerEntry(['docker', 'ps'], 'm'), null);
  assert.equal(containerEntry(['python', 'trials.py'], 'm'), null);

  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  const bin = path.join(e.base, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'docker'), DOCKER, { mode: 0o755 });
  const pid = path.join(e.base, 'job');
  const script = path.join(e.base, 'job.sh');
  fs.writeFileSync(script, `echo $$ > ${pid}\nexec sleep 300\n`);
  const env = { PATH: [bin, process.env.PATH].join(path.delimiter) };
  const held = use(e, ['gpu', '--', 'docker', 'exec', 'box', 'sh', script], { env });
  const job = await until('the job runs in the container', () => fs.existsSync(pid) && Number(fs.readFileSync(pid, 'utf8')));
  const alive = () => {
    try {
      process.kill(job, 0);
      return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${job}/status`, 'utf8'));
    } catch {
      return false;
    }
  };
  const next = use(e, ['gpu', '--', process.execPath, '-e', '0']);
  await until('the next use waits', () => waiting(e) === 1);
  held.child.kill('SIGTERM');
  const r = await held.done;
  assert.equal(r.code, 143, r.err);
  const left = alive();
  if (left) process.kill(job, 'SIGKILL');
  assert.ok(!left, 'the job inside the container ended before the resource was freed');
  const n = await next.done;
  assert.equal(n.code, 0, n.err);
}));

test('hub resource alone names what uses each resource and what waits: the machine, the board and batch or the folder, the command, and since when', withEnv({}, async (e) => {
  const hours = [new Date().getHours()];
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  assert.match(e.ok(['hub', 'resource']), /^gpu · loading or running a model\n {2}free: no command uses it$/m);
  e.board('g');
  const card = e.card('train', '[run] green');
  const wt = wtOf(e.ok(['dispatch', `${card}`]));
  const holder = use(e, ['gpu', '--', ...heavy(e, 'train')], { cwd: wt });
  await until('the batch\'s command runs', () => order(e).includes('start train'));
  const nowhere = path.join(e.base, 'nowhere');
  fs.mkdirSync(nowhere);
  const waiter = use(e, ['gpu', '--', process.execPath, '-e', '0'], { cwd: nowhere });
  await until('the second use waits', () => waiting(e) === 1);
  const listed = e.ok(['hub', 'resource']);
  const machine = JSON.parse(e.ok(['hub', 'resource', '--json'])).resources[0].using[0].machine;
  const at = hourWindow(hours);
  assert.match(listed, new RegExp(`^ {2}used by B1 of repo on ${machine} \\(".*train\\.mjs"\\) since ${at}:\\d\\d$`, 'm'));
  assert.match(listed, new RegExp(`^ {2}waits: ${nowhere.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} on ${machine} \\(".* -e 0"\\) since ${at}:\\d\\d$`, 'm'));
  const json = JSON.parse(e.ok(['hub', 'resource', '--json'])).resources[0];
  assert.equal(json.using[0].batch, 'B1');
  assert.equal(json.using[0].board, 'repo');
  assert.equal(json.waiting[0].folder, nowhere);
  assert.ok(Date.parse(json.waiting[0].since) > 0);
  go(e, 'train');
  await Promise.all([holder.done, waiter.done]);
}));

test('the skill\'s model names a resource and the command that holds it', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  const model = skill.slice(skill.indexOf('\n## The model\n'), skill.indexOf('\n## First moves\n'));
  assert.match(model, /^- \*\*Resource\.\*\* .*`hub resource`.*`minions use <resource> -- <command>`/m);
});

test('show of a batch names the resource its command uses or waits for, and what uses it', withEnv({}, async (e) => {
  const hours = [new Date().getHours()];
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.board('g');
  const train = e.card('train', '[run] green');
  const evaluate = e.card('evaluate', '[run] green');
  const first = wtOf(e.ok(['dispatch', `${train}`]));
  const second = wtOf(e.ok(['dispatch', `${evaluate}`]));
  const holder = use(e, ['gpu', '--', ...heavy(e, 'train')], { cwd: first });
  await until('the first batch\'s command runs', () => order(e).includes('start train'));
  const waiter = use(e, ['gpu', '--', ...heavy(e, 'evaluate')], { cwd: second });
  await until('the second batch\'s command waits', () => waiting(e) === 1);
  const machine = JSON.parse(e.ok(['hub', 'resource', '--json'])).resources[0].using[0].machine;
  const at = hourWindow(hours);
  assert.match(e.ok(['show', 'B1']), new RegExp(`^uses gpu since ${at}:\\d\\d \\(".*train\\.mjs"\\)$`, 'm'));
  assert.match(e.ok(['show', 'B2']), new RegExp(`^waits for gpu, used by B1 of repo on ${machine} \\(".*train\\.mjs"\\) since ${at}:\\d\\d$`, 'm'));
  go(e, 'train');
  go(e, 'evaluate');
  assert.equal((await holder.done).code, 0);
  assert.equal((await waiter.done).code, 0);
  assert.doesNotMatch(e.ok(['show', 'B1']), /uses gpu/, 'a batch whose command ended shows no resource');
}));
