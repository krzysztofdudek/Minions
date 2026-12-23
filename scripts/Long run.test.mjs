import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { longRun } from './Long run.mjs';
import { start } from './candidate.mjs';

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
    // two names can hold one commit, made in the same second of the same request, and GitHub runs each
    if (runs.some((r) => r.headSha === sha && r.headBranch === branch)) continue;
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
  if (plan.cancelled) for (const r of runs) Object.assign(r, { status: 'completed', conclusion: 'cancelled' });
  const branch = args.indexOf('--branch') < 0 ? null : args[args.indexOf('--branch') + 1];
  process.stdout.write(JSON.stringify(runs.filter((r) => branch === null || r.headBranch === branch)));
  // the call that waits is cut off here, where it would go on waiting
  if (plan.hold && branch !== null) process.kill(process.ppid, 'SIGKILL');
} else if (args[1] === 'download') {
  if (plan.down) {
    process.stderr.write('error connecting to api.github.com\\n');
    process.exit(1);
  }
  if (plan.cancelled) {
    process.stderr.write('no valid artifacts found to download\\n');
    process.exit(1);
  }
  const dir = args[args.indexOf('--dir') + 1];
  for (let index = 0; fs.existsSync(path.join(here, 'runner-' + args[2] + '-' + index)); index++) {
    fs.cpSync(path.join(here, 'runner-' + args[2] + '-' + index, 'long'), path.join(dir, 'long-' + index), { recursive: true });
  }
}
`;

const LIB = "export function take(n) {\n  if (n < 0) {\n    throw new Error('below zero');\n  }\n  return n;\n}\n";
const TAKE = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { take } from '../lib.mjs';\ntest('a number below zero is refused', () => { assert.throws(() => take(-1), /below zero/); });\n";
const SOFT = TAKE.replace("assert.throws(() => take(-1), /below zero/);", 'assert.equal(take(1), 1);');

// scripts/test.sh without its dev container: the named program or test files, and with MINIONS_CALLS one counted start of each kind for each file
const TEST_SH = `#!/bin/sh
if [ "$1" = --program ]; then shift; exec node "$@"; fi
[ -z "\${BROKEN:-}" ] || { echo "the Docker of the dev container does not answer" >&2; exit 1; }
if [ -n "\${MINIONS_CALLS:-}" ]; then
  mkdir -p "$MINIONS_CALLS"
  for file in "$@"; do
    case "$file" in -*) continue ;; esac
    echo "$file" >> "$MINIONS_CALLS/git"
    echo "$file" >> "$MINIONS_CALLS/node"
    [ -z "\${COSTLY:-}" ] || echo "$file" >> "$MINIONS_CALLS/git"
    echo "$(grep -c . "$file") $file" >> "$MINIONS_CALLS/processor"
  done
