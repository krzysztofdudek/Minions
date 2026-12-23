import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT } from '../../helpers.mjs';
import { simulatedGitHub } from '../../sim/github/world.mjs';
import { eachCase } from '../../Cases kit.mjs';

const TEMPLATES = path.resolve(path.dirname(SCRIPT), 'templates');
const RUN_FIELDS = 'databaseId,name,workflowName,status,conclusion,url';
const BRANCH_FIELDS = 'databaseId,headSha,status,createdAt';
const PR_FIELDS = 'state,mergeStateStatus,statusCheckRollup';
const THREADS = 'query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { isResolved comments(first: 1) { nodes { url } } } } } } }';
const LOG_LINE = /^[^\t]*\t[^\t]*\t(?:\uFEFF)?\d{4}-\d\d-\d\dT[\d:.]+Z( |$)/;
const STATUSES = ['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending'];

const keys = (record, fields) => assert.deepEqual(Object.keys(record).sort(), fields.split(',').sort());
const types = (record, wanted) => {
  for (const [name, type] of Object.entries(wanted)) assert.equal(typeof record[name], type, `${name} of ${JSON.stringify(record)}`);
};

// the gh is the one found on the PATH of env, so one question is put to both sides
function side(env, cwd) {
  const spawn = (cmd, args, more) => spawnSync(cmd, args, { encoding: 'utf8', cwd, env: { ...env, ...more }, timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  const gh = (...args) => {
    assert.ok(['run list', 'run view', 'pr list', 'pr view', 'api graphql'].includes(args.slice(0, 2).join(' ')), `the contract only reads: gh ${args.join(' ')}`);
    const r = process.platform === 'win32' ? spawn(env.ComSpec ?? 'cmd.exe', ['/d', '/c', 'gh', ...args]) : spawn('gh', args);
    assert.equal(r.status, 0, `gh ${args.join(' ')}: ${r.stderr || r.error?.message}`);
    return r.stdout;
  };
  return {
    gh,
    json: (...args) => JSON.parse(gh(...args)),
    template(file, more) {
      const r = spawn(process.execPath, [path.join(TEMPLATES, file)], more);
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    },
  };
}

const QUESTIONS = [
  {
    name: 'the runs of a commit and of its branch',
    needs: 'finished',
    check(gh, { finished }) {
      const own = gh.json('run', 'list', '--commit', finished.headSha, '--json', RUN_FIELDS, '--limit', '50');
      assert.ok(own.length > 0, 'the commit has its runs');
      for (const run of own) {
        keys(run, RUN_FIELDS);
        types(run, { databaseId: 'number', name: 'string', workflowName: 'string', status: 'string', conclusion: 'string', url: 'string' });
        assert.ok(STATUSES.includes(run.status), run.status);
      }
      const branch = gh.json('run', 'list', '--branch', finished.headBranch, '--json', BRANCH_FIELDS, '--limit', '20');
      assert.ok(branch.length > 0, 'the branch has its runs');
      for (const run of branch) {
        keys(run, BRANCH_FIELDS);
        assert.match(run.headSha, /^[0-9a-f]{40}$/);
        assert.ok(STATUSES.includes(run.status), run.status);
        assert.ok(Number.isFinite(Date.parse(run.createdAt)), run.createdAt);
      }
      const answered = gh.template('GitHub CI.mjs', { MINIONS_PUSH_COMMIT: finished.headSha, MINIONS_PUSH_BRANCH: finished.headBranch, MINIONS_PUSH_AT: new Date().toISOString(), MINIONS_PUSH_RERUN: '' });
      assert.ok(['passed', 'red', 'not answering'].includes(answered.state), answered.state);
    },
  },
  {
    name: 'the jobs of a run',
    needs: 'failed',
    check(gh, { failed }) {
      const { jobs } = gh.json('run', 'view', String(failed), '--json', 'jobs');
      assert.ok(jobs.some((j) => j.conclusion === 'failure'), 'a failed run has a failed job');
      for (const job of jobs) {
        types(job, { databaseId: 'number', name: 'string', conclusion: 'string' });
        assert.ok(Array.isArray(job.steps), `the steps of ${job.name}`);
      }
    },
  },
  {
    name: 'the log of a failed job',
    needs: 'failed',
    check(gh, { failed }) {
      const lines = gh.gh('run', 'view', String(failed), '--log-failed').split(/\r?\n/).filter(Boolean);
      assert.ok(lines.length > 0, 'a failed run has a log');
      assert.match(lines[0], LOG_LINE);
      assert.match(lines.at(-1), LOG_LINE);
    },
  },
  {
    name: 'the state of a pull request',
    needs: 'pullRequest',
    check(gh, { pullRequest }) {
      const view = gh.json('pr', 'view', pullRequest, '--json', PR_FIELDS);
      keys(view, PR_FIELDS);
      assert.ok(['OPEN', 'CLOSED', 'MERGED'].includes(view.state), view.state);
      assert.match(view.mergeStateStatus, /^[A-Z_]+$/);
      for (const c of view.statusCheckRollup) {
        if (c.__typename === 'StatusContext') types(c, { state: 'string' });
        else {
          assert.equal(c.__typename, 'CheckRun');
          types(c, { status: 'string', conclusion: 'string' });
        }
      }
      const [, owner, name, number] = /\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(pullRequest);
      const { reviewThreads } = gh.json('api', 'graphql', '-f', `query=${THREADS}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${number}`).data.repository.pullRequest;
      types(reviewThreads.pageInfo, { hasNextPage: 'boolean' });
      for (const thread of reviewThreads.nodes) {
        types(thread, { isResolved: 'boolean' });
        types(thread.comments.nodes[0], { url: 'string' });
      }
      const answered = gh.template('GitHub pull request.mjs', { MINIONS_PR_URL: pullRequest });
      assert.ok(['green', 'red', 'pending'].includes(answered.gates), answered.gates);
      types(answered, { mergeable: 'boolean' });
      assert.ok(Array.isArray(answered.remarks));
    },
  },
];

const SHA = 'a'.repeat(40);
const ADDRESS = 'https://github.example/o/r/pull/3';
const SUBJECTS = { finished: { headSha: SHA, headBranch: 'main' }, failed: 8, pullRequest: ADDRESS };

function world() {
  const run = (databaseId, conclusion) => ({ databaseId, name: 'ci', workflowName: 'CI', headSha: SHA, headBranch: 'main', status: 'completed', conclusion, createdAt: '2026-01-01T00:00:00Z', url: `https://github.example/o/r/actions/runs/${databaseId}` });
  return {
    runs: [run(8, 'failure'), run(7, 'success')],
    jobs: { 8: [{ databaseId: 81, name: 'test', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }] },
    logs: { 8: 'test\tRun tests\t2026-01-01T00:00:01.0000000Z not ok 1 - a test\n' },
    pullRequests: {
      [ADDRESS]: { state: 'OPEN', mergeStateStatus: 'CLEAN', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }], threads: [{ isResolved: false, url: `${ADDRESS}#discussion_r1` }] },
    },
  };
}

