import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, git, script, SCRIPT } from './helpers.mjs';
import { setup, settle, of } from './engine-kit.mjs';
import { testClock } from '../lib/clock.mjs';
import { engineCtx, engineTick } from '../lib/engine.mjs';
import { forgetProcessCaches } from '../lib/util.mjs';
import { firstRed } from './push-kit.mjs';

const TEMPLATES = path.resolve(path.dirname(SCRIPT), 'templates');

const FAKE_GH = `import fs from 'node:fs';
const a = process.argv.slice(2);
const mode = process.env.GH_MODE;
const later = new Date(Date.now() + 3600000).toISOString();
const out = (x) => process.stdout.write(JSON.stringify(x) + '\\n');
const run = (conclusion, status = 'completed') => ({ databaseId: 7, name: 'ci', workflowName: 'CI', status, conclusion, url: 'https://github.com/o/r/actions/runs/7' });
if (mode === 'down') {
  process.stderr.write('HTTP 502: Bad Gateway\\n');
  process.exit(1);
} else if (a[0] === 'run' && a[1] === 'list' && a.includes('--commit')) {
  out({ red: [run('failure')], green: [run('success')], going: [run('', 'in_progress')], cancelled: [run('cancelled')], unlisted: [], behind: [run('failure')], replaced: [run('', 'queued')], superseded: [], unstarted: [run('failure')], 'unstarted-refused': [run('failure')], 'unstarted-newer': [run('failure')], lagging: [run('', 'in_progress')], raced: [run('', 'in_progress')] }[mode] ?? []);
} else if (a[0] === 'run' && a[1] === 'list') {
  out(mode === 'going' ? [{ databaseId: 7, headSha: 'c0ffee1', status: 'in_progress' }] : mode === 'behind' ? [{ databaseId: 8, headSha: 'd00d', status: 'in_progress' }] : mode === 'replaced' ? [{ databaseId: 7, headSha: 'c0ffee1', status: 'queued', createdAt: '2020-01-01T00:00:00Z' }, { databaseId: 9, headSha: 'd00d', status: 'completed', createdAt: later }] : mode === 'superseded' || mode === 'unstarted-newer' ? [{ databaseId: 9, headSha: 'd00d', status: 'completed', createdAt: later }] : mode === 'raced' ? [{ databaseId: 7, headSha: 'c0ffee1', status: 'completed', createdAt: '2020-01-01T00:00:00Z' }] : [{ databaseId: 3, headSha: 'abc', status: 'completed' }]);
} else if (a[0] === 'run' && a[1] === 'view' && a.includes('--json')) {
  out({ jobs: String(mode).startsWith('unstarted') ? [{ databaseId: 21, name: 'lint', conclusion: 'cancelled', steps: [] }, { databaseId: 22, name: 'build', conclusion: 'timed_out', steps: [] }, { databaseId: 23, name: 'deploy', conclusion: 'failure', steps: [] }, { databaseId: 24, name: 'test (ubuntu)', conclusion: 'success', steps: [{}] }] : [{ databaseId: 1, name: 'test (ubuntu)', conclusion: 'failure', steps: [{}] }, { databaseId: 2, name: 'lint', conclusion: 'cancelled', steps: [] }] });
} else if (a[0] === 'run' && a[1] === 'view') {
  if (!String(mode).startsWith('unstarted')) process.stdout.write('test (ubuntu)\\tRun\\t2026-12-13T10:00:00.1Z not ok 2 - hub restarts\\n');
} else if (a[0] === 'run' && a[1] === 'rerun') {
  fs.appendFileSync(process.env.GH_LOG, a.join(' ') + '\\n');
  if (mode === 'unstarted-refused') {
    process.stderr.write('HTTP 403: This workflow is already running\\n');
    process.exit(1);
  }
} else if (a[0] === 'pr' && a[1] === 'view') {
  out({ state: 'OPEN', mergeStateStatus: 'CLEAN', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' }] });
} else if (a[0] === 'api') {
  out({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ isResolved: false, comments: { nodes: [{ url: 'https://github.com/o/r/pull/3#discussion_r1' }] } }, { isResolved: true, comments: { nodes: [{ url: 'https://github.com/o/r/pull/3#discussion_r2' }] } }] } } } } });
} else {
  process.stderr.write('unexpected ' + a.join(' ') + '\\n');
  process.exit(1);
}
`;

