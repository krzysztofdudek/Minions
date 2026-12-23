import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, until, PATIENCE } from '../board.mjs';
import { setup, settle } from '../engine-kit.mjs';
import { card } from '../engine-tree-kit.mjs';
import { engineLoop } from '../../lib/engine.mjs';
import { fakeGh, fakeCi, bareRemote, firstRed } from '../push-kit.mjs';

async function landCard(e, title, env) {
  card(e, title, '[see] it works', ['--area', 'a']);
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, /dispatched/);
  await settle(e);
  return e.ok(['_engine', '--once'], { env });
}

const numbers = (e) => e.json(['list', 'batches']).batches.map((x) => Number(x.label.slice(1)));
const lands = (e) => numbers(e).filter((no) => e.json(['show', `B${no}`]).landed);
const ciTail = (x) => {
  if (x.state === 'ended') return x.none ? 'no CI run came' : `ended without a result: ${x.said}`;
  if (x.state !== 'going') return x.state;
  return `${x.unseen ? 'not concluded yet' : x.first ? 'runs' : 'runs again'}${x.asks && x.said ? `: ${x.said}` : ''}`;
};
const ciLine = (x) => `CI of ${x.commit.slice(0, 7)} on ${x.branch} ${ciTail(x)}`;
const ciRecord = (e, commit) => e.state().record.filter((x) => x.do === 'ci' && (!commit || x.commit === commit));
const ciSaid = (e, commit) => ciRecord(e, commit).map(ciLine);
const filedCard = (out) => {
  const no = out.match(/filed card (\d+)/)?.[1];
  assert.ok(no, out);
  return no;
};

test('push: a red CI run whose failing jobs an open defect already names is added to that defect, and only a job no open defect names files a new one', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 11, ['test (windows-latest, 20, 1/3)', 'test (windows-latest, 22, 1/3)'], []);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest, 20, 1/3\\), test \\(windows-latest, 22, 1/3\\)`));
  const held = filedCard(filedOut);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest, 22, 1/3)'], []);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card ${held} holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'a red run on jobs the open defect names files nothing');
  assert.match(e.json(['show', held]).why, /failed on jobs this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/12\)$/);

  await landCard(e, 'make third', ci.env);
  const third = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(third, 13, ['test (ubuntu-latest, 20, 1/3)'], []);
  const filed = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filed, new RegExp(`CI of ${third.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(ubuntu-latest, 20, 1/3\\)`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 2, 'a job no open defect names files a second one');
}));

test('push: a red CI run on another shard of a job an open defect names is added to that defect, and files nothing', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 21, ['test (windows-latest, 20, 1/3)'], []);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest, 20, 1/3\\)`));
  const held = filedCard(filedOut);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 22, ['test (windows-latest, 20, 2/3)', 'test (windows-latest, 20, 3/3)'], []);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card ${held} holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'shards of a job the open defect names file nothing');
  assert.match(e.json(['show', held]).why, /failed on jobs this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/22\)$/);
}));

test('push: two shards of one job that fail in one red run file one defect for that job, not one per shard', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 31, ['test (windows-latest, 20, 1/3)', 'test (windows-latest, 20, 2/3)', 'test (windows-latest, 20, 3/3)'], []);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest, 20, 1/3\\), test \\(windows-latest, 20, 2/3\\), test \\(windows-latest, 20, 3/3\\)`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'one defect for the job, not one per shard');
}));

test('push: once the defect of a job is done, a later failure of that job on any shard files a new defect', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 41, ['test (windows-latest, 20, 1/3)'], []);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, /filed card \d+: CI fails on next: test \(windows-latest, 20, 1\/3\)/);
  const held = filedCard(filedOut);
  e.ok(['accept', held, '--words', 'fix it']);
  e.ok(['done', held, '--note', 'fixed']);
  e.ok(['see', held, '--note', 'looked', '--by', 'tester']);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 42, ['test (windows-latest, 20, 2/3)'], []);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest, 20, 2/3\\)`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 2, 'a done defect of a job does not take a later failure of it');
}));

