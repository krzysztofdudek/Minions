import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git } from '../board.mjs';
import { simulatedGitHub } from '../sim/github/world.mjs';

const WAIT_MS = 3 * 60 * 1000;
const RUN = { id: 7, name: 'CI', conclusion: 'cancelled', url: 'https://github.com/o/r/actions/runs/7' };
const TAKEN = 'a newer push took its place';

const ANSWERS = {
  none: { state: 'not answering', ended: true },
  blind: 'blind',
  'going here': { state: 'not answering', ended: false, said: 'still going', runs: [{ ...RUN, conclusion: '' }] },
  'going elsewhere': { state: 'not answering', ended: false, said: 'a run of the branch is still going' },
  'ended with a run': { state: 'not answering', ended: true, said: 'cancelled', runs: [RUN] },
  'ended without a run': { state: 'not answering', ended: true, said: TAKEN },
};

const reason = (said) => (said ? `: ${said}` : '');
const TEXT = {
  wait: () => 'CI not concluded yet',
  again: () => 'CI running again',
  blind: () => 'CI not followed: the service is down',
  noRun: (said) => `no CI run came for that commit${reason(said)}`,
  ended: (said) => `CI ended without a result${reason(said)}`,
};

function after({ seen, shows, said }, look) {
  const to = (shows2, said2 = null, seen2 = seen) => ({ seen: seen2, shows: shows2, said: said2 });
  const same = { seen, shows, said };
  if (look === 'blind') return to('blind');
  if (look === 'going elsewhere') return shows === 'blind' ? to('wait') : same;
  if (look === 'going here') {
    if (shows === 'ended') return to('again', null, true);
    if (seen && shows !== 'blind') return same;
    return to('wait', null, true);
  }
  if (look === 'ended with a run') return to('ended', 'cancelled', true);
  if (look === 'ended without a run') return to(seen ? 'ended' : 'noRun', TAKEN);
  if (seen) return shows === 'ended' ? same : to('ended');
  return shows === 'noRun' ? same : to('noRun');
}

function pushes(e) {
  const at = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', at);
  git(e.dir, 'remote', 'add', 'origin', at);
  e.board('the goal', ['--local']);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
}

const pushNext = (e) => {
  git(e.dir, 'commit', '--allow-empty', '-q', '-m', 'a change');
  return git(e.dir, 'rev-parse', 'HEAD');
};

for (const first of Object.keys(ANSWERS)) {
  test(`health after each of three looks that start with "${first}" says no CI run came until a run of the commit itself was seen`, withEnv({}, (e) => {
    pushes(e);
    const answer = path.join(e.base, 'answer.json');
    const answers = (commit, a) => fs.writeFileSync(answer, JSON.stringify({ [commit]: a }));
    const reader = `import fs from 'node:fs';\nconst a = JSON.parse(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'))[process.env.MINIONS_PUSH_COMMIT] ?? { state: 'passed' };\nif (a === 'blind') {\n  process.stderr.write('the service is down\\n');\n  process.exit(1);\n}\nprocess.stdout.write(JSON.stringify(a));\n`;
    e.ok(['set', 'push.ci', script(e, 'answer.mjs', reader), '--words', 'the CI comes from my script']);
    const health = () => e.json(['health']).push.text.split(' pushed to origin/next · ')[1];
    for (const second of Object.keys(ANSWERS)) {
      for (const third of Object.keys(ANSWERS)) {
        const order = [first, second, third];
        const tip = pushNext(e);
        answers(tip, { state: 'not answering', ended: false });
        e.round();
        assert.equal(health(), TEXT.wait(), order.join(', '));
        e.clock.shift(WAIT_MS);
        let state = { seen: false, shows: 'wait', said: null };
        order.forEach((look, i) => {
          answers(tip, ANSWERS[look]);
          e.round();
          state = after(state, look);
          assert.equal(health(), TEXT[state.shows](state.said), `after ${order.slice(0, i + 1).join(', ')}`);
        });
        const lines = e.state().record.filter((x) => x.do === 'ci' && x.commit === tip);
        if (!state.seen) assert.deepEqual(lines.filter((x) => (x.state === 'ended' && !x.none) || (x.state === 'going' && !x.unseen)), [], order.join(', '));
        answers(tip, { state: 'passed' });
        e.round();
        assert.equal(health(), 'CI green', order.join(', '));
      }
    }
  }));
}

test('after the third ask health names the jobs that never ran in the run that waits for a runner and in the run that was cancelled as a whole', withEnv({}, (e) => {
  pushes(e);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const gh = simulatedGitHub(path.join(e.base, 'fake-bin'), { runs: [], jobs: {} });
  const env = { PATH: [gh.dir, e.env().PATH].join(path.delimiter) };
  const tip = pushNext(e);
  e.round({ env });
  const run = (databaseId, name, conclusion) => ({ databaseId, name, workflowName: name, url: `https://github.com/o/r/actions/runs/${databaseId}`, headSha: tip, status: 'completed', conclusion });
  const job = (databaseId, name, conclusion) => ({ databaseId, name, conclusion, steps: [] });
  for (let i = 0; i < 4; i++) {
    gh.change((w) => {
      w.runs = [run(7, 'Deploy', 'failure'), run(8, 'Lint', 'cancelled')];
      w.jobs = { 7: [job(71, 'deploy', 'failure')], 8: [job(81, 'lint', 'cancelled')] };
    });
    e.round({ env });
  }
  assert.equal(gh.reruns().length, 3);
  assert.match(e.json(['health'], { env }).push.text, /CI ended without a result: waiting for a runner: deploy \(asked 3 times\); not run in a cancelled run: lint$/);
}));
