import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX, gitOf, hook, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { brings, builds, gitCalls, holds, reports, shopsWithTwoCards, tipOf, twoShops } from '../Two shops kit.mjs';

const own = (m, file = 'mine.txt') => commitFile(m.shop, file, 'mine\n', `my own ${file}`);
// the git commands of a refusal, as they are printed, with a name put in for the branch that keeps the commits
const does = (all) => gitCalls(all).forEach((args) => git('.', ...args.map((a) => (a === '<name>' ? 'kept' : a))));

test('dispatch --here is refused while the target checkout holds commits the remote lacks, names them, and starts once they are on a branch apart', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  const before = tipOf(code);
  own(one);
  const r = one.run('dispatch', '--here', String(opens));
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, /holds 1 commit origin\/main lacks, and work done there would take it along to origin: [0-9a-f]+ my own mine\.txt; card \d+ stays in Ready/);
  assert.equal(one.card(opens).column, 'ready');
  assert.equal(tipOf(code), before);
  does(r.all);
  one.ok('dispatch', '--here', String(opens));
  assert.ok(holds(one.shop, 'mine.txt', 'kept'));
}));

test('land --here pushes nothing while nobody said which commits are the work, nor over a commit below the work, and lands the work alone', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  const before = tipOf(code);
  const mine = own(one);
  commitFile(one.shop, 'opens.txt', 'it does\n', 'the door opens');
  const loose = one.run('land', String(opens), '--here');
  assert.notEqual(loose.code, 0, loose.all);
  assert.match(loose.all, /holds 2 commits origin\/main lacks, and nobody said which of them are this work: [0-9a-f]+ the door opens, [0-9a-f]+ my own mine\.txt/);
  const over = one.run('land', String(opens), '--here', '--since', mine);
  assert.notEqual(over.code, 0, over.all);
  assert.match(over.all, /holds 1 commit below [0-9a-f]{7} that origin\/main lacks, and the push would take it along: [0-9a-f]+ my own mine\.txt/);
  assert.equal(tipOf(code), before, 'nothing was pushed');
  assert.deepEqual(one.json('list', 'batches').batches, []);
  does(over.all);
  assert.match(one.ok('land', String(opens), '--here', '--since', 'origin/main'), /^B1 landed at/m);
  assert.ok(holds(code, 'opens.txt', 'main'));
  assert.ok(!holds(code, 'mine.txt', 'main'));
}));

test('a commit made in the target checkout after the report stops the landing before the push', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  one.ok('dispatch', '--here', String(opens));
  commitFile(one.shop, 'opens.txt', 'it does\n', 'the door opens');
  hook(code, 'pre-receive', 'exit 1');
  const report = () => e.run(['report', 'B1', '--done', 'all'], { cwd: one.shop, env: { MINIONS_ROOT: one.dir } });
  assert.doesNotMatch(report().all, /^B1 landed at/m);
  unhook(code, 'pre-receive');
  own(one);
  const r = one.run('land', 'B1');
  assert.match(r.all, /^B1 back to you: its landing would take 1 commit along to origin that is not its work: [0-9a-f]+ my own mine\.txt; nothing was pushed$/m);
  assert.ok(!holds(code, 'opens.txt', 'main'));
  does(r.all);
  assert.match(report().all, /^B1 landed at/m);
  assert.deepEqual([holds(code, 'opens.txt', 'main'), holds(code, 'mine.txt', 'main')], [true, false]);
}));

test('a batch started from the branch of this machine before its work went to the remote does not take the commits below it along', withEnv(ON_TRIAL, (e) => {
  let wt;
  const { one, code } = twoShops(e, {
    deliver: 'local',
    before: (m) => {
      own(m);
      wt = builds(m, e.card('The door opens', '[see] it opens', [], { cwd: m.dir }), 'opens.txt');
    },
  });
  one.ok('set', 'deliver.shop', 'push', ...WORDS);
  const r = reports(e, wt);
  assert.match(r.all, /^B1 back to you: its landing would take 1 commit along to origin that is not its work: [0-9a-f]+ my own mine\.txt; nothing was pushed$/m);
  assert.ok(!holds(code, 'opens.txt', 'main'));
  does(r.all);
  assert.match(reports(e, wt).all, /^B1 landed at/m);
  assert.deepEqual([holds(code, 'opens.txt', 'main'), holds(code, 'mine.txt', 'main')], [true, false]);
}));