test('push: jobs that differ by more than the shard, another system, node version or test suite, file separate defects', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 51, ['test (windows-latest, 20, 1/3)'], []);
  e.ok(['_engine', '--once'], { env: ci.env });
  for (const [id, job] of [[52, 'test (macos-latest, 20, 1/3)'], [53, 'test (windows-latest, 22, 1/3)'], [54, 'lint (windows-latest, 20, 1/3)']]) {
    await landCard(e, `make ${id}`, ci.env);
    const commit = git(e.dir, 'rev-parse', 'HEAD');
    ci.red(commit, id, [job], []);
    const out = e.ok(['_engine', '--once'], { env: ci.env });
    assert.match(out, new RegExp(`CI of ${commit.slice(0, 7)} on origin/next is red: filed card \\d+: `));
    assert.ok(out.includes(`CI fails on next: ${job}`), out);
  }
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 4, 'a job that differs by its system, node version or suite is a job of its own');
}));

test('push: the first of two batches that land in one pass is on the branch before the landing check of the second starts', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  const groupChecked = path.join(e.base, 'group-checked');
  const started = path.join(e.base, 'second-check-started');
  const release = path.join(e.base, 'second-check-release');
  const hold = script(e, 'hold.mjs', `import fs from 'node:fs';
const both = fs.existsSync('work-B1.txt') && fs.existsSync('work-B2.txt');
if (!both) process.exit(0);
if (!fs.existsSync(${JSON.stringify(groupChecked)})) {
  fs.writeFileSync(${JSON.stringify(groupChecked)}, '');
  process.exit(1);
}
fs.writeFileSync(${JSON.stringify(started)}, '');
const patience = Date.now() + ${PATIENCE};
while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));
process.exit(fs.existsSync(${JSON.stringify(release)}) ? 0 : 1);
`);
  e.ok(['set', 'checks.hold.cmd', hold, '--words', 'hold the landing check']);
  e.ok(['set', 'land.check', 'hold', '--words', 'the landing check waits for the test']);
  e.ok(['set', 'land.auto', 'false', '--words', 'the worker only reports; the engine lands it']);
  card(e, 'make it', '[see] it works', ['--area', 'a']);
  card(e, 'make more', '[see] it works', ['--area', 'b']);
  e.ok(['_engine', '--once'], { env: gh.env });
  await settle(e);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['reported', 'reported']);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'land.auto', 'true', '--words', 'the engine lands it']);
  const ac = new AbortController();
  const savedPath = process.env.PATH;
  process.env.PATH = gh.env.PATH;
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    await until('the landing check of the second batch starts', () => fs.existsSync(started));
    assert.equal(lands(e).length, 1, 'the first batch has landed');
    assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'the first landing is on the branch before the second check starts');
    fs.writeFileSync(release, '');
    await until('the second landing is on the branch', () => lands(e).length === 2 && remote.at('next') === git(e.dir, 'rev-parse', 'HEAD'));
  } finally {
    fs.writeFileSync(release, '');
    ac.abort();
    await loop;
    process.env.PATH = savedPath;
  }
  await settle(e);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'the second landing is on the branch too');
}));

