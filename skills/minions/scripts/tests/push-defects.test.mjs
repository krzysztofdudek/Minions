import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, until, PATIENCE } from './helpers.mjs';
import { setup, settle, of } from './engine-kit.mjs';
import { engineLoop } from '../lib/engine.mjs';
import { forgetProcessCaches } from '../lib/util.mjs';
import { fakeGh, fakeCi, bareRemote, landCard, firstRed } from './push-kit.mjs';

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
  e.ok(['add', '--tag', 'feature:work', 'make more', '--c', 'it works', '--area', 'a', '--words', 'w']);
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
    const red = await until('the red run is filed while the check runs', () => of(e, 'ci').find((c) => c.state === 'red'));
    assert.equal(red.commit, one);
    assert.equal(of(e, 'batch.land').length, 1, 'the second landing has not ended yet');
    fs.writeFileSync(release, '');
    await until('the second landing ends', () => of(e, 'batch.land').length === 2);
    assert.ok(red.n < of(e, 'batch.land')[1].n, 'the defect was filed before the check ended');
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
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card 2: CI fails on next: test \\(windows-latest\\)`));

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest)', 'test (ubuntu-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card 2 holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'the same failing tests file one defect');
  assert.match(e.json(['show', '2']).why, /failed on tests this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/12\)$/);
  const [, one, two] = of(e, 'ci');
  assert.equal(two.card, one.card, 'the second red run is recorded against that defect');

  await landCard(e, 'make third', ci.env);
  const third = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(third, 13, ['test (windows-latest)'], ['hub restarts on a new plugin', 'push without gh keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${third.slice(0, 7)} on origin/next is red: card 2 holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'a failing test no defect names files nothing when the open defect names the job');
  assert.match(e.json(['show', '2']).why, /failed on tests this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/13\)$/);
  assert.equal(of(e, 'ci').at(-1).card, one.card, 'the third red run is recorded against that defect');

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
  e.ok(['add', 'the hub restarts on a new plugin', '--kind', 'requirement', '--c', '[run] the hub restarts', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'hub restarts on a new plugin', '--criterion', '1']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']));
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 11, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']);
  const out = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(out, new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card 4: CI fails on next: test \\(windows-latest\\); filed card 3 for the test "hub restarts on a new plugin"`));
  const test3 = e.json(['show', '3']);
  assert.equal(test3.title, 'the hub restarts on a new plugin (criterion 1): the test "hub restarts on a new plugin" fails');
  assert.equal(test3.kind, 'defect');
  const ids = Object.fromEntries(of(e, 'card.add').map((x) => [x.no, x.id]));
  assert.deepEqual(of(e, 'card.add').find((x) => x.no === 3).from_cards, [ids[1]], 'it stands under the requirement whose criterion names the test');
  assert.match(e.json(['show', '4']).why, /1 failing test no requirement names: landing keeps the tip/);
  assert.equal(of(e, 'card.add').find((x) => x.no === 4).from_cards, undefined);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card 3 holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => / the test ".*" fails$/.test(c.title)).length, 1, 'one card per test, not one per run');
}));

test('push: a red test whose card is in Checking, or put away, is still held by that card: a later red run of both tests files no new card for either', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['add', 'the hub restarts on a new plugin', '--kind', 'requirement', '--c', '[run] the hub restarts', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'hub restarts on a new plugin', '--criterion', '1']);
  e.ok(['add', 'a landing keeps the tip', '--kind', 'requirement', '--c', '[run] the tip stays', '--words', 'agreed']);
  e.ok(['probe', '2', '--test', 'landing keeps the tip', '--criterion', '1']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (windows-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']));
  await landCard(e, 'make it', ci.env);
  ci.red(git(e.dir, 'rev-parse', 'HEAD'), 11, ['test (windows-latest)'], ['hub restarts on a new plugin', 'landing keeps the tip']);
  e.ok(['set', 'engine.tags', 'feature:later', '--words', 'file them, start none yet']);
  e.ok(['_engine', '--once'], { env: ci.env });
  const testCards = () => e.json(['list', 'cards', '--all']).cards.filter((c) => / the test ".*" fails$/.test(c.title));
  const no = (name) => String(testCards().find((c) => c.title.includes(name)).no);
  assert.equal(testCards().length, 2, 'SETUP: one card for each red test');
  const hub = no('hub restarts');
  const tip = no('keeps the tip');
  e.ok(['probe', hub, 'test -f {dir}/work-B2.txt']);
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