test('a landing whose push got no answer is recorded also after another machine landed on top of it', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [opens] } = shopsWithTwoCards(e);
  hook(code, 'post-receive', `mv '${code}' '${code}.away'\nkill -9 $PPID`);
  assert.doesNotMatch(reports(e, builds(one, opens, 'opens.txt')).all, /^B1 landed at/m);
  fs.renameSync(`${code}.away`, code);
  unhook(code, 'post-receive');
  git(two.shop, 'pull', '-q');
  const top = brings(two, 'shuts.txt');
  assert.match(one.ok('land', 'B1'), /found a landing of B1 that was not recorded: recorded it/);
  assert.equal(tipOf(code), top, 'nothing is pushed twice');
  assert.equal(one.json('show', 'B1').state, 'landed');
}));

test('a revert whose push got no answer is recorded by the same command, and nothing is pushed twice', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [opens] } = shopsWithTwoCards(e);
  one.ok('set', 'checks.fast.cmd', 'node -e 0', ...WORDS);
  reports(e, builds(one, opens, 'opens.txt'));
  hook(code, 'post-receive', `mv '${code}' '${code}.away'\nkill -9 $PPID`);
  const lost = one.run('revert', 'B1', '--why', 'it squeaks');
  assert.notEqual(lost.code, 0, lost.all);
  assert.match(lost.all, /B1 not reverted: origin did not answer the push onto main/m);
  assert.match(one.ok('next'), /the push of B1's revert got no answer, so nobody knows yet whether it went in/);
  fs.renameSync(`${code}.away`, code);
  unhook(code, 'post-receive');
  const there = tipOf(code);
  assert.ok(!holds(code, 'opens.txt', 'main'), 'the push went in');
  assert.match(one.ok('revert', 'B1'), /^B1 reverted at [0-9a-f]{7} · found a revert that was not recorded: recorded it · cards \d+ back in Ready$/m);
  assert.equal(tipOf(code), there, 'nothing is pushed twice');
  assert.equal(one.json('show', 'B1').state, 'reverted');
  two.ok('sync');
  assert.equal(two.card(opens).column, 'ready');
}));

test('a revert the remote refuses leaves nothing waiting, and the next one is made again', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  one.ok('set', 'checks.fast.cmd', 'node -e 0', ...WORDS);
  reports(e, builds(one, opens, 'opens.txt'));
  hook(code, 'pre-receive', 'exit 1');
  assert.match(one.run('revert', 'B1', '--why', 'it squeaks').all, /B1 not reverted: origin refuses the push onto main/m);
  assert.doesNotMatch(one.ok('next'), /revert got no answer/);
  unhook(code, 'pre-receive');
  assert.match(one.ok('revert', 'B1', '--why', 'it squeaks'), /^B1 reverted at/m);
  assert.ok(!holds(code, 'opens.txt', 'main'));
}));

test('a push stopped by a hook of this machine is told as that, and a waiting batch in conflict is sent to the branch of the remote', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, cards: [opens, shuts] } = shopsWithTwoCards(e);
  const waits = builds(one, shuts, 'opens.txt');
  hook(gitOf(one.shop), 'pre-push', 'echo "the words are not right" >&2\nexit 1');
  assert.match(reports(e, waits).all, /not landed: a hook of this machine stopped the push onto main \("the words are not right"\), and origin was never asked; nothing is recorded/);
  unhook(gitOf(one.shop), 'pre-push');
  const wt = builds(one, opens, 'shuts.txt');
  commitFile(wt, 'opens.txt', 'another way\n', 'another way');
  assert.match(reports(e, wt).all, /^B1 back to its worker: B2 put it in conflict with origin\/main in opens\.txt while it waited to land: merge origin\/main into its branch/m);
}));