test('push: a hub that restarts right after a landing pushes that tip before the next landing check starts', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  e.ok(['set', 'push.branch', 'none', '--words', 'nothing is pushed before the restart']);
  await landCard(e, 'make it', gh.env);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const one = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), null);
  const started = path.join(e.base, 'check-started');
  const release = path.join(e.base, 'check-release');
  const hold = script(e, 'hold.mjs', `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(started)}, '');
const patience = Date.now() + ${PATIENCE};
while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));
process.exit(fs.existsSync(${JSON.stringify(release)}) ? 0 : 1);
`);
  e.ok(['set', 'checks.hold.cmd', hold, '--words', 'hold the landing check']);
  e.ok(['set', 'land.check', 'hold', '--words', 'the landing check waits for the test']);
  e.ok(['set', 'land.auto', 'false', '--words', 'the worker only reports; the engine lands it']);
  card(e, 'make more', '[see] it works', ['--area', 'b']);
  e.ok(['_engine', '--once'], { env: gh.env });
  await settle(e);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'land.auto', 'true', '--words', 'the engine lands it']);
  const ac = new AbortController();
  const savedPath = process.env.PATH;
  process.env.PATH = gh.env.PATH;
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    await until('the landing check of the second batch starts', () => fs.existsSync(started));
    assert.equal(remote.at('next'), one, 'the tip the earlier run landed is on the branch before the next check starts');
    fs.writeFileSync(release, '');
    await until('the second landing is on the branch', () => lands(e).length === 2 && remote.at('next') === git(e.dir, 'rev-parse', 'HEAD'));
  } finally {
    fs.writeFileSync(release, '');
    ac.abort();
    await loop;
    process.env.PATH = savedPath;
  }
  await settle(e);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'));
}));

test('push: a red CI run on a test that only a put-away defect names files a new defect, and the put-away defect stays put away', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['hub restarts on a new plugin']));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, /is red: filed card \d+: CI fails on next: test \(windows-latest\)/);
  const held = filedCard(filedOut);
  e.ok(['defer', held, '--why', 'the fault is gone: the last run is green', '--words', 'put it away']);
  await landCard(e, 'make more', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 12, ['test (ubuntu-latest)'], ['hub restarts on a new plugin']);
  const again = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(again, /is red: filed card \d+: CI fails on next: test \(ubuntu-latest\)/);
  assert.equal(e.json(['show', held]).column, 'parked');
  assert.equal(e.thing(filedCard(again)).column, 'ideas');
}));

test('push: a red CI run on a job that a defect awaiting its look names is added to that defect, and that defect is not closed by it', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['hub restarts on a new plugin']));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, /is red: filed card \d+: CI fails on next: test \(windows-latest\)/);
  const held = filedCard(filedOut);
  e.ok(['probe', held, 'test -f {dir}/work-B2.txt']);
  e.ok(['edit', held, '--class', 'routine', '--difficulty', 'mechanical', '--area', 'a', '--words', 'w']);
  e.ok(['accept', held, '--note', 'a fault in work the owner accepted']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), /B2 dispatched/);
  await settle(e);
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(e.json(['show', held]).column, 'checking');
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 12, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`is red: card ${held} holds it already`));
  assert.equal(e.json(['list', 'cards', '--all']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'a red run on a job the defect awaiting its look names files nothing');
  assert.equal(e.json(['show', held]).column, 'checking');
}));

test('push: a CI run that ends cancelled is shown as ended without a result, said once; a run that ends another way says so, and a run that passes later replaces it', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'cancelled');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const said = await landCard(e, 'make it', gh.env);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  const mine = () => ciSaid(e, tip).map((t) => t.slice(`CI of ${tip.slice(0, 7)} on next `.length));
  assert.match(said, new RegExp(`CI of ${tip.slice(0, 7)} on origin/next ended without a result: cancelled`));
  assert.deepEqual(mine(), ['ended without a result: cancelled']);
  const health = e.ok(['health']);
  assert.match(health, /push after landing: \w+ pushed to origin\/next · CI ended without a result: cancelled/);
  assert.doesNotMatch(health, /not concluded yet/);
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /CI of/, 'said once');
  assert.equal(mine().length, 1);
  gh.set('action_required');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next ended without a result: waiting for approval`));
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI ended without a result: waiting for approval/);
  assert.deepEqual(mine(), ['ended without a result: cancelled', 'ended without a result: waiting for approval']);
  gh.set('success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is green`));
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI green/);
  assert.equal(mine().at(-1), 'green');
}));