function fakeGh(e) {
  const dir = path.join(e.base, 'fake-bin');
  fs.mkdirSync(dir, { recursive: true });
  const js = path.join(dir, 'gh.mjs');
  fs.writeFileSync(js, FAKE_GH);
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'gh.cmd'), `@node "${js}" %*\r\n`);
  else fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nexec node "${js}" "$@"\n`, { mode: 0o755 });
  return { path: [dir, e.env().PATH].join(path.delimiter) };
}

function ask(e, onPath, file, env) {
  const r = spawnSync(process.execPath, [path.join(TEMPLATES, file)], { encoding: 'utf8', env: { ...e.env(), PATH: onPath, ...env }, timeout: 60000 });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}

function bareRemote(e) {
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  git(e.dir, 'remote', 'add', 'origin', bare);
  return { at: (branch) => { try { return git(bare, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`); } catch { return null; } } };
}

async function landCard(e, title) {
  e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await settle(e);
  return e.ok(['_engine', '--once']);
}

// the engine's commands run as child processes, which do not see a moved clock: this ticks the engine in this process, past the window of a new push
function passWindow(e) {
  testClock.shift(3 * 60 * 1000);
  forgetProcessCaches();
  return engineTick(engineCtx(e.dir, e.env())).done;
}

test('GitHub CI: the ready script answers passed, red with the jobs and tests that failed, not answering while a run goes or GitHub has not listed it, and exits 1 with one line when it cannot answer', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const pushedNow = new Date().toISOString();
  const ci = (mode, pushedAt = pushedNow) => ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: mode, MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: pushedAt });
  assert.deepEqual(JSON.parse(ci('green').out), { state: 'passed', runs: [{ id: 7, name: 'CI', conclusion: 'success', url: 'https://github.com/o/r/actions/runs/7' }] });
  const red = JSON.parse(ci('red').out);
  assert.equal(red.state, 'red');
  assert.deepEqual(red.failed, [{ name: 'CI', url: 'https://github.com/o/r/actions/runs/7', jobs: ['test (ubuntu)'], tests: ['hub restarts'], files: [] }]);
  assert.deepEqual(JSON.parse(ci('going').out), { state: 'not answering', ended: false, said: 'the CI run of this commit is still going' });
  assert.deepEqual(JSON.parse(ci('unlisted').out), { state: 'not answering', ended: false, said: 'GitHub has not listed the run of this commit yet' });
  assert.deepEqual(JSON.parse(ci('unlisted', '2020-01-01T00:00:00.000Z').out), { state: 'not answering', ended: true });
  const cancelled = JSON.parse(ci('cancelled').out);
  assert.deepEqual([cancelled.state, cancelled.ended, cancelled.said], ['not answering', true, 'cancelled']);
  const down = ci('down');
  assert.equal(down.code, 1);
  assert.equal(down.err, 'gh run list ended with an error: HTTP 502: Bad Gateway');
  const none = ask(e, path.join(e.base, 'no-gh'), 'GitHub CI.mjs', { MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: pushedNow });
  assert.deepEqual([none.code, none.err], [127, 'gh is not installed on this machine']);
}));

test('GitHub CI: a red run of a commit is answered red while a run of a newer push goes on the branch', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const behind = JSON.parse(ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: 'behind', MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: new Date().toISOString() }).out);
  assert.equal(behind.state, 'red');
  assert.deepEqual(behind.failed.map((f) => f.jobs), [['test (ubuntu)']]);
}));

test('GitHub CI: a push that a newer push took its place before GitHub started it is answered ended with the reason, and is not waited for; the newer push is still read', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const ci = (mode, commit = 'c0ffee1') => JSON.parse(ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: mode, MINIONS_PUSH_COMMIT: commit, MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: '2020-01-01T00:00:00.000Z' }).out);
  const taken = { state: 'not answering', ended: true, said: 'a newer push took its place before GitHub started this commit' };
  assert.deepEqual(ci('superseded'), taken, 'a commit GitHub never listed');
  assert.deepEqual(ci('replaced'), taken, 'a queued run of a commit that a newer run replaced');
  assert.equal(ci('red', 'd00d').state, 'red', 'the newer push is answered as before');
}));

