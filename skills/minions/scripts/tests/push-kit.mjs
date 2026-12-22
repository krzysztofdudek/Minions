import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './helpers.mjs';
import { settle, of } from './engine-kit.mjs';
import { simulatedGitHub } from './sim/github/world.mjs';

const RUN = { databaseId: 7, name: 'ci', workflowName: 'CI', url: 'https://github.com/o/r/actions/runs/7' };

const listed = (state) => (state === 'none' ? [] : [{ ...RUN, status: state === 'pending' ? 'in_progress' : 'completed', conclusion: state === 'pending' ? '' : state }]);

const failedStep = (name, conclusion) => ({ name, conclusion, steps: [{ name: 'Run tests', conclusion }] });

const onPath = (e, gh) => ({ PATH: [gh.dir, e.env().PATH].join(path.delimiter) });

const listCalls = (gh, start) => gh.calls().filter((l) => l.startsWith(start)).length;

// every commit has the one run the state names, and the list of the whole branch, which holds the next push while one goes, is empty: push-groups.test.mjs lists those
export function fakeGh(e, state) {
  const line = (said) => `test (windows-latest)\tRun tests\t2026-12-06T10:00:00.1234567Z ${said}\n`;
  const gh = simulatedGitHub(path.join(e.base, 'fake-bin'), {
    ofCommit: { '*': listed(state) },
    jobs: { 7: [failedStep('test (windows-latest)', 'failure'), failedStep('test (ubuntu-latest)', 'success')] },
    logs: { 7: line('✖ landing keeps the tip (12.3ms)') + line('not ok 3 - hub restarts on a new plugin') + line('✖ failing tests:') },
  });
  const set = (commit, s) => gh.change((w) => { w.ofCommit[commit] = listed(s); });
  return {
    env: onPath(e, gh),
    set: (s) => set('*', s),
    setFor: set,
    lists: () => listCalls(gh, 'run list'),
  };
}

export function fakeCi(e) {
  const gh = simulatedGitHub(path.join(e.base, 'fake-bin'), { runs: [], ofBranch: 'going', jobs: {}, logs: {} });
  const answer = (commit, id, status, conclusion) => gh.change((w) => {
    w.runs = [...w.runs.filter((r) => r.headSha !== commit), { ...RUN, databaseId: id, headSha: commit, status, conclusion, url: `https://github.com/o/r/actions/runs/${id}` }];
  });
  const run = (commit, id, conclusion, jobs, tests = []) => {
    answer(commit, id, 'completed', conclusion);
    gh.change((w) => {
      w.jobs[id] = jobs.map((j, i) => ({ databaseId: id * 100 + i, ...j }));
      w.logs[id] = tests.map((t) => `not ok 1 - ${t}\n`).join('');
    });
  };
  return {
    env: onPath(e, gh),
    run,
    going: (commit, id) => answer(commit, id, 'in_progress', ''),
    calls: () => gh.calls().length,
    refuseReruns: (on) => gh.change((w) => { w.refuseRerun = on; }),
    reruns: () => listCalls(gh, 'run rerun'),
    red(commit, id, jobs, tests) {
      run(commit, id, 'failure', jobs.map((name) => failedStep(name, 'failure')), tests);
    },
  };
}

export function bareRemote(e) {
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  git(e.dir, 'remote', 'add', 'origin', bare);
  return { at: (branch) => { try { return git(bare, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`); } catch { return null; } } };
}

// an empty commit on the target, answered red and read before the test's own commits: a red result of a test files no card on its first run,
// so the red run the test means after it is the second one in a row, and a card is filed as before; no card and no batch is made for it
export function firstRed(e, env, answer) {
  git(e.dir, 'commit', '--allow-empty', '-q', '-m', 'an empty commit for the first red run');
  const commit = git(e.dir, 'rev-parse', 'HEAD');
  answer(commit);
  const read = () => of(e, 'ci').some((c) => c.commit === commit && c.state === 'red');
  for (let i = 0; i < 3 && !read(); i++) e.ok(['_engine', '--once'], { env });
  assert.ok(read(), 'the first red run is read');
  return commit;
}

export async function landCard(e, title, env) {
  e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', 'a', '--words', 'w']);
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, /dispatched/);
  await settle(e);
  return e.ok(['_engine', '--once'], { env });
}
