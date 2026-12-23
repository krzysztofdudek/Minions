import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';
import { mergeOutcomes, missingSystems, reportXml } from './fetch-junit.mjs';

const SCRIPT = fileURLToPath(new URL('./fetch-junit.mjs', import.meta.url));
const BOARD_TOOL = fileURLToPath(new URL('../skills/minions/scripts/minions.mjs', import.meta.url));
const COMMIT = 'a'.repeat(40);
const SHORT = 'a'.repeat(7);
const onPosix = process.platform === 'win32' ? { skip: 'the fake gh is a shell script, which Windows cannot run' } : {};

const FAKE_GH = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
if (args[0] === 'run' && args[1] === 'list') {
  const runs = JSON.parse(fs.readFileSync(path.join(here, 'runs.json'), 'utf8'));
  const branch = args.indexOf('--branch') < 0 ? null : args[args.indexOf('--branch') + 1];
  const event = args.indexOf('--event') < 0 ? null : args[args.indexOf('--event') + 1];
  process.stdout.write(JSON.stringify(runs.filter((r) => (branch === null || r.headBranch === branch) && (event === null || r.event === event))));
} else if (args[0] === 'run' && args[1] === 'view') {
  process.stdout.write(fs.readFileSync(path.join(here, 'jobs.json'), 'utf8'));
} else if (args[0] === 'run' && args[1] === 'download') {
  const src = path.join(here, 'artifacts');
  if (!fs.existsSync(src)) {
    process.stderr.write('no valid artifacts found to download\\n');
    process.exit(1);
  }
  fs.cpSync(src, args[args.indexOf('--dir') + 1], { recursive: true });
} else {
  process.stderr.write('the fake gh does not answer ' + args.join(' ') + '\\n');
  process.exit(1);
}
`;

const ALL_JOBS = [
  'ubuntu-latest, dev container, 1/1',
  'ubuntu-latest, 20, 1/1',
  ...['macos-latest', 'windows-latest'].flatMap((runner) => [20, 22].map((node) => `${runner}, ${node}, 1/1`)),
].map((job) => ({ name: `test (${job})`, conclusion: 'success' }));

test('a release run whose jobs of a system were skipped or are missing is refused, says which, and writes no report', onPosix, () => {
  const artifacts = { 'junit-x': { 'junit.xml': '<testsuites><testsuite name="s"><testcase name="one"/></testsuite></testsuites>' } };
  const jobs = ALL_JOBS.filter((j) => !j.name.startsWith('test (windows-latest'))
    .map((j) => (/^test \(macos-latest, 20, \d/.test(j.name) ? { ...j, conclusion: 'skipped' } : j));
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'success' }], artifacts, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /CI run 42 of commit aaaaaaa did not test macOS with Node 20, Windows with Node 20, Windows with Node 22:/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  }, jobs);
});

test('a push to next and a pull request are tested on Linux with Node 22 only; a run by hand and the release run test all three systems with Node 20 and 22', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replace(/\r/g, '');
  assert.match(workflow, /\n  push:\n    branches: \[next, main, 'candidate\/\*\*'\]\n  pull_request:\n  workflow_dispatch:\n/);
  for (const [event, ref] of [['push', 'refs/heads/next'], ['push', 'refs/heads/candidate/B1'], ['pull_request', 'refs/pull/1/merge']]) {
    for (const { name, runner } of startedJobs(workflow, event, ref)) {
      assert.equal(runner, 'ubuntu-latest', name);
      // Lawcheck needs Node 24, so the job of the repository's law is the one exception
      assert.match(name, /^test \(ubuntu-latest, (dev container, \d+\/\d+|22, contracts|24, law)\)$/);
    }
  }
  for (const [event, ref] of [['workflow_dispatch', 'refs/heads/next'], ['push', 'refs/heads/main']]) {
    const jobs = startedJobs(workflow, event, ref);
    for (const { name, runner } of jobs) assert.ok(name.startsWith(`test (${runner}, `), `${name} runs on ${runner}`);
    assert.deepEqual(missingSystems(jobs), [], `${event} ${ref}`);
  }
});

// the jobs a run starts, each matrix written out; an expression of the workflow compares the event and the ref with && and ||, so it reads as JavaScript
function startedJobs(workflow, event, ref) {
  const valueOf = (expression) => {
    const js = expression.replaceAll('github.event_name', JSON.stringify(event)).replaceAll('github.ref', JSON.stringify(ref)).replaceAll('==', '===').replaceAll('!=', '!==');
    return new Function('fromJSON', 'startsWith', `return (${js});`)(JSON.parse, (text, start) => text.startsWith(start));
  };
  return workflow.split('\njobs:\n')[1].split(/\n(?=  [\w-]+:\n)/).slice(1).flatMap((job) => {
    const condition = /^    if: (.+)$/m.exec(job)?.[1];
    if (condition && !valueOf(condition)) return [];
    let jobs = [{ name: /^    name: (.+)$/m.exec(job)[1], runner: /^    runs-on: (.+)$/m.exec(job)[1] }];
    const matrix = /^      matrix:\n((?: {8}.+\n)+)/m.exec(job)?.[1] ?? '';
    for (const [, key, raw] of matrix.matchAll(/^ {8}(\w+): (.+)$/gm)) {
      const expression = /^\$\{\{ (.+) \}\}$/.exec(raw)?.[1];
      const values = expression ? valueOf(expression) : JSON.parse(raw.replace(/[a-z]+-latest/g, '"$&"'));
      const set = (text, value) => text.replaceAll(`\${{ matrix.${key} }}`, value);
      jobs = jobs.flatMap((j) => values.map((value) => ({ name: set(j.name, value), runner: set(j.runner, value) })));
    }
    return jobs.map((j) => ({ ...j, conclusion: 'success' }));
  });
}

test('the release check never reads a run started by hand', onPosix, () => {
  withGh([{ databaseId: 41, event: 'workflow_dispatch', status: 'completed', conclusion: 'success' }], {}, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /no CI run of commit aaaaaaa on GitHub for the branch main/);
  });
});

const ONE_TEST = { 'junit-x': { 'junit.xml': '<testsuites><testsuite name="s"><testcase name="one"/></testsuite></testsuites>' } };
const pushToNext = { databaseId: 41, headBranch: 'next', status: 'completed', conclusion: 'success' };
const byHand = { databaseId: 43, headBranch: 'next', event: 'workflow_dispatch', status: 'completed', conclusion: 'success' };
const allSystems = (ctx) => fetch({ ...ctx, env: { ...ctx.env, MINIONS_CI_BRANCH: 'next' } }, ['--all-systems', COMMIT, 'junit.xml']);

test('asked for all systems, the newest ended run started by hand or by a push to main is read, on any branch for the first', onPosix, () => {
  const going = { ...byHand, databaseId: 44, status: 'in_progress', conclusion: '' };
  for (const [runs, read] of [
    [[going, pushToNext, byHand, { databaseId: 42, status: 'completed', conclusion: 'failure' }], 43],
    [[pushToNext, { databaseId: 42, status: 'completed', conclusion: 'success' }, { ...byHand, conclusion: 'failure' }], 42],
  ]) {
    withGh(runs, ONE_TEST, (ctx) => {
      const r = allSystems(ctx);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, new RegExp(`CI run ${read} of commit aaaaaaa passed`));
    });
  }
});

test('asked for all systems, a run that is missing, unfinished, short of a system or not green is refused and says which', onPosix, () => {
  const noWindows22 = ALL_JOBS.filter((j) => !j.name.startsWith('test (windows-latest, 22'));
  for (const [runs, jobs, said] of [
    [[pushToNext], ALL_JOBS, /no CI run of commit aaaaaaa on GitHub tests all three systems/],
    [[{ ...byHand, status: 'in_progress', conclusion: '' }], ALL_JOBS, /CI run 43 .* is not finished/],
    [[byHand], noWindows22, /CI run 43 .* did not test Windows with Node 22:/],
    [[{ ...byHand, conclusion: 'failure' }], ALL_JOBS, /CI run 43 .* did not pass \(failure\)/],
  ]) {
    withGh(runs, ONE_TEST, (ctx) => {
      const r = allSystems(ctx);
      assert.equal(r.status, 1, r.stderr);
      assert.equal(lines(r.stderr).length, 1);
      assert.match(r.stderr, said);
    }, jobs);
  }
});

test('a release gate with a check that asks for all systems is not ready on the Linux run of next alone, and ready once a run of all of them is green', onPosix, () => {
  withGh([pushToNext], ONE_TEST, (ctx) => {
    const env = { ...ctx.env };
    delete env.MINIONS_ROOT;
    const run = (cmd, args, more = {}) => spawnSync(cmd, args, { cwd: ctx.cwd, env: { ...env, ...more }, encoding: 'utf8' });
    const git = (...args) => {
      const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args]);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const minions = (args, more) => run(process.execPath, [BOARD_TOOL, ...args], more);
    const ok = (args, more) => {
      const r = minions(args, more);
      assert.equal(r.status, 0, r.stderr + r.stdout);
      return r.stdout;
    };
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(ctx.cwd, '.gitignore'), 'junit-*.xml\n.minions/\n');
    git('add', '.gitignore');
    git('commit', '-qm', 'start');
    ok(['init', 'a product', '--words', 'this is what I build']);
    const set = (key, value) => ok(['set', key, value, '--words', 'as on this repository']);
    const check = (name, flag) => {
      set(`checks.${name}.cmd`, `"${process.execPath}" "${SCRIPT}" ${flag}"$(git rev-parse HEAD)" junit-${name}.xml`);
      set(`checks.${name}.outcomes`, `junit junit-${name}.xml`);
      set(`checks.${name}.when`, 'release');
    };
    check('full', '');
    set('checks.full.ci', 'true');
    check('systems', '--all-systems ');
    const tip = git('rev-parse', 'HEAD');
    const runs = (list) => fs.writeFileSync(path.join(ctx.cwd, '..', 'bin', 'runs.json'), JSON.stringify(list.map((r) => ({ headBranch: 'main', event: 'push', ...r }))));
    ok(['run', 'full'], { MINIONS_CI_BRANCH: 'next' });

    const before = minions(['gate']);
    const said = before.stdout + before.stderr;
    assert.match(said, /full \(before a release\): green/, said);
    assert.match(said, /systems \(before a release\): RED/);
    assert.match(said, /systems red at the tip/);

    runs([pushToNext, byHand]);
    ok(['run', 'systems']);
    const after = ok(['gate']);
    assert.match(after, /systems \(before a release\): green/);
    assert.doesNotMatch(after, /not ready/i);
    assert.match(after, /\bready\b/i);
    assert.equal(git('rev-parse', 'HEAD'), tip);
  });
});

// a folder with a gh that answers from the runs and the artifacts given, and a checkout to run the command in
function withGh(runs, artifacts, fn, jobs = ALL_JOBS) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-junit-test-'));
  try {
    const bin = path.join(base, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gh.mjs'), FAKE_GH);
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${path.join(bin, 'gh.mjs')}" "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'runs.json'), JSON.stringify(runs.map((r) => ({ headBranch: 'main', event: 'push', ...r }))));
    fs.writeFileSync(path.join(bin, 'jobs.json'), JSON.stringify({ jobs }));
    for (const [folder, files] of Object.entries(artifacts)) {
      fs.mkdirSync(path.join(bin, 'artifacts', folder), { recursive: true });
      for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(bin, 'artifacts', folder, file), text);
    }
    const cwd = path.join(base, 'checkout');
    fs.mkdirSync(cwd);
    return fn({ cwd, env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter) } });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

const fetch = (ctx, args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ctx.cwd, env: ctx.env, encoding: 'utf8' });
const lines = (text) => text.trim().split('\n');

test('a test that failed on any system is failed, one that passed on some is passed, and each name is kept once', () => {
  const merged = mergeOutcomes([
    [{ name: 'x > one', outcome: 'passed' }, { name: 'x > two', outcome: 'passed' }, { name: 'x > three', outcome: 'skipped' }],
    [{ name: 'x > one', outcome: 'failed' }, { name: 'x > two', outcome: 'skipped' }, { name: 'x > three', outcome: 'skipped' }],
    [{ name: 'x > two', outcome: 'passed' }],
  ]);
  assert.deepEqual(merged, [
    { name: 'x > one', outcome: 'failed' },
    { name: 'x > two', outcome: 'passed' },
    { name: 'x > three', outcome: 'skipped' },
  ]);
});

test('the report written for the board reads back test by test, with each name and outcome as it was', () => {
  const tests = [
    { name: 'board > the "pin" & <card> > ok', outcome: 'passed' },
    { name: 'board > two lines\nhere', outcome: 'passed' },
    { name: 'board > a > b', outcome: 'failed' },
    { name: 'test > skipped one', outcome: 'skipped' },
  ];
  assert.deepEqual(parseJunit(reportXml(tests, 'CI run 1 of commit abc')), tests);
});

test('a commit that is not given by its full name is refused with the usage, and nothing is written', onPosix, () => {
  withGh([], {}, (ctx) => {
    const r = fetch(ctx, ['HEAD', 'junit.xml']);
    assert.equal(r.status, 2, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /full name/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  });
});

test('a commit with no CI run on GitHub fails with one plain line and writes no report', onPosix, () => {
  withGh([], {}, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'out/junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, new RegExp(`no CI run of commit ${SHORT} on GitHub`));
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'out')), false);
  });
});

test('a CI run still going fails with one plain line and writes no report', onPosix, () => {
  withGh([{ databaseId: 7, status: 'in_progress', conclusion: '' }], {}, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /CI run 7 .* is not finished/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  });
});

test('a CI run whose results cannot be downloaded fails with one plain line and writes no report', onPosix, () => {
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'success' }], {}, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /cannot fetch the test results of CI run 42/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  });
});

test('a CI run with no report among its results fails with one plain line and writes no report', onPosix, () => {
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'success' }], { 'junit-x': { 'notes.txt': 'nothing here' } }, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /CI run 42 .* holds no test results/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  });
});

test('a passed CI run writes one report of every job, each test once, and exits 0', onPosix, () => {
  const artifacts = {
    'junit-dev-container': { 'junit-suite.xml': '<testsuites><testsuite name="s"><testcase name="one" classname="board"/><testcase name="skip me" classname="board"><skipped/></testcase></testsuite></testsuites>' },
    'junit-test-macos-latest-node-20-0': { 'junit-shard.xml': '<testsuites><testsuite name="s"><testcase name="two"/></testsuite></testsuites>' },
  };
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'success' }], artifacts, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'out/junit.xml']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lines(r.stdout).length, 1);
    assert.match(r.stdout, /CI run 42 of commit aaaaaaa passed: 3 tests, results in out\/junit.xml/);
    const read = Object.fromEntries(parseJunit(fs.readFileSync(path.join(ctx.cwd, 'out', 'junit.xml'), 'utf8')).map((t) => [t.name, t.outcome]));
    assert.deepEqual(read, { 'board > one': 'passed', 'board > skip me': 'skipped', two: 'passed' });
  });
});

test('a passed CI run keeps every test of its report, names with a > sign or with quotes among them', onPosix, () => {
  const suite = `<testsuites>
<testcase name="deliver.&lt;name> and push" classname="board"/>
<testcase name='say "hi" &amp; go' classname="board"/>
<testcase name="a &quot;b&quot; &gt; c" classname="board"><skipped/></testcase>
<testcase name="last" classname="board"/>
</testsuites>`;
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'success' }], { 'junit-dev-container': { 'junit-suite.xml': suite } }, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(parseJunit(fs.readFileSync(path.join(ctx.cwd, 'junit.xml'), 'utf8')), [
      { name: 'board > deliver.<name> and push', outcome: 'passed' },
      { name: 'board > say "hi" & go', outcome: 'passed' },
      { name: 'board > a "b" > c', outcome: 'skipped' },
      { name: 'board > last', outcome: 'passed' },
    ]);
  });
});

test('a CI run that did not pass still writes its report, shows the failed test, and exits 1 with one plain line', onPosix, () => {
  const artifacts = { 'junit-dev-container': { 'junit-suite.xml': '<testsuites><testsuite name="s"><testcase name="fine"/><testcase name="broken"><failure message="x"/></testcase></testsuite></testsuites>' } };
  withGh([{ databaseId: 42, status: 'completed', conclusion: 'failure' }], artifacts, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /CI run 42 of commit aaaaaaa did not pass \(failure\): 1 of 2 tests failed/);
    const read = parseJunit(fs.readFileSync(path.join(ctx.cwd, 'junit.xml'), 'utf8'));
    assert.deepEqual(read, [
      { name: 'fine', outcome: 'passed' },
      { name: 'broken', outcome: 'failed' },
    ]);
  });
});

test('the full check of a release reads the run on main of its commit, never the push run to next of the same commit', onPosix, () => {
  const artifacts = { 'junit-dev-container': { 'junit-suite.xml': '<testsuites><testsuite name="s"><testcase name="one" classname="board"/></testsuite></testsuites>' } };
  withGh([
    { databaseId: 41, headBranch: 'next', status: 'completed', conclusion: 'failure' },
    { databaseId: 42, headBranch: 'main', status: 'completed', conclusion: 'success' },
  ], artifacts, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /CI run 42 of commit aaaaaaa passed/);
  });
});

test('a commit that only a push to next ran has no release run: the check fails with one plain line and writes no report', onPosix, () => {
  withGh([{ databaseId: 41, headBranch: 'next', status: 'completed', conclusion: 'success' }], {}, (ctx) => {
    const r = fetch(ctx, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /no CI run of commit aaaaaaa on GitHub for the branch main/);
    assert.equal(fs.existsSync(path.join(ctx.cwd, 'junit.xml')), false);
  });
});

test('the full check after a CI result of next reads the run on next of its commit, never the release run of the same commit', onPosix, () => {
  const artifacts = { 'junit-dev-container': { 'junit-suite.xml': '<testsuites><testsuite name="s"><testcase name="one" classname="board"/></testsuite></testsuites>' } };
  withGh([
    { databaseId: 41, headBranch: 'next', status: 'completed', conclusion: 'success' },
    { databaseId: 42, headBranch: 'main', status: 'completed', conclusion: 'failure' },
  ], artifacts, (ctx) => {
    const r = fetch({ ...ctx, env: { ...ctx.env, MINIONS_CI_BRANCH: 'next' } }, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /CI run 41 of commit aaaaaaa passed: 1 tests/);
    assert.deepEqual(parseJunit(fs.readFileSync(path.join(ctx.cwd, 'junit.xml'), 'utf8')), [{ name: 'board > one', outcome: 'passed' }]);
  });
});

test('a commit with no run on the branch its CI result came from fails with one plain line that names that branch', onPosix, () => {
  withGh([{ databaseId: 42, headBranch: 'main', status: 'completed', conclusion: 'success' }], {}, (ctx) => {
    const r = fetch({ ...ctx, env: { ...ctx.env, MINIONS_CI_BRANCH: 'next' } }, [COMMIT, 'junit.xml']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(lines(r.stderr).length, 1);
    assert.match(r.stderr, /no CI run of commit aaaaaaa on GitHub for the branch next/);
  });
});
