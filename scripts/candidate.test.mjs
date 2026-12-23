import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./candidate.mjs', import.meta.url));
const onPosix = process.platform === 'win32' ? { skip: 'the fake gh is a shell script, which Windows cannot run' } : {};

// runs are one for each commit pushed to a candidate branch of origin; plan.json says how each ends, and after how many listings
const FAKE_GH = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (name, fallback) => (fs.existsSync(path.join(here, name)) ? JSON.parse(fs.readFileSync(path.join(here, name), 'utf8')) : fallback);
const write = (name, value) => fs.writeFileSync(path.join(here, name), JSON.stringify(value));
const args = process.argv.slice(2);
const plan = read('plan.json', {});
if (plan.down) {
  process.stderr.write('error connecting to api.github.com\\n');
  process.exit(1);
}
const runs = read('runs.json', []);
if (args[0] === 'run' && args[1] === 'list') {
  const pushed = spawnSync('git', ['--git-dir', path.join(here, '..', 'origin.git'), 'for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', 'refs/heads/candidate'], { encoding: 'utf8' });
  for (const line of pushed.stdout.split('\\n').filter(Boolean)) {
    const [sha, branch] = line.split(' ');
    if (!runs.some((r) => r.headSha === sha)) runs.push({ databaseId: runs.length + 1, headSha: sha, headBranch: branch, attempt: 1, asked: 0 });
  }
  for (const r of runs) {
    const ends = plan.ends?.[r.databaseId] ?? ['success'];
    r.asked += 1;
    const over = r.asked > (plan.after ?? 0);
    r.status = over ? 'completed' : 'in_progress';
    r.conclusion = over ? ends[Math.min(r.attempt, ends.length) - 1] : '';
  }
  write('runs.json', runs);
  const branch = args.indexOf('--branch') < 0 ? null : args[args.indexOf('--branch') + 1];
  process.stdout.write(JSON.stringify(runs.filter((r) => branch === null || r.headBranch === branch)));
} else if (args[0] === 'run' && args[1] === 'rerun') {
  const run = runs.find((r) => String(r.databaseId) === args[2]);
  run.attempt += 1;
  run.asked = 0;
  write('runs.json', runs);
} else if (args[0] === 'run' && args[1] === 'view') {
  process.stdout.write(JSON.stringify({ jobs: [] }));
} else if (args[0] === 'run' && args[1] === 'download') {
  const dir = args[args.indexOf('--dir') + 1];
  fs.writeFileSync(path.join(dir, 'junit.xml'), '<testsuites><testsuite name="s"><testcase name="adds up"><failure/></testcase><testcase name="holds"/></testsuite></testsuites>');
} else {
  process.exit(1);
}
`;

// this repository's layout: landings move the local main, origin has main and the branch next that main is pushed to; and a gh of the test first on PATH
function world(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'candidate-test-'));
  try {
    const bin = path.join(base, 'bin');
    const dir = path.join(base, 'work');
    fs.mkdirSync(bin);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(bin, 'gh.mjs'), FAKE_GH);
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${path.join(bin, 'gh.mjs')}" "$@"\n`, { mode: 0o755 });
    const env = {
      ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CANDIDATE_POLL_MS: '10', CANDIDATE_WAIT_MS: '3000',
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false',
    };
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const commit = (file, text) => {
      fs.writeFileSync(path.join(dir, file), text);
      git('add', file);
      git('commit', '-qm', `${file}: ${text}`);
      return git('rev-parse', 'HEAD');
    };
    const branch = (name, file, text = name) => {
      git('checkout', '-q', '-b', name, 'main');
      const tip = commit(file, text);
      git('checkout', '-q', 'main');
      return tip;
    };
    git('init', '-q', '--bare', '-b', 'main', path.join(base, 'origin.git'));
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', path.join(base, 'origin.git'));
    commit('a.txt', 'start');
    git('push', '-q', 'origin', 'main', 'main:next');
    git('fetch', '-q', 'origin');
    const run = (...args) => {
      const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    // the folder of the merge a landing would make, each batch on the one before it
    const merge = (...tips) => {
      git('checkout', '-q', '--detach', 'main');
      for (const tip of tips) git('merge', '-q', '--no-ff', '-m', 'landing', tip);
      return git('rev-parse', 'HEAD');
    };
    const onOrigin = () => git('ls-remote', 'origin', 'refs/heads/candidate/*').split('\n').filter(Boolean).map((l) => l.split('\t')[1].slice('refs/heads/'.length)).sort();
    const plan = (value) => fs.writeFileSync(path.join(bin, 'plan.json'), JSON.stringify(value));
    const runs = () => JSON.parse(fs.readFileSync(path.join(bin, 'runs.json'), 'utf8'));
    fn({ git, commit, branch, run, merge, onOrigin, plan, runs });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

test('a candidate is the merge of the reported tip with the target as it stands, pushed to its own branch, and a conflict pushes nothing', onPosix, () => {
  world(({ git, commit, branch, run, onOrigin }) => {
    const tip = branch('work', 'b.txt');
    const clash = branch('clash', 'c.txt', 'one');
    const target = commit('c.txt', 'two');
    const made = run('start', 'B1', tip);
    assert.equal(made.code, 0, made.out);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
    const sha = /[0-9a-f]{40}/.exec(made.out)[0];
    assert.equal(git('rev-list', '--parents', '-n', '1', sha), `${sha} ${target} ${tip}`);
    assert.equal(git('rev-parse', 'HEAD'), target);
    const refused = run('start', 'B2', clash);
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.out, /conflicts with main in c\.txt/);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
  });
});

