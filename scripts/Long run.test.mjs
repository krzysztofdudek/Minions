import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./Long run.mjs', import.meta.url));
const PLANT = fileURLToPath(new URL('./Plant faults.mjs', import.meta.url));
const onPosix = process.platform === 'win32' ? { skip: 'the fake gh is a shell script, which Windows cannot run' } : {};

// GitHub: when asked, it runs each job the message of a pushed commit names, in a fresh clone at that commit, and keeps what the job left
const FAKE_GH = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const origin = path.join(here, '..', 'origin.git');
const read = (name, fallback) => (fs.existsSync(path.join(here, name)) ? JSON.parse(fs.readFileSync(path.join(here, name), 'utf8')) : fallback);
const args = process.argv.slice(2);
const git = (...a) => spawnSync('git', a, { encoding: 'utf8' }).stdout;
const runs = read('runs.json', []);
const plan = read('plan.json', {});
if (args[1] === 'list') {
  for (const line of git('--git-dir', origin, 'for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', 'refs/heads/long').split('\\n').filter(Boolean)) {
    const [sha, branch] = line.split(' ');
    if (runs.some((r) => r.headSha === sha)) continue;
    const run = { databaseId: runs.length + 1, headSha: sha, headBranch: branch, workflowName: 'long', status: 'in_progress', conclusion: '' };
    runs.push(run);
    if (plan.hold) continue;
    const clone = path.join(here, 'clone-' + run.databaseId);
    git('clone', '-q', origin, clone);
    git('-C', clone, 'checkout', '-q', sha);
    let red = false;
    for (const { index } of JSON.parse(git('-C', clone, 'show', '-s', '--format=%B', sha)).jobs) {
      const temp = path.join(here, 'runner-' + run.databaseId + '-' + index);
      const r = spawnSync(process.execPath, [path.join(clone, 'scripts', 'Long run.mjs'), 'job', String(index)], { cwd: clone, env: { ...process.env, RUNNER_TEMP: temp }, encoding: 'utf8' });
      red ||= r.status !== 0;
    }
    Object.assign(run, { status: 'completed', conclusion: red ? 'failure' : 'success' });
  }
  fs.writeFileSync(path.join(here, 'runs.json'), JSON.stringify(runs));
  const branch = args.indexOf('--branch') < 0 ? null : args[args.indexOf('--branch') + 1];
  process.stdout.write(JSON.stringify(runs.filter((r) => branch === null || r.headBranch === branch)));
  // the call that waits is cut off here, where it would go on waiting
  if (plan.hold && branch !== null) process.kill(process.ppid, 'SIGKILL');
} else if (args[1] === 'download') {
  const dir = args[args.indexOf('--dir') + 1];
  for (let index = 0; fs.existsSync(path.join(here, 'runner-' + args[2] + '-' + index)); index++) {
    fs.cpSync(path.join(here, 'runner-' + args[2] + '-' + index, 'long'), path.join(dir, 'long-' + index), { recursive: true });
  }
}
`;

const LIB = "export function take(n) {\n  if (n < 0) {\n    throw new Error('below zero');\n  }\n  return n;\n}\n";
const TAKE = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { take } from '../lib.mjs';\ntest('a number below zero is refused', () => { assert.throws(() => take(-1), /below zero/); });\n";
const SOFT = TAKE.replace("assert.throws(() => take(-1), /below zero/);", 'assert.equal(take(1), 1);');

function world(t, fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'long-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const bin = path.join(base, 'bin');
  const dir = path.join(base, 'work');
  fs.mkdirSync(bin);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(bin, 'gh.mjs'), FAKE_GH);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${path.join(bin, 'gh.mjs')}" "$@"\n`, { mode: 0o755 });
  const env = {
    ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, LONG_POLL_MS: '10',
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false',
  };
  delete env.NODE_TEST_CONTEXT;
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text, { mode });
  };
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '--bare', '-b', 'main', path.join(base, 'origin.git'));
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', path.join(base, 'origin.git'));
  for (const name of ['Long run.mjs', 'Plant faults.mjs', 'candidate.mjs']) write(`scripts/${name}`, fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));
  write('skills/minions/scripts/lib/outcomes.mjs', 'export const parseJunit = () => [];\n');
  write('scripts/test.sh', '#!/bin/sh\nshift\nexec node "$@"\n', 0o755);
  write('.github/workflows/long.yml', 'name: long\n');
  write('lib.mjs', LIB);
  write('tests/take.test.mjs', TAKE);
  write('tests/other.test.mjs', TAKE);
  commit('start');
  git('push', '-q', 'origin', 'main');
  const node = (script, args) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, said: r.stderr };
  };
  const onOrigin = () => git('ls-remote', 'origin', 'refs/heads/long/*').split('\n').filter(Boolean).map((l) => l.split('\t')[1].slice('refs/heads/'.length)).sort();
  const json = (name, value) => fs.writeFileSync(path.join(bin, name), JSON.stringify(value));
  const runs = () => JSON.parse(fs.readFileSync(path.join(bin, 'runs.json'), 'utf8'));
  return fn({ base, bin, env, dir, git, write, commit, run: (...args) => node(SCRIPT, args), here: (...args) => node(PLANT, args), onOrigin, json, runs });
}

