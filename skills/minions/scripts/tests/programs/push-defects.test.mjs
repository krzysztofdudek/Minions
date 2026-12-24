import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, until, PATIENCE } from '../board.mjs';
import { setup, settle } from '../engine-kit.mjs';
import { card } from '../engine-tree-kit.mjs';
import { engineLoop } from '../../lib/engine.mjs';
import { forgetProcessCaches } from '../../lib/util.mjs';
import { fakeGh, fakeCi, bareRemote, firstRed } from '../push-kit.mjs';

async function landCard(e, title, env) {
  const no = card(e, title, '[see] it works', ['--area', 'a']);
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, /dispatched/);
  await settle(e);
  e.ok(['_engine', '--once'], { env });
  return no;
}

const numbers = (e) => e.json(['list', 'batches']).batches.map((x) => Number(x.label.slice(1))).sort((a, b) => a - b);
const lands = (e) => numbers(e).map((no) => e.json(['show', `B${no}`]).landed).filter(Boolean).sort((a, b) => a.n - b.n);
const reds = (record) => record.filter((x) => x.do === 'ci' && x.state === 'red');
const redLine = (x) => `CI of ${x.commit.slice(0, 7)} on ${x.branch} ${x.state}`;

test('push: a run that ends red while a landing check runs is read then, and its defect is filed before that check ends', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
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
  card(e, 'make more', 'it works', ['--area', 'a']);
  e.ok(['_engine', '--once'], { env: gh.env });
  await settle(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'the engine lands it']);
  const ac = new AbortController();
  const savedPath = process.env.PATH;
  process.env.PATH = gh.env.PATH;
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    await until('the landing check runs', () => fs.existsSync(started));
    gh.set('failure');
    // a commit is asked of GitHub at most once a minute of real time, a limit of the account that this fake does not have
    forgetProcessCaches();
    await until('the red run is filed while the check runs', () => reds(e.state().record).length > 0);
    assert.equal(reds(e.state().record).map(redLine)[0], `CI of ${one.slice(0, 7)} on next red`);
    assert.equal(lands(e).length, 1, 'the second landing has not ended yet');
    fs.writeFileSync(release, '');
    await until('the second landing ends', () => lands(e).length === 2);
    // the acts are written down a moment after the board holds them
    await until('the second landing is written down', () => e.state().record.filter((x) => x.do === 'batch.land').length === 2);
    const told = e.state().record;
    assert.ok(told.indexOf(reds(told)[0]) < told.indexOf(told.filter((x) => x.do === 'batch.land')[1]), 'the defect was filed before the check ended');
  } finally {
    ac.abort();
    await loop;
    process.env.PATH = savedPath;
  }
  await settle(e);
}));

test('push: a red CI run whose failing tests an open defect already names is added to that defect, and only a job no open defect names files a new one', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']));
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 11, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']);
  const said = e.ok(['_engine', '--once'], { env: ci.env });
  const held = Number(said.match(new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card (\\d+): CI fails on next: test \\(windows-latest\\)`))?.[1]);
  assert.ok(held, said);
  const redOn = (commit) => reds(e.state().record).find((x) => x.commit === commit);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest)', 'test (ubuntu-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card ${held} holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'the same failing tests file one defect');
  assert.match(e.thing(held).why, /failed on tests this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/12\)$/);
  const one = redOn(first).card;
  assert.ok(one, 'the first red run names its defect');
  assert.equal(redOn(second).card, one, 'the second red run is recorded against that defect');

  await landCard(e, 'make third', ci.env);
  const third = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(third, 13, ['test (windows-latest)'], ['hub restarts on a new plugin', 'push without gh keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${third.slice(0, 7)} on origin/next is red: card ${held} holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'a failing test no defect names files nothing when the open defect names the job');
  assert.match(e.thing(held).why, /failed on tests this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/13\)$/);
  assert.equal(redOn(third).card, one, 'the third red run is recorded against that defect');

  await landCard(e, 'make fourth', ci.env);
  const fourth = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(fourth, 14, ['test (macos-latest)'], ['merge keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${fourth.slice(0, 7)} on origin/next is red: no new card, as 1 test failed here for the first time`));

  await landCard(e, 'make fifth', ci.env);
  const fifth = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(fifth, 15, ['test (macos-latest)'], ['merge keeps the tip']);
  const filed = e.ok(['_engine', '--once'], { env: ci.env });
  const no = filed.match(new RegExp(`CI of ${fifth.slice(0, 7)} on origin/next is red: filed card (\\d+): CI fails on next: test \\(macos-latest\\)`))?.[1];
  assert.ok(no, filed);
  assert.equal(e.json(['show', no]).kind, 'defect');
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 2, 'a job no open defect names files a second one');
}));