const NEVER_STARTED = (name) => ({ name, conclusion: 'cancelled', steps: [] });
const PASSED_JOB = (name) => ({ name, conclusion: 'success', steps: [{ name: 'Run tests', conclusion: 'success' }] });
const FAILED_JOB = (name) => ({ name, conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] });

test('push: a red CI run whose only failed jobs GitHub never started files no defect: GitHub is asked to run them again, and a run that passes later replaces it', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(tip, 11, 'failure', [NEVER_STARTED('test (macos-latest, 22, 2/2)'), NEVER_STARTED('test (macos-latest, 20, 1/2)'), PASSED_JOB('test (ubuntu-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next runs again: test \\(macos-latest, 22, 2/2\\), test \\(macos-latest, 20, 1/2\\) did not run: GitHub asked to run again \\(1 of 3\\)`));
  assert.equal(ci.reruns(), 1, 'the run is asked once, for all its jobs that never ran');
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 0, 'no defect is filed');
  assert.equal(ciSaid(e).length, 1);
  assert.match(ciSaid(e)[0], /on next runs again: test \(macos-latest, 22, 2\/2\)/);
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI running again/);
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: ci.env }), /CI of/, 'said once');
  assert.equal(ciSaid(e).length, 1);
  ci.run(tip, 12, 'success', [PASSED_JOB('test (macos-latest, 22, 2/2)'), PASSED_JOB('test (ubuntu-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is green`));
  assert.match(ciSaid(e).at(-1), /on next green$/);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 0);
}));

test('A test red then green in two concluded runs files no card; red in two runs in a row files one.', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  const TEST = 'hub restarts on a new plugin';
  const testCards = () => e.json(['list', 'cards', '--all']).cards.filter((c) => /^(CI fails|Test )/.test(c.title));
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const red1 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red1, 11, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red1.slice(0, 7)} on origin/next is red: no new card, as 1 test failed here for the first time \\(${TEST}\\)`));
  assert.deepEqual(testCards(), [], 'a single red result files no card');

  await landCard(e, 'make more', ci.env);
  const green = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(green, 12, 'success', [PASSED_JOB('test (windows-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${green.slice(0, 7)} on origin/next is green`));

  await landCard(e, 'make third', ci.env);
  const red2 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red2, 13, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), /is red: no new card, as 1 test failed here for the first time/);
  assert.deepEqual(testCards(), [], 'a red result after a green run files no card either');

  await landCard(e, 'make fourth', ci.env);
  const red3 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red3, 14, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red3.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest\\)`));
  assert.equal(testCards().length, 1, 'the second red run in a row files one card');

  await landCard(e, 'make fifth', ci.env);
  const red4 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red4, 15, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red4.slice(0, 7)} on origin/next is red: card \\d+ holds it already`));
  assert.equal(testCards().length, 1, 'a later red run of the same test files nothing more');
}));

test('A first red result of a test that only a put-away defect names waits after a green run, and the defect stays put away', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  const TEST = 'hub restarts on a new plugin';
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], [TEST]));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], [TEST]);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, /is red: filed card \d+: CI fails on next: test \(windows-latest\)/);
  const held = filedCard(filedOut);
  e.ok(['defer', held, '--why', 'the fault is gone: the last run is green', '--words', 'put it away']);

  await landCard(e, 'make more', ci.env);
  const green = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(green, 12, 'success', [PASSED_JOB('test (windows-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${green.slice(0, 7)} on origin/next is green`));

  await landCard(e, 'make third', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 13, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), /is red: no new card, as 1 test failed here for the first time/);
  assert.equal(e.json(['show', held]).column, 'parked');
  assert.equal(e.json(['list', 'cards', '--all']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'the first red result after a green run files no card, and the put-away defect is not reopened');
}));