test('GitHub CI: a job that never ran is not red and is named as not run; asked to run again, the script asks once for its run, and not when a newer push took its commit\'s place', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const log = path.join(e.base, 'gh-calls.txt');
  const ci = (mode, rerun = false) => JSON.parse(ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: mode, GH_LOG: log, ...(rerun ? { MINIONS_PUSH_RERUN: '1' } : {}), MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: new Date().toISOString() }).out);
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const ended = ci('unstarted');
  assert.deepEqual([ended.state, ended.ended, ended.said, ended.notRun], ['not answering', true, 'not run: lint, build, deploy', ['lint', 'build', 'deploy']]);
  assert.deepEqual(calls(), [], 'without the rerun the script asks GitHub for nothing');
  const asked = ci('unstarted', true);
  assert.deepEqual([asked.state, asked.ended, asked.asked], ['not answering', false, ['lint', 'build', 'deploy']]);
  assert.deepEqual(calls(), ['run rerun 7 --failed'], 'the run is asked once, for all of its jobs');
  const taken = ci('unstarted-newer', true);
  assert.deepEqual([taken.state, taken.ended, taken.notRun], ['not answering', true, ['lint', 'build', 'deploy']]);
  assert.equal(calls().length, 1, 'a commit that a newer push took its place is not asked again');
  const red = ci('red', true);
  assert.deepEqual([red.state, red.failed.map((f) => f.jobs)], ['red', [['test (ubuntu)']]]);
  assert.equal(calls().length, 1, 'a red run asks for nothing again');
}));

test('GitHub CI: when GitHub refuses the ask, the script answers ended with its jobs under refused, and does not fail', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const log = path.join(e.base, 'gh-calls.txt');
  const r = ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: 'unstarted-refused', GH_LOG: log, MINIONS_PUSH_RERUN: '1', MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: new Date().toISOString() });
  assert.equal(r.code, 0, r.err);
  const answered = JSON.parse(r.out);
  assert.deepEqual([answered.state, answered.ended, answered.refused], ['not answering', true, ['lint', 'build', 'deploy']]);
  assert.deepEqual(fs.readFileSync(log, 'utf8').split('\n').filter(Boolean), ['run rerun 7 --failed'], 'the refused ask is the one call');
}));

test('GitHub CI: a run of the commit that its own list shows going, which the branch list does not show going, is answered ended with the run it read, so no CI run is said to have come', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const ci = (mode) => JSON.parse(ask(e, gh.path, 'GitHub CI.mjs', { GH_MODE: mode, MINIONS_PUSH_COMMIT: 'c0ffee1', MINIONS_PUSH_BRANCH: 'next', MINIONS_PUSH_AT: '2020-01-01T00:00:00.000Z' }).out);
  const read = { state: 'not answering', ended: true, runs: [{ id: 7, name: 'CI', conclusion: '', url: 'https://github.com/o/r/actions/runs/7' }] };
  assert.deepEqual(ci('lagging'), read, 'the branch list shows no run of the commit');
  assert.deepEqual(ci('raced'), read, 'the run ended between the two lists');
}));

test('GitHub pull request: the ready script reads the gates, the review threads not resolved and whether the forge lets the pull request be merged', withEnv({}, (e) => {
  const gh = fakeGh(e);
  const r = ask(e, gh.path, 'GitHub pull request.mjs', { MINIONS_PR_URL: 'https://github.com/o/r/pull/3' });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), { gates: 'red', remarks: ['https://github.com/o/r/pull/3#discussion_r1'], mergeable: true });
  const bad = ask(e, gh.path, 'GitHub pull request.mjs', { MINIONS_PR_URL: '' });
  assert.deepEqual([bad.code, bad.err], [1, 'the address of the pull request is not one this reads: none']);
}));

test('a board made in a repository whose remote is on GitHub gets the ready scripts as its settings', withEnv({}, (e) => {
  git(e.dir, 'remote', 'add', 'origin', 'git@github.com:o/r.git');
  const out = e.ok(['init', 'the goal', '--words', 'go']);
  assert.match(out, /ready scripts of this repository's host set: push\.ci, pr\.status/);
  assert.deepEqual(of(e, 'config').map((x) => [x.key, x.value]), [['push.ci', 'node "{templates}/GitHub CI.mjs"'], ['pr.status', 'node "{templates}/GitHub pull request.mjs"']]);
}));

test('a board made in a repository whose remote is on another host gets no ready script', withEnv({}, (e) => {
  git(e.dir, 'remote', 'add', 'origin', 'https://git.example.org/o/r.git');
  const out = e.ok(['init', 'the goal', '--words', 'go']);
  assert.doesNotMatch(out, /ready scripts/);
  assert.deepEqual(of(e, 'config'), []);
}));

test('push.ci: a board with no CI command pushes after each landing, follows no CI and shows no warning about a missing one', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  const said = await landCard(e, 'make it');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  assert.match(said, new RegExp(`${tip.slice(0, 7)} pushed to origin/next`));
  assert.equal(remote.at('next'), tip);
  await landCard(e, 'make more');
  const tip2 = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip2, 'nothing waits for a CI that the board names no command for');
  assert.deepEqual(of(e, 'ci'), []);
  const push = e.json(['health']).push;
  assert.equal(push.level, 'ok');
  assert.doesNotMatch(push.text, /CI/);
}));

