import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { fakeCi, bareRemote, landCard } from './push-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { followCi, pushHealth, pushesWait } from '../lib/pushes.mjs';

const TEST = 'hub restarts on a new plugin';
const NOT_RUN = { name: 'deploy (linux)', conclusion: 'failure', steps: [] };
const PASSED_JOB = { name: 'test (ubuntu-latest)', conclusion: 'success', steps: [{ name: 'Run tests', conclusion: 'success' }] };

const asking = (e, env) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: { ...e.env(), ...env }, stdin: () => '', command: 'test' });

// the board as it stands, with every past entry and run thrown away
function forgetful(e, env) {
  const ctx = asking(e, env);
  const whole = ctx.board.bind(ctx);
  ctx.board = () => {
    const b = whole();
    b.events.length = 0;
    b.runs.clear();
    for (const index of Object.values(b.runIdx)) index.clear();
    return b;
  };
  return ctx;
}

const answers = (b, ctx) => ({ health: pushHealth(b, 'm', ctx.repoDir(null, { quiet: true })), waits: pushesWait(ctx, null) });

test('With nothing but the present state, the tool tells what is pushed and what waits for CI, files a defect only for a result red in two concluded runs in a row, and asks again for a job that never ran at most three times.', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const defects = () => e.json(['list', 'cards', '--all']).cards.filter((c) => /^(CI fails|Test )/.test(c.title)).length;

  await landCard(e, 'make it', ci.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(one, 11, ['test (windows-latest)'], [TEST]);
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(defects(), 0);
  await landCard(e, 'make more', ci.env);
  const two = git(e.dir, 'rev-parse', 'HEAD');
  ci.going(two, 12);

  const full = asking(e, ci.env);
  const before = answers(full.board(), full);
  assert.match(before.health.text, new RegExp(`${two.slice(0, 7)} pushed to origin/next · CI not concluded yet`));
  const bare = forgetful(e, ci.env);
  assert.deepEqual(answers(bare.board(), bare), before);

  ci.red(two, 13, ['test (windows-latest)'], [TEST]);
  assert.match(followCi(forgetful(e, ci.env), null), /is red: filed card \d+/);
  assert.equal(defects(), 1);

  await landCard(e, 'make third', ci.env);
  const three = git(e.dir, 'rev-parse', 'HEAD');
  for (let i = 0; i < 3; i++) {
    ci.run(three, 20 + i, 'failure', [NOT_RUN, PASSED_JOB]);
    e.ok(['_engine', '--once'], { env: ci.env });
  }
  assert.deepEqual(of(e, 'ci').filter((c) => c.commit === three).map((c) => c.asks), [1, 2, 3]);
  ci.run(three, 30, 'failure', [NOT_RUN, PASSED_JOB]);
  // a fresh process asks at once: the minute between two asks of a commit is this process's own
  assert.match(followCi(forgetful(e, ci.env), null), /waiting for a runner: deploy \(linux\) \(asked 3 times\)/);
  assert.equal(ci.reruns(), 3);
}));