fi
exec node --test "$@"
`;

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
    ...process.env, HOME: base, PATH: `${bin}${path.delimiter}${process.env.PATH}`, LONG_POLL_MS: '10',
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false',
  };
  delete env.NODE_TEST_CONTEXT;
  fs.mkdirSync(path.join(base, '.config'));
  fs.writeFileSync(path.join(base, '.config', 'private-names'), '');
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
  for (const name of ['Long run.mjs', 'Plant faults.mjs', 'candidate.mjs', 'Shard tests.mjs', 'Test costs.mjs', 'Record trial.mjs', 'soak.mjs']) write(`scripts/${name}`, fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));
  write('skills/minions/scripts/lib/outcomes.mjs', 'export const parseJunit = () => [];\n');
  write('skills/minions/scripts/lib/trial.mjs', "export const TRIAL = 'ON_TRIAL';\n");
  write('scripts/Record trial list.mjs', 'export const LIST = {};\n');
  write('scripts/test.sh', TEST_SH, 0o755);
  write('scripts/Test times per file.csv', 'file,linux,macos,windows\ntests/take.test.mjs,200,1,1\ntests/other.test.mjs,400,1,1\n');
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

const RED = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('one is two', () => { assert.equal(1, 2); });\n";

test('named test files run whole on GitHub, cut into jobs by their times, and give the exit code of the worst', onPosix, (t) => {
  world(t, ({ git, write, commit, run, runs, onOrigin }) => {
    write('tests/other.test.mjs', RED);
    const tip = commit('red');
    const r = run('t', tip, 'tests', 'tests/take.test.mjs', 'tests/other.test.mjs');
    assert.equal(r.code, 1, r.out + r.said);
    assert.match(r.out, /^== other\.test\.mjs$/m);
    assert.match(r.out, /^== take\.test\.mjs$/m);
    assert.match(r.out, /a number below zero is refused/);
    assert.match(r.out, /one is two/);
    const { runs: jobs } = JSON.parse(git('show', '-s', '--format=%B', runs()[0].headSha));
    assert.deepEqual(jobs, [{ files: ['tests/other.test.mjs'] }, { files: ['tests/take.test.mjs'] }]);
    assert.deepEqual(onOrigin(), []);
  });
});

test('the tests of the tool run on GitHub with the new form of the record asked for, all of them or the named ones, and are held against the list both ways', onPosix, (t) => {
  world(t, ({ write, commit, run, onOrigin }) => {
    const on = 'skills/minions/scripts/tests/on.test.mjs';
    const both = 'skills/minions/scripts/tests/both.test.mjs';
    write(on, "import { test } from 'node:test';\ntest('reads the past', () => { if (process.env.ON_TRIAL) throw new Error('no past here'); });\n");
    write(both, "import { test } from 'node:test';\ntest('reads what stands', () => {});\n");
    const bare = run('r', commit('no list'), 'record', 'all');
    assert.equal(bare.code, 1, bare.out + bare.said);
    assert.match(bare.out, /^fails and is not on the list: skills\/minions\/scripts\/tests\/on\.test\.mjs · reads the past · no past here$/m);
    write('scripts/Record trial list.mjs', "export const LIST = { cards: { 'on.test.mjs': { 'reads the past': 'past' }, 'both.test.mjs': { 'reads what stands': 'past' } } };\n");
    const tip = commit('a list');
    const listed = run('r', tip, 'record', on);
    assert.equal(listed.code, 0, listed.out + listed.said);
    assert.match(listed.out, /^listed as failing \(cards, past\): 1$/m);
    const stale = run('r', tip, 'record', 'all');
    assert.equal(stale.code, 1);
    assert.match(stale.out, /^passes and is still on the list \(cards, past\): .*both\.test\.mjs · reads what stands$/m);
    const outside = run('r', tip, 'record', 'tests/take.test.mjs');
    assert.equal(outside.code, 2);
    assert.match(outside.said, /tests\/take\.test\.mjs is no test of the tool, so it makes no board/);
    assert.deepEqual(onOrigin(), []);
  });
});

test('the same files run over and over on GitHub: each job says how many of its rounds were green, and a red round names the test and the round', onPosix, (t) => {
  world(t, ({ git, write, commit, run, runs }) => {
    const green = run('g', git('rev-parse', 'HEAD'), 'rounds', '3', 'tests/take.test.mjs');
    assert.equal(green.code, 0, green.out + green.said);
    assert.match(green.out, /^== rounds 1 to 2$[\s\S]*^2 of 2 rounds green[\s\S]*^== rounds 3 to 3$[\s\S]*^1 of 1 rounds green/m);
    write('tests/take.test.mjs', RED);
    const red = run('r', commit('red'), 'rounds', '1', 'tests/take.test.mjs');
    assert.equal(red.code, 1, red.out + red.said);
    assert.match(red.out, /^round 1: RED .* failed: one is two$/m);
    assert.match(red.out, /^0 of 1 rounds green/m);
    assert.equal(runs().length, 2);
  });
});

test('what each named file costs is counted on the tip and on the base beside it, in one table', onPosix, (t) => {
  world(t, ({ git, write, commit, run }) => {
    const base = git('rev-parse', 'HEAD');
    write('tests/take.test.mjs', `${TAKE}// one line more\n`);
    write('tests/new.test.mjs', TAKE);
    const tip = commit('more');
    const r = run('c', tip, 'costs', 'tests/take.test.mjs', 'tests/new.test.mjs', '--base', base);
    assert.equal(r.code, 0, r.out + r.said);
    const rows = r.out.trim().split('\n').map((line) => line.trim().split(/ {2,}/));
    assert.deepEqual(rows[0], ['file', 'tip git', 'tip node', 'tip docker', 'tip seconds', 'base git', 'base node', 'base docker', 'base seconds']);
    assert.deepEqual(rows[1], ['tests/new.test.mjs', '1', '1', '0', '4', '-', '-', '-', '-']);
    assert.deepEqual(rows[2], ['tests/take.test.mjs', '1', '1', '0', '5', '1', '1', '0', '4']);
    assert.equal(rows.length, 3);
  });
});

