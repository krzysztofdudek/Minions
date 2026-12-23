import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, track, withEnv, git, script } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { fakeGh, bareRemote, landCard, firstRed } from './push-kit.mjs';

test('push: a red CI run names the cards that landed since the last green run as its source, and the lead takes the defect with a note: no question goes to the owner', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  firstRed(e, gh.env, (c) => gh.setFor(c, 'failure'));
  await landCard(e, 'make it', gh.env);
  e.ok(['set', 'product', 'repo']);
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
  const flake = firstRed(e, gh.env, (c) => gh.setFor(c, 'failure'));
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  await landCard(e, 'make more', gh.env);
  const two = git(e.dir, 'rev-parse', 'HEAD');
  assert.deepEqual(of(e, 'ci').map((c) => c.commit), [flake]);
  gh.setFor(one, 'failure');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${one.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next`));
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[flake, 'red'], [one, 'red']]);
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

test('push: with the engine off, next reads the CI of the pushed branch and files the card for a test red in two concluded runs', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  await landCard(e, 'make more', gh.env);
  const two = git(e.dir, 'rev-parse', 'HEAD');
  assert.deepEqual(of(e, 'ci'), [], 'no run has concluded while the engine ran');
  e.ok(['engine', 'off', '--why', 'by hand']);
  const fails = () => e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title));
  gh.setFor(one, 'failure');
  assert.match(e.ok(['next'], { env: gh.env }), new RegExp(`CI of ${one.slice(0, 7)} on origin/next is red: no new card`));
  assert.equal(fails().length, 0, 'a test red for the first time files nothing');
  gh.setFor(two, 'failure');
  assert.match(e.ok(['next'], { env: gh.env }), new RegExp(`CI of ${two.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next`));
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[one, 'red'], [two, 'red']]);
  assert.equal(fails().length, 1);
  assert.doesNotMatch(e.ok(['next'], { env: gh.env }), /CI of/, 'a concluded run is not read again');
}));

function watchNew(e) {
  return new Promise((resolve, reject) => {
    const child = track(spawn(process.execPath, [SCRIPT, 'watch', '--json', '--for', '0.01'], { cwd: e.dir, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.once('close', (code) => (code === 0 ? resolve(JSON.parse(out).new) : reject(new Error(err))));
  });
}

test('push: a run that answers again after a read of the CI that failed is followed again: health stops saying the CI is not followed, and the watch stops reporting it', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  const answer = path.join(e.base, 'ci-state.txt');
  fs.writeFileSync(answer, 'down');
  const reader = `import fs from 'node:fs';\nconst state = fs.readFileSync(${JSON.stringify(answer)}, 'utf8').trim();\nif (state === 'down') {\n  process.stderr.write('the CI service is down\\n');\n  process.exit(1);\n}\nprocess.stdout.write(JSON.stringify({ state: 'not answering', ended: false, said: 'still going', runs: [{ id: 7, name: 'CI', conclusion: '' }] }));\n`;
  e.ok(['set', 'push.ci', script(e, 'reader.mjs', reader), '--words', 'the CI comes from my script']);
  await landCard(e, 'make it');
  const pushed = remote.at('next');
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · CI not followed: the CI service is down/);

  fs.writeFileSync(answer, 'running');
  assert.match(e.ok(['_engine', '--once']), new RegExp(`CI of ${pushed.slice(0, 7)} on origin/next runs: still going`));
  assert.match(e.json(['health']).push.text, /pushed to origin\/next · CI not concluded yet/);
  assert.doesNotMatch(e.json(['health']).push.text, /not followed|does not answer/);
  assert.deepEqual(of(e, 'ci').filter((c) => c.commit === pushed).map((c) => [c.state, c.first ?? null]), [['blind', null], ['going', true]]);
  assert.doesNotMatch(JSON.stringify(await watchNew(e)), /cannot be followed|does not answer/);
}));
