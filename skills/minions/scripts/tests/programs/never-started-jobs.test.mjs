import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, commitFile } from '../board.mjs';
import { simulatedGitHub } from '../sim/github/world.mjs';

const RUN = { databaseId: 7, name: 'ci', workflowName: 'CI', url: 'https://github.com/o/r/actions/runs/7' };
const JOB = (id, name, conclusion, steps = []) => ({ databaseId: id, name, conclusion, steps });
const RAN = [{ name: 'Run tests', conclusion: 'success' }];

const bare = (e) => {
  const at = path.join(e.base, 'remote.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, at);
  git(e.dir, 'remote', 'add', 'origin', at);
  git(e.dir, 'fetch', '-q', 'origin');
};
const onPath = (e, gh) => ({ PATH: [gh.dir, e.env().PATH].join(path.delimiter) });

test('a run cancelled as a whole is asked for no job again, and its jobs that never ran are named', withEnv({}, (e) => {
  bare(e);
  e.board('the goal', ['--local']);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const gh = simulatedGitHub(path.join(e.base, 'fake-bin'), { runs: [], jobs: {} });
  const env = onPath(e, gh);
  commitFile(e.dir, 'a.txt', 'a\n', 'a change');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  e.round({ env });
  gh.change((w) => {
    w.runs = [{ ...RUN, headSha: tip, status: 'completed', conclusion: 'cancelled' }];
    w.jobs[7] = [JOB(71, 'deploy (linux)', 'cancelled'), JOB(72, 'lint', 'success', RAN)];
  });
  assert.match(e.round({ env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next ended without a result: not run: deploy \\(linux\\), cancelled`));
  assert.deepEqual(gh.reruns(), []);
  assert.match(e.ok(['health'], { env }), /CI ended without a result: not run: deploy \(linux\), cancelled/);
}));

test('a pull request whose only check without a pass belongs to a job that never started is not red, and no agent is started to mend it', withEnv({}, (e) => {
  bare(e);
  e.board('the goal', ['--local', ...e.passing()]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  const card = e.card('a page', '[run] green', ['--tag', 'feature:work', '--area', 'pages', '--words', 'w']);
  const wt = e.ok(['dispatch', String(card)]).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'the page\n', 'the page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const url = 'https://github.com/o/r/pull/3';
  e.ok(['pr', 'B1', url]);
  const check = (job, conclusion) => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion, detailsUrl: `https://github.com/o/r/actions/runs/7/job/${job}` });
  const gh = simulatedGitHub(path.join(e.base, 'fake-bin'), {
    jobs: { 7: [JOB(71, 'deploy', 'cancelled'), JOB(72, 'test', 'success', RAN)] },
    pullRequests: { [url]: { state: 'OPEN', mergeStateStatus: 'UNSTABLE', statusCheckRollup: [check(71, 'CANCELLED'), check(72, 'SUCCESS')], threads: [] } },
  });
  const env = onPath(e, gh);
  e.ok(['set', 'pr.status', 'node "{templates}/GitHub pull request.mjs"', '--words', 'ask the forge']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', '')} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.doesNotMatch(e.round({ env }), /visit/);
  assert.deepEqual(e.json(['show', 'B1']).looks.map((x) => x.gates), ['pending']);
  assert.deepEqual(e.json(['list', 'agents']).agents.filter((a) => a.role === 'visit'), []);
}));