test('a landing is let in only by a green run on a candidate of each tip it merges, waited for while it goes and made where it is missing', onPosix, () => {
  world(({ commit, branch, run, merge, onOrigin, plan, runs, git }) => {
    const first = branch('first', 'b.txt');
    const second = branch('second', 'c.txt');
    assert.equal(run('start', 'B1', first).code, 0);
    commit('d.txt', 'the target moved');
    merge(first, second);
    plan({ after: 2 });
    const r = run('gate');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /waiting for the run/);
    assert.match(r.out, /gate: green/);
    assert.match(r.out, /main has moved since a candidate was made; the whole suite is not run again/);
    assert.equal(runs().length, 2);
    assert.deepEqual(onOrigin(), []);
    git('checkout', '-q', 'main');
    assert.match(run('gate').out, /green, no batch is merged here/);
  });
});

test('a red run of the candidate holds the landing and names the failing tests', onPosix, () => {
  world(({ branch, run, merge, plan, onOrigin }) => {
    const tip = branch('work', 'b.txt');
    run('start', 'B1', tip);
    merge(tip);
    plan({ ends: { 1: ['failure'] } });
    const r = run('gate');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /gate: red/);
    assert.doesNotMatch(r.out, /has moved/);
    assert.match(r.out, /failed: adds up/);
    assert.doesNotMatch(r.out, /failed: holds/);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
  });
});

test('the run of another commit does not let a candidate in, however green it is', onPosix, () => {
  world(({ branch, run, merge, plan }) => {
    const tip = branch('work', 'b.txt');
    const other = branch('other', 'c.txt');
    run('start', 'B1', tip);
    run('start', 'B2', other);
    merge(tip);
    plan({ ends: { 1: ['failure'], 2: ['success'] } });
    const r = run('gate');
    assert.equal(r.code, 1, r.out);
  });
});

test('a run GitHub cancelled is started again once, and a run that says nothing or a GitHub that cannot be asked holds the landing without blaming the work', onPosix, () => {
  world(({ branch, run, merge, plan, runs }) => {
    const tip = branch('work', 'b.txt');
    run('start', 'B1', tip);
    merge(tip);
    plan({ ends: { 1: ['cancelled', 'success'] } });
    const again = run('gate');
    assert.equal(again.code, 0, again.out);
    assert.equal(runs()[0].attempt, 2);
    plan({ ends: { 1: ['cancelled'] } });
    assert.equal(run('gate').code, 126);
    plan({ after: 1_000_000 });
    const slow = run('gate');
    assert.equal(slow.code, 126, slow.out);
    plan({ down: true });
    const down = run('gate');
    assert.equal(down.code, 126, down.out);
    assert.match(down.out, /cannot ask/);
  });
});

test('tidy takes away the candidates of batches that landed or were closed, and leaves those still waiting', onPosix, () => {
  world(({ git, branch, run, onOrigin }) => {
    const landed = branch('landed', 'b.txt');
    const closed = branch('closed', 'c.txt');
    const waiting = branch('waiting', 'd.txt');
    for (const [batch, tip] of [['B1', landed], ['B2', closed], ['B3', waiting]]) run('start', batch, tip);
    git('merge', '-q', '--no-ff', '-m', 'landed', landed);
    git('branch', '-q', '-D', 'closed');
    const r = run('tidy');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(onOrigin(), ['candidate/B3']);
    git('merge', '-q', '--no-ff', '-m', 'landed', waiting);
    run('tidy');
    assert.deepEqual(onOrigin(), []);
  });
});
