import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { fakeCi, bareRemote, landCard, firstRed } from './push-kit.mjs';

const NEVER_STARTED = (name) => ({ name, conclusion: 'cancelled', steps: [] });
const PASSED_JOB = (name) => ({ name, conclusion: 'success', steps: [{ name: 'Run tests', conclusion: 'success' }] });
const FAILED_JOB = (name) => ({ name, conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] });

test('push: a red CI run where GitHub never started one job and another job failed files a defect that names only the failed job', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.run(c, 90, 'failure', [NEVER_STARTED('test (macos-latest, 22, 2/2)'), PASSED_JOB('test (ubuntu-latest)'), FAILED_JOB('test (windows-latest)')], ['landing keeps the tip']));
  await landCard(e, 'make it', ci.env);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(tip, 11, 'failure', [NEVER_STARTED('test (macos-latest, 22, 2/2)'), PASSED_JOB('test (ubuntu-latest)'), FAILED_JOB('test (windows-latest)')], ['landing keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is red: filed card 2: CI fails on next: test \\(windows-latest\\)`));
  const card = e.json(['show', '2']);
  assert.equal(card.kind, 'defect');
  assert.match(card.why, /failing jobs: test \(windows-latest\)\. 1 failing test no requirement names: landing keeps the tip/);
  assert.doesNotMatch(card.why, /macos/, 'a job GitHub never started is not named as failing');
  assert.deepEqual(of(e, 'ci').at(-1).jobs, ['test (windows-latest)']);
}));