const timeless = (text) => text.replace(/\d+\.\d s, \d+ git starts/g, 'x');

test('a run of planted faults on GitHub gives what the run here gives, the same output and exit code, one job for each test file, and takes its branch away', onPosix, (t) => {
  world(t, ({ git, write, commit, run, here, onOrigin, runs }) => {
    git('checkout', '-q', '-b', 'work');
    write('tests/take.test.mjs', SOFT);
    const tip = commit('weaker');
    const local = here('tests/take.test.mjs', '--base', 'main');
    assert.equal(local.code, 1, local.out + local.said);
    const remote = run('one', tip, 'faults', 'tests/take.test.mjs', '--base', 'main');
    assert.equal(remote.code, 1, remote.out + remote.said);
    assert.equal(timeless(remote.out), timeless(local.out));
    assert.deepEqual(onOrigin(), []);
    const both = run('two', tip, 'faults', 'tests/take.test.mjs', 'tests/other.test.mjs', '--lanes', '1');
    assert.equal(both.code, 1, both.out + both.said);
    assert.match(both.out, /^== tests\/take\.test\.mjs\n[\s\S]*^== tests\/other\.test\.mjs\n[\s\S]*nothing the old version caught is missed/m);
    const pushed = JSON.parse(git('show', '-s', '--format=%B', runs()[1].headSha));
    assert.deepEqual(pushed.jobs, [{ index: 0, place: 0 }, { index: 1, place: 1 }]);
    assert.equal(git('rev-parse', `${runs()[1].headSha}^1`), tip);
  });
});

test('a fault written by hand is caught, missed or not planted, a missed one makes the run red, here as on GitHub', onPosix, (t) => {
  world(t, ({ base, git, run, here }) => {
    const list = path.join(base, 'faults.json');
    const fault = (was, to) => ({ file: 'lib.mjs', was, to, test: 'tests/take.test.mjs' });
    fs.writeFileSync(list, JSON.stringify([fault('n < 0', 'n < -5'), fault('return n;', 'return -n;'), fault('no such text', 'x')]));
    const local = here('--list', list);
    assert.equal(local.code, 1, local.out + local.said);
    assert.match(local.out, /^caught: fault 1, lib\.mjs:2: "a number below zero is refused"$/m);
    assert.match(local.out, /^missed: fault 2, lib\.mjs:5: tests\/take\.test\.mjs stays green$/m);
    assert.match(local.out, /^not planted: fault 3, lib\.mjs: its text stands 0 times in the file, not exactly once$/m);
    const remote = run('hand', git('rev-parse', 'HEAD'), 'faults', '--list', list);
    assert.equal(remote.code, 1, remote.out + remote.said);
    assert.equal(remote.out, local.out);
    fs.writeFileSync(list, JSON.stringify([fault('no such text', 'x')]));
    assert.equal(here('--list', list).code, 2);
    fs.writeFileSync(list, JSON.stringify([fault('n < 0', 'n < -5')]));
    assert.equal(here('--list', list).code, 0);
  });
});

