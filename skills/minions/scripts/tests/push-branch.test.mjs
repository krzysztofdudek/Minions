import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, until, PATIENCE, explainFailure } from './helpers.mjs';
import { setup, settle, of } from './engine-kit.mjs';
import { engineLoop } from '../lib/engine.mjs';
import { forgetProcessCaches } from '../lib/util.mjs';
import { fakeGh, fakeCi, bareRemote, landCard } from './push-kit.mjs';

test('push: after a landing the target\'s tip is on the branch push.branch names, and with push.branch none nothing is pushed', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const said = await landCard(e, 'make it', gh.env);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  assert.match(said, new RegExp(`at ${tip.slice(0, 7)} pushed to origin/next`));
  assert.equal(remote.at('next'), tip);
  assert.equal(remote.at('main'), null, 'only push.branch is pushed');
  assert.match(e.ok(['health']), new RegExp(`push after landing: ${tip.slice(0, 7)} pushed to origin/next`));
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /pushed/, 'a tip already pushed is not pushed again');
  const pushes = of(e, 'push').length;
  assert.equal(of(e, 'push').at(-1).commit, tip);

  e.ok(['set', 'push.branch', 'none', '--words', 'push nothing']);
  const later = await landCard(e, 'make more', gh.env);
  assert.equal(e.json(['show', 'B2']).state, 'landed');
  assert.doesNotMatch(later, /pushed/);
  assert.notEqual(git(e.dir, 'rev-parse', 'HEAD'), tip);
  assert.equal(remote.at('next'), tip, 'nothing pushed with push.branch none');
  assert.equal(of(e, 'push').length, pushes);
  assert.doesNotMatch(e.ok(['health']), /push after landing/);
}));

test('push: a branch on the remote that holds commits the target lacks is not overwritten, and the owner is asked once', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  const other = path.join(e.base, 'other');
  git(e.base, 'clone', '-q', path.join(e.base, 'remote.git'), other);
  git(other, 'commit', '-q', '--allow-empty', '-m', 'someone else');
  git(other, 'push', '-q', 'origin', 'HEAD:refs/heads/next');
  const theirs = remote.at('next');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const said = await landCard(e, 'make it', gh.env);
  assert.match(said, /not pushed: origin\/next at \w+ holds commits \S+ lacks, and the engine never forces a push/);
  assert.equal(remote.at('next'), theirs);
  assert.deepEqual(of(e, 'push').map((p) => p.state), ['refused', 'refused']);
  const asked = of(e, 'question').filter((q) => q.about === 'push:');
  assert.equal(asked.length, 1);
  assert.match(asked[0].text, /set it straight by hand, or stop pushing\?$/);
  e.ok(['_engine', '--once'], { env: gh.env });
  assert.equal(of(e, 'question').filter((q) => q.about === 'push:').length, 1, 'asked once');
  assert.match(e.ok(['health']), /push after landing: not pushed: origin\/next at \w+ holds commits/);
}));

test('push: a failed CI run of the pushed commit files one defect naming its failing jobs and tests, and a second poll files nothing again', withEnv({}, explainFailure(async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const said = await landCard(e, 'make it', gh.env);
  assert.match(said, /pushed to origin\/next/);
  assert.doesNotMatch(said, /CI of/, 'a run in progress is waited for');
  assert.equal(of(e, 'ci').length, 0);
  gh.set('failure');
  const red = e.ok(['_engine', '--once'], { env: gh.env });
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  assert.match(red, new RegExp(`CI of ${tip.slice(0, 7)} on origin/next is red: filed card 2: CI fails on next: test \\(windows-latest\\)`));
  const [ci] = of(e, 'ci');
  assert.equal(ci.state, 'red');
  assert.deepEqual(ci.jobs, ['test (windows-latest)']);
  assert.deepEqual(ci.tests, ['landing keeps the tip', 'hub restarts on a new plugin']);
  const card = e.json(['show', '2']);
  assert.equal(card.kind, 'defect');
  assert.equal(card.column, 'ideas', 'the lead decides it, as any idea an agent files about commissioned work');
  assert.equal(card.plain, null, 'the tool writes no line of its own');
  assert.equal(of(e, 'lead.open').filter((l) => l.situation === 'plain').length, 0, 'an idea gets its line with the other ideas that lack one');
  assert.match(card.title, /^CI fails on next: test \(windows-latest\)$/);
  assert.match(card.why, /2 failing tests no requirement names: landing keeps the tip; hub restarts on a new plugin/);
  assert.match(card.why, /https:\/\/github\.com\/o\/r\/actions\/runs\/7/);
  const lists = gh.lists();
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /CI of/);
  assert.equal(of(e, 'ci').length, 1);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'filed once');
  assert.equal(gh.lists(), lists, 'a concluded run is not asked about again');
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI red, card 2/);
})));