test('A first red result of a test that a defect in Checking names, once the commit carries its fix, waits: it files no new defect', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  const TEST = 'hub restarts on a new plugin';
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], [TEST]));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], [TEST]);
  const filedOut = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(filedOut, /is red: filed card \d+: CI fails on next: test \(windows-latest\)/);
  const held = filedCard(filedOut);
  e.ok(['probe', held, 'test -f {dir}/work-B2.txt']);
  e.ok(['edit', held, '--class', 'routine', '--difficulty', 'mechanical', '--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['accept', held, '--note', 'a fault in work the owner accepted']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), /B2 dispatched/);
  await settle(e);
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(e.json(['show', held]).column, 'checking', 'SETUP: the defect waits in Checking, with its fix landed');

  await landCard(e, 'make more', ci.env);
  const green = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(green, 12, 'success', [PASSED_JOB('test (windows-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${green.slice(0, 7)} on origin/next is green`));

  await landCard(e, 'make third', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 13, ['test (ubuntu-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), /is red: no new card, as 1 test failed here for the first time/);
  assert.equal(e.json(['list', 'cards', '--all']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'the first red result files no new defect');
  assert.equal(e.json(['show', held]).column, 'checking', 'the defect in Checking stays in Checking');
}));

test('A red run of a test that an open card holds is recorded against that card after a green run, and files nothing', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  const TEST = 'hub restarts on a new plugin';
  const testCards = () => e.json(['list', 'cards', '--all']).cards.filter((c) => /^(CI fails|Test )/.test(c.title));
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const red1 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red1, 11, ['test (windows-latest)'], [TEST]);
  e.ok(['_engine', '--once'], { env: ci.env });
  await landCard(e, 'make more', ci.env);
  const red2 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red2, 12, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red2.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest\\)`));
  assert.equal(testCards().length, 1);

  await landCard(e, 'make third', ci.env);
  const green = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(green, 13, 'success', [PASSED_JOB('test (windows-latest)')]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${green.slice(0, 7)} on origin/next is green`));

  await landCard(e, 'make fourth', ci.env);
  const red3 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red3, 14, ['test (windows-latest)'], [TEST]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red3.slice(0, 7)} on origin/next is red: card \\d+ holds it already`));
  assert.ok(ciRecord(e, red3).find((x) => x.state === 'red')?.card, 'the red run is recorded against the card that holds its test');
  assert.equal(testCards().length, 1, 'a red run of a test that a card holds files nothing');
}));

test('A red run whose failing job an open defect already names is recorded against that defect after a green run, even when its test is new', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  const JOB = 'test (windows-latest)';
  const testCards = () => e.json(['list', 'cards', '--all']).cards.filter((c) => /^(CI fails|Test )/.test(c.title));
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', ci.env);
  const red1 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red1, 11, [JOB], []);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red1.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest\\)`));

  await landCard(e, 'make more', ci.env);
  const green = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(green, 12, 'success', [PASSED_JOB(JOB)]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${green.slice(0, 7)} on origin/next is green`));

  await landCard(e, 'make third', ci.env);
  const red2 = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(red2, 13, [JOB], ['hub restarts on a new plugin']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${red2.slice(0, 7)} on origin/next is red: card \\d+ holds it already`));
  assert.ok(ciRecord(e, red2).find((x) => x.state === 'red')?.card, 'the red run is recorded against the defect that names its job');
  assert.equal(testCards().length, 1, 'a new test under a job that a defect names files nothing');
}));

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
  const out = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(out, new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next: test \\(windows-latest\\)`));
  const filed = e.json(['show', filedCard(out)]);
  assert.equal(filed.kind, 'defect');
  assert.match(filed.why, /failing jobs: test \(windows-latest\)\. 1 failing test no requirement names: landing keeps the tip/);
  assert.doesNotMatch(filed.why, /macos/, 'a job GitHub never started is not named as failing');
  assert.deepEqual(ciRecord(e).at(-1).jobs, ['test (windows-latest)']);
}));