function simulated(t, edit = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simulated-github-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = world();
  edit(state);
  const gh = simulatedGitHub(dir, state);
  return side({ ...process.env, PATH: [gh.dir, process.env.PATH].join(path.delimiter) });
}

for (const question of QUESTIONS) {
  test(`the simulated GitHub answers ${question.name}`, (t) => question.check(simulated(t), SUBJECTS));
}

const FAULTS = {
  'the runs of a commit and of its branch': (w) => { for (const run of w.runs) delete run.conclusion; },
  'the jobs of a run': (w) => { for (const job of w.jobs[8]) delete job.steps; },
  'the log of a failed job': (w) => { w.logs[8] = 'not ok 1 - a test\n'; },
  'the state of a pull request': (w) => { delete w.pullRequests[ADDRESS].mergeStateStatus; },
};

for (const question of QUESTIONS) {
  test(`a fault planted in the simulated GitHub is caught by the question about ${question.name}`, (t) => {
    assert.throws(() => question.check(simulated(t, FAULTS[question.name]), SUBJECTS), assert.AssertionError);
  });
}

// the real side only reads, and only where the job that runs it asks: the last finished runs of this repository, a failed one and a pull request
function subjectsOnGitHub(gh) {
  const finished = gh.json('run', 'list', '--status', 'completed', '--limit', '20', '--json', 'headSha,headBranch,event').find((r) => r.event === 'push');
  const failures = gh.json('run', 'list', '--status', 'failure', '--limit', '10', '--json', 'databaseId');
  const failed = failures.find((r) => gh.json('run', 'view', String(r.databaseId), '--json', 'jobs').jobs.some((j) => j.conclusion === 'failure' && j.steps.length))?.databaseId;
  const [pullRequest] = gh.json('pr', 'list', '--state', 'all', '--limit', '1', '--json', 'url');
  return { finished, failed, pullRequest: pullRequest?.url };
}

test('the real GitHub answers each question as the simulated one does', async (t) => {
  if (process.env.MINIONS_REAL_GITHUB !== '1') return t.skip('did not run: the real side asks GitHub only where MINIONS_REAL_GITHUB is 1, as in its CI job');
  const gh = side({ ...process.env }, path.dirname(SCRIPT));
  let subjects;
  try {
    subjects = subjectsOnGitHub(gh);
  } catch (e) {
    return t.skip(`did not run: gh is absent or has no access (${String(e.message).split('\n')[0]})`);
  }
  const asked = QUESTIONS.filter((question) => subjects[question.needs]);
  for (const question of QUESTIONS) if (!asked.includes(question)) t.diagnostic(`${question.name} did not run: this repository shows nothing to ask about (${question.needs})`);
  if (!asked.length) return t.skip('did not run: this repository shows nothing to ask about');
  await eachCase(asked.map((question) => [question.name, question]), (question) => question.check(gh, subjects));
});