test('push.ci: a board that names no command reads the CI of its pushes to GitHub with the ready script, so a red run files a defect', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  git(e.dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git');
  git(e.dir, 'config', `url.${path.join(e.base, 'remote.git')}.pushInsteadOf`, 'https://github.com/o/r.git');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.fixed.PATH = fakeGh(e).path;
  e.fixed.GH_MODE = 'green';
  e.ok(['_engine', '--once']);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'));
  e.fixed.GH_MODE = 'red';
  firstRed(e, undefined, () => {});
  await landCard(e, 'make it');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip);
  assert.ok(of(e, 'ci').some((c) => c.state === 'red' && c.commit === tip));
  assert.ok(e.json(['list', 'cards', '--all']).cards.some((c) => c.title === 'CI fails on next: test (ubuntu)'));
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI red, card \d+/);
}));

test('push.ci: the board\'s own command answers the CI of each push: red files a defect, passed is green, a run going holds the next push, ended does not, and a command that fails is shown as not followed', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  const answers = path.join(e.base, 'answers.json');
  const RUNNING = { state: 'not answering', ended: false, said: 'still going' };
  const answerFor = (key, obj) => {
    const all = JSON.parse(fs.readFileSync(answers, 'utf8'));
    all[key] = obj;
    fs.writeFileSync(answers, JSON.stringify(all));
  };
  fs.writeFileSync(answers, JSON.stringify({ default: RUNNING }));
  answerFor(git(e.dir, 'rev-parse', 'HEAD'), { state: 'not answering', ended: true });
  const reader = `import fs from 'node:fs';\nconst all = JSON.parse(fs.readFileSync(${JSON.stringify(answers)}, 'utf8'));\nprocess.stdout.write(JSON.stringify(all[process.env.MINIONS_PUSH_COMMIT] ?? all.default));\n`;
  e.ok(['set', 'push.ci', script(e, 'answer.mjs', reader), '--words', 'the CI comes from my script']);
  firstRed(e, undefined, (c) => answerFor(c, { state: 'red', failed: [{ name: 'CI', url: 'https://ci.example/runs/0', jobs: ['unit'], tests: ['the search box opens'], files: [] }] }));

  await landCard(e, 'make one');
  const tip1 = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip1);
  assert.deepEqual(of(e, 'ci').filter((c) => c.commit === tip1), [], 'a run that goes is waited for, and nothing is recorded');
  const held = await landCard(e, 'make two');
  const tip2 = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip1, 'the next push waits for the run going on the last push');
  assert.match(held, new RegExp(`waits for the CI run of ${tip1.slice(0, 7)} on origin/next to end`));

  answerFor(tip1, { state: 'red', failed: [{ name: 'CI', url: 'https://ci.example/runs/1', jobs: ['unit'], tests: ['the search box opens'], files: [] }] });
  const red = e.ok(['_engine', '--once']);
  assert.equal(remote.at('next'), tip2);
  assert.match(red, new RegExp(`CI of ${tip1.slice(0, 7)} on origin/next is red: filed card`));
  const failedRun = of(e, 'ci').find((c) => c.state === 'red' && c.commit === tip1);
  assert.equal(failedRun.commit, tip1);
  assert.deepEqual(failedRun.jobs, ['unit']);
  assert.ok(e.json(['list', 'cards', '--all']).cards.some((c) => c.title === 'CI fails on next: unit'));

  answerFor(tip2, { state: 'passed' });
  assert.match(e.ok(['_engine', '--once']), new RegExp(`CI of ${tip2.slice(0, 7)} on origin/next is green`));

  answerFor('default', { state: 'not answering', ended: true, said: 'cancelled' });
  await landCard(e, 'make three');
  const tip3 = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip3, 'a run that ended without a result does not hold the next push');
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI ended without a result: cancelled/);

  e.ok(['set', 'push.ci', script(e, 'broken.mjs', "process.stderr.write('the CI service is down\\n');\nprocess.exit(1);\n"), '--words', 'the CI comes from my broken script']);
  assert.match(e.ok(['_engine', '--once']), /not followed: the CI service is down/);
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI not followed: the CI service is down/);
  assert.equal(e.json(['health']).push.level, 'warn');
  assert.match(await landCard(e, 'make four'), /the CI cannot say whether the run of \w+ ended \(the CI service is down\)/);
}));

