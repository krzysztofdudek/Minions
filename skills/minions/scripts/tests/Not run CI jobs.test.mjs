import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { fakeCi, bareRemote, landCard } from './push-kit.mjs';

const NOT_RUN = (name) => ({ name, conclusion: 'failure', steps: [] });
const PASSED_JOB = (name) => ({ name, conclusion: 'success', steps: [{ name: 'Run tests', conclusion: 'success' }] });
const FAILED_JOB = (name) => ({ name, conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] });

function board(e) {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  return ci;
}

const defectCards = (e) => e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length;

test('Not run CI jobs: a job GitHub gave no runner is asked to run again, three times for a commit, and after the third its wait for a runner is shown', withEnv({}, async (e) => {
  const ci = board(e);
  await landCard(e, 'make it', ci.env);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  const at = tip.slice(0, 7);
  const finished = (id) => ci.run(tip, id, 'failure', [NOT_RUN('deploy (linux)'), PASSED_JOB('test (ubuntu-latest)')]);
  const pass = () => e.ok(['_engine', '--once'], { env: ci.env });
  finished(11);
  assert.match(pass(), new RegExp(`CI of ${at} on origin/next runs again: deploy \\(linux\\) did not run: GitHub asked to run again \\(1 of 3\\)`));
  assert.equal(ci.reruns(), 1);
  assert.doesNotMatch(pass(), /CI of/, 'the run that GitHub started again is waited for, and nothing is said meanwhile');
  assert.equal(ci.reruns(), 1, 'a run that goes is not asked again');
  finished(12);
  assert.match(pass(), /runs again: deploy \(linux\) did not run: GitHub asked to run again \(2 of 3\)/);
  finished(13);
  assert.match(pass(), /runs again: deploy \(linux\) did not run: GitHub asked to run again \(3 of 3\)/);
  finished(14);
  assert.match(pass(), new RegExp(`CI of ${at} on origin/next ended without a result: waiting for a runner: deploy \\(linux\\) \\(asked 3 times\\)`));
  assert.equal(ci.reruns(), 3, 'there is no fourth ask');
  assert.doesNotMatch(pass(), /CI of/, 'said once');
  assert.deepEqual(of(e, 'ci').map((c) => [c.state, c.asks ?? null]), [['going', 1], ['going', 2], ['going', 3], ['ended', null]]);
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI ended without a result: waiting for a runner: deploy \(linux\) \(asked 3 times\)/);
  assert.equal(defectCards(e), 0, 'no defect is filed');
  const no = String(e.json(['list', 'cards']).cards.find((c) => c.title === 'make it').no);
  assert.equal(e.json(['show', no]).column, 'done', 'the landed card is not held');
}));

test('Not run CI jobs: a run that also has a red job files its defect for that job alone, and asks GitHub to run nothing again', withEnv({}, async (e) => {
  const ci = board(e);
  await landCard(e, 'make it', ci.env);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(tip, 11, 'failure', [NOT_RUN('deploy (linux)'), FAILED_JOB('test (ubuntu-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(ubuntu-latest\\)`));
  assert.equal(ci.reruns(), 0);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => c.title === 'CI fails on next: test (ubuntu-latest)').length, 1);
}));