test('a long run whose results cannot be fetched keeps its branch for the next call, and a run with no result is never green', onPosix, (t) => {
  world(t, ({ git, json, run, runs, onOrigin }) => {
    const tip = git('rev-parse', 'HEAD');
    json('plan.json', { down: true });
    const lost = run('one', tip, 'tests', 'tests/take.test.mjs');
    assert.equal(lost.code, 126, lost.out + lost.said);
    assert.match(lost.said, /long\/one stays/);
    assert.deepEqual(onOrigin(), ['long/one']);
    json('plan.json', {});
    const again = run('one', tip, 'tests', 'tests/take.test.mjs');
    assert.equal(again.code, 0, again.out + again.said);
    assert.equal(runs().length, 1);
    assert.deepEqual(onOrigin(), []);
    json('plan.json', { cancelled: true, hold: false });
    const cancelled = run('two', tip, 'tests', 'tests/take.test.mjs');
    assert.equal(cancelled.code, 126, cancelled.out + cancelled.said);
    assert.match(cancelled.out, /no result of job 0/);
    assert.deepEqual(onOrigin(), []);
  });
});

test('no push for a run on GitHub brings a commit that holds a file of a board, one a later commit took away and one of a base included', onPosix, (t) => {
  world(t, ({ dir, env, git, write, commit, run, onOrigin }) => {
    git('checkout', '-q', '-b', 'work');
    write('.minions/board.json', '{}');
    const held = commit('board');
    git('rm', '-q', '-r', '.minions');
    const clean = commit('board gone');
    for (const args of [['x', clean, 'tests', 'tests/take.test.mjs'], ['x', 'main', 'faults', 'tests/take.test.mjs', '--base', clean]]) {
      const r = run(...args);
      assert.equal(r.code, 2, r.out + r.said);
      assert.match(r.said, new RegExp(`${held.slice(0, 7)} holds \\.minions/board\\.json`));
    }
    const made = spawnSync(process.execPath, [path.join(dir, 'scripts', 'candidate.mjs'), 'start', 'B1', clean], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(made.status, 2, made.stdout + made.stderr);
    assert.match(made.stdout, new RegExp(`${held.slice(0, 7)} holds \\.minions/board\\.json[^\\n]*nothing was pushed`));
    assert.deepEqual(onOrigin(), []);
    assert.equal(git('ls-remote', 'origin', 'refs/heads/candidate/*'), '');
  });
});

test('tidy takes away the branch of an ended long run whose tip landed or is on no other branch, and it keeps no candidate of a closed batch', onPosix, (t) => {
  world(t, ({ dir, env, git, write, commit, json, run, onOrigin }) => {
    const tidy = () => spawnSync(process.execPath, [path.join(dir, 'scripts', 'candidate.mjs'), 'tidy'], { cwd: dir, env, encoding: 'utf8' });
    const left = (name, tip) => {
      json('plan.json', { down: true });
      assert.equal(run(name, tip, 'tests', 'tests/take.test.mjs').code, 126);
      json('plan.json', {});
    };
    git('checkout', '-q', '-b', 'closed');
    write('x.txt', 'x');
    const closed = commit('closed');
    spawnSync(process.execPath, [path.join(dir, 'scripts', 'candidate.mjs'), 'start', 'B1', closed], { cwd: dir, env });
    left('gone', closed);
    git('checkout', '-q', '-b', 'open', 'main');
    write('y.txt', 'y');
    left('kept', commit('open'));
    git('checkout', '-q', 'main');
    git('branch', '-q', '-D', 'closed');
    const r = tidy();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(onOrigin(), ['long/kept']);
    assert.equal(git('ls-remote', 'origin', 'refs/heads/candidate/*'), '');
  });
});

test('a board file is seen from whatever folder a run on GitHub is started in: the root, a folder below it and a working copy', onPosix, async (t) => {
  await world(t, async ({ base, dir, env, git, write, commit, onOrigin }) => {
    const clean = git('rev-parse', 'HEAD');
    git('checkout', '-q', '-b', 'work');
    write('.minions/board.json', '{}');
    const held = commit('board');
    git('rm', '-q', '-r', '.minions');
    const taken = commit('board gone');
    const copy = path.join(base, 'copy');
    git('worktree', 'add', '-q', '--detach', copy, clean);
    const named = (commit) => new RegExp(`${commit} holds \\.minions/board\\.json`);
    const short = held.slice(0, 7);
    // what the command line does with a refusal is asked once for each script; the rest asks the same functions in this process, in that folder
    for (const [script, args] of [['Long run.mjs', ['x', taken, 'tests', '../tests/take.test.mjs']], ['candidate.mjs', ['start', 'B1', taken]]]) {
      const r = spawnSync(process.execPath, [path.join(dir, 'scripts', script), ...args], { cwd: path.join(copy, 'tests'), env, encoding: 'utf8' });
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, named(short));
    }
    const was = { cwd: process.cwd(), env: { ...process.env } };
    t.after(() => process.chdir(was.cwd));
    Object.assign(process.env, env);
    try {
      git('checkout', '-q', '--detach', clean);
      for (const cwd of [dir, path.join(dir, 'tests'), copy, path.join(copy, 'tests')]) {
        process.chdir(cwd);
        const root = cwd.startsWith(copy) ? copy : dir;
        const file = path.relative(cwd, path.join(root, 'tests', 'take.test.mjs'));
        const long = (...args) => assert.rejects(longRun(args, { say: () => {} }), { message: named(short) }, `${cwd} ${args.join(' ')}`);
        const candidate = (tip, commit) => {
          const made = start('B1', tip);
          assert.equal(made.code, 2, `${cwd}: ${made.lines}`);
          assert.match(made.lines.join('\n'), named(commit));
        };
        for (const tip of [held, taken]) {
          for (const kind of [['tests', file], ['rounds', '1', file], ['costs', file], ['faults', file]]) await long('x', tip, ...kind);
        }
        // a candidate of a tip that holds the file holds it itself, and it is the commit that would be pushed
        candidate(held, '[0-9a-f]{7}');
        candidate(taken, short);
        for (const kind of [['costs', file], ['faults', file]]) {
          for (const from of [held, taken]) await long('x', clean, ...kind, '--base', from);
        }
        git('branch', '-q', '-f', 'main', taken);
        candidate(clean, short);
        git('branch', '-q', '-f', 'main', clean);
      }
    } finally {
      process.chdir(was.cwd);
      for (const key of Object.keys(process.env)) if (!(key in was.env)) delete process.env[key];
      Object.assign(process.env, was.env);
    }
    assert.deepEqual(onOrigin(), []);
    assert.equal(git('ls-remote', 'origin', 'refs/heads/candidate/*'), '');
  });
});

test('a count of costs that ends red names each failed test, or says why the tests did not run, beside its table', onPosix, (t) => {
  world(t, ({ env, git, write, commit, run }) => {
    const base = git('rev-parse', 'HEAD');
    write('tests/take.test.mjs', RED);
    const red = run('c', commit('red'), 'costs', 'tests/take.test.mjs', '--base', base);
    assert.equal(red.code, 1, red.out + red.said);
    assert.match(red.out, /^file .*tip git/m);
    assert.match(red.said, /^costs: tip: failed: one is two$/m);
    assert.doesNotMatch(red.said, /costs: base/);
    env.BROKEN = '1';
    const broken = run('d', base, 'costs', 'tests/take.test.mjs');
    assert.equal(broken.code, 1, broken.out + broken.said);
    assert.match(broken.said, /^costs: tip: no test is reported failed, and the run ended with 1:\n {2}the Docker of the dev container does not answer$/m);
  });
});