test('push: without gh the CI is not followed and health says so once', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const empty = path.join(e.base, 'no-gh');
  fs.mkdirSync(empty);
  const node = path.dirname(process.execPath);
  const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
  const dirs = e.env().PATH.split(path.delimiter);
  const kept = dirs.filter((d) => !fs.existsSync(path.join(d, exe('gh'))));
  const gitDir = dirs.find((d) => fs.existsSync(path.join(d, exe('git'))));
  if (gitDir && !kept.includes(gitDir)) fs.symlinkSync(fs.realpathSync(path.join(gitDir, exe('git'))), path.join(empty, exe('git')));
  const env = { PATH: [empty, node, ...kept].join(path.delimiter) };
  const said = await landCard(e, 'make it', env);
  assert.match(said, /pushed to origin\/next/);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'));
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env }), /CI of/);
  assert.equal(of(e, 'ci').length, of(e, 'push').filter((p) => p.state === 'pushed').length, 'said once for each pushed commit');
  assert.equal(of(e, 'ci')[0].said, 'gh is not installed on this machine');
  assert.match(e.ok(['health']), /push after landing: \w+ pushed to origin\/next · CI not followed: gh is not installed on this machine/);
}));

test('push: a red CI run names the cards that landed since the last green run as its source, and the lead takes the defect with a note: no question goes to the owner', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  gh.set('failure');
  const red = e.ok(['_engine', '--once'], { env: gh.env });
  assert.match(red, /is red: filed card 2: CI fails on next/);
  const card = e.json(['show', '2']);
  assert.equal(card.kind, 'defect');
  assert.equal(card.column, 'ideas');
  assert.match(e.ok(['show', '2']), /^caused by: 1$/m, 'the work that landed since the last green run is its source');
  assert.doesNotMatch(e.ok(['owner']), /CI fails/, 'the owner is not asked about a fault in work he accepted');
  assert.match(e.ok(['accept', '2', '--note', 'a fault in work the owner accepted']), /accepted 2: ready/);
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.equal(of(e, 'question').length, 0, 'no question goes to the owner');
}));

test('push: a red run of a commit that a newer commit was pushed after is read, and its defect is filed once while the newer run still goes', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  await landCard(e, 'make more', gh.env);
  const two = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(of(e, 'ci').length, 0);
  gh.setFor(one, 'failure');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${one.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next`));
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[one, 'red']]);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1);
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /CI of/, 'the newer run still goes: nothing is said yet');
  gh.setFor(two, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${two.slice(0, 7)} on origin/next is green`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'filed once');
}));

test('push: once the run of a newer commit has ended green, the red run of an older one files nothing', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  await landCard(e, 'make more', gh.env);
  const two = git(e.dir, 'rev-parse', 'HEAD');
  gh.setFor(one, 'failure');
  gh.setFor(two, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${two.slice(0, 7)} on origin/next is green`));
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /CI of/);
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[two, 'green']]);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 0);
}));

test('push: a red run of a commit that five newer commits were pushed after is read while their runs still go', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  for (let i = 0; i < 5; i++) await landCard(e, `make more ${i}`, gh.env);
  gh.setFor(one, 'failure');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${one.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next`));
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[one, 'red']]);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1);
}));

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
  const [one, two] = of(e, 'ci');
  assert.equal(two.card, one.card, 'the second red run is recorded against that defect');

  await landCard(e, 'make third', ci.env);
  const third = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(third, 13, ['test (windows-latest)'], ['hub restarts on a new plugin', 'push without gh keeps the tip']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${third.slice(0, 7)} on origin/next is red: card 2 holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1, 'a failing test no defect names files nothing when the open defect names the job');
  assert.match(e.json(['show', '2']).why, /failed on jobs this defect already names: CI \(https:\/\/github\.com\/o\/r\/actions\/runs\/13\)$/);
  assert.equal(of(e, 'ci').at(-1).card, one.card, 'the third red run is recorded against that defect');

  await landCard(e, 'make fourth', ci.env);
  const fourth = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(fourth, 14, ['test (macos-latest)'], ['merge keeps the tip']);
  const filed = e.ok(['_engine', '--once'], { env: ci.env });
  const no = filed.match(new RegExp(`CI of ${fourth.slice(0, 7)} on origin/next is red: filed card (\\d+): CI fails on next: test \\(macos-latest\\)`))?.[1];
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
  await landCard(e, 'make it', ci.env);
  const first = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(first, 11, ['test (windows-latest)'], ['landing keeps the tip', 'hub restarts on a new plugin']);
  const out = e.ok(['_engine', '--once'], { env: ci.env });
  assert.match(out, new RegExp(`CI of ${first.slice(0, 7)} on origin/next is red: filed card 4: CI fails on next: test \\(windows-latest\\); filed card 3 for the test "hub restarts on a new plugin"`));
  const test3 = e.json(['show', '3']);
  assert.equal(test3.title, 'Test "hub restarts on a new plugin" fails in the CI of next');
  assert.equal(test3.kind, 'defect');
  const ids = Object.fromEntries(of(e, 'card.add').map((x) => [x.no, x.id]));
  assert.deepEqual(of(e, 'card.add').find((x) => x.no === 3).from_cards, [ids[1]], 'it stands under the requirement whose criterion names the test');
  assert.match(e.json(['show', '4']).why, /1 failing test no requirement names: landing keeps the tip/);
  assert.equal(of(e, 'card.add').find((x) => x.no === 4).from_cards, undefined);

  await landCard(e, 'make more', ci.env);
  const second = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(second, 12, ['test (windows-latest)'], ['hub restarts on a new plugin']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${second.slice(0, 7)} on origin/next is red: card 3 holds it already`));
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^Test /.test(c.title)).length, 1, 'one card per test, not one per run');
}));