test('a second call for the same run waits for it again, a call for another one under the same name pushes over it, and each job takes the place least held', onPosix, (t) => {
  world(t, ({ env, dir, git, json, runs, run, onOrigin }) => {
    const tip = git('rev-parse', 'HEAD');
    const cut = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
    json('plan.json', { hold: true });
    const many = Array.from({ length: 13 }, () => 'tests/take.test.mjs');
    const first = cut('big', tip, 'faults', ...many);
    assert.equal(first.signal, 'SIGKILL', first.stderr);
    assert.match(first.stderr, /12 of the 12 places of long runs are free for 13 jobs; the others wait for a place/);
    const second = cut('big', tip, 'faults', ...many);
    assert.match(second.stderr, /is on long\/big already; waiting for it/);
    assert.equal(runs().length, 1);
    const places = () => JSON.parse(git('show', '-s', '--format=%B', runs().at(-1).headSha)).jobs.map((j) => j.place);
    assert.deepEqual(places(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0]);
    cut('small', tip, 'faults', 'tests/other.test.mjs');
    assert.deepEqual(places(), [1]);
    json('plan.json', {});
    assert.equal(run('small', tip, 'faults', 'tests/take.test.mjs').code, 0);
    assert.deepEqual(onOrigin(), ['long/big']);
  });
});

test('a tip with a board folder, uncommitted changes, an unknown kind or a file the tip lacks are refused and nothing is pushed', onPosix, (t) => {
  world(t, ({ git, write, commit, run, onOrigin }) => {
    const tip = git('rev-parse', 'HEAD');
    for (const args of [['x', tip, 'shell', 'rm'], ['x', tip, 'faults', 'tests/none.test.mjs'], ['x', tip, 'faults', 'lib.mjs'], ['x y', tip, 'faults', 'tests/take.test.mjs'], ['x', tip, 'faults', 'tests/take.test.mjs', '--faults', '0']]) {
      assert.equal(run(...args).code, 2, args.join(' '));
    }
    write('new.txt', 'x');
    const dirty = run('x', tip, 'faults', 'tests/take.test.mjs');
    assert.equal(dirty.code, 2);
    assert.match(dirty.said, /uncommitted changes \(new\.txt\)/);
    write('.minions/board.json', '{}');
    const board = run('x', commit('board'), 'faults', 'tests/take.test.mjs');
    assert.equal(board.code, 2);
    assert.match(board.said, /nothing under \.minions is pushed/);
    assert.deepEqual(onOrigin(), []);
  });
});

test('no long run is taken for a run of the suite, holds more than 12 jobs or is given more than the right to read', () => {
  const file = (name) => fs.readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8').replace(/\r/g, '');
  const long = file('long.yml');
  const ci = file('ci.yml');
  assert.match(long, /^name: long$/m);
  assert.match(ci, /^name: ci$/m);
  assert.match(long, /\non:\n  push:\n    branches: \['long\/\*\*'\]\nconcurrency:\n/);
  assert.doesNotMatch(ci, /long\//);
  assert.match(long, /\npermissions:\n  contents: read\njobs:\n/);
  assert.doesNotMatch(long, /secrets\.|github\.token|\n    permissions:/);
  assert.match(long, /\n      group: long-place-\$\{\{ matrix\.place \}\}\n      queue: max\n/);
  assert.doesNotMatch(long, /run: .*\$\{\{/);
});