test('push: each failing test of a red CI run that a criterion names gets one card of its own, standing under that criterion, and the run\'s card lists the tests nobody names', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  const hubLeaf = e.leaf('the hub restarts on a new plugin', '[run] the hub restarts');
  e.ok(['probe', String(hubLeaf), '--test', 'hub restarts on a new plugin', '--criterion', '1']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']));
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 11, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']);
  const out = e.ok(['_engine', '--once'], { env: ci.env });
  const [, runNo, testNo] = out.match(new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card (\\d+): CI fails on next: test \\(windows-latest\\); filed card (\\d+) for the test "hub restarts on a new plugin"`)) ?? [];
  assert.ok(testNo, out);
  const test3 = e.thing(testNo);
  assert.equal(test3.title, 'the hub restarts on a new plugin (criterion 1): the test "hub restarts on a new plugin" fails');
  assert.equal(test3.kind, 'defect');
  assert.deepEqual(test3.links.from, [hubLeaf], 'it stands under the requirement whose criterion names the test');
  assert.match(e.thing(runNo).why, /1 failing test no requirement names: landing keeps the tip/);
  assert.deepEqual(e.thing(runNo).links.from, []);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card ${testNo} holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => / the test ".*" fails$/.test(c.title)).length, 1, 'one card per test, not one per run');
}));

test('push: a red test whose card is in Checking, or put away, is still held by that card: a later red run of both tests files no new card for either', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  const hubLeaf = e.leaf('the hub restarts on a new plugin', '[run] the hub restarts');
  e.ok(['probe', String(hubLeaf), '--test', 'hub restarts on a new plugin', '--criterion', '1']);
  const tipLeaf = e.leaf('a landing keeps the tip', '[run] the tip stays');
  e.ok(['probe', String(tipLeaf), '--test', 'landing keeps the tip', '--criterion', '1']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']);
  e.ok(['set', 'engine.tags', 'feature:later', '--words', 'file them, start none yet']);
  e.ok(['_engine', '--once'], { env: ci.env });
  const testCards = () => e.json(['list', 'cards']).cards.filter((c) => / the test ".*" fails$/.test(c.title));
  const no = (name) => String(testCards().find((c) => c.title.includes(name)).no);
  assert.equal(testCards().length, 2, 'SETUP: one card for each red test');
  const hub = no('hub restarts');
  const tip = no('keeps the tip');
  // the worker on this card commits on its branch at its own pace, so the probe is shown red on the target, which lacks its work
  e.ok(['probe', hub, 'test -f {dir}/work-B2.txt', '--at', git(e.dir, 'rev-parse', 'HEAD').trim()]);
  e.ok(['edit', hub, '--class', 'routine', '--difficulty', 'mechanical', '--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['defer', tip, '--why', 'it waits for a later release', '--words', 'put it away']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'start them']);
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(e.json(['show', 'B2']).cards.join(), hub, 'SETUP: the card of one test is in work, and only it');
  await settle(e);
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(e.json(['show', hub]).column, 'checking', 'SETUP: the card of one test landed and waits in Checking');
  assert.equal(e.json(['show', tip]).column, 'parked', 'SETUP: the card of the other test is put away');
  await landCard(e, 'make more', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 12, ['test (windows-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']);
  const said = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(said, /is red: card \d+ holds it already/);
  assert.doesNotMatch(said, /filed card/);
  assert.equal(testCards().length, 2, 'no new card for either test');
  assert.deepEqual([e.json(['show', hub]).column, e.json(['show', tip]).column], ['checking', 'parked']);
}));
