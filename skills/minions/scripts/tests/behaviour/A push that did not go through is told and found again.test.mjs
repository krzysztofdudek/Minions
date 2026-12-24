import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX, gitOf, hook, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { brings, builds, gitCalls, holds, reports, shopsWithTwoCards, tipOf } from '../Two shops kit.mjs';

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

test('a branch the remote does not have is told as that with the command that makes it, and a remote that does not answer as that', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [first] } = shopsWithTwoCards(e, 'push');
  const opens = String(first);
  one.ok('set', 'target', 'work', ...WORDS);
  const r = one.run('dispatch', opens);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, /origin answers and has no branch work/);
  assert.doesNotMatch(r.all, /could not fetch|reachable/);
  assert.equal(one.json('list', 'batches').batches.length, 0);
  gitCalls(r.all).forEach((args) => git('.', ...args));
  fs.renameSync(code, `${code}.away`);
  const away = one.run('dispatch', opens);
  assert.notEqual(away.code, 0, away.all);
  assert.match(away.all, /could not fetch work from origin/);
  assert.doesNotMatch(away.all, /has no branch/);
  fs.renameSync(`${code}.away`, code);
  one.ok('dispatch', opens);
}));