test('push.ci: a push that a newer push took its place is shown as ended without a result, holds nothing back and files no defect', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  git(e.dir, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git');
  git(e.dir, 'config', `url.${path.join(e.base, 'remote.git')}.pushInsteadOf`, 'https://github.com/o/r.git');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.fixed.PATH = fakeGh(e).path;
  e.fixed.GH_MODE = 'superseded';
  await landCard(e, 'make it');
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'));
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI ended without a result: a newer push took its place/);
  await landCard(e, 'make more');
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'the next push does not wait for a run that never started');
  assert.deepEqual(e.json(['list', 'cards', '--all']).cards.filter((c) => /^CI fails/.test(c.title)), []);
}));

test('push.ci: on a branch where GitHub never starts a run, the health line says no CI run came once the command has asked and none came, says it once, and holds no push', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  const answers = path.join(e.base, 'answers.json');
  fs.writeFileSync(answers, JSON.stringify({ default: { state: 'not answering', ended: true } }));
  const reader = `import fs from 'node:fs';\nconst all = JSON.parse(fs.readFileSync(${JSON.stringify(answers)}, 'utf8'));\nprocess.stdout.write(JSON.stringify(all[process.env.MINIONS_PUSH_COMMIT] ?? all.default));\n`;
  e.ok(['set', 'push.ci', script(e, 'answer.mjs', reader), '--words', 'the CI comes from my script']);
  await landCard(e, 'make it');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  const mine = () => of(e, 'ci').filter((c) => c.commit === tip);
  assert.equal(remote.at('next'), tip);
  assert.deepEqual(mine(), [], 'a new push may still get its run listed, so nothing is said before the window has passed');
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · CI not concluded yet$/);

  const said = passWindow(e);
  assert.match(said.join('\n'), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next: no CI run came`));
  assert.deepEqual(mine().map((c) => [c.state, c.none]), [['ended', true]]);
  const push = e.json(['health']).push;
  assert.equal(push.level, 'ok', 'nothing waits for it, so it is not a warning');
  assert.match(push.text, /pushed to origin\/next · no CI run came for that commit$/);
  assert.ok(e.json(['board']).feed.some((f) => f.text === `CI of ${tip.slice(0, 7)} on next: no CI run came`));
  assert.doesNotMatch(e.ok(['_engine', '--once']), /CI of/, 'said once');
  assert.equal(mine().length, 1);
  await landCard(e, 'make more');
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'nothing holds the next push back');
}));

test('push.ci: while a run may still come the health line keeps saying CI not concluded yet, and a run that follows reads as before', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  const answers = path.join(e.base, 'answers.json');
  const answerFor = (key, obj) => {
    const all = JSON.parse(fs.readFileSync(answers, 'utf8'));
    all[key] = obj;
    fs.writeFileSync(answers, JSON.stringify(all));
  };
  const base = git(e.dir, 'rev-parse', 'HEAD');
  fs.writeFileSync(answers, JSON.stringify({ default: { state: 'not answering', ended: false, said: 'the CI run of this commit is still going' }, [base]: { state: 'not answering', ended: true } }));
  const reader = `import fs from 'node:fs';\nconst all = JSON.parse(fs.readFileSync(${JSON.stringify(answers)}, 'utf8'));\nprocess.stdout.write(JSON.stringify(all[process.env.MINIONS_PUSH_COMMIT] ?? all.default));\n`;
  e.ok(['set', 'push.ci', script(e, 'answer.mjs', reader), '--words', 'the CI comes from my script']);
  await landCard(e, 'make it');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), tip);
  const mine = () => of(e, 'ci').filter((c) => c.commit === tip);
  assert.deepEqual(mine(), [], 'a run that may still come is recorded as nothing');
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · CI not concluded yet$/);

  answerFor(tip, { state: 'not answering', ended: true });
  assert.match(passWindow(e).join('\n'), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next: no CI run came`));
  assert.deepEqual(mine().map((c) => [c.state, c.none === true]), [['ended', true]]);
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · no CI run came for that commit$/);

  answerFor(tip, { state: 'not answering', ended: false, said: 'the CI run of this commit is still going' });
  assert.match(e.ok(['_engine', '--once']), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next runs: the CI run of this commit is still going`));
  assert.deepEqual(mine().map((c) => [c.state, c.first === true]), [['ended', false], ['going', true]]);
  assert.ok(e.json(['board']).feed.some((f) => f.text === `CI of ${tip.slice(0, 7)} on next runs`));
  const running = e.json(['health']).push;
  assert.equal(running.level, 'ok');
  assert.match(running.text, /pushed to origin\/next · CI not concluded yet$/, 'a run that follows reads as before until it ends');

  answerFor(tip, { state: 'passed' });
  assert.match(e.ok(['_engine', '--once']), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is green`));
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · CI green$/);
}));
